import { describe, it } from 'mocha'
import { expect } from 'chai'

import {
  BotStartTypeEnum,
  CloseConditionEnum,
  CloseDCATypeEnum,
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
 * Spec 022: a stop-bot indicator signal stops new deals in the bar it acts
 * on. RSI > 1 holds on every bar after warm-up, so each indicator's signal
 * switches on once and stays on. The stop's RSI length sets the bar where the
 * bot stops. The engine places the stop at bar 18 for length 15 and at bar 20
 * for length 17, which are both entry bars of the close-deal cycle below.
 */

/** A 0.3 gap between each close and the next open, as in spec 021's test. */
const bars: FullBar[] = wave(one.pair, 200).map((b, i) => {
  if (i === 0) return b
  const open = b.open + 0.3
  return { ...b, open, high: Math.max(b.high, open) }
})

const stopCases = [
  { length: 15, stopBar: 18 },
  { length: 17, stopBar: 20 },
]

const always = (action: IndicatorAction, id: string, length = 14) =>
  ({
    ...(rsi(
      id,
      action,
      IndicatorStartConditionEnum.gt,
      '1',
    ) as SettingsIndicators),
    indicatorLength: length,
  }) as SettingsIndicators

const stopBot = (): Partial<DCABotSettings> => ({
  useBotController: true,
  botStart: BotStartTypeEnum.indicators,
  stopType: CloseDCATypeEnum.closeByMarket,
  useSl: false,
  useDca: false,
})

/**
 * The close-deal RSI closes each deal on the bar after it opens, so the start
 * strategy opens a new deal every other bar. The stop lands on one of those
 * entry bars.
 */
const cycling = (
  name: string,
  length: number,
  start: Partial<DCABotSettings>,
) =>
  run({
    name,
    timezone: 'UTC',
    settings: {
      ...start,
      ...stopBot(),
      dealCloseCondition: CloseConditionEnum.techInd,
      indicatorGroups: [
        {
          id: 'g-c',
          logic: IndicatorsLogicEnum.and,
          action: IndicatorAction.closeDeal,
        },
        {
          id: 'g-x',
          logic: IndicatorsLogicEnum.and,
          action: IndicatorAction.stopBot,
        },
      ],
      indicators: [
        always(IndicatorAction.closeDeal, 'c'),
        always(IndicatorAction.stopBot, 'x', length),
      ],
    },
    symbols: [one],
    bars,
  })

const asap = { startCondition: StartConditionEnum.asap }
const timer = {
  startCondition: StartConditionEnum.timer,
  hodlAt: '00:00',
  hodlDay: '1',
  hodlHourly: true,
}

const startedAtOrAfter = (r: DCABacktestingResult, t: number) =>
  r.deals.filter((d) => d.startTime >= t)

describe('spec 022: a stop-bot signal stops new deals in the bar it acts on', () => {
  for (const { length, stopBar } of stopCases) {
    const stopTime = bars[stopBar].time

    it(`§1.1 ASAP start, stop at bar ${stopBar}: no deal opens in or after the stop bar`, async () => {
      const r = await cycling(`022-asap-${length}`, length, asap)
      // the cycle ran up to the stop
      expect(r.deals.length).to.be.greaterThan(0)
      expect(startedAtOrAfter(r, stopTime)).to.deep.equal([])
      expect(r.deals.filter((d) => d.closedTime === d.startTime)).to.deep.equal(
        [],
      )
    })

    it(`§1.2 timer start, stop at bar ${stopBar}: no deal opens in or after the stop bar`, async () => {
      const r = await cycling(`022-timer-${length}`, length, timer)
      expect(r.deals.length).to.be.greaterThan(0)
      expect(startedAtOrAfter(r, stopTime)).to.deep.equal([])
      expect(r.deals.filter((d) => d.closedTime === d.startTime)).to.deep.equal(
        [],
      )
    })

    it(`§1.3 a deal open when the stop acts at bar ${stopBar} closes at that bar's open`, async () => {
      const r = await run({
        name: `022-open-${length}`,
        settings: {
          ...asap,
          ...stopBot(),
          dealCloseCondition: CloseConditionEnum.tp,
          tpPerc: '50',
          indicatorGroups: [
            {
              id: 'g-x',
              logic: IndicatorsLogicEnum.and,
              action: IndicatorAction.stopBot,
            },
          ],
          indicators: [always(IndicatorAction.stopBot, 'x', length)],
        },
        symbols: [one],
        bars,
      })
      expect(r.deals.length).to.equal(1)
      const [d] = r.deals
      expect(d.status).to.equal('closed')
      expect(d.closedTime).to.equal(stopTime)
      expect(d.closePrice).to.be.closeTo(bars[stopBar].open, 5e-4)
    })
  }
})
