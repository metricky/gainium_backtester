import { describe, it } from 'mocha'
import { expect } from 'chai'

import {
  CloseConditionEnum,
  DynamicPriceFilterDirectionEnum,
  DynamicPriceFilterPriceTypeEnum,
  IndicatorAction,
  IndicatorStartConditionEnum,
  IndicatorsLogicEnum,
  StartConditionEnum,
} from '../src/types'
import type {
  DCABacktestingResult,
  DCABotSettings,
  FullBar,
  SettingsIndicators,
} from '../src/types'
import { one, rsi, run, wave } from './helpers/singlePositionHarness'

/**
 * Spec 023: a deal the ASAP start strategy opens at a bar's close is first
 * checked for TP / SL / DCA on the next bar. The indicator strategy, which
 * runs after ASAP in the same bar, must not test it against that bar's
 * range: every price in it traded before the entry.
 *
 * The settings follow the reporter's: the close-deal RSI (> 1) holds after
 * warm-up and closes deals by indicator, so ASAP regularly opens a deal at
 * a bar close with no deal open before it; a 1% move-SL trigger moves the
 * stop to the entry. Every bar's high is 2% above its body, so the entry
 * bar's own earlier high would trigger the move and the moved stop would
 * then fill on the way down to the close, all inside the entry bar.
 */
const bars: FullBar[] = wave(one.pair, 200).map((b) => ({
  ...b,
  high: Math.max(b.open, b.close) * 1.02,
  low: Math.min(b.open, b.close) * 0.995,
}))

const byTime = new Map(bars.map((b) => [b.time, b]))

const settings = (): Partial<DCABotSettings> => ({
  startCondition: StartConditionEnum.asap,
  dealCloseCondition: CloseConditionEnum.techInd,
  useTp: true,
  tpPerc: '1.5',
  useMinTP: true,
  minTp: '0.1',
  useSl: true,
  slPerc: '-10',
  dealCloseConditionSL: CloseConditionEnum.tp,
  moveSL: true,
  moveSLTrigger: '1',
  moveSLValue: '0',
  useDca: false,
  indicatorGroups: [
    {
      id: 'g-c',
      logic: IndicatorsLogicEnum.and,
      action: IndicatorAction.closeDeal,
    },
  ],
  indicators: [
    rsi(
      'c',
      IndicatorAction.closeDeal,
      IndicatorStartConditionEnum.gt,
      '1',
    ) as SettingsIndicators,
  ],
})

/**
 * Deals entered at a bar's close (avg = that bar's close) and closed inside
 * the same bar: a TP / SL / DCA check against prices from before the entry.
 */
const sameBarExits = (deals: DCABacktestingResult['deals']) =>
  deals
    .filter((d) => d.status === 'closed')
    .filter((d) => {
      const b = byTime.get(d.startTime)
      return (
        b &&
        d.closedTime !== undefined &&
        d.closedTime < d.startTime + 3600e3 &&
        Math.abs(d.avgPrice / b.close - 1) < 1e-4
      )
    })
    .map((d) => ({
      start: new Date(d.startTime).toISOString(),
      avg: d.avgPrice,
      close: d.closePrice,
    }))

describe('spec 023: an ASAP entry at a bar close is not checked against that bar', () => {
  it('§1.1 no deal entered at a bar close takes profit inside that bar (spec 024: the working-shift start included)', async () => {
    const r = await run({
      name: '023-min-tp',
      settings: settings(),
      symbols: [one],
      bars,
    })
    const closed = r.deals.filter((d) => d.status === 'closed')
    // the close-deal cycle ran
    expect(closed.length).to.be.greaterThan(10)
    const sameBar = closed.filter((d) => {
      const b = byTime.get(d.startTime)
      return (
        b &&
        d.closedTime !== undefined &&
        d.closedTime < d.startTime + 3600e3 &&
        Math.abs(d.avgPrice / b.close - 1) < 1e-4
      )
    })
    expect(
      sameBar.map((d) => ({
        start: new Date(d.startTime).toISOString(),
        avg: d.avgPrice,
        close: d.closePrice,
      })),
    ).to.deep.equal([])
  })

  it('§1.2 a deal entered at a bar close is checked from the next bar on', async () => {
    const r = await run({
      name: '023-next-bar',
      settings: settings(),
      symbols: [one],
      bars,
    })
    // entries at a bar close (after bar 0) that the moved stop closes on
    // the very next bar: the check still runs, one bar later
    const nextBar = r.deals.filter((d) => {
      const b = byTime.get(d.startTime)
      return (
        b &&
        d.startTime > bars[0].time &&
        Math.abs(d.avgPrice / b.close - 1) < 1e-4 &&
        d.closedTime === d.startTime + 3600e3
      )
    })
    expect(nextBar.length).to.be.greaterThan(0)
  })

  it('§1.3 (spec 024) an entry added at a bar close while another deal of the pair is open is not checked against that bar', async () => {
    // maxNumberOfOpenDeals 2 with the dynamic price filter: ASAP adds one
    // deal per bar while fewer than two are open, then checks the pair
    const r = await run({
      name: '024-second-deal',
      settings: {
        ...settings(),
        maxNumberOfOpenDeals: '2',
        useDynamicPriceFilter: true,
        dynamicPriceFilterDeviation: '0.5',
        dynamicPriceFilterPriceType: DynamicPriceFilterPriceTypeEnum.entry,
        dynamicPriceFilterDirection: DynamicPriceFilterDirectionEnum.over,
      },
      symbols: [one],
      bars,
    })
    // the path under test ran: a deal entered at a bar close (after bar 0)
    // while another deal of the pair was already open
    const overlapped = r.deals.filter(
      (d) =>
        d.startTime > bars[0].time &&
        Math.abs(d.avgPrice / (byTime.get(d.startTime)?.close ?? 0) - 1) <
          1e-4 &&
        r.deals.some(
          (o) =>
            o !== d &&
            o.startTime < d.startTime &&
            (o.closedTime === undefined || o.closedTime > d.startTime),
        ),
    )
    expect(overlapped.length).to.be.greaterThan(0)
    expect(sameBarExits(r.deals)).to.deep.equal([])
  })

  it('§1.4 (spec 024) single position: the working-shift start entry is not checked against its own bar', async () => {
    const r = await run({
      name: '024-single-position',
      settings: { ...settings(), singlePosition: true } as never,
      symbols: [one],
      bars,
    })
    const first = r.deals.find((d) => d.startTime === bars[0].time)
    expect(first, 'ASAP opens on bar 0').to.not.equal(undefined)
    expect(sameBarExits(r.deals)).to.deep.equal([])
  })
})
