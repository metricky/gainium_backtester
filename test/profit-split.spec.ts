import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import { DCAOrderTypeEnum, ExchangeEnum, ExchangeIntervals } from '../src/types'
import type {
  DCABacktestingResult,
  DCABotSettings,
  FullBar,
  Symbols,
} from '../src/types'
import { activeProfitSplit, profitSplitKeep } from '../src/helper/profitSplit'

/**
 * Take profit in both currencies: a closed deal keeps the set share of its net
 * profit in base and takes the rest in quote, with one closing order, and the
 * total is what the deal makes without it.
 *
 * Run: npm test -- --grep 'profit in both currencies'
 */

const PAIR = 'BTCUSDT'
const HOUR = 3600e3
const FROM = Date.UTC(2022, 0, 1)
const STEP = 0.00001
const FEE = 0.001

const bars: FullBar[] = Array.from({ length: 800 }, (_, i) => {
  const px = (k: number) => 40000 * (1 + 0.04 * Math.sin(k / 6))
  const open = px(i - 1)
  const close = px(i)
  return {
    time: FROM + i * HOUR,
    open,
    close,
    high: Math.max(open, close) * 1.0005,
    low: Math.min(open, close) * 0.9995,
    volume: 1000,
    symbol: PAIR,
  } as FullBar
})

const symbol: Symbols = {
  pair: PAIR,
  exchange: ExchangeEnum.binance,
  baseAsset: { name: 'BTC', minAmount: STEP, maxAmount: 9000, step: STEP },
  quoteAsset: { name: 'USDT', minAmount: 5 },
  maxOrders: 200,
  priceAssetPrecision: 2,
}

const run = async (over: Record<string, unknown>) => {
  const settings = {
    pair: [PAIR],
    name: 'profit-split',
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
    ordersCount: 4,
    activeOrdersCount: 4,
    step: '2',
    volumeScale: '1',
    stepScale: '1',
    minimumDeviation: '0',
    useDca: true,
    useTp: true,
    tpPerc: '1',
    dealCloseCondition: 'tp',
    useSl: false,
    slPerc: '-50',
    dealCloseConditionSL: 'tp',
    closeDealType: 'closeByMarket',
    closeOrderType: 'MARKET',
    maxNumberOfOpenDeals: '1',
    type: 'regular',
    futures: false,
    coinm: false,
    indicatorGroups: [],
    indicators: [],
    ...over,
  } as unknown as DCABotSettings
  const backtest = new DCABacktesting({
    settings,
    userFee: FEE,
    makerFee: FEE,
    takerFee: FEE,
    prices: [{ symbol: PAIR, price: 40000 }],
    balances: [
      { asset: 'USDT', free: '100000', locked: '0' },
      { asset: 'BTC', free: '10', locked: '0' },
    ],
    interval: ExchangeIntervals.oneH,
    from: FROM,
    to: FROM + bars.length * HOUR,
    slippage: 0,
    exchange: ExchangeEnum.binance,
    combo: false,
    symbols: [symbol],
  } as never)
  return (await backtest.test([
    { bar: bars, interval: ExchangeIntervals.oneH },
  ])) as DCABacktestingResult
}

/** Per closed deal: coins in, coins out, quote in and out. */
const closedDeals = (r: DCABacktestingResult) =>
  r
    .deals!.filter((d) => d.status === 'closed')
    .map((d) => {
      const entry = d.filledOrders.filter(
        (o) =>
          o.type === DCAOrderTypeEnum.bo || o.type === DCAOrderTypeEnum.dca,
      )
      const exit = d.filledOrders.filter(
        (o) => o.type === DCAOrderTypeEnum.tp || o.type === DCAOrderTypeEnum.sl,
      )
      const qty = (l: typeof entry) => l.reduce((a, o) => a + (o.qty ?? 0), 0)
      const cost = entry.reduce((a, o) => a + (o.qty ?? 0) * o.price, 0)
      return {
        total: d.profit.total,
        in: qty(entry),
        out: qty(exit),
        avg: cost / qty(entry),
        price: exit[0].price,
        exits: exit.length,
      }
    })

const CASES = [
  { strategy: 'LONG', profitCurrency: 'quote' },
  { strategy: 'SHORT', profitCurrency: 'base' },
]

describe('profit in both currencies', () => {
  for (const c of CASES) {
    const long = c.strategy === 'LONG'
    for (const share of [25, 50, 75]) {
      it(`${c.strategy} ${share}%: one close, the live engine's size`, async () => {
        const deals = closedDeals(
          await run({ ...c, profitSplitBase: `${share}` }),
        )
        expect(deals.length).to.be.greaterThan(5)
        for (const d of deals) {
          expect(d.exits).to.equal(1)
          const keep = profitSplitKeep({
            long,
            share,
            entryQty: d.in,
            avgPrice: d.avg,
            price: d.price,
            fee: FEE,
            step: STEP,
          })
          expect(keep).to.be.greaterThan(0)
          expect(long ? d.in - d.out : d.out - d.in).to.be.closeTo(keep, 1e-9)
          const keptValue = long ? keep * d.price : keep
          const unit = long ? STEP * d.price : STEP
          expect(Math.abs(keptValue - (d.total * share) / 100)).to.be.lessThan(
            unit,
          )
        }
      })
    }

    it(`${c.strategy}: the split does not change what a deal makes`, async () => {
      const split = closedDeals(await run({ ...c, profitSplitBase: '50' }))
      // a short paid in quote buys back exactly what it sold
      const off = closedDeals(
        await run({ ...c, ...(long ? {} : { profitCurrency: 'quote' }) }),
      )
      expect(split.length).to.equal(off.length)
      split.forEach((d, i) => {
        const value = long ? d.total : d.total * d.price
        expect(value).to.be.closeTo(off[i].total, off[i].total * 0.005 + 0.01)
      })
    })
  }

  it('off, unset and out of range are the same backtest', async () => {
    const pick = (r: DCABacktestingResult) => closedDeals(r)
    const unset = pick(await run({}))
    for (const v of ['0', '', null, '100', 'abc'])
      expect(pick(await run({ profitSplitBase: v }))).to.deep.equal(unset)
  })

  it('reinvests only the share in the traded currency', async () => {
    const grow = { useReinvest: true, reinvestValue: '100' }
    const last = (r: DCABacktestingResult) => {
      // newest deal first
      return closedDeals(r)[0].in
    }
    const none = last(await run({}))
    const all = last(await run(grow))
    const half = last(await run({ ...grow, profitSplitBase: '50' }))
    expect(all).to.be.greaterThan(none)
    expect(half).to.be.greaterThan(none)
    expect(half).to.be.lessThan(all)
  })

  it('a stop loss closes the deal in full', async () => {
    const deals = closedDeals(
      await run({
        profitSplitBase: '50',
        useDca: false,
        tpPerc: '50',
        useSl: true,
        slPerc: '-2',
      }),
    )
    const losses = deals.filter((d) => d.total < 0)
    expect(losses.length).to.be.greaterThan(1)
    losses.forEach((d) => expect(d.out).to.be.closeTo(d.in, 1e-9))
  })

  it('is off on futures and with several targets', () => {
    const on = {
      profitSplitBase: '50',
      strategy: 'LONG',
      profitCurrency: 'quote',
    }
    expect(activeProfitSplit(on)).to.equal(50)
    expect(activeProfitSplit({ ...on, futures: true })).to.equal(undefined)
    expect(
      activeProfitSplit({ ...on, useMultiTp: true, multiTp: [1, 2] }),
    ).to.equal(undefined)
  })
})
