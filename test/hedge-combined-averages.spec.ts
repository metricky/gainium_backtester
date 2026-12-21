import { describe, it } from 'mocha'
import { expect } from 'chai'

import HedgeBacktesting from '../src/hedge'
import { MathHelper } from '../src/helper/math'
import {
  ExchangeEnum,
  ExchangeIntervals,
  IndicatorAction,
  IndicatorEnum,
  IndicatorStartConditionEnum,
  IndicatorsLogicEnum,
  StartConditionEnum,
  StrategyEnum,
  timeIntervalMap,
  tvIntervalMap,
} from '../src/types'
import type {
  DCABacktestingInput,
  DCABacktestingResult,
  DCABotSettings,
  FullBar,
  HedgeBacktestingResult,
  PeriodParams,
} from '../src/types'
import { base, mkSymbol } from './helpers/singlePositionHarness'

/**
 * Spec 017. The Combined result of a hedge backtest describes both legs as
 * one bot: daily net is the sum of the legs, per-deal averages come from the
 * combined totals and counts, durations and equity drawdown from the legs.
 */

type Combine = (
  l: DCABacktestingResult,
  s: DCABacktestingResult,
) => HedgeBacktestingResult

const combine: Combine = (l, s) => {
  const bt = Object.create(HedgeBacktesting.prototype) as Record<
    string,
    unknown
  >
  bt.math = new MathHelper()
  bt.hedgeCloses = []
  return (bt.createHedgeResult as Combine).call(bt, l, s)
}

const leg = (o: {
  net: number
  daily: number
  gp: number
  gl: number
  profit: number
  loss: number
  usage: number
  dur: { aw: number; mw: number; al: number; ml: number }
  portfolio?: { x: number; y: number }[]
}): DCABacktestingResult =>
  ({
    deals: [],
    portfolio: o.portfolio,
    financial: {
      netProfitTotal: o.net,
      netProfitTotalUsd: o.net,
      netProfitTotalPerc: 0,
      grossProfit: o.gp,
      grossProfitUsd: o.gp,
      grossProfitPerc: 0,
      grossLoss: o.gl,
      grossLossUsd: o.gl,
      grossLossPerc: 0,
      avgGrossProfit: 0,
      avgGrossProfitUsd: 0,
      avgGrossProfitPerc: 0,
      avgGrossLoss: 0,
      avgGrossLossUsd: 0,
      avgGrossLossPerc: 0,
      avgNetProfit: 0,
      avgNetProfitUsd: 0,
      avgNetProfitPerc: 0,
      avgNetDaily: o.daily,
      avgNetDailyUsd: o.daily,
      avgNetDailyPerc: 0,
      unrealizedPnL: 0,
      unrealizedPnLUsd: 0,
      unrealizedPnLPerc: 0,
      unrealizedUsage: 0,
      maxDealProfit: 0,
      maxDealLoss: 0,
      maxDealProfitUsd: 0,
      maxDealProfitPerc: 0,
      maxDealLossUsd: 0,
      maxDealLossPerc: 0,
      maxRunUp: 0,
      maxRunUpUsd: 0,
      maxRunUpPerc: 0,
      maxDrawDown: -1,
      maxDrawDownUsd: -1,
      maxDrawDownPerc: 1,
      initialBalanceUsd: o.usage,
    },
    duration: {
      avgDealDuration: 0,
      avgSplitDealDuration: { d: '', h: '', min: '', s: '' },
      firstDataTime: 0,
      lastDataTime: 0,
      loadingDataTime: 0,
      processingDataTime: 0,
      botWorkingTime: { d: '', h: '', min: '', s: '' },
      maxDealDuration: { d: '', h: '', min: '', s: '' },
      maxDealDurationTime: 0,
      botWorkingTimeNumber: 0,
      avgWinningTrade: o.dur.aw,
      maxWinningTrade: o.dur.mw,
      avgLosingTrade: o.dur.al,
      maxLosingTrade: o.dur.ml,
    },
    usage: {
      maxTheoreticalUsageWithRate: o.usage,
      maxTheoreticalUsage: o.usage,
      maxRealUsage: o.usage,
      avgRealUsage: o.usage,
    },
    numerical: {
      all: o.profit + o.loss,
      profit: o.profit,
      loss: o.loss,
      open: 0,
      closed: o.profit + o.loss,
      maxConsecutiveWins: 0,
      maxConsecutiveLosses: 0,
      maxDCATriggered: 0,
      avgDCATriggered: 0,
      dealsPerDay: 0,
      coveredPriceDeviation: 0,
      actualPriceDeviation: 0,
    },
    ratios: {
      profitFactor: 0,
      profitByPeriod: [],
      buyAndHold: { value: 0, valueUsd: 0, perc: 0 },
      periodRatio: 1,
      sharpe: 0,
      sortino: 0,
      cwr: 0,
    },
  }) as unknown as DCABacktestingResult

