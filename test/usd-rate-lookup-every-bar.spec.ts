import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import findUSDRate, {
  findUSDRateBy,
  memoPriceLookup,
  priceLookupWith,
} from '../src/helper/price'
import { ExchangeEnum, ExchangeIntervals } from '../src/types'
import type { DCABotSettings, FullBar, Prices, Symbols } from '../src/types'

/**
 * spec 025 — the per-bar USD rate (spec 019 values the portfolio on every
 * lowest-interval bar) must not rescan the backtest's price list on every bar:
 * the dashboards pass the whole cached price list, so a 1m backtest's run time
 * grew with that list's length. The rate itself must not change.
 *
 * Run: npm test -- --grep 'spec 025'
 */

const PAIR = 'ZECUSDT'
const MIN = 60e3
const FROM = Date.UTC(2025, 0, 1)

// every quote form findAsset accepts, an `_exchange` suffix, both directions
const LIST: Prices = [
  { symbol: 'BTCUSDT', price: 100000 },
  { symbol: 'ETH-BTC', price: 0.03 },
  { symbol: 'SOL/USDC', price: 150 },
  { symbol: 'XRPZUSD', price: 0.5 },
  { symbol: 'USDTUSD_kraken', price: 0.999 },
  { symbol: 'USDEUR', price: 0.9 },
  { symbol: 'ADABTC', price: 0.00001 },
  { symbol: 'ZECBTC', price: 0.004 },
  { symbol: 'DOGEUSD', price: 0.1 },
  { symbol: 'BTCUSDT', price: 99999 }, // a duplicate: the first one wins
]

const ASSETS = [
  'BTC',
  'ETH',
  'SOL',
  'XRP',
  'USDT',
  'USDC',
  'USD',
  'EUR',
  'ADA',
  'ZEC',
  'DOGE',
  'SBTC',
  'SUSDT',
  'NONE',
]

const ENTRIES: Prices[0][] = [
  { symbol: 'ZECUSDT', price: 400 },
  { symbol: 'ZECBTC', price: 0.005 },
  { symbol: 'ETHUSDT', price: 3000 },
  { symbol: 'BTCUSD', price: 101000 },
  { symbol: 'USDTUSD', price: 1.001 },
  { symbol: 'EURUSDT', price: 1.1 },
  { symbol: 'NONEXYZ', price: 7 },
  { symbol: 'ZECUSDT', price: 0 },
]

describe('USD rate lookup on every bar (spec 025)', () => {
  it('§1.2 the memoized lookup returns exactly what the scan of [pair, ...others] does', () => {
    for (const entry of ENTRIES) {
      const others = LIST.filter((p) => p.symbol !== entry.symbol)
      const memo = memoPriceLookup(others)
      for (const asset of ASSETS) {
        const want = findUSDRate(asset, [entry, ...others])
        // twice: the second read comes from the cache
        for (let i = 0; i < 2; i++) {
          expect(
            findUSDRateBy(asset, priceLookupWith(entry, memo)),
            `${asset} with ${entry.symbol}@${entry.price}`,
          ).to.deep.equal(want)
          expect(findUSDRateBy(asset, memo), `${asset} alone`).to.deep.equal(
            findUSDRate(asset, others),
          )
        }
      }
    }
  })

  const symbol: Symbols = {
    pair: PAIR,
    exchange: ExchangeEnum.binance,
    baseAsset: { name: 'ZEC', minAmount: 0.001, maxAmount: 1e9, step: 0.001 },
    quoteAsset: { name: 'USDT', minAmount: 1 },
    maxOrders: 200,
    priceAssetPrecision: 2,
  }

  const settings = {
    pair: [PAIR],
    name: 'usd-rate-lookup-every-bar',
    strategy: 'LONG',
    profitCurrency: 'quote',
    dcaCondition: 'percentage',
    scaleDcaType: 'percentage',
    startCondition: 'ASAP',
    startOrderType: 'MARKET',
    baseOrderSize: '500',
    orderSize: '500',
    orderSizeType: 'quote',
    orderFixedIn: 'quote',
    ordersCount: 2,
    activeOrdersCount: 2,
    step: '1',
    volumeScale: '1',
    stepScale: '1',
    minimumDeviation: '0',
    useDca: true,
    useTp: true,
    tpPerc: '1',
    dealCloseCondition: 'tp',
    useSl: false,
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

  const LIST_SIZE = 500

  // a price list whose entries count how often their symbol is read
  const countingPrices = () => {
    const counter = { reads: 0 }
    const prices: Prices = [
      { symbol: PAIR, price: 400 },
      ...Array.from({ length: LIST_SIZE }, (_, i) => ({
        symbol: `X${i}USDT`,
        price: 1 + i,
      })),
    ].map(({ symbol: s, price }) => ({
      get symbol() {
        counter.reads++
        return s
      },
      price,
    }))
    return { counter, prices }
  }

  const run = async (bars: number) => {
    const { counter, prices } = countingPrices()
    const data: FullBar[] = Array.from({ length: bars }, (_, i) => {
      const open = 400 * (1 + 0.02 * Math.sin((i - 1) / 30))
      const close = 400 * (1 + 0.02 * Math.sin(i / 30))
      return {
        time: FROM + i * MIN,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        volume: 1000,
        symbol: PAIR,
      } as FullBar
    })
    const backtest = new DCABacktesting({
      settings,
      userFee: 0.001,
      makerFee: 0.001,
      takerFee: 0.001,
      prices,
      balances: [],
      interval: ExchangeIntervals.oneM,
      from: FROM,
      to: FROM + bars * MIN,
      slippage: 0,
      exchange: ExchangeEnum.binance,
      combo: false,
      symbols: [symbol],
    } as never)
    await backtest.test([{ bar: data, interval: ExchangeIntervals.oneM }])
    return counter.reads
  }

  it('§1.1 doubling the bars does not rescan the price list per bar', async () => {
    const short = await run(400)
    const long = await run(800)
    // before the fix every bar read the whole list several times:
    // 400 more bars cost 400 x several x LIST_SIZE reads
    expect(long - short).to.be.lessThan(LIST_SIZE)
  })
})
