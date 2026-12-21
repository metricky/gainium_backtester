/**
 * Is a closed deal a win? The one classification every win/loss count of a
 * backtest result uses: the summary (`numerical`), the per-pair stats and the
 * monthly / yearly rows (spec 026).
 *
 * It reads `profit.total` (the profit in the profit asset) because its sign is
 * the sign of the unrounded profit: `total` and `perc` are rounded UP, so any
 * gain stays > 0 and any loss stays <= 0. `totalUsd` is rounded to the nearest
 * cent, so a deal that banks less than 0.005 USD reads 0 there and would be a
 * loss in one count and a win in another. Breakeven is a loss.
 *
 * Not used by the engine's trading decisions (closeAfterXwin / Xloss, the
 * consecutive-streak stop, reinvest / risk reduction): those mirror the live
 * bot and keep their own rule.
 */
export const isWinningDeal = (d: { profit: { total: number } }): boolean =>
  d.profit.total > 0
