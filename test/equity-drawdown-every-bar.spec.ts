import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import { ExchangeEnum, ExchangeIntervals } from '../src/types'
import type {
  DCABacktestingResult,
  DCABotSettings,
  FullBar,
  Symbols,
} from '../src/types'

/**
 * spec 019 — the max equity drawdown of a DCA backtest is measured on the
 * bar-close equity of EVERY processed bar of the lowest interval, not only on
 * the ~100 bars sampled for the equity chart. Before the fix a dip that opened
 * and recovered between two chart samples was never counted.
 *
 * Run: npm test -- --grep 'spec 019'
 */

const PAIR = 'BTCUSDT'
const HOUR = 3600e3
const FROM = Date.UTC(2022, 0, 1)
const BARS = 400 // chart step = 400h / 100 = 4h → samples on i % 4 === 0
const FLAT = 100
const DIP = 70

// flat market with one bar whose CLOSE dips to 70 and recovers next bar
const mkBars = (dipAt: number): FullBar[] =>
  Array.from({ length: BARS }, (_, i) => {
    const px = (k: number) => (k === dipAt ? DIP : FLAT)
    const open = px(i - 1)
    const close = px(i)
    return {
      time: FROM + i * HOUR,
      open,
      close,
      high: Math.max(open, close),
      low: Math.min(open, close),
      volume: 1000,
      symbol: PAIR,
    } as FullBar
  })

const symbol: Symbols = {
  pair: PAIR,
  exchange: ExchangeEnum.binance,
  baseAsset: { name: 'BTC', minAmount: 0.0001, maxAmount: 9000, step: 0.0001 },
  quoteAsset: { name: 'USDT', minAmount: 5 },
  maxOrders: 200,
  priceAssetPrecision: 2,
}

const settings = {
  pair: [PAIR],
  name: 'equity-drawdown-every-bar',
  strategy: 'LONG',
  profitCurrency: 'quote',
  dcaCondition: 'percentage',
  scaleDcaType: 'percentage',
  startCondition: 'ASAP',
  startOrderType: 'MARKET',
  baseOrderSize: '1000',
  orderSize: '1000',
  orderSizeType: 'quote',
  orderFixedIn: 'quote',
  ordersCount: 1,
  activeOrdersCount: 1,
  step: '5',
  volumeScale: '1',
  stepScale: '1',
  minimumDeviation: '0',
  useDca: false,
  useTp: true,
  tpPerc: '100', // never reached: the deal stays open over the dip
  dealCloseCondition: 'tp',
  useSl: false,
  slPerc: '-90',
  dealCloseConditionSL: 'tp',
  closeDealType: 'closeByMarket',
  closeOrderType: 'MARKET',
  maxNumberOfOpenDeals: '1',
  maxDealsPerPair: '1',
  type: 'regular',
  futures: false,
  coinm: false,
  indicatorGroups: [],
  indicators: [],
} as unknown as DCABotSettings

const run = async (dipAt: number) => {
  const bars = mkBars(dipAt)
  const backtest = new DCABacktesting({
    settings,
    userFee: 0.001,
    makerFee: 0.001,
    takerFee: 0.001,
    prices: [{ symbol: PAIR, price: FLAT }],
    balances: [],
    interval: ExchangeIntervals.oneH,
    from: FROM,
    to: FROM + BARS * HOUR,
    slippage: 0,
    exchange: ExchangeEnum.binance,
    combo: false,
    symbols: [symbol],
  } as never)
  return (await backtest.test([
    { bar: bars, interval: ExchangeIntervals.oneH },
  ])) as DCABacktestingResult
}

// 1000 USDT of BTC at 100 marked at 70 → about -300 USD of equity
const EXPECTED = 300

describe('DCA max equity drawdown covers every bar (spec 019)', () => {
  it('§1 control: a dip on a chart-sampled bar is counted', async () => {
    const r = await run(200)
    expect(r.numerical.open, 'deal must stay open').to.equal(1)
    expect(-(r.financial.maxDrawDownEquityUsd ?? 0)).to.be.closeTo(EXPECTED, 5)
  })

  it('§2 a dip between two chart samples is counted the same', async () => {
    const r = await run(201)
    expect(r.numerical.open, 'deal must stay open').to.equal(1)
    expect(-(r.financial.maxDrawDownEquityUsd ?? 0)).to.be.closeTo(EXPECTED, 5)
  })

  it('§3 the equity chart stays the ~100-point sampled series', async () => {
    const a = await run(200)
    const b = await run(201)
    expect(a.portfolio!.length).to.be.within(100, 102)
    expect(b.portfolio!.length).to.equal(a.portfolio!.length)
    // the off-sample dip is not drawn on the chart
    expect(Math.min(...b.portfolio!.map((p) => p.y))).to.be.greaterThan(950)
  })

  it('§4 profit and deal counts do not depend on the drawdown tracking', async () => {
    const a = await run(201)
    expect(a.numerical.all).to.equal(1)
    expect(a.financial.netProfitTotalUsd).to.equal(0)
  })
})
