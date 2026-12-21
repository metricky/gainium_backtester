# Changelog

All notable changes to the Gainium Backtester library will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.38.0] - 2026-12-19

### Added

- DCA: `profitSplitBase` keeps a share of the take profit in the base asset and takes the rest in quote, in one closing order. The kept amount is rounded down to the pair's lot step, and a deal closed at a loss keeps nothing

## [1.37.7] - 2026-12-18

### Fixed

- DCA backtest monthly and yearly rows now count wins and losses the same way as the summary and per-pair stats. A deal that closed with a gain of under half a cent was a win in the summary and a loss in the periodic rows

## [1.37.6] - 2026-12-18

### Fixed

- Backtests on short intervals no longer slow down with the size of the exchange price list: USD rates are looked up once per pair instead of on every bar

## [1.37.5] - 2026-12-17

### Fixed

- Backtests: with an ASAP start, a deal opened at a candle's close is no longer checked against that same candle by the ASAP start itself (the first candle, and an extra deal opened while another is open); its first take-profit, stop-loss and DCA check is on the next candle.

## [1.37.4] - 2026-12-17

### Fixed

- Backtests: a deal opened at a candle's close (ASAP start with indicator settings) is no longer closed inside that same candle at a price from before its entry; its first take-profit, stop-loss and DCA check is on the next candle.

## [1.37.3] - 2026-12-16

### Fixed

- Backtests: when a stop-bot indicator stops the bot at a candle's open, an ASAP or timer deal no longer opens in that same candle. Before, that deal was closed at a price from before its own entry.

## [1.37.2] - 2026-12-16

### Fixed

- DCA backtests that start deals ASAP or by timer and close them by indicator no longer close a deal at the open of the candle it entered at the close of; the deal is first eligible to close at the next candle's open, so a backtest can no longer book an exit price from before the entry

## [1.37.1] - 2026-12-16

### Fixed

- DCA and combo backtests measure the max equity drawdown on every bar instead of only the points drawn on the equity chart, so a dip between two chart points is no longer missed
- Hedge backtests measure the Combined max equity drawdown on both legs' equity at every bar instead of only the points drawn on the equity charts

## [1.37.0] - 2026-12-14

### Added

- Aster spot (`aster`, `paperAster`) in the exchange list
- Aster USDⓈ-M perpetuals (`asterUsdm`, `paperAsterUsdm`) in the exchange list

## [1.36.1] - 2026-12-14

### Fixed

- Futures grid trailing keeps each level's base quantity, so a move never re-sizes the grid

## [1.36.0] - 2026-12-14

### Added

- Grid trailing on linear futures grids: both directions shift the range one step (level count, budget and position size unchanged), a one-direction move carries the price stop loss, and a move can pause for the leverage limit

## [1.35.0] - 2026-12-14

### Added

- Grid trailing up and trailing down: the grid moves up one step when price breaks above it, and adds buy levels below it down to a floor

## [1.34.1] - 2026-12-13

### Fixed

- Hedge backtest Combined max drawdown % now belongs to the same leg as the drawdown amount shown beside it, instead of the smaller leg's % (often 0%)

## [1.34.0] - 2026-12-12

### Added

- Indicators can compute on another pair's or exchange's candles in backtests

## [1.33.0] - 2026-12-10

### Added

- Trailing entries and exits: base order, DCA orders, take profit and stop loss can trail the price before they execute, and combo take profit trails net profit

## [1.32.6] - 2026-12-07

### Fixed

- Hedge backtest Combined stats: average daily return is now the sum of both legs instead of their average, and the average net/gross profit and loss, winning/losing trade durations and max equity drawdown are derived from the legs instead of showing 0

## [1.32.5] - 2026-11-27

### Fixed

- Short spot bots on an asset missing from the live price list no longer report 0% for every percentage figure; the capital is valued at the run's first bar, so the equity curve starts level with buy & hold

## [1.32.4] - 2026-11-26

### Fixed

- Backtest day, month and year stats (CWR, Sharpe, Sortino, profit by period, periodic stats) are bucketed in the backtest's timezone input, or UTC when none is given, instead of the zone of the machine running the backtest. The same backtest now reports the same stats on a server and in a browser. A browser that passes its own zone sees no change. Applies to DCA, combo, hedge and grid

## [1.32.3] - 2026-11-26

### Fixed

