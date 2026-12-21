import { describe, it } from 'mocha'
import { expect } from 'chai'

import {
  CloseConditionEnum,
  IndicatorAction,
  IndicatorSection,
  IndicatorStartConditionEnum,
  IndicatorsLogicEnum,
  StartConditionEnum,
} from '../src/types'
import type { DCABacktestingResult, FullBar } from '../src/types'
import { HOUR, one, rsi, run, wave } from './helpers/singlePositionHarness'

/**
 * Spec 021 — an indicator close acted at bar T's open never closes a deal
 * that entered later in bar T (the ASAP base order fills at T's close).
 * RSI > 1 holds on every bar after warm-up, so the close signal is always on.
 */

/**
 * The wave is continuous (each open is the previous close), so a next-open
 * exit would equal the entry and hit getTP's zero-profit tick bump. A gap
 * between each close and the next open keeps the two prices apart.
 */
const bars: FullBar[] = wave(one.pair, 400).map((b, i) => {
  if (i === 0) return b
  const open = b.open + 0.3
  return { ...b, open, high: Math.max(b.high, open) }
})
const barAt = new Map<number, FullBar>(bars.map((b) => [b.time, b]))
const always = (
  action: IndicatorAction,
  id: string,
  section?: IndicatorSection,
) => rsi(id, action, IndicatorStartConditionEnum.gt, '1', section)

/** Engine prices are rounded to the pair precision. */
const near = (a: number, b: number) => Math.abs(a - b) < 5e-4

const closed = (r: DCABacktestingResult) =>
  r.deals.filter((d) => d.status === 'closed')

/** Closed deals that exited at the open of the bar they entered on. */
const exitBeforeEntry = (r: DCABacktestingResult) =>
  closed(r).filter((d) => {
    const b = barAt.get(d.startTime)
    return (
      b &&
      d.closedTime === d.startTime &&
      near(d.avgPrice, b.close) &&
      near(d.closePrice ?? NaN, b.open) &&
      Math.abs(b.open - b.close) > 0.01
    )
  })

const asapTpClose = () =>
  run({
    name: '021-asap-tp',
    settings: {
      startCondition: StartConditionEnum.asap,
      dealCloseCondition: CloseConditionEnum.techInd,
      useSl: false,
      useDca: false,
      indicatorGroups: [
        {
          id: 'g-c',
          logic: IndicatorsLogicEnum.and,
          action: IndicatorAction.closeDeal,
        },
      ],
      indicators: [always(IndicatorAction.closeDeal, 'c')],
    },
    symbols: [one],
    bars,
  })

describe('spec 021 — indicator close never exits before the entry', () => {
  it('§1.1 ASAP + indicator TP close: no deal exits at the open of its entry bar', async () => {
    const r = await asapTpClose()
    expect(closed(r).length).to.be.greaterThan(50)
    expect(
      exitBeforeEntry(r).map((d) => new Date(d.startTime).toISOString()),
    ).to.deep.equal([])
  })

  it('§1.2 the deal closes at the next bar open instead', async () => {
    const r = await asapTpClose()
    // the first deal waits out the RSI warm-up
    const after = closed(r).slice(1)
    expect(after.length).to.be.greaterThan(50)
    for (const d of after) {
      const at = new Date(d.startTime).toISOString()
      expect(d.closedTime, at).to.equal(d.startTime + HOUR)
      expect(
        near(d.closePrice ?? NaN, barAt.get(d.startTime + HOUR)!.open),
        at,
      ).to.equal(true)
    }
  })

  it('§1.3 indicator start is unchanged: entry at the bar open, exit at the next bar open', async () => {
    const r = await run({
      name: '021-ti-start',
      settings: {
        startCondition: StartConditionEnum.ti,
        dealCloseCondition: CloseConditionEnum.techInd,
        useSl: false,
        useDca: false,
        indicatorGroups: [
          {
            id: 'g-s',
            logic: IndicatorsLogicEnum.and,
            action: IndicatorAction.startDeal,
          },
          {
            id: 'g-c',
            logic: IndicatorsLogicEnum.and,
            action: IndicatorAction.closeDeal,
          },
        ],
        indicators: [
          always(IndicatorAction.startDeal, 's'),
          always(IndicatorAction.closeDeal, 'c'),
        ],
      },
      symbols: [one],
      bars,
    })
    const deals = closed(r)
    expect(deals.length).to.be.greaterThan(50)
    for (const d of deals) {
      const at = new Date(d.startTime).toISOString()
      expect(near(d.avgPrice, barAt.get(d.startTime)!.open), at).to.equal(true)
      expect(d.closedTime, at).to.equal(d.startTime + HOUR)
      expect(
        near(d.closePrice ?? NaN, barAt.get(d.startTime + HOUR)!.open),
        at,
      ).to.equal(true)
    }
  })

  it('§1.4 ASAP + indicator SL close: no deal exits at the open of its entry bar', async () => {
    const r = await run({
      name: '021-asap-sl',
      settings: {
        startCondition: StartConditionEnum.asap,
        dealCloseCondition: CloseConditionEnum.tp,
        tpPerc: '50',
        useSl: true,
        dealCloseConditionSL: CloseConditionEnum.techInd,
        useDca: false,
        indicatorGroups: [
          {
            id: 'g-l',
            logic: IndicatorsLogicEnum.and,
            action: IndicatorAction.closeDeal,
            section: IndicatorSection.sl,
          },
        ],
        indicators: [
          always(IndicatorAction.closeDeal, 'l', IndicatorSection.sl),
        ],
      },
      symbols: [one],
      bars,
    })
    expect(closed(r).length).to.be.greaterThan(50)
    expect(
      exitBeforeEntry(r).map((d) => new Date(d.startTime).toISOString()),
    ).to.deep.equal([])
  })
})
