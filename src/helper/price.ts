import type { Prices } from '../types'

const findAsset = (base: string, quote: string) => (p: Prices[0]) => {
  const pr = p.symbol.split('_')[0]
  return (
    pr === `${base}${quote}` ||
    pr === `${base}-${quote}` ||
    pr === `${base}/${quote}` ||
    pr === `${base}Z${quote}`
  )
}

/** the first price entry quoted as `base` in `quote` (no reverse lookup) */
export type PriceLookup = (base: string, quote: string) => Prices[0] | undefined

/** `base` in `quote` from a lookup, falling back to the inverse of quote/base */
const rateFrom =
  (lookup: PriceLookup) =>
  (base: string, quote: string): number | undefined => {
    const rate = lookup(base, quote)
    if (rate) {
      return rate.price
    }
    const reverse = lookup(quote, base)
    if (reverse) {
      return 1 / reverse.price
    }
  }

/** a linear scan of `prices`: the lookup for a one-off price list */
const scanPrices =
  (prices: Prices): PriceLookup =>
  (base, quote) =>
    prices.find(findAsset(base, quote))

/**
 * The same lookup as a scan of `prices`, memoized per base/quote. Use it for
 * a list that is read on every bar (a backtest's static price list): each
 * scan of a few thousand entries is paid once instead of on every bar. The
 * list must not change after this is built.
 */
export const memoPriceLookup = (prices: Prices): PriceLookup => {
  const scan = scanPrices(prices)
  const cache = new Map<string, Prices[0] | undefined>()
  return (base, quote) => {
    const key = `${base}\u0000${quote}`
    if (cache.has(key)) {
      return cache.get(key)
    }
    const found = scan(base, quote)
    cache.set(key, found)
    return found
  }
}

/** the lookup of `[entry, ...rest]` without building that list */
export const priceLookupWith =
  (entry: Prices[0], rest: PriceLookup): PriceLookup =>
  (base, quote) =>
    findAsset(base, quote)(entry) ? entry : rest(base, quote)

/** the USD rate of `asset` from the prices a lookup sees */
export const findUSDRateBy = (asset: string, lookup: PriceLookup) => {
  const findRate = rateFrom(lookup)
  asset = asset
    .replace('SBTC', 'BTC')
    .replace('SUSD', 'USD')
    .replace('SUSDT', 'USDT')
    .replace('UBTC', 'BTC')
  if (asset === 'USD') {
    return 1
  }
  let usdRate = Number(asset === 'USDT' || asset === 'USDC')
  let usdtRate = Number(asset === 'USDT' || asset === 'USDC')
  if (asset !== 'USDT') {
    const findUsdtRate = findRate(asset, 'USDT') || findRate(asset, 'USDC')
    if (findUsdtRate) {
      usdtRate = findUsdtRate
      usdRate = usdtRate
    } else {
      const _findUsdRate = findRate(asset, 'USD')
      if (_findUsdRate) {
        return _findUsdRate
      }
      const findBtcRate = findRate(asset, 'BTC')
      if (findBtcRate) {
        const findBtcUsdtRate = findRate('BTC', 'USDT')
        if (findBtcUsdtRate) {
          usdtRate = findBtcRate * findBtcUsdtRate
          usdRate = usdtRate
        }
      }
    }
  }
  const findUsdtUsdRate = findRate('USDT', 'USD')
  if (findUsdtUsdRate) {
    usdRate = usdtRate * findUsdtUsdRate
  }
  return usdRate
}

const findUSDRate = (asset: string, _prices: Prices, exchange?: string) => {
  const prices = _prices.filter((p) =>
    exchange ? [exchange, 'all'].includes(p.exchange ?? '') : true,
  )
  return findUSDRateBy(asset, scanPrices(prices))
}

export default findUSDRate