- Test suite: golden results are the same on every machine. Mocha runs in UTC (the DCA stats bucket days at local midnight, so goldens cut in one zone failed in another), and the golden candle generators use a sine rounded to 1e-9 (V8's Math.sin differs in the last bit between x64 and arm64). Goldens regenerated; only their sha256 changes, deal counts, profit and drawdown are identical. No engine or result change

## [1.32.2] - 2026-11-26

### Added

- Prepared backtest deals carry each filled order's base quantity (`qty`), so charts can size fills by value.

## [1.32.1] - 2026-11-25

### Fixed

- On pairs not quoted in USDT (for example BTC/USDC), base-currency profit in a DCA, combo or grid backtest is converted to USD at the pair's own price in the test instead of the current BASE/USDT market price

## [1.32.0] - 2026-11-22

### Added

- DCA backtests can treat the passed balance as a hard budget (`enforceBalances`): deals and DCA orders the free budget cannot pay for are skipped, and the result reports the skipped counts in `budgetLimit`

## [1.31.2] - 2026-11-18

### Fixed

- Unrealized PnL of deals open at the end of a backtest is converted to USD at the last bar's price instead of the current market price

## [1.31.1] - 2026-11-16

### Fixed

- Test suite: the result fingerprint no longer hashes the closed-deals summary, which is computed from the deals already hashed; goldens cut before that summary existed match again, unchanged. No engine or result change

## [1.31.0] - 2026-11-16

### Added

- On-Balance Volume, Chaikin Money Flow and Choppiness Index start/close conditions, OBV and CMF as divergence oscillators, and KAMA, ALMA and LSMA moving-average types.

## [1.30.0] - 2026-11-16

### Added

- DCA by indicators: several indicator conditions per DCA level, matching the live engine

## [1.29.2] - 2026-11-11

### Changed

- A DCA / combo backtest run from candles in memory with indicators on a higher interval no longer copies and filters that interval's candles of every pair at each step; they are indexed per pair once. Results are unchanged, multi-pair runs with higher-interval indicators are noticeably faster
- A DCA / combo backtest with indicators no longer rebuilds its whole indicator list every time one indicator produces a value; the entry is updated in place. Results are unchanged
- The per-candle pass that makes each indicator's pending status current no longer rebuilds the indicator list or allocates callbacks per indicator. Results are unchanged

## [1.29.1] - 2026-11-11

### Changed

- A DCA / combo backtest that reads its candles from the working file no longer waits on a timer after every candle; it yields to the host once per 1,000 candles instead. Results are unchanged, long runs finish much sooner
- Candles for a file-backed backtest are written to the working file in chunks of 1,000 instead of one write per candle. The file's contents are unchanged

## [1.29.0] - 2026-11-08

### Added

- `dealStats` on DCA and combo results: a fixed-size summary of the closed deals (count, winners, mean and spread of the deal return %, quantiles, a 20-bin histogram, and deal durations). Its size does not grow with the number of deals, so it can be kept with a saved backtest when the deal list cannot. `dealStatsOf`, `returnStatsOf` and `compareReturnStats` (the strategy-vs-random test) are exported from `dist/helper/dealStats`.

## [1.28.2] - 2026-11-06

### Fixed

- Move stop loss: the trigger is now reached as soon as the price touches it inside a candle, including on a wick, the same as live bots. Before, the trigger was measured at the candle's opposite extreme (the low for a long, the high for a short). A candle that wicked through the trigger, or hit the first take profit, without closing beyond it left the stop loss in place.

## [1.28.1] - 2026-11-04

### Fixed

- Hedge backtests with the shared take profit or stop loss: each leg's candles are now processed in time order. The legs were merged by position instead of by time, so legs on different timeframes, or with indicators that need a different amount of history, were replayed out of order. Deals could then end before they started, or fill more DCA orders than the maximum.

## [1.28.0] - 2026-11-01

### Changed

- Headline max drawdown and max run-up % are now a percentage of the bot's whole budget, the same fixed capital as the headline net profit % and the periodic stats, instead of a percentage of the running peak. Profits banked earlier no longer shrink a later drawdown, and no month or year can show a deeper drawdown or a larger run-up than the headline. The equity drawdown % follows the same rule.

### Fixed

- Multi-pair backtests: the equity curve, each deal's equity and the reported initial balance started from one pair's budget instead of the whole budget, so the equity could dip below zero and the drawdown and run-up % could exceed 100% several times over.
- Periodic drawdown / runup walked a period's deals in start order rather than close order; deals that close on the same bar now count as one balance step.

## [1.27.2] - 2026-11-01

### Fixed

- Periodic stats (monthly / yearly net result, drawdown and runup) are now a percentage of the bot's whole budget, the same capital as the headline net profit %, on a fixed base, so the periods add up to the headline. They were measured against one pair's budget and compounded period over period, so a multi-pair backtest showed each period several times too large.

## [1.27.1] - 2026-10-30

### Fixed

- Grid sizing with profit and order size in quote: each sell level is reserved at the buy price one level below it (the coin it carries), plus fee, so the start-up spend fits the budget instead of exceeding it by one grid step per sell level.

## [1.27.0] - 2026-10-29

### Changed

- **`@gainium/indicators` 1.14.0.** Session Price levels with
  `sessionLevelsActive` `outside` / `always`: a crossing of the price with a
  previous-session level now also fires on the first candle after the session
  (e.g. a Monday range broken on Tuesday 00:00 opens its deal on Tuesday
  01:00); `session` / missing backtests exactly as before. Squeeze Momentum:
  a missing `sqzBBMult` is now 1.5 (was 2), matching the chart TradingView
  displays; a stored `sqzBBMult` is unchanged.

## [1.26.0] - 2026-10-29

### Added

- **Price Change range.** `pcCompare` (`PCCompareEnum` `gt` | `lt` | `bw`)
  and `pcValue2` on Price Change: the latest candle's move (open→high for a
  positive `pcValue`, open→low otherwise) greater than / lower than |pcValue|,
  or strictly between |pcValue| and |pcValue2| (same sign, order-free),
  through the indicators package's `priceChangeCondition`. A missing / null
  `pcCompare` is `gt` and backtests exactly as before (golden
  `test/fixtures/indicator-modes-off-1.26/`, generated from 1.25.0). The PC
  instance config (`pcUp` / `pcDown`) is unchanged.

### Changed