// The reporter's run, by leg (USD).
const L = leg({
  net: 3373.65,
  daily: 17.79,
  gp: 3500,
  gl: -126.35,
  profit: 693,
  loss: 32,
  usage: 2720,
  dur: { aw: 284693506, mw: 6863400000, al: 1291668750, ml: 7455600000 },
})
const S = leg({
  net: 2642,
  daily: 13.93,
  gp: 2700,
  gl: -58,
  profit: 559,
  loss: 20,
  usage: 2721.92,
  dur: { aw: 285031127, mw: 14377500000, al: 1086885000, ml: 3630600000 },
})

describe('Hedge Combined averages, durations, equity DD (spec 017)', () => {
  it('§1.1 avg daily return is the sum of the legs', () => {
    const f = combine(L, S).hedgeResult.financial
    expect(f.avgNetDailyUsd).to.equal(31.72)
    expect(f.avgNetDaily).to.be.closeTo(31.72, 1e-9)
  })

  it('§1.2 per-deal averages come from combined totals and counts', () => {
    const f = combine(L, S).hedgeResult.financial
    const usage = 2720 + 2721.92
    expect(f.avgNetProfitUsd).to.equal(
      +((3373.65 + 2642) / (725 + 579)).toFixed(2),
    )
    expect(f.avgNetProfit).to.be.closeTo((3373.65 + 2642) / 1304, 1e-9)
    expect(f.avgGrossProfitUsd).to.equal(+((3500 + 2700) / 1252).toFixed(2))
    expect(f.avgGrossProfit).to.be.closeTo(6200 / 1252, 1e-9)
    expect(f.avgGrossLossUsd).to.equal(+((-126.35 - 58) / 52).toFixed(2))
    expect(f.avgGrossLoss).to.be.closeTo(-184.35 / 52, 1e-9)
    expect(f.avgNetProfitPerc).to.equal(
      +((6015.65 / 1304 / usage) * 100).toFixed(2),
    )
    expect(f.avgGrossProfitPerc).to.equal(
      +((6200 / 1252 / usage) * 100).toFixed(2),
    )
    expect(f.avgGrossLossPerc).to.equal(
      +((-184.35 / 52 / usage) * 100).toFixed(2),
    )
  })

  it('§1.2 zero counts give 0, not NaN', () => {
    const z = { aw: 0, mw: 0, al: 0, ml: 0 }
    const a = leg({
      net: 0,
      daily: 0,
      gp: 0,
      gl: 0,
      profit: 0,
      loss: 0,
      usage: 100,
      dur: z,
    })
    const f = combine(a, a).hedgeResult.financial
    for (const k of [
      'avgGrossProfit',
      'avgGrossProfitUsd',
      'avgGrossProfitPerc',
      'avgGrossLoss',
      'avgGrossLossUsd',
      'avgGrossLossPerc',
      'avgNetProfit',
      'avgNetProfitUsd',
      'avgNetProfitPerc',
    ] as const) {
      expect(f[k], k).to.equal(0)
    }
    const d = combine(a, a).hedgeResult.duration
    expect(d.avgWinningTrade).to.equal(0)
    expect(d.avgLosingTrade).to.equal(0)
  })

  it('§1.3 trade durations: count-weighted average, max of maxima', () => {
    const d = combine(L, S).hedgeResult.duration
    expect(d.avgWinningTrade).to.equal(
      Math.round((284693506 * 693 + 285031127 * 559) / 1252),
    )
    expect(d.avgLosingTrade).to.equal(
      Math.round((1291668750 * 32 + 1086885000 * 20) / 52),
    )
    expect(d.maxWinningTrade).to.equal(14377500000)
    expect(d.maxLosingTrade).to.equal(7455600000)
  })

  it('§1.4 equity drawdown is taken on the summed equity curve', () => {
    const z = { aw: 0, mw: 0, al: 0, ml: 0 }
    // long dips 100 at t2, short rises 60 at t2: combined dip 40.
    // Then short falls 150 at t4 while long is flat: combined dip 150 from peak 2010.
    const a = leg({
      net: 0,
      daily: 0,
      gp: 0,
      gl: 0,
      profit: 0,
      loss: 0,
      usage: 500,
      dur: z,
      portfolio: [
        { x: 1, y: 1000 },
        { x: 2, y: 900 },
        { x: 3, y: 1000 },
        { x: 4, y: 1000 },
      ],
    })
    const b = leg({
      net: 0,
      daily: 0,
      gp: 0,
      gl: 0,
      profit: 0,
      loss: 0,
      usage: 500,
      dur: z,
      portfolio: [
        { x: 1, y: 1000 },
        { x: 2, y: 1060 },
        { x: 3, y: 1010 },
        { x: 4, y: 860 },
      ],
    })
    const f = combine(a, b).hedgeResult.financial
    expect(f.maxDrawDownEquityUsd).to.equal(-150)
    expect(f.maxDrawDownEquityPerc).to.equal(15)
  })

  it('§1.4 a leg missing a time carries its last equity forward', () => {
    const z = { aw: 0, mw: 0, al: 0, ml: 0 }
    const a = leg({
      net: 0,
      daily: 0,
      gp: 0,
      gl: 0,
      profit: 0,
      loss: 0,
      usage: 100,
      dur: z,
      portfolio: [
        { x: 1, y: 100 },
        { x: 3, y: 90 },
      ],
    })
    const b = leg({
      net: 0,
      daily: 0,
      gp: 0,
      gl: 0,
      profit: 0,
      loss: 0,
      usage: 100,
      dur: z,
      portfolio: [
        { x: 1, y: 100 },
        { x: 2, y: 80 },
        { x: 3, y: 100 },
      ],
    })
    // sums: t1 200, t2 100+80=180, t3 190 → DD 20
    expect(combine(a, b).hedgeResult.financial.maxDrawDownEquityUsd).to.equal(
      -20,
    )
  })

  it('§4 fields already correct are untouched', () => {
    const f = combine(L, S).hedgeResult.financial
    expect(f.netProfitTotalUsd).to.equal(6015.65)
    expect(f.grossProfitUsd).to.equal(6200)
    expect(f.maxDrawDownUsd).to.equal(-1)
    expect(f.avgNetDailyPerc).to.equal(
      +(((17.79 + 13.93) / (2720 + 2721.92)) * 100).toFixed(2),
    )
  })
})

