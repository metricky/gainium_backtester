import { describe, it } from 'mocha'
import { expect } from 'chai'

import HedgeBacktesting from '../src/hedge'
import {
  ExchangeEnum,
  ExchangeIntervals,
  StrategyEnum,
  timeIntervalMap,
  tvIntervalMap,
} from '../src/types'
import type {
  DCABacktestingInput,
  DCABotSettings,
  FullBar,
  HedgeBacktestingResult,
  PeriodParams,
} from '../src/types'
import { base, mkSymbol } from './helpers/singlePositionHarness'

/**
 * spec 020 — the hedge Combined max equity drawdown is measured on the summed
 * bar-close equity of both legs at EVERY bar, not on the legs' ~100-point
 * equity charts. Before the fix a combined dip that recovered between two
 * chart points was never counted, so the Combined figure could show less than
 * one leg's own (spec 019) drawdown while the other leg was flat.
 *
 * Run: npm test -- --grep 'spec 020'
 */

const HOUR = 3600e3
const FROM = Date.UTC(2026, 0, 10)
const BARS = 400 // a leg draws a chart point every 100th bar: 0, 100, 200, 300
const TO = FROM + BARS * HOUR
const FLAT = 100
const DIP = 70
const one = mkSymbol('AAA_USDT', 'AAA')

const resolutionToInterval = new Map(
  Object.entries(tvIntervalMap).map(([interval, res]) => [
    res,
    interval as ExchangeIntervals,
  ]),
)

// flat market whose close dips to 70 on one 1h bar and recovers on the next
const loader =
  (dipAt: number) =>
  async (
    _p: string,
    _b: string,
    _q: string,
    resolution: string,
    period: PeriodParams,
  ) => {
    const interval = resolutionToInterval.get(resolution)!
    const step = timeIntervalMap[interval]
    const dipTime = FROM + dipAt * HOUR
    const px = (t: number) => (t === dipTime ? DIP : FLAT)
    const bars: Omit<FullBar, 'symbol'>[] = []
    for (
      let t = Math.ceil((period.from * 1000) / step) * step;
      t <= period.to * 1000;
      t += step
    ) {
      const open = px(t - step)
      const close = px(t)
      bars.push({
        time: t,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        volume: 1000,
      })
    }
    return bars
  }

const input = (strategy: StrategyEnum, size: string) =>
  ({
    exchange: ExchangeEnum.binance,
    symbols: [one],
    interval: ExchangeIntervals.oneH,
    userFee: 0.001,
    prices: [{ symbol: one.pair, price: FLAT }],
    balances: [
      { asset: 'USDT', free: '1000000', locked: '0' },
      { asset: 'AAA', free: '1000000', locked: '0' },
    ],
    from: FROM,
    to: TO,
    settings: {
      ...base,
      strategy,
      pair: [one.pair],
      baseOrderSize: size,
      orderSize: size,
      useDca: false,
      useTp: true,
      tpPerc: '50', // never reached: both deals stay open over the dip
      useSl: false,
      maxNumberOfOpenDeals: '1',
    } as unknown as DCABotSettings,
    fullResult: true,
  }) as unknown as DCABacktestingInput

// long 1000 USDT marked from 100 to 70 → about -300; the 10 USDT short gains
// about +3, so the combined equity drops about 297
const EXPECTED = 297

const run = async (dipAt: number, shared: boolean) => {
  const bt = new HedgeBacktesting({
    longSettings: input(StrategyEnum.long, '1000'),
    shortSettings: input(StrategyEnum.short, '10'),
    // shared TP/SL on → the legs run bar by bar in one loop; off → each leg
    // runs its own test and the results are combined afterwards
    sharedSettings: shared
      ? ({ useTp: true, tpPerc: '1000', useSl: false } as never)
      : ({ useTp: false, useSl: false } as never),
  })
  bt.loadData = loader(dipAt) as never
  return (await bt.test())! as HedgeBacktestingResult
}

for (const shared of [false, true]) {
  const path = shared ? 'shared TP/SL loop' : 'independent legs'
  describe(`Hedge Combined equity drawdown covers every bar, ${path} (spec 020)`, () => {
    it('§1 control: a dip on a chart point is counted', async () => {
      const r = await run(200, shared)
      expect(r.longResult.numerical.open, 'long must stay open').to.equal(1)
      expect(r.shortResult.numerical.open, 'short must stay open').to.equal(1)
      expect(-r.hedgeResult.financial.maxDrawDownEquityUsd!).to.be.closeTo(
        EXPECTED,
        5,
      )
    })

    it('§2 the same dip between two chart points is counted the same', async () => {
      const r = await run(150, shared)
      expect(r.longResult.numerical.open, 'long must stay open').to.equal(1)
      expect(r.shortResult.numerical.open, 'short must stay open').to.equal(1)
      expect(-r.hedgeResult.financial.maxDrawDownEquityUsd!).to.be.closeTo(
        EXPECTED,
        5,
      )
    })

    it('§2 the Combined figure is not below the leg that carries the dip less the other leg’s gain', async () => {
      const r = await run(150, shared)
      const leg = r.longResult.financial.maxDrawDownEquityUsd!
      expect(-leg).to.be.closeTo(300, 5)
      // the short gains at most its own 10 USDT × 30%
      expect(-r.hedgeResult.financial.maxDrawDownEquityUsd!).to.be.at.least(
        -leg - 3.5,
      )
    })

    it('§3 the equity charts and every other Combined figure are unchanged by the dip position', async () => {
      const a = await run(150, shared)
      const b = await run(200, shared)
      for (const k of ['longResult', 'shortResult'] as const) {
        expect(a[k].portfolio!.length).to.equal(b[k].portfolio!.length)
      }
      // the off-chart dip is still not drawn on the long leg's chart
      expect(
        Math.min(...a.longResult.portfolio!.map((p) => p.y)),
      ).to.be.greaterThan(Math.min(...b.longResult.portfolio!.map((p) => p.y)))
      const strip = (h: HedgeBacktestingResult) => {
        const {
          maxDrawDownEquityUsd: _u,
          maxDrawDownEquityPerc: _p,
          ...rest
        } = h.hedgeResult.financial
        return rest
      }
      expect(strip(a)).to.deep.equal(strip(b))
    })
  })
}