- `@gainium/indicators` → 1.13.0.

## [1.25.0] - 2026-10-29

### Added

- **Candle colour (`IndicatorEnum.candle = 'CANDLE'`).** The colour of the
  regular candle or its Heikin Ashi transform (`candleSource`, default
  `heikinAshi`), N candles in a row (`candleColor` green / red, default green;
  `candleCount`, default 1; `candleTrigger` `streak` while the run lasts, or
  `start` on its N-th candle only), through the indicators package's
  `candleCondition`. A doji breaks every run and never fires. Warm-up = the
  package's `CANDLE_WARMUP` (81 candles).
- **Order Blocks (`IndicatorEnum.ob = 'OB'`).** The latest unmitigated
  bullish / bearish order block (`obSwingLength` pivot bars each side,
  default 5), fed each candle's open time as the block id. The close against
  a level of one side's block (`obSide` bullish / bearish, `obLevel` top /
  middle / bottom; `indicatorCondition` `cu` / `cd` / `gt` / `lt`) through
  the package's `orderBlockCondition`; a crossing needs the same block on
  both bars. Warm-up = the package's `OB_WARMUP` (1000 candles).
- **Squeeze Momentum (`IndicatorEnum.sqz = 'SQZ'`).** `sqzLength` /
  `sqzBBMult` / `sqzKCLength` / `sqzKCMult` (default 20 / 2 / 20 / 1.5,
  multipliers in decimals); the squeeze state (`sqzSignal` fired / on / off
  / any) AND the momentum (`sqzMomentum` positive / negative / rising /
  falling / crossUp / crossDown / any) through the package's
  `squeezeCondition`. Warm-up = the package's `squeezeWarmup`
  (2 × max(length, kcLength)).
- **Divergence pivots.** `divPivotLeft`, `divPivotRight`, `divRangeLower`,
  `divRangeUpper` reach the Divergence indicator's pivot and range settings.
  Missing (or null / empty), the indicator is built exactly as before
  (3 / 1 / 1 / 60).
- **Session Price levels outside the session.** `sessionLevelsActive`
  (`session` / `outside` / `always`) is passed to the package's
  `sessionLevelsCondition`: with `outside` or `always` the condition is also
  evaluated on candles outside the session, against the last completed
  session (e.g. a Monday range traded on the other days). Missing = only
  inside the session, as before.

### Changed

- `@gainium/indicators` 1.11.0 → 1.12.0.
- Divergence without the pivot fields, Session Price levels without
  `sessionLevelsActive`, and OBFVG / Bollinger Bands / SuperTrend backtest
  exactly as in 1.24.0 (pinned by golden results generated from 1.24.0).
  Decimal Bollinger multipliers (`bbwMult`) and SuperTrend `factor` reach
  the math unrounded (2.5 backtests differently from both 2 and 3).

## [1.24.0] - 2026-10-29

### Added

- **VWAP (`IndicatorEnum.vwap = 'VWAP'`).** The anchored VWAP of the
  indicators package, restarting every day (default), Monday or 1st of the
  month in UTC (`vwapAnchor`), fed each candle's open time and volume. The
  condition (`indicatorCondition` `cu` / `cd` / `gt` / `lt`) compares the
  close with the VWAP or a standard-deviation band (`vwapLine`
  `vwap` / `upper` / `lower`, `vwapBandMultiplier`, default 1) through the
  package's `vwapCondition`; a crossing counts only within one anchor period.
  The band multiplier is a condition setting only. Warm-up = the package's
  per-anchor window (day 1441, week 2017, month 2977 candles).
- **KDJ (`IndicatorEnum.kdj = 'KDJ'`).** `kdjLength` / `kdjKSmooth` /
  `kdjDSmooth` (default 9 / 3 / 3). The condition reads a line (`kdjLine`
  K / D / J, default K) against another line or a fixed level
  (`kdjCompareTo`, default D; `custom` = `indicatorValue`), with Stochastic's
  zone filter (`stochRange`, `stochUpper`, `stochLower`, read as Stochastic
  reads them), through the package's `kdjCondition`. Warm-up = the package's
  (63 candles for 9 / 3 / 3).
- **DMI mode on ADX (`adxMode: 'dmi'`).** The ADX is built with its +DI / −DI
  lines and `indicatorCondition` reads +DI against −DI (`cu` +DI crosses above
  −DI, `cd` below, `gt` / `lt` above / below) through the package's
  `dmiCondition`; `indicatorValue` is not read. Smoothing and percentile do not
  affect the DI lines.
- **Trend filter on the Moving Average.** MAR's `trendFilter`,
  `trendFilterLookback`, `trendFilterType`, `trendFilterValue` now work on a
  Moving Average of any type: the MA is built as the package's
  `MATrendFilter`, its own condition is evaluated on the plain MA value exactly
  as before, and ANDed with the package's `trendFilterCondition`. Warm-up adds
  the lookback.

### Changed

- `@gainium/indicators` 1.10.0 → 1.11.0.
- An MA entry stored with `trendFilter: true` used to never fire (no trend was
  ever computed for it); it now applies the filter. Without `trendFilter`, and
  an ADX without `adxMode: 'dmi'`, backtest exactly as before (pinned by golden
  results from 1.23.0).

## [1.23.0] - 2026-10-29

### Added