// ---- a real hedge run (same synthetic market as spec 013's suite) ----

const HOUR = 3600e3
const FROM = Date.UTC(2026, 0, 10)
const TO = FROM + 20 * 24 * HOUR
const one = mkSymbol('AAA_USDT', 'AAA')
const resolutionToInterval = new Map(
  Object.entries(tvIntervalMap).map(([interval, res]) => [
    res,
    interval as ExchangeIntervals,
  ]),
)
const price = (t: number) => {
  const k = t / HOUR
  return (
    100 + 12 * Math.sin(k / 23) + 4 * Math.sin(k / 5) + 2 * Math.sin(k / 97)
  )
}
const load = async (
  _p: string,
  _b: string,
  _q: string,
  resolution: string,
  period: PeriodParams,
) => {
  const interval = resolutionToInterval.get(resolution)!
  const step = timeIntervalMap[interval]
  const bars: Omit<FullBar, 'symbol'>[] = []
  for (
    let t = Math.ceil((period.from * 1000) / step) * step;
    t <= period.to * 1000;
    t += step
  ) {
    const open = price(t)
    const close = price(t + step)
    bars.push({
      time: t,
      open,
      close,
      high: Math.max(open, close) + 0.3,
      low: Math.min(open, close) - 0.3,
      volume: 1000,
    })
  }
  return bars
}
const input = (
  strategy: StrategyEnum,
  value: string,
  cond: IndicatorStartConditionEnum,
) =>
  ({
    exchange: ExchangeEnum.binance,
    symbols: [one],
    interval: ExchangeIntervals.oneH,
    userFee: 0.001,
    prices: [{ symbol: one.pair, price: 100 }],
    balances: [{ asset: 'USDT', free: '1000000', locked: '0' }],
    from: FROM,
    to: TO,
    settings: {
      ...base,
      strategy,
      pair: [one.pair],
      startCondition: StartConditionEnum.ti,
      useDca: true,
      ordersCount: 4,
      step: '1.9',
      useTp: true,
      tpPerc: '1.5',
      useSl: false,
      maxNumberOfOpenDeals: '1',
      indicatorGroups: [
        {
          id: 'g',
          logic: IndicatorsLogicEnum.or,
          action: IndicatorAction.startDeal,
        },
      ],
      indicators: [
        {
          type: IndicatorEnum.rsi,
          indicatorLength: 7,
          indicatorValue: value,
          indicatorCondition: cond,
          indicatorInterval: ExchangeIntervals.oneH,
          indicatorAction: IndicatorAction.startDeal,
          groupId: 'g',
          uuid: `${strategy}-rsi`,
        },
      ],
    } as unknown as DCABotSettings,
    fullResult: true,
  }) as unknown as DCABacktestingInput

