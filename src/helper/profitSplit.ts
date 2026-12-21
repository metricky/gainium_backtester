/**
 * Take profit in both currencies (main-app spec 575): the share
 * of a spot deal's net profit that is kept in the base asset, with one close.
 *
 * The same formula as main-app `core/src/bot/dca/profitSplit.ts`. Keep the two
 * alike, or a backtest closes with other sizes than the live deal.
 */

const PROFIT_SPLIT_MIN = 1
const PROFIT_SPLIT_MAX = 99

type SplitSettings = {
  profitSplitBase?: string | number | null
  profitCurrency?: string | null
  strategy?: string | null
  futures?: boolean | null
  type?: string | null
  useMultiTp?: boolean | null
  multiTp?: unknown[] | null
}

/** The stored percentage, or undefined when it is unset or out of range. */
export const parseProfitSplit = (
  value: string | number | null | undefined,
): number | undefined => {
  if (value === null || value === undefined || value === '') return
  const v = +value
  return Number.isFinite(v) && v >= PROFIT_SPLIT_MIN && v <= PROFIT_SPLIT_MAX
    ? v
    : undefined
}

/**
 * The share in force for a deal with these settings. The profit currency must
 * be the one the deal was opened from (quote for a long, base for a short): it
 * stays the currency the deal's total is counted in.
 */
export const activeProfitSplit = (
  settings: SplitSettings,
): number | undefined => {
  const share = parseProfitSplit(settings.profitSplitBase)
  if (
    share === undefined ||
    settings.futures ||
    settings.type === 'terminal' ||
    (settings.useMultiTp && (settings.multiTp?.length ?? 0) > 1)
  ) {
    return
  }
  const own = settings.strategy === 'SHORT' ? 'base' : 'quote'
  return (settings.profitCurrency ?? 'quote') === own ? share : undefined
}

const positive = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)

export type ProfitSplitInput = {
  long: boolean
  /** Percent of the net profit kept in base, 1-99. */
  share: number
  /** Coins the deal bought (long) or sold (short), gross. */
  entryQty: number
  avgPrice: number
  /** Parts of the deal already closed: take profits, reduce funds. */
  closes?: { qty: number; price: number }[]
  /** Price of the close being sized, or of the one that just filled. */
  price: number
  /** Worst fee rate of the pair. */
  fee: number
  /** Lot step of the base asset. */
  step: number
}

/**
 * Coins of profit to keep in base at this price, a whole number of lot steps.
 *
 * The gain is what is left in base once the capital and both fees are covered:
 * a losing close has none, and a gain below one step cannot be split. Earlier
 * partial closes count at their own price, so re-sizing a partly filled take
 * profit asks for the same coins again instead of splitting the rest twice.
 */
export const profitSplitKeep = ({
  long,
  share,
  entryQty,
  avgPrice,
  closes = [],
  price,
  fee,
  step,
}: ProfitSplitInput): number => {
  if (
    !(entryQty > 0) ||
    !(avgPrice > 0) ||
    !(price > 0) ||
    !(step > 0) ||
    !(share > 0)
  ) {
    return 0
  }
  const f = fee > 0 && fee < 1 ? fee : 0
  const closedQty = closes.reduce((a, c) => a + positive(+c.qty), 0)
  const closedValue = closes.reduce(
    (a, c) => a + positive(+c.qty) * positive(+c.price),
    0,
  )
  const cost = entryQty * avgPrice
  const gain = long
    ? // coins held, less what must still be sold to bring the cost back
      entryQty * (1 - f) -
      closedQty -
      (cost - closedValue * (1 - f)) / (price * (1 - f))
    : // coins the sale proceeds buy back, less what the deal sold
      ((cost * (1 - f) - closedValue) / price + closedQty) * (1 - f) - entryQty
  if (!(gain > 0)) return 0
  const max = Math.floor(gain / step + 1e-9)
  const steps = Math.min(Math.round((gain * share) / 100 / step), max)
  return steps > 0 ? +(steps * step).toPrecision(15) : 0
}
