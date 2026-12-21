import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import { StrategyContextManager } from '../src/dca/strategy/context'
import { ExchangeEnum, ExchangeIntervals } from '../src/types'
import type {
  DCABacktestingResult,
  DCABotSettings,
  FullBar,
  Symbols,
} from '../src/types'

/**
 * Spec 026 — one win/loss classification across a DCA backtest result.
 *
 * A deal's profit is stored rounded: `perc` and `total` are rounded UP, but
 * `totalUsd` is rounded to the nearest cent. A deal that banks between 0 and
 * 0.005 USD therefore has `perc` 0.01 and `totalUsd` 0. The summary
 * (`numerical`) counted it as a win, the monthly / yearly rows as a loss, so
 * the same deals produced two different win rates (§1, §3).
 *
 * Tiny deals (1 USDT base order, 0.3% TP, no fee) bank ~0.003 USD each: the
 * exact band that split the counts.
 */

const HOUR = 3600e3
// spans a year boundary: Nov 2025 → Feb 2026
const FROM = Date.UTC(2025, 10, 1)
const BARS = 24 * 100

const SYMBOL: Symbols = {
  pair: 'AAAUSDT',
  exchange: ExchangeEnum.binance,
  baseAsset: { name: 'AAA', minAmount: 0.0001, maxAmount: 1e9, step: 0.0001 },
  quoteAsset: { name: 'USDT', minAmount: 0.1 },
  maxOrders: 200,
  priceAssetPrecision: 4,
}

const bars: FullBar[] = Array.from({ length: BARS }, (_, i) => {
  const p = (k: number) =>
    50 * (1 + 0.08 * Math.sin(k / 23) + 0.03 * Math.sin(k / 5))
  const open = p(i - 1)
  const close = p(i)
  return {
    time: FROM + i * HOUR,
    open,
    close,
    high: Math.max(open, close) * 1.002,
    low: Math.min(open, close) * 0.998,
    volume: 1000,
    symbol: SYMBOL.pair,
  }
})

const settings = {
  pair: [SYMBOL.pair],
  name: 'win-loss-classification',
  strategy: 'LONG',
  profitCurrency: 'quote',
  dcaCondition: 'percentage',
  scaleDcaType: 'percentage',
  startCondition: 'ASAP',
  startOrderType: 'MARKET',
  baseOrderSize: '1',
  orderSize: '1',
  orderSizeType: 'quote',
  orderFixedIn: 'quote',
  ordersCount: 0,
  activeOrdersCount: 0,
  step: '1',
  volumeScale: '1',
  stepScale: '1',
  minimumDeviation: '0',
  useDca: false,
  useTp: true,
  tpPerc: '0.3',
  dealCloseCondition: 'tp',
  useSl: true,
  slPerc: '-3',
  dealCloseConditionSL: 'tp',
  closeDealType: 'closeByMarket',
  closeOrderType: 'MARKET',
  useMulti: false,
  maxNumberOfOpenDeals: '1',
  type: 'regular',
  futures: false,
  indicatorGroups: [],
  indicators: [],
} as unknown as DCABotSettings

const run = async () => {
  StrategyContextManager.setActiveContext('win-loss-classification')
  const backtest = new DCABacktesting({
    exchange: ExchangeEnum.binance,
    symbols: [SYMBOL],
    interval: ExchangeIntervals.oneH,
    userFee: 0,
    prices: [{ symbol: SYMBOL.pair, price: 50 }],
    balances: [{ asset: 'USDT', free: '1000000', locked: '0' }] as never,
    from: FROM,
    to: FROM + BARS * HOUR,
    slippage: 0,
    combo: false,
    settings,
  } as never)
  return (await backtest.test([
    { bar: bars, interval: ExchangeIntervals.oneH },
  ])) as DCABacktestingResult
}

const periodTotals = (r: DCABacktestingResult, period: 'month' | 'year') =>
  (r.periodicStats ?? [])
    .filter((p) => p.period === period)
    .reduce(
      (a, p) => ({
        profit: a.profit + p.deals.profit,
        loss: a.loss + p.deals.loss,
      }),
      { profit: 0, loss: 0 },
    )

describe('DCA backtest win/loss classification (spec 026)', () => {
  let r: DCABacktestingResult
  before(async () => {
    r = await run()
  })

  it('the fixture has sub-cent winning deals and some losses (§2)', () => {
    const closed = r.deals.filter((d) => d.status === 'closed')
    const subCent = closed.filter(
      (d) => d.profit.total > 0 && d.profit.totalUsd === 0,
    )
    expect(subCent.length).to.be.greaterThan(5)
    expect(closed.some((d) => d.profit.total < 0)).to.equal(true)
    // all deals closed inside the run
    expect(r.numerical.closed).to.equal(r.deals.length - r.numerical.open)
  })

  it('a sub-cent winning deal is a win in the summary (§3.1)', () => {
    const closed = r.deals.filter((d) => d.status === 'closed')
    expect(r.numerical.profit).to.equal(
      closed.filter((d) => d.profit.total > 0).length,
    )
    expect(r.numerical.profit + r.numerical.loss).to.equal(closed.length)
  })

  it('the monthly rows count the same wins and losses as the summary (§3.2)', () => {
    const months = periodTotals(r, 'month')
    expect(months).to.deep.equal({
      profit: r.numerical.profit,
      loss: r.numerical.loss,
    })
  })

  it('the yearly rows count the same wins and losses as the summary (§3.2)', () => {
    expect(r.periodicStats!.filter((p) => p.period === 'year').length).to.equal(
      2,
    )
    expect(periodTotals(r, 'year')).to.deep.equal({
      profit: r.numerical.profit,
      loss: r.numerical.loss,
    })
  })

  it('the per-pair stats count the same wins and losses as the summary (§3.3)', () => {
    const s = r.symbolStats!.reduce(
      (a, p) => ({
        profit: a.profit + p.deals.profit,
        loss: a.loss + p.deals.loss,
      }),
      { profit: 0, loss: 0 },
    )
    expect(s).to.deep.equal({
      profit: r.numerical.profit,
      loss: r.numerical.loss,
    })
  })
})