- **McGinley Dynamic as a Moving Average type (`MAEnum.mcginley`).** A
  Moving Average condition with `maType: mcginley` builds the indicators
  package's `McGinley` line, with the same warm-up as EMA, and trades on it
  like any other MA type: against the close or against a second MA. MA Ratio
  legs accept it too.

### Changed

- `@gainium/indicators` 1.9.0 → 1.10.0, which also brings 1.9.1: MA Ratio
  legs of type VWMA now work when the type arrives in lower case, and VWMA
  gives its first value on its length-th candle.

## [1.22.2] - 2026-10-27

### Fixed

- **A hedge leg traded differently from the same DCA bot backtested on its
  own.** The hedge backtest cut every leg's candles to the testing period, so
  indicators on a higher timeframe started without their history and could
  not open deals until they had warmed up inside the period. It also joined
  each pair's candles one pair after another instead of in time order, so a
  leg with more pairs than open-deal slots let every pair trade as if the
  others had no deals. Each leg now gets the candles a standalone DCA
  backtest loads (the indicator warm-up before the period, in time order
  across pairs), and trading still starts at the period start.

## [1.22.1] - 2026-10-26

### Fixed

- **Unrealized P&L read 0 when the price list used other symbol keys.** Open
  deals are valued at the last candle, but the stat skipped any deal whose
  pair was missing from the host's price list, and some venues key that list
  differently (`BTC-USDT` for `BTCUSDT`). The price list is now only a
  fallback for a pair with no candle.

## [1.22.0] - 2026-10-26

### Added

- **Per-deal unrealized P&L on open deals.** Each open DCA deal in the result
  now carries `unrealized` (`total`, `totalUsd`, `perc`): what closing it at
  the last price would book, with `perc` relative to that deal's usage. The
  per-deal values sum to `financial.unrealizedPnLUsd`, which previously was
  the only place the figure existed, so a result with several open deals
  could not show it per deal.

## [1.21.2] - 2026-10-25

### Fixed

- **A percentile condition saved without a lookback or percentile** ran with
  no percentile at all; it now uses the live engine's 150 and 80.