describe('Hedge Combined result on a real run (spec 017)', () => {
  it('daily = sum of legs, avg net = total ÷ closed, durations and equity DD filled', async () => {
    const bt = new HedgeBacktesting({
      longSettings: input(
        StrategyEnum.long,
        '40',
        IndicatorStartConditionEnum.lt,
      ),
      shortSettings: input(
        StrategyEnum.short,
        '60',
        IndicatorStartConditionEnum.gt,
      ),
      sharedSettings: { useTp: false, useSl: false } as never,
    })
    bt.loadData = load as never
    const r = (await bt.test())!
    const l = r.longResult
    const s = r.shortResult
    const h = r.hedgeResult
    expect(l.numerical.closed + s.numerical.closed).to.be.greaterThan(4)
    expect(h.financial.avgNetDailyUsd).to.be.closeTo(
      l.financial.avgNetDailyUsd + s.financial.avgNetDailyUsd,
      0.0100001,
    )
    expect(h.financial.avgNetProfitUsd).to.be.closeTo(
      h.financial.netProfitTotalUsd / h.numerical.closed,
      0.0100001,
    )
    expect(h.financial.avgNetProfitUsd).to.not.equal(0)
    expect(h.duration.avgWinningTrade).to.be.greaterThan(0)
    expect(h.duration.maxWinningTrade).to.equal(
      Math.max(l.duration.maxWinningTrade!, s.duration.maxWinningTrade!),
    )
    expect(h.financial.maxDrawDownEquityUsd).to.be.a('number')
    expect(h.financial.maxDrawDownEquityUsd).to.be.at.most(0)
    // a leg's own figure reads every bar (spec 019), its curve only the
    // sampled points, so the curve DD of one leg alone never exceeds it
    const helper = (
      bt as unknown as {
        curveDrawdown: (c: { x: number; y: number }[]) => number
      }
    ).curveDrawdown
    for (const legResult of [l, s]) {
      expect(-helper.call(bt, legResult.portfolio!)).to.be.at.least(
        legResult.financial.maxDrawDownEquityUsd! - 0.0100001,
      )
    }
    // parity (spec 020): the per-bar series the Combined figure is folded
    // from gives, for one leg alone, exactly that leg's own figure
    const inner = bt as unknown as {
      equitySeries: Record<'long' | 'short', { x: number[]; y: number[] }>
      combinedEquityDrawdown: (
        a: { x: number[]; y: number[] },
        b: { x: number[]; y: number[] },
      ) => number
    }
    const none = { x: [], y: [] }
    for (const [k, legResult] of [
      ['long', l],
      ['short', s],
    ] as const) {
      expect(
        -inner.combinedEquityDrawdown.call(bt, inner.equitySeries[k], none),
      ).to.be.closeTo(legResult.financial.maxDrawDownEquityUsd!, 0.0100001)
    }
  })
})