- **ATH Drawdown with no Value** falls back to 10 (the form's default), not 70,
  as the live engine does.

## [1.21.1] - 2026-10-25

### Fixed

- **ATH Drawdown "between": the upper value is read as a drawdown too.** The
  drawdown is negative and its Value was already compared as minus the
  entered number, but the second bound was compared as entered, so "between
  3 and 8" tested -3% to +8% and held for any drawdown under 3%. Both bounds
  are now drawdowns, matching the live bot.

## [1.21.0] - 2026-10-24

### Added

- **Session "Price levels": current session midpoint (`SessionLevelEnum.curMid`).**
  The (highest high + lowest low) / 2 of the session in progress so far,
  including the latest candle; it moves as the session makes new highs and
  lows and has no value outside the session. Crossings against it count like
  against a moving average, within one session. Requires
  `@gainium/indicators` 1.9.0.

## [1.20.0] - 2026-10-24

### Added

- **Session "Price levels" rule (`SessionRuleEnum.levels`).** A Session
  indicator with rule `levels` compares two session levels
  (`SessionLevelEnum`: previous session open / high / midpoint / low / close,
  current session open, price) chosen by `sessionLevelA` (default `price`)
  and `sessionLevelB` (default `prevHigh`) with `indicatorCondition` (`cd`,
  `cu`, `gt`, `lt`) on `indicatorInterval` candles. Built on
  `@gainium/indicators` 1.8.0's `SessionLevels`, fed with each candle's open
  time; the signal is that package's `sessionLevelsCondition`, the same
  decision the live engine uses. It fires only inside the session window.

### Changed

- The Session in / out clock filter now handles only rules `in` / `out`
  (missing = `in`), and every such Session in a bot is stamped from its own
  settings, so a bot can combine an in / out Session with Price-levels
  Sessions. In / out behaviour is unchanged.

## [1.19.0] - 2026-10-24

### Added

- **Discount / Premium OTE Levels (`IndicatorEnum.ote`).** Settings
  `oteLeftBars` (default 10), `oteMinLegSize` (% of the leg's low, default
  1), `oteLevel` (retracement, default 0.705), `oteLeg`
  (`bullish` / `bearish` / `any`) and `indicatorCondition` (`cd`, `cu`, `gt`,
  `lt`). Built on `@gainium/indicators` 1.7.0's `OTELevels`; the signal is
  that package's `oteCondition`, the same decision the live engine uses.

## [1.18.0] - 2026-10-23

### Added

- **Session hours in backtests.** The Session indicator reads
  `sessionStart`, `sessionEnd` (local `HH:MM`) and `sessionTimezone` (IANA,
  default UTC) and passes them to `@gainium/indicators` 1.6.0's
  `isInSession`, so a backtest opens deals only inside the session's hours.
  Settings without them keep the whole-day behaviour.

## [1.17.0] - 2026-10-19

### Added

- **Hedge results record which deals the hedge TP/SL closed together.**
  `HedgeBacktestingResult.hedgeCloses` lists every pair the hedge take profit
  or stop loss closed: the time, `tp` or `sl`, the pair's combined result in %
  of its usage, and the ids of the long and short deals that closed (ids into
  `longResult.deals` / `shortResult.deals`). The field is optional; results
  and the engine's math are otherwise unchanged.

## [1.16.1] - 2026-10-18

### Fixed

- **A 1x futures short is liquidated when the price doubles.** At leverage 1
  a short's liquidation price was its entry divided by the fee, thousands of
  times the entry, so it was never reached and a losing short could run past
  −100% (a real 1x short loses all of its margin when the price doubles). It
  is now liquidated at twice its entry. 1x longs and leverage above 1x are
  unchanged.

## [1.16.0] - 2026-10-18

### Added

- **Timer start on selected weekdays.** DCA `hodlWeekdays` (0 = Sunday … 6 =
  Saturday, in the user's timezone) limits a timer to those days. A run that
  falls on another day opens no deal and moves to the next selected day: a
  daily timer to its set time that day, an hourly one to the first hour of
  it. Empty or missing keeps every day, as before.

## [1.15.2] - 2026-10-18

### Fixed

- **Hedge take profit / stop loss is judged per pair.** On a multi-pair hedge
  the combined TP/SL summed every open deal of every pair and closed them all
  at once, so a pair past its target stayed open while the rest of the basket
  lagged. Each pair's long and short deals are now one hedge: when that pair's
  combined P&L reaches the TP or SL, only its deals close. A pair with one leg
  open is judged on that leg alone. Single-pair hedges are unchanged.

## [1.15.1] - 2026-10-12

### Fixed

- **Hourly timer skipped an entry at the autumn clock change (DCA).** A timer
  repeating every N hours advanced by N hours of local clock time, so the hour
  the clock repeats when daylight saving ends got no deal. It now advances by
  N elapsed hours, like the live bot. Daily timers are unchanged and keep
  firing at the chosen local time.

## [1.15.0] - 2026-10-12

### Added

- **Per-group AND/OR between indicator groups (DCA / Combo).** An indicator
  group entry may carry `join: 'and' | 'or'`: how it attaches to the previous
  group of the same action and section (ignored on the first). AND binds
  tighter than OR, so groups A, B (`join: 'and'`), C (`join: 'or'`) evaluate as
  `(A and B) or C`. Groups without `join` use the bot-level logic
  (`startDealLogic`, `stopDealLogic`, ...), so existing settings backtest
  unchanged. The unrealized-P&L close check reads the same joins.

## [1.14.0] - 2026-10-12

### Added

- **Oscillator smoothing (DCA / Combo).** Three new optional fields on an
  indicator entry of type RSI, CCI, MFI, WR, UO, MOM, AO, ADX, BBPB, KCPB,
  BBW, VO or MAR:
  - `smoothing`: `'sma' | 'ema' | 'wma' | 'dema' | 'tema' | 'hma' | 'rma'`
    (case-insensitive). Missing, null, `'none'` or any other value = off.
  - `smoothingLength`: length of that average (1 to 1000). Missing, null,
    `0` or out of range = off.
  - `smoothingCompare`: `'value'` (default when missing) or `'line'`.

  With smoothing on and `'value'`, every condition of that indicator (`cu`,
  `cd`, `gt`, `lt`, `bw` and percentile mode) reads the smoothed line
  instead of the indicator's own line, and the percentile ranks the smoothed
  line. With `'line'` (and percentile off) the condition compares the
  indicator's own line against the smoothed line: `gt` above, `lt` below,
  `cu` / `cd` crossing it, with the same crossing rule as value crossings.
  The value fields are ignored in that mode and `bw` never fires.
  Percentile mode overrides `'line'`. The warm-up grows by the average's
  run-up. Other indicator types, including cross-oscillator (`xo`) entries,
  ignore the fields. The MAR trend filter keeps reading the unsmoothed
  ratio.
- `SmoothingCompareEnum` and the `Smoothing` config mix-in.

### Unchanged

- A bot whose smoothing is missing or off produces exactly the same
  backtest as before, for every type above (pinned by golden results
  recorded from 1.13.0, plain and percentile, eight off-variants each).

### Requires

- `@gainium/indicators` 1.5.0 or later (oscillator smoothing support).

## [1.13.0] - 2026-10-12

### Added

- **Cooldown after deal stop — trigger (DCA / Combo).** New setting `cooldownAfterDealStopTrigger`: `any` (default, and the behaviour when missing) starts the cooldown after every closed deal; `sl` only after a stop-loss close (fixed, multi, trailing, risk/reward and ATR/ADR stop loss, or a liquidation); `loss` only after a deal that closed with a negative net profit. A conditional cooldown is measured from the last close that matched it, so a winning close inside the window does not shorten it. Trailing take profit and unrealised-P&L indicator closes are not stop losses.

## [1.12.1] - 2026-10-09

### Fixed

- Linear futures grid bots with a percentage take profit or stop loss valued the open position as `qty × (price − entry) / entry × price` when checking the trigger, while the close books `qty × (price − entry)`. A long's loss was understated, so the stop fired past its threshold (a short's fired early). The trigger now uses the same value the close realizes, as live bots do.
- The futures force close on a `stopAndSell` take profit or stop loss now pays the trading fee, like every other fill.

## [1.12.0] - 2026-10-08

### Added

- **Single position per pair (DCA).** New settings `singlePosition` and `maxPositionEntries` (a string; `''` / `'0'` = no limit, counting the base order). While `singlePosition` is on, a bot holds at most one open deal per pair: a start signal on a pair whose position is open — ASAP, indicators, timer, multi-pair, or `hostRequestEntry` — adds an **entry** to it instead of opening a deal. An entry is sized and filled like the base order (same size, market fill at the price that start condition fills base orders at, same slippage and fee) and grows the position like a DCA-order fill: average, balances and usage are recalculated, the take profit is rebuilt for the whole position (multi-TP re-split, same fee adjustment) and a trailing take profit's best price is reset.
  - Entry gates: one entry per bar per pair (none on the bar the position opened), `maxPositionEntries`, the static price filter (unchanged), the dynamic price filter measured from the **last entry's** fill price, cooldown after deal start counted from the last entry, cooldown after deal stop, and the host's `approveNewDeal` (the context carries `positionEntry: true` and `dealId`; a size multiplier is not applied to entries).
  - `maxNumberOfOpenDeals` counts positions (pairs); `maxDealsPerPair` is ignored. DCA orders are off (`useDca` is treated as false).
  - On ASAP the entry is evaluated at the bar's close **after** the bar was checked against the open position, so a take profit rebuilt from a close-price fill is never tested against that bar's earlier high or low.
  - A position is one deal in every per-deal statistic. Its peak usage grows with its entries; the modelled bot budget provisions `maxPositionEntries` entries per position.
  - Deals carry `positionEntries`, entry orders carry `positionEntry: true`. Combo and hedge bots ignore the setting.
  - Bots without the setting produce byte-identical results (golden fingerprints from 1.11.1).

## [1.11.1] - 2026-10-07

### Fixed

- Futures DCA and combo backtests: the equity curve added the whole position's unrealized PnL once for every open deal, valued from the position's blended entry price instead of each deal's own fills. With several deals open the curve swung far above and below the real equity and could go negative, inflating the max equity drawdown. Each open deal is now valued from its own fills, as on spot.

## [1.11.0] - 2026-10-06

### Added

- Indicator condition `bw` ("between"): a value-type indicator (RSI, CCI, MFI, Williams %R, ADX, …) matches while its value is strictly between `indicatorValue` and the new optional `indicatorValue2` (bounds in either order). Same result as two indicators with "greater than" and "lower than" in one AND group. Without a numeric `indicatorValue2` the condition never matches.

## [1.10.0] - 2026-10-05

### Added

- `approveNewDeal` may answer `sizeScope: 'base'` with a size multiplier: only the base order scales and the DCA orders keep their configured size (`'whole'`, the default, scales both). The deal records `sizeScope`.

## [1.9.0] - 2026-10-05

### Added

- **Size multiplier on an approved entry.** `approveNewDeal` may answer `{approve, sizeMultiplier}` (a boolean still works). The multiplier (0.1–3) scales the new deal's base order and every DCA order, on top of compound / risk-reduction sizes, for base, quote and USD size types on DCA and Combo; % of balance sizes and risk/reward sizing keep the configured size. The deal records `sizeMultiplier`.
- **`hostRequestEntry(symbol, time)`.** A host may attempt an entry on a pair at a later bar; every engine gate (max deals, cooldowns, range …) and the entry hook run as for the bot's own start condition.

### Fixed

- USD-sized orders now honour per-deal size deltas (`sizes`) like base and quote sizes. Nothing set them for USD sizes before, so results are unchanged.

## [1.8.1] - 2026-10-03

### Fixed

- A deal's own stop-loss close condition (set through `hostSetDealSettings`) now decides whether its percentage stop fires; it used to follow the bot's condition only, so a host that switched a stop on for one deal of a bot whose stop was off (and stored a non-price condition) got a stop that never fired.

## [1.8.0] - 2026-10-02

### Added

- **Optional host hooks for server-side runners.** `DCABacktestingInput.hooks` takes three synchronous callbacks: `approveNewDeal` (asked after every engine gate passed, right where a deal would open — `false` refuses it), `approveDealClose` (asked for an indicator take-profit close signal after the minimum-profit check — `false` keeps the deal open) and `afterBar` (called once every bar of the lowest interval at a time has been processed). A hook that throws approves. Without `hooks` the engine runs exactly as before; a parity test compares six configurations with golden results from 1.7.1, with and without approve-all hooks.
- **Host control of a running backtest.** `hostOpenDeals`, `hostAllDeals`, `hostLastPrice`, `hostSetDealSettings` (per-deal take profit, stop loss and trailing values — a deal settings override; the take-profit orders and the stop line follow at once), `hostSetBotSettings` (for deals opened from then on; open deals keep their values) and `hostCloseDeal` (a market close of one deal). Every take-profit / stop-loss read of a deal goes through the deal's effective settings, which are the bot's settings object itself when the deal has no override.

## [1.7.1] - 2026-10-01

### Fixed

- **An ATR/ADR stop loss no longer stops a DCA backtest from opening deals.** When the bot did not start on indicators and its only indicator need was an ATR/ADR stop loss (`dealCloseConditionSL: 'dynamicAr'` with `useSl`), the engine decided whether to evaluate indicators by checking the take-profit condition instead of the stop-loss one. No indicator was evaluated, the ATR/ADR level the deal needs was never available, and every deal was refused, so the backtest reported 0 deals. The stop-loss condition is now checked, and the stop is placed from the ATR/ADR value. Bots that use ATR/ADR for take profit or for DCA orders were not affected.

## [1.7.0] - 2026-09-25

### Added

- **Stop the bot after X consecutive winning or losing deals.** Two new bot-controller settings, `useCloseAfterXconsecutiveWin` / `closeAfterXconsecutiveWin` and `useCloseAfterXconsecutiveLoss` / `closeAfterXconsecutiveLoss`, stop a DCA or combo bot from opening further deals once its closed deals end in a run of that many wins or losses. Unlike the existing `closeAfterXwin` / `closeAfterXloss` totals, the run resets on the first opposite outcome. Deals are read in `closedTime` order so a multi-pair bot's interleaved closes are counted in the order they actually finished, and a breakeven deal counts as a loss — the same split the cumulative counters use. Both settings are off by default and change nothing for existing backtests.

## [1.6.14] - 2026-09-24

### Fixed

- **Combo DCA-order prices no longer accumulate rounding error across levels.** The combo ladder measured each level from the previous level's rounded price, so on a coarse tick a 30 × 1% ladder ended 24–36% from the start instead of 30%. Each level is now computed from the unrounded distance to the start and rounded once, matching the live combo engine. Mini-grid widths are unchanged.

## [1.6.13] - 2026-09-24

### Fixed

- **DCA-order prices no longer accumulate rounding error across levels.** A percentage ladder rounded each level to the price tick and measured the next level from the rounded price, so on a coarse tick (0.001 at a price near 0.25) a 30 × 1% ladder ended 24–36% below the start instead of 30%. Each level is now computed from the unrounded distance to the start and rounded once, matching the live bot engine. Indicator, custom-step and ATR/ADR ladders are unchanged.

## [1.6.12] - 2026-09-22

### Changed

- tsconfig

## [1.6.11] - 2026-09-21

### Fixed

- Grid backtest: a futures bot that stops on a `stopAndSell` take-profit or
  stop-loss while its net position is flat no longer wipes the result. The
  force close computed its P&L from the position's entry price, and with no
  position that price is zero — the division gave `Infinity`, the profit came
  out `NaN`, and every figure derived from it afterwards was `NaN` rounded to
  `0` on the way out. A backtest with booked transactions and real profit
  reported `0` profit, `0` value change and a `0` balance, with no error to say
  so. A flat close now contributes nothing, which is what it is worth, and the
  run reports what it earned up to that point. A neutral grid reaches a flat
  position whenever its open legs are all matched, so any stop landing on one
  of those bars was affected.
- Grid backtest: a run whose take-profit or stop-loss triggers before a single
  grid order fills now reports the budget it never spent, instead of a zero
  balance against a full starting balance. This happens when a `priceReached`
  trigger is set on the wrong side of the start price — the bot correctly stops
  on the first candle, and the result now says so rather than looking like a
  backtest that produced nothing.

Runs whose force close had an open position are unchanged, as are the
transaction rows in every case — a flat close still books no row, because there
is no order to record.

## [1.6.10] - 2026-09-19

### Fixed

- DCA backtest: an indicator that carries no id is evaluated like any other.
  The engine keys each indicator as `<id>@<pair>` and, when it assembles the
  set of indicators to evaluate on a bar, dropped the helper legs of an MA or
  XO crossing by rebuilding what their key would be and comparing the strings.
  An indicator with no id of its own has exactly the key that comparison
  builds, so it matched its own exclusion rule, was never evaluated, and every
  condition group containing it stayed false — the backtest finished with no
  deals and no error, which reads as a strategy that simply never trades. The
  same collision hit any indicator whose own id happened to equal the id of its
  crossing leg. The set is now taken from the flag the engine already sets when
  it registers a helper leg, so the question is asked once instead of
  reconstructed. (The second half of the old comparison was a bare string and
  always true, so it tested nothing; it is gone with it.)
- DCA backtest: two indicators that both arrive without an id no longer share
  one key. Indicator data, statuses and next-bar times are written back by key,
  so the two overwrote each other and an AND of them did not behave as an AND.
  Every indicator is now given an id before the run if it has none, which also
  keeps dynamic average-range levels matching their indicator.

Indicators built in the dashboard always carry an id, so backtest results for
those bots are unchanged. The case that moves is a backtest run on settings
assembled outside the dashboard — it used to come back with zero deals and now
returns the same deals the identical rules give with ids.

## [1.6.9] - 2026-09-19

### Fixed

- Order sizing: an order quantity that is already a whole number of the
  symbol's lot steps is no longer rounded up by another whole lot. The order
  builders tested the quantity against the lot step with a floating-point
  remainder, which does not read an already-aligned quantity as zero
  (`0.145 % 0.001` is `0.000999…`), so the round-up fired on a quantity that
  needed no rounding and the ceil at the step's precision turned that
  fractional hair into a full extra lot — a 10 000 USDT order at 68 571.5 on a
  0.001 lot step was sized 0.146 instead of the 0.145 the budget allows. This
  covers the DCA base order and DCA orders, the combo base order and grid
  orders. The live bot engine has always rounded this correctly, so a backtest
  could show a larger position than the same bot would actually open. A
  genuinely off-grid quantity still rounds up to the next step as before.
- Grid order sizing no longer depends on which backtest mode is running. The
  trades-based and candle-based runs used two different remainders for the
  same check and misread different quantities, so the same grid could come out
  with different order quantities in each.

Backtest results move where the defect used to fire: those orders are now one
lot smaller, so the affected deals open slightly smaller positions and report
slightly different profit. Results that were already correct are unchanged.

## [1.6.8] - 2026-09-18

### Fixed

- Grid backtest: a stop-loss set as a reached price is now evaluated on every
  price point, even when a take-profit price is configured on the same bot.
  The two rules were chained, so the take-profit claimed the check and the
  stop-loss was never reached — a grid backtest with both prices set simply
  ran on through its stop-loss price and kept trading. Mixed setups (one rule
  by price, the other by value change) were unreachable the same way. The
  take-profit keeps priority when both apply.
- Grid backtest, short grids: the stop-loss now triggers when price rises
  through the stop price, matching the live bot engine. It was comparing in
  the wrong direction, which would stop a short grid in its profitable
  direction, typically on the first candle.

## [1.6.7] - 2026-09-16

### Fixed

- Grid backtest, futures: when a bot stops on a reached TP/SL price with the
  `stop and sell` action, the resulting position close is now recorded in the
  Transactions list. Its P&L was previously added to the totals without a
  matching transaction row, so the list ended on the last grid fill and did
  not add up to the reported total profit — the closing trade, usually a loss,
  was invisible. Total profit and value change are unchanged; the close now
  also counts toward the transaction counters, the average transaction profit
  and the Sharpe/Sortino ratios. Spot grids are
  unaffected: there the close converts the remaining inventory and was already
  reflected in the value change.

## [1.6.6] - 2026-09-03

### Added

- CI now runs a real `npm test` (mocha) on every PR. This repo had no
  test runner before; `test/placeholder.spec.ts` is a stand-in until
  real engine-math coverage lands.

## [1.6.5] - 2026-07-29

### Fixed
- DCA `periodicStats`: the monthly bucket loop stepped by a fixed 28 days instead of
  advancing to the start of the next calendar month, so the trailing month was dropped
  whenever the range's tail after the last 28-day sample point was shorter than 28 days.
  Affected any DCA/combo/hedge backtest, not only sub-28-day ranges — the deals still
  appeared in the yearly bucket, leaving a yearly total with no matching monthly row.

## [1.6.4] - 2026-06-11

### Fixed
- DIV indicator logic

## [1.6.3] - 2026-06-10

### Changed
- DCA/combo per-bar deal processing performance.

## [1.6.2] - 2026-06-06

### Changed
- Expose order origin. 

## [1.6.1] - 2026-04-06

### Changed
- Long Wick logic

## [1.6.0] - 2026-04-03

### Added
- Long Wick
- Session

## [1.5.2] - 2026-03-02

### Changed 
- Kraken support

## [1.5.1] - 2026-02-09

### Fixed 
- Short required change calculation

## [1.5.0] - 2026-01-15

### Added 
- Separate max deal limits when using dynamic price filter over and under

## [1.4.6] - 2026-01-12

### Fixed 
- Wrong combined profit hedge bot.
- Wrong close time by combined settings. 

## [1.4.5] - 2026-01-06

### Fixed 
- Wrong candle combinations when have multiple exchanges. 

## [1.4.4] - 2025-12-23

### Fixed 
- AVP issue with group and section indicator logic

## [1.4.3] - 2025-12-17

### Fixed 
- AVP ignored when have another SL indicator

## [1.4.2] - 2025-11-12

### Fixed 
- Wrong order of DCA by indicators

## [1.4.1] - 2025-11-06

### Fixed 
- Stop loss with AVP

## [1.4.0] - 2025-11-05

### Added 
- Fixed Stop Loss in Risk Reward

## [1.3.3] - 2025-10-27

### Fixed 
- Trailing TP

## [1.3.2] - 2025-10-20

### Fixed 
- Hyperliquid USD rates

## [1.3.1] - 2025-10-16

### Fixed 
- Multi TP/ Multi SL processing

## [1.3.0] - 2025-10-09

### Added 
- Order Blocks & Fair Value Gaps (FVG only)

## [1.2.2] - 2025-09-30

### Changed 
- DCA settings update

## [1.2.1] - 2025-09-30

### Fixed 
- Find USD rate for USDC pairs

## [1.2.0] - 2025-09-24

### Added
- Hyperliquid integration

## [1.1.3] - 2025-09-23

### Changed
- Indicators update (QFL fix)

## [1.1.2] - 2025-09-22

### Fixed
- Hedge backtest with different symbols
- Load many candles

## [1.1.1] - 2025-09-05

### Changed
- Indicators update (QFL fix)

## [1.1.0] - 2025-09-04

### Changed
- Hedge backtest

## [1.0.10] - 2025-08-19

### Fixed
- Indicators (Donchian Channels offset)

## [1.0.9] - 2025-07-18

### Fixed
- Set maximum size exceeded

## [1.0.8] - 2025-07-02

### Changed
- Updated all dependencies to their latest versions
- Updated package-lock.json with latest dependency versions

### Fixed
- Fixed Prettier configuration and formatting issues

## [1.0.7] - 2025-06-30

### Changed
- Migrated package manager from Yarn to npm
- Removed yarn.lock in favor of package-lock.json
- Updated npm scripts to use npm instead of yarn commands
- Updated dependency management scripts for npm compatibility

## [1.0.6] - 2025-06-30

### Added
- Initial release of Gainium Backtester
- Professional backtesting engine for trading strategies
- Support for DCA (Dollar Cost Averaging) strategies
- Support for Grid trading strategies
- TypeScript support with comprehensive type definitions
- High-performance backtesting capabilities
- Integration with @gainium/indicators library