/**
 * Spec 018. Combined maxDrawDownPerc is the % of the leg whose (worse)
 * maxDrawDownUsd is shown beside it; a leg's % is >= 0, its USD <= 0.
 */
describe('Hedge Combined max drawdown % (spec 018)', () => {
  const dd = (
    r: DCABacktestingResult,
    usd: number,
    perc: number,
  ): DCABacktestingResult => ({
    ...r,
    financial: {
      ...r.financial,
      maxDrawDown: usd,
      maxDrawDownUsd: usd,
      maxDrawDownPerc: perc,
    },
  })

  it('§1.1 one leg without drawdown does not zero the Combined %', () => {
    const f = combine(dd(L, 0, 0), dd(S, -2198.74, 201.49)).hedgeResult
      .financial
    expect(f.maxDrawDownUsd).to.equal(-2198.74)
    expect(f.maxDrawDownPerc).to.equal(201.49)
  })

  it('§1.1 the % comes from the worse-USD leg', () => {
    const f = combine(dd(L, -2969.79, 27.83), dd(S, -10784.42, 374.11))
      .hedgeResult.financial
    expect(f.maxDrawDownUsd).to.equal(-10784.42)
    expect(f.maxDrawDownPerc).to.equal(374.11)
    // different budgets: larger loss in USD, smaller in %
    const g = combine(dd(L, -1000, 10), dd(S, -500, 50)).hedgeResult.financial
    expect(g.maxDrawDownUsd).to.equal(-1000)
    expect(g.maxDrawDownPerc).to.equal(10)
  })

  it('§1.2 equal USD drawdowns take the larger %', () => {
    const f = combine(dd(L, -500, 20), dd(S, -500, 30)).hedgeResult.financial
    expect(f.maxDrawDownPerc).to.equal(30)
  })

  it('§1.3 no drawdown on either leg gives 0', () => {
    const f = combine(dd(L, 0, 0), dd(S, 0, 0)).hedgeResult.financial
    expect(f.maxDrawDownUsd).to.equal(0)
    expect(f.maxDrawDownPerc).to.equal(0)
  })

  it('§4 max deal loss fields stay the worse (lowest) leg', () => {
    const l = {
      ...L,
      financial: { ...L.financial, maxDealLossUsd: -50, maxDealLossPerc: -5 },
    }
    const s = {
      ...S,
      financial: { ...S.financial, maxDealLossUsd: -80, maxDealLossPerc: -8 },
    }
    const f = combine(l, s).hedgeResult.financial
    expect(f.maxDealLossUsd).to.equal(-80)
    expect(f.maxDealLossPerc).to.equal(-8)
  })
})
