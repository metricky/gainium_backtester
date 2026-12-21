import Backtesting from '..'
import DCABacktesting from '../dca'
import { v4 } from 'uuid'

import {
  ExchangeIntervals,
  FullBar,
  HedgeBotSettings,
  HedgeBacktestingInput,
  HedgeBacktestingResult,
  HedgeClose,
  DCABacktestingResult,
  DCABacktestingInput,
  timeIntervalMap,
  StrategyEnum,
} from '../types'
import { StrategyContextManager } from '../dca/strategy/context'
import type { IndicatorSourceBars } from '../helper/indicatorSource'

type UniqueIntervalResponse = {
  interval: ExchangeIntervals
  symbol: string
  exchange: string
  from: number
  to: number
}

/**
 * 1.12.0 — single position per pair is not offered on hedge bots (main-app
 * spec 139 §2.4); a leg runs as if it were off, as in the bot engine.
 */
const withoutSinglePosition = (
  input: DCABacktestingInput,
): DCABacktestingInput =>
  input.settings?.singlePosition
    ? { ...input, settings: { ...input.settings, singlePosition: false } }
    : input

/**
 * Spec 408 §11 — trailing base / DCA orders are not offered on hedge bots; a
 * leg runs with them off, as in the bot engine.
 */
const withoutTrailing = (input: DCABacktestingInput): DCABacktestingInput =>
  input.settings?.entryExecution?.trail || input.settings?.dcaExecution?.trail
    ? {
        ...input,
        settings: {
          ...input.settings,
          entryExecution: input.settings.entryExecution
            ? { ...input.settings.entryExecution, trail: false }
            : input.settings.entryExecution,
          dcaExecution: input.settings.dcaExecution
            ? { ...input.settings.dcaExecution, trail: false }
            : input.settings.dcaExecution,
        },
      }
    : input

class HedgeBacktesting extends Backtesting {
  private longBacktester: DCABacktesting
  private shortBacktester: DCABacktesting
  private sharedSettings?: HedgeBotSettings
  private hedgeCloses: HedgeClose[] = []
  /**
   * spec 020 — each leg's bar-close equity at every open time it valued
   * (filled by the leg's equity sink; a repeat of the previous value is
   * dropped, which the carry-forward merge reads back unchanged).
   */
  private equitySeries?: Record<'long' | 'short', { x: number[]; y: number[] }>

  constructor({
    longSettings,
    shortSettings,
    sharedSettings,
  }: HedgeBacktestingInput) {
    const candleInterval = longSettings.interval ?? ExchangeIntervals.fiveM
    super(
      {
        ...longSettings,
        interval: candleInterval,
        settings: longSettings,
      },
      v4(),
    )

    this.sharedSettings = sharedSettings
    this.setLongContext()
    this.longBacktester = new DCABacktesting(
      withoutTrailing(withoutSinglePosition(longSettings)),
    )

    // Create short strategy backtest instance
    this.setShortContext()
    this.shortBacktester = new DCABacktesting(
      withoutTrailing(withoutSinglePosition(shortSettings)),
    )
  }

  override set stop(value: boolean) {
    this._stop = value
    this.longBacktester.stop = value
    this.shortBacktester.stop = value
  }

  public getOtherIntervals() {
    // Get intervals from both strategies
    this.setLongContext()
    const longIntervals = this.longBacktester.getOtherIntervals() || []
    this.setShortContext()
    const shortIntervals = this.shortBacktester.getOtherIntervals() || []

    // Get symbols and exchanges from both strategies
    this.setLongContext()
    const longSymbols = this.longBacktester.getSymbols() || []
    this.setShortContext()
    const shortSymbols = this.shortBacktester.getSymbols() || []
    this.setLongContext()
    const longExchange = this.longBacktester.getExchange()
    this.setShortContext()
    const shortExchange = this.shortBacktester.getExchange()

    this.setLongContext()
    if (
      !longIntervals.find((li) => li.interval === this.longBacktester.interval)
    ) {
      longIntervals.push({
        interval: this.longBacktester.interval,
        countBack: 0,
      })
    }

    this.setShortContext()
    if (
      !shortIntervals.find(
        (si) => si.interval === this.shortBacktester.interval,
      )
    ) {
      shortIntervals.push({
        interval: this.shortBacktester.interval,
        countBack: 0,
      })
    }

    return {
      long: {
        intervals: longIntervals,
        symbols: longSymbols,
        exchange: longExchange,
      },
      short: {
        intervals: shortIntervals,
        symbols: shortSymbols,
        exchange: shortExchange,
      },
    }
  }

  private getIntervalConfig() {
    const strategiesInfo = this.getOtherIntervals()

    // Get periods for calculating data requirements
    const longPeriod = this.longBacktester.getTestingPeriod()
    const shortPeriod = this.shortBacktester.getTestingPeriod()
    if (!longPeriod || !shortPeriod) {
      throw new Error('Cannot determine testing periods for strategies')
    }
    return {
      strategiesInfo,
      longPeriod,
      shortPeriod,
    }
  }

  // Method to get unique interval@symbol@exchange combinations
  private getUniqueIntervalSymbolExchange(
    config: ReturnType<typeof this.getIntervalConfig>,
  ): UniqueIntervalResponse[] {
    const combinations = new Map<string, UniqueIntervalResponse>()

    const { strategiesInfo, longPeriod, shortPeriod } = config

    // Process long strategy combinations
    for (const intervalInfo of strategiesInfo.long.intervals) {
      const interval = intervalInfo.interval
      const countBack = Math.max(1000, intervalInfo.countBack)

      for (const symbol of strategiesInfo.long.symbols.keys()) {
        const key = `${interval}@${symbol}@${strategiesInfo.long.exchange}`
        const existing = combinations.get(key)

        const periodStart = longPeriod.from
        const periodEnd = longPeriod.to

        combinations.set(key, {
          interval,
          symbol,
          exchange: strategiesInfo.long.exchange,
          from: Math.min(
            existing?.from || Infinity,
            periodStart - (countBack * (timeIntervalMap[interval] / 1000) || 0),
          ),
          to: Math.max(existing?.to || 0, periodEnd),
        })
      }
    }

    // Process short strategy combinations
    for (const intervalInfo of strategiesInfo.short.intervals) {
      const interval = intervalInfo.interval
      const countBack = intervalInfo.countBack

      for (const symbol of strategiesInfo.short.symbols.keys()) {
        const key = `${interval}@${symbol}@${strategiesInfo.short.exchange}`
        const existing = combinations.get(key)

        const periodStart = shortPeriod.from
        const periodEnd = longPeriod.to

        combinations.set(key, {
          interval,
          symbol,
          exchange: strategiesInfo.short.exchange,
          from: Math.min(
            existing?.from || Infinity,
            periodStart - (countBack * (timeIntervalMap[interval] / 1000) || 0),
          ),
          to: Math.max(existing?.to || 0, periodEnd),
        })
      }
    }

    return Array.from(combinations.values())
  }

  /**
   * One leg's bars per interval, in the window a standalone DCA backtest of
   * that leg loads: its indicator warm-up (`countBack` bars before the
   * period start) through the period end, in time order across pairs.
   * Trading still starts at the period start: `loadData(bars, startTime)`
   * gates it, as in the DCA engine.
   */
  private legBars(
    leg: ReturnType<typeof this.getOtherIntervals>['long'],
    period: { from: number; to: number },
    allDataMap: Map<string, { bar: FullBar[] }>,
  ): { bar: FullBar[]; interval: ExchangeIntervals }[] {
    const result: { bar: FullBar[]; interval: ExchangeIntervals }[] = []
    for (const { interval, countBack } of leg.intervals) {
      const from = period.from * 1000 - countBack * timeIntervalMap[interval]
      const to = period.to * 1000
      const intervalBars: FullBar[] = []
      for (const symbol of leg.symbols.keys()) {
        const data = allDataMap.get(`${interval}@${symbol}@${leg.exchange}`)
        for (const bar of data?.bar ?? []) {
          if (bar.time >= from && bar.time <= to) {
            intervalBars.push(bar)
          }
        }
      }
      if (intervalBars.length > 0) {
        intervalBars.sort((a, b) =>
          a.time === b.time
            ? `${a.symbol}`.localeCompare(`${b.symbol}`)
            : a.time - b.time,
        )
        result.push({ bar: intervalBars, interval })
      }
    }
    return result
  }

  private setContext(id: string) {
    StrategyContextManager.setActiveContext(id)
  }

  private setLongContext() {
    this.setContext('long')
  }

  private setShortContext() {
    this.setContext('short')
  }

  public async test(
    bars?: {
      long: { bar: FullBar[]; interval: ExchangeIntervals }[]
      short: { bar: FullBar[]; interval: ExchangeIntervals }[]
      /** spec 419 — each leg's indicator data-source candles */
      longSource?: IndicatorSourceBars[]
      shortSource?: IndicatorSourceBars[]
    },
    updateProgress?: (value: number, text: string) => void,
    loadDataCallBack?: () => void,
  ): Promise<HedgeBacktestingResult | undefined> {
    if (this._stop) {
      return
    }
    this.hedgeCloses = []
    //const startLoading = new Date().getTime()
    const config = this.getIntervalConfig()

    const { strategiesInfo, longPeriod, shortPeriod } = config
    let longBars: { bar: FullBar[]; interval: ExchangeIntervals }[] = []
    let shortBars: { bar: FullBar[]; interval: ExchangeIntervals }[] = []
    let longSource: IndicatorSourceBars[] | undefined
    let shortSource: IndicatorSourceBars[] | undefined

    if (!bars) {
      const uniqueCombinations = this.getUniqueIntervalSymbolExchange(config)

      const allDataMap = new Map<
        string,
        {
          bar: FullBar[]
          interval: ExchangeIntervals
          from: number
          to: number
        }
      >()
      let i = 0
      for (const combination of uniqueCombinations) {
        const key = `${combination.interval}@${combination.symbol}@${combination.exchange}`

        // Skip if already loaded this combination
        if (!allDataMap.has(key)) {
          const symbol =
            config.strategiesInfo.long.symbols.get(combination.symbol) ||
            config.strategiesInfo.short.symbols.get(combination.symbol)
          if (!symbol) {
            continue
          }
          // Load data from the earliest required time to latest
          const data = await this._loadData(
            combination.interval,
            undefined,
            {
              from: combination.from,
              to: combination.to,
              firstDataRequest: true,
              countBack: 0,
            },
            i,
            uniqueCombinations.length,
            undefined,
            new Map([[combination.symbol, symbol]]),
            i,
            uniqueCombinations.length,
          )

          allDataMap.set(key, {
            bar: data,
            interval: combination.interval,
            from: combination.from,
            to: combination.to,
          })
          i++
        }
      }

      // Step 4: Split bars into long and short arrays based on strategies
      longBars = this.legBars(strategiesInfo.long, longPeriod, allDataMap)
      shortBars = this.legBars(strategiesInfo.short, shortPeriod, allDataMap)

      // spec 419: each leg's indicator data sources, loaded apart from the
      // traded candles
      this.setLongContext()
      const longSeries = this.longBacktester.getSourceSeries()
      this.setShortContext()
      const shortSeries = this.shortBacktester.getSourceSeries()
      const sourceTotal =
        uniqueCombinations.length + longSeries.length + shortSeries.length
      if (longSeries.length) {
        longSource = await this._loadSourceData(
          longSeries,
          longPeriod,
          uniqueCombinations.length,
          sourceTotal,
        )
      }
      if (shortSeries.length) {
        shortSource = await this._loadSourceData(
          shortSeries,
          shortPeriod,
          uniqueCombinations.length + longSeries.length,
          sourceTotal,
        )
      }
    } else {
      longBars = bars.long
      shortBars = bars.short
      longSource = bars.longSource
      shortSource = bars.shortSource
    }
    //const start = new Date().getTime()

    loadDataCallBack?.()

    //const loadingTime = (new Date().getTime() - startLoading) / 1000
    if (!this.longBacktester.strategy || !this.shortBacktester.strategy) {
      throw new Error(
        'Both long and short strategies must be initialized before testing',
      )
    }
    const longStartTime = Math.max(
      longBars[0]?.bar?.[0]?.time ?? longPeriod.from * 1000,
      longPeriod.from * 1000,
    )
    const shortStartTime = Math.max(
      shortBars[0]?.bar?.[0]?.time ?? shortPeriod.from * 1000,
      shortPeriod.from * 1000,
    )
    this.setLongContext()
    this.longBacktester.strategy.loadData(longBars, longStartTime)
    this.setShortContext()
    this.shortBacktester.strategy.loadData(shortBars, shortStartTime)
    // spec 020: collect each leg's per-bar equity for the Combined drawdown
    const series = {
      long: { x: [] as number[], y: [] as number[] },
      short: { x: [] as number[], y: [] as number[] },
    }
    this.equitySeries = series
    for (const leg of ['long', 'short'] as const) {
      const out = series[leg]
      StrategyContextManager.getContext(leg).equitySink = (time, equity) => {
        if (out.y.length && out.y[out.y.length - 1] === equity) {
          return
        }
        out.x.push(time)
        out.y.push(equity)
      }
    }
    if (
      this.sharedSettings &&
      (this.sharedSettings.useSl || this.sharedSettings.useTp)
    ) {
      //create long/short lowest interval bars array
      const combinedMap: Map<number, (FullBar & { strategy: StrategyEnum })[]> =
        new Map()

      const longLowest = longBars.sort(
        (a, b) => timeIntervalMap[a.interval] - timeIntervalMap[b.interval],
      )[0].bar
      const shortLowest = shortBars.sort(
        (a, b) => timeIntervalMap[a.interval] - timeIntervalMap[b.interval],
      )[0].bar

      // Merge the two legs by bar time, not by array index: the legs can
      // walk different timeframes (1h vs 15m) and start at different
      // warm-up depths, so their i-th bars are not the same moment.
      const longTimeSet = new Set<number>()
      const shortTimeSet = new Set<number>()
      for (const bar of longLowest) {
        longTimeSet.add(bar.time)
        const get = combinedMap.get(bar.time) || []
        get.push({ ...bar, strategy: StrategyEnum.long })
        combinedMap.set(bar.time, get)
      }
      for (const bar of shortLowest) {
        shortTimeSet.add(bar.time)
        const get = combinedMap.get(bar.time) || []
        get.push({ ...bar, strategy: StrategyEnum.short })
        combinedMap.set(bar.time, get)
      }

      const combinedArray: (FullBar & { strategy: StrategyEnum })[][] =
        Array.from(combinedMap.entries())
          .sort(([a], [b]) => a - b)
          .map(([, timeBars]) => timeBars)

      // Initialize both strategies for controlled processing with their respective data
      this.setLongContext()
      await this.longBacktester.initializeForControlledProcessing(
        longBars,
        longSource,
      )
      this.setShortContext()
      await this.shortBacktester.initializeForControlledProcessing(
        shortBars,
        shortSource,
      )
      const longEveryHundredBar = new Set(
        [...longTimeSet.values()].reduce((acc, time, index) => {
          if (index % 100 === 0 || acc.length === 0) {
            acc.push(time)
          }
          return acc
        }, [] as number[]),
      )
      const shortEveryHundredBar = new Set(
        [...shortTimeSet.values()].reduce((acc, time, index) => {
          if (index % 100 === 0 || acc.length === 0) {
            acc.push(time)
          }
          return acc
        }, [] as number[]),
      )
      // Process each bar sequentially and monitor unrealized P&L
      let b = 0
      const size = combinedArray.length
      const step = Math.floor(size * 0.03)
      for (const _bars of combinedArray) {
        if (this._stop) {
          return
        }
        if (b === 0 && updateProgress) {
          updateProgress(
            0,
            `Processing candle on ${new Date(_bars[0].time).toUTCString()}`,
          )
        }
        if (step !== 0 && updateProgress) {
          if (this.math.remainder(b, step) === 0) {
            await new Promise((resolve) => setTimeout(resolve, 15))
            updateProgress(
              b / size,
              `Processing ${_bars[0].symbol} candle on ${new Date(
                _bars[0].time,
              ).toUTCString()}`,
            )
          }
        }
        let lastTime = 0
        for (const bar of _bars) {
          if (bar.strategy === StrategyEnum.long) {
            this.setLongContext()
            await this.longBacktester.processBar(
              bar,
              longEveryHundredBar.has(bar.time),
            )
          } else {
            this.setShortContext()
            await this.shortBacktester.processBar(
              bar,
              shortEveryHundredBar.has(bar.time),
            )
          }
          lastTime = bar.time
        }
        // The hedge TP/SL is judged per pair: a pair's long and short deals
        // are one hedge, and only that pair's deals close when it triggers
        // (a pair with one leg open is judged on that leg alone).
        this.setLongContext()
        const longByPair = this.longBacktester.getCurrentUnrealizedPnLByPair()
        this.setShortContext()
        const shortByPair = this.shortBacktester.getCurrentUnrealizedPnLByPair()
        const pairs = new Set([...longByPair.keys(), ...shortByPair.keys()])
        for (const pair of pairs) {
          const longProfit = longByPair.get(pair)
          const shortProfit = shortByPair.get(pair)
          const usage = (longProfit?.usage ?? 0) + (shortProfit?.usage ?? 0)
          if (usage <= 0) {
            continue
          }
          const profit =
            (longProfit?.unrealizedProfit ?? 0) +
            (shortProfit?.unrealizedProfit ?? 0)
          const relativeUnPnl = (profit / usage) * 100
          const hitSl = !!(
            this.sharedSettings.useSl &&
            this.sharedSettings.slPerc &&
            relativeUnPnl <= +this.sharedSettings.slPerc
          )
          const hitTp = !!(
            this.sharedSettings.useTp &&
            this.sharedSettings.tpPerc &&
            relativeUnPnl >= +this.sharedSettings.tpPerc
          )
          if (hitSl || hitTp) {
            const longDealIds = longProfit
              ? this.closePairOn('long', pair, lastTime)
              : []
            const shortDealIds = shortProfit
              ? this.closePairOn('short', pair, lastTime)
              : []
            if (longDealIds.length || shortDealIds.length) {
              this.hedgeCloses.push({
                pair,
                time: lastTime,
                reason: hitSl ? 'sl' : 'tp',
                perc: this.math.round(relativeUnPnl),
                longDealIds,
                shortDealIds,
              })
            }
          }
        }
        b++
      }

      // Get the final results from both strategies
      this.setLongContext()
      const longResult = this.longBacktester.returnResult(new Map(), new Map())
      this.setShortContext()
      const shortResult = this.shortBacktester.returnResult(
        new Map(),
        new Map(),
      )

      if (!longResult || !shortResult) {
        return
      }

      return this.createHedgeResult(longResult, shortResult)
    } else {
      this.setLongContext()
      let p = 0
      const longResult = await this.longBacktester.test(
        longBars,
        (v, t) => {
          if (p % 2 === 0 && updateProgress) {
            updateProgress(v * 0.5, t)
          }
          p++
        },
        undefined,
        longSource,
      )

      if (!longResult) {
        return
      }
      this.setShortContext()
      const shortResult = await this.shortBacktester.test(
        shortBars,
        (v, t) => {
          if (p % 2 === 0 && updateProgress) {
            updateProgress(v * 0.5 + 0.5, t)
          }
          p++
        },
        undefined,
        shortSource,
      )

      if (!shortResult) {
        return
      }

      return this.createHedgeResult(longResult, shortResult)
    }
  }

  /** Closes a pair's open deals on one leg; returns the ids that closed. */
  private closePairOn(
    leg: 'long' | 'short',
    pair: string,
    lastTime: number,
  ): string[] {
    const backtester =
      leg === 'long' ? this.longBacktester : this.shortBacktester
    if (leg === 'long') {
      this.setLongContext()
    } else {
      this.setShortContext()
    }
    const before = backtester.getOpenDealIdsForPair(pair)
    backtester.closeAllDealsForPair(pair, lastTime)
    const after = new Set(backtester.getOpenDealIdsForPair(pair))
    return before.filter((id) => !after.has(id))
  }

  private createHedgeResult(
    longResult: DCABacktestingResult,
    shortResult: DCABacktestingResult,
  ): HedgeBacktestingResult {
    const maxTheoreticalUsageWithRate =
      longResult.usage.maxTheoreticalUsageWithRate +
      shortResult.usage.maxTheoreticalUsageWithRate

    const unrealizedUsage =
      longResult.financial.unrealizedUsage +
      shortResult.financial.unrealizedUsage

    const closedDeals =
      longResult.numerical.closed + shortResult.numerical.closed
    const profitDeals =
      longResult.numerical.profit + shortResult.numerical.profit
    const lossDeals = longResult.numerical.loss + shortResult.numerical.loss
    const lf = longResult.financial
    const sf = shortResult.financial
    const netTotal = lf.netProfitTotal + sf.netProfitTotal
    const netTotalUsd = lf.netProfitTotalUsd + sf.netProfitTotalUsd
    const grossProfit = lf.grossProfit + sf.grossProfit
    const grossProfitUsd = lf.grossProfitUsd + sf.grossProfitUsd
    const grossLoss = lf.grossLoss + sf.grossLoss
    const grossLossUsd = lf.grossLossUsd + sf.grossLossUsd
    // Per-deal averages over the combined deal count, on the same bases a
    // single leg uses (count; USD ÷ count ÷ usage for the %).
    const avg = (total: number, count: number) =>
      count > 0 ? total / count : 0
    const avgPerc = (totalUsd: number, count: number) =>
      count > 0 && maxTheoreticalUsageWithRate > 0
        ? this.math.round(
            (totalUsd / count / maxTheoreticalUsageWithRate) * 100,
            2,
          )
        : 0
    const ld = longResult.duration
    const sd = shortResult.duration
    // Count-weighted mean of the legs' average durations.
    const weighted = (
      a: number | undefined,
      wa: number,
      b: number | undefined,
      wb: number,
    ) =>
      wa + wb > 0 ? Math.round(((a ?? 0) * wa + (b ?? 0) * wb) / (wa + wb)) : 0
    // spec 020: the legs' per-bar equity when the run collected it, else
    // (results combined without a run) the legs' chart curves
    const perBar = this.equitySeries
    const equityDrawdownUsd =
      perBar && (perBar.long.x.length || perBar.short.x.length)
        ? this.combinedEquityDrawdown(perBar.long, perBar.short)
        : this.combinedEquityDrawdown(
            this.toSeries(longResult.portfolio),
            this.toSeries(shortResult.portfolio),
          )

    const confidenceGrade: {
      level: string
      number: number
    } = {
      level:
        closedDeals < 107
          ? 'F'
          : closedDeals >= 107 && closedDeals < 133
            ? 'E'
            : closedDeals >= 133 && closedDeals < 164
              ? 'D'
              : closedDeals >= 164 && closedDeals < 208
                ? 'C'
                : closedDeals >= 208 && closedDeals < 273
                  ? 'B'
                  : closedDeals >= 273 && closedDeals < 385
                    ? 'A'
                    : 'A+',
      number: closedDeals,
    }

    // Return simplified result structure
    const result: HedgeBacktestingResult = {
      longResult,
      shortResult,
      hedgeCloses: this.hedgeCloses,
      hedgeResult: {
        financial: {
          netProfitTotal:
            longResult.financial.netProfitTotal +
            shortResult.financial.netProfitTotal,
          netProfitTotalUsd: this.math.round(
            longResult.financial.netProfitTotalUsd +
              shortResult.financial.netProfitTotalUsd,
          ),
          netProfitTotalPerc: this.math.round(
            ((longResult.financial.netProfitTotalUsd +
              shortResult.financial.netProfitTotalUsd) /
              maxTheoreticalUsageWithRate) *
              100,
          ),
          grossProfit:
            longResult.financial.grossProfit +
            shortResult.financial.grossProfit,
          grossProfitUsd: this.math.round(
            longResult.financial.grossProfitUsd +
              shortResult.financial.grossProfitUsd,
          ),
          grossProfitPerc: this.math.round(
            ((longResult.financial.grossProfitUsd +
              shortResult.financial.grossProfitUsd) /
              maxTheoreticalUsageWithRate) *
              100,
          ),
          grossLoss:
            longResult.financial.grossLoss + shortResult.financial.grossLoss,
          grossLossUsd: this.math.round(
            longResult.financial.grossLossUsd +
              shortResult.financial.grossLossUsd,
          ),
          grossLossPerc: this.math.round(
            ((longResult.financial.grossLossUsd +
              shortResult.financial.grossLossUsd) /
              maxTheoreticalUsageWithRate) *
              100,
          ),
          avgGrossProfit: avg(grossProfit, profitDeals),
          avgGrossProfitUsd: this.math.round(avg(grossProfitUsd, profitDeals)),
          avgGrossProfitPerc: avgPerc(grossProfitUsd, profitDeals),
          avgGrossLoss: avg(grossLoss, lossDeals),
          avgGrossLossUsd: this.math.round(avg(grossLossUsd, lossDeals)),
          avgGrossLossPerc: avgPerc(grossLossUsd, lossDeals),
          avgNetProfit: avg(netTotal, closedDeals),
          avgNetProfitUsd: this.math.round(avg(netTotalUsd, closedDeals)),
          avgNetProfitPerc: avgPerc(netTotalUsd, closedDeals),
          // Both legs trade at once: the bot's daily result is their sum,
          // like netProfitTotal and avgNetDailyPerc below.
          avgNetDaily:
            longResult.financial.avgNetDaily +
            shortResult.financial.avgNetDaily,
          avgNetDailyUsd: this.math.round(
            longResult.financial.avgNetDailyUsd +
              shortResult.financial.avgNetDailyUsd,
          ),
          avgNetDailyPerc: this.math.round(
            ((longResult.financial.avgNetDailyUsd +
              shortResult.financial.avgNetDailyUsd) /
              maxTheoreticalUsageWithRate) *
              100,
          ),
          unrealizedUsage,
          unrealizedPnL:
            longResult.financial.unrealizedPnL +
            shortResult.financial.unrealizedPnL,
          unrealizedPnLUsd: this.math.round(
            longResult.financial.unrealizedPnLUsd +
              shortResult.financial.unrealizedPnLUsd,
          ),
          unrealizedPnLPerc: this.math.round(
            ((longResult.financial.unrealizedPnLUsd +
              shortResult.financial.unrealizedPnLUsd) /
              unrealizedUsage) *
              100,
          ),
          maxDealProfit: Math.max(
            longResult.financial.maxDealProfit,
            shortResult.financial.maxDealProfit,
          ),
          maxDealLoss: Math.min(
            longResult.financial.maxDealLoss,
            shortResult.financial.maxDealLoss,
          ),
          maxDealProfitUsd: Math.max(
            longResult.financial.maxDealProfitUsd,
            shortResult.financial.maxDealProfitUsd,
          ),
          maxDealProfitPerc: Math.max(
            longResult.financial.maxDealProfitPerc,
            shortResult.financial.maxDealProfitPerc,
          ),
          maxDealLossUsd: Math.min(
            longResult.financial.maxDealLossUsd,
            shortResult.financial.maxDealLossUsd,
          ),
          maxDealLossPerc: Math.min(
            longResult.financial.maxDealLossPerc,
            shortResult.financial.maxDealLossPerc,
          ),
          maxRunUp: Math.max(
            longResult.financial.maxRunUp,
            shortResult.financial.maxRunUp,
          ),
          maxRunUpUsd: Math.max(
            longResult.financial.maxRunUpUsd,
            shortResult.financial.maxRunUpUsd,
          ),
          maxRunUpPerc: Math.max(
            longResult.financial.maxRunUpPerc,
            shortResult.financial.maxRunUpPerc,
          ),
          maxDrawDown: Math.min(
            longResult.financial.maxDrawDown,
            shortResult.financial.maxDrawDown,
          ),
          maxDrawDownUsd: Math.min(
            longResult.financial.maxDrawDownUsd,
            shortResult.financial.maxDrawDownUsd,
          ),
          // A leg's drawdown % is >= 0 while its USD is <= 0: take the % of
          // the leg whose (worse) USD is reported above, larger % on a tie.
          maxDrawDownPerc:
            longResult.financial.maxDrawDownUsd <
            shortResult.financial.maxDrawDownUsd
              ? longResult.financial.maxDrawDownPerc
              : longResult.financial.maxDrawDownUsd >
                  shortResult.financial.maxDrawDownUsd
                ? shortResult.financial.maxDrawDownPerc
                : Math.max(
                    longResult.financial.maxDrawDownPerc,
                    shortResult.financial.maxDrawDownPerc,
                  ),
          initialBalanceUsd:
            longResult.financial.initialBalanceUsd +
            shortResult.financial.initialBalanceUsd,
          ...(equityDrawdownUsd !== undefined
            ? {
                maxDrawDownEquityUsd: -this.math.round(equityDrawdownUsd, 2),
                maxDrawDownEquityPerc: this.math.round(
                  maxTheoreticalUsageWithRate > 0
                    ? (equityDrawdownUsd / maxTheoreticalUsageWithRate) * 100
                    : 0,
                  2,
                  false,
                  true,
                ),
              }
            : {}),
        },
        duration: {
          avgWinningTrade: weighted(
            ld.avgWinningTrade,
            longResult.numerical.profit,
            sd.avgWinningTrade,
            shortResult.numerical.profit,
          ),
          maxWinningTrade: Math.max(
            ld.maxWinningTrade ?? 0,
            sd.maxWinningTrade ?? 0,
          ),
          avgLosingTrade: weighted(
            ld.avgLosingTrade,
            longResult.numerical.loss,
            sd.avgLosingTrade,
            shortResult.numerical.loss,
          ),
          maxLosingTrade: Math.max(
            ld.maxLosingTrade ?? 0,
            sd.maxLosingTrade ?? 0,
          ),
          avgDealDuration:
            (longResult.duration.avgDealDuration +
              shortResult.duration.avgDealDuration) /
            2,
          avgSplitDealDuration: longResult.duration.avgSplitDealDuration,
          firstDataTime: Math.min(
            longResult.duration.firstDataTime,
            shortResult.duration.firstDataTime,
          ),
          lastDataTime: Math.max(
            longResult.duration.lastDataTime,
            shortResult.duration.lastDataTime,
          ),
          loadingDataTime: Math.max(
            longResult.duration.loadingDataTime,
            shortResult.duration.loadingDataTime,
          ),
          processingDataTime:
            longResult.duration.processingDataTime +
            shortResult.duration.processingDataTime,
          botWorkingTime: longResult.duration.botWorkingTime,
          maxDealDuration: longResult.duration.maxDealDuration,
          maxDealDurationTime: Math.max(
            longResult.duration.maxDealDurationTime,
            shortResult.duration.maxDealDurationTime,
          ),
          botWorkingTimeNumber: Math.max(
            longResult.duration.botWorkingTimeNumber,
            shortResult.duration.botWorkingTimeNumber,
          ),
        },
        usage: {
          maxTheoreticalUsageWithRate,
          maxTheoreticalUsage:
            longResult.usage.maxTheoreticalUsage +
            shortResult.usage.maxTheoreticalUsage,
          maxRealUsage:
            longResult.usage.maxRealUsage + shortResult.usage.maxRealUsage,
          avgRealUsage:
            (longResult.usage.avgRealUsage + shortResult.usage.avgRealUsage) /
            2,
        },
        numerical: {
          confidenceGrade: confidenceGrade.level,
          dealsForConfidenceGrade: confidenceGrade.number,
          all: longResult.numerical.all + shortResult.numerical.all,
          profit: longResult.numerical.profit + shortResult.numerical.profit,
          loss: longResult.numerical.loss + shortResult.numerical.loss,
          open: longResult.numerical.open + shortResult.numerical.open,
          closed: longResult.numerical.closed + shortResult.numerical.closed,
          maxConsecutiveWins: Math.max(
            longResult.numerical.maxConsecutiveWins,
            shortResult.numerical.maxConsecutiveWins,
          ),
          maxConsecutiveLosses: Math.max(
            longResult.numerical.maxConsecutiveLosses,
            shortResult.numerical.maxConsecutiveLosses,
          ),
          maxDCATriggered: Math.max(
            longResult.numerical.maxDCATriggered,
            shortResult.numerical.maxDCATriggered,
          ),
          avgDCATriggered:
            (longResult.numerical.avgDCATriggered +
              shortResult.numerical.avgDCATriggered) /
            2,
          dealsPerDay:
            longResult.numerical.dealsPerDay +
            shortResult.numerical.dealsPerDay,
          coveredPriceDeviation: Math.max(
            longResult.numerical.coveredPriceDeviation,
            shortResult.numerical.coveredPriceDeviation,
          ),
          actualPriceDeviation: Math.max(
            longResult.numerical.actualPriceDeviation,
            shortResult.numerical.actualPriceDeviation,
          ),
        },
        ratios: {
          profitFactor: this.calculateCombinedProfitFactor(
            longResult.financial.grossProfit,
            longResult.financial.grossLoss,
            shortResult.financial.grossProfit,
            shortResult.financial.grossLoss,
          ),
          profitByPeriod: this.combineProfitByPeriod(
            longResult.ratios.profitByPeriod,
            shortResult.ratios.profitByPeriod,
          ),
          buyAndHold: {
            value:
              longResult.ratios.buyAndHold.value +
              shortResult.ratios.buyAndHold.value,
            valueUsd: this.math.round(
              longResult.ratios.buyAndHold.valueUsd +
                shortResult.ratios.buyAndHold.valueUsd,
            ),
            perc: this.calculateCombinedPercentage(
              longResult.ratios.buyAndHold.value,
              longResult.financial.initialBalanceUsd,
              shortResult.ratios.buyAndHold.value,
              shortResult.financial.initialBalanceUsd,
            ),
          },
          periodRatio:
            (longResult.ratios.periodRatio + shortResult.ratios.periodRatio) /
            2,
          sharpe: (longResult.ratios.sharpe + shortResult.ratios.sharpe) / 2,
          sortino: (longResult.ratios.sortino + shortResult.ratios.sortino) / 2,
          cwr: (longResult.ratios.cwr + shortResult.ratios.cwr) / 2,
        },
      },
    }

    return result
  }

  /** Largest peak-to-trough drop (USD, ≥ 0) of an equity curve. */
  private curveDrawdown(curve: Iterable<{ y: number }>) {
    let peak = -Infinity
    let dd = 0
    for (const { y } of curve) {
      if (y > peak) {
        peak = y
      } else if (peak - y > dd) {
        dd = peak - y
      }
    }
    return dd
  }

  /**
   * Drawdown of the combined equity: both legs' series summed at every time
   * either leg has a point, a leg without one carrying its last value
   * (its first value before it has any). Undefined when neither has a point.
   */
  private combinedEquityDrawdown(
    a: { x: number[]; y: number[] },
    b: { x: number[]; y: number[] },
  ) {
    if (!a.x.length && !b.x.length) {
      return undefined
    }
    return this.curveDrawdown(this.summedSeries(a, b))
  }

  /** both series are in time order: walk them together, O(n), no copy */
  private *summedSeries(
    a: { x: number[]; y: number[] },
    b: { x: number[]; y: number[] },
  ): Generator<{ y: number }> {
    let i = 0
    let j = 0
    let ya = a.y[0] ?? 0
    let yb = b.y[0] ?? 0
    while (i < a.x.length || j < b.x.length) {
      const x = Math.min(a.x[i] ?? Infinity, b.x[j] ?? Infinity)
      while (i < a.x.length && a.x[i] <= x) {
        ya = a.y[i++]
      }
      while (j < b.x.length && b.x[j] <= x) {
        yb = b.y[j++]
      }
      yield { y: ya + yb }
    }
  }

  private toSeries(curve?: { x: number; y: number }[]) {
    const c = [...(curve ?? [])].sort((p, q) => p.x - q.x)
    return { x: c.map((p) => p.x), y: c.map((p) => p.y) }
  }

  private calculateCombinedPercentage(
    longValue: number,
    longBase: number,
    shortValue: number,
    shortBase: number,
  ): number {
    const totalValue = longValue + shortValue
    const totalBase = longBase + shortBase
    return totalBase > 0 ? (totalValue / totalBase) * 100 : 0
  }

  private calculateCombinedProfitFactor(
    longGrossProfit: number,
    longGrossLoss: number,
    shortGrossProfit: number,
    shortGrossLoss: number,
  ): number {
    const totalGrossProfit = longGrossProfit + shortGrossProfit
    const totalGrossLoss = Math.abs(longGrossLoss) + Math.abs(shortGrossLoss)
    return totalGrossLoss > 0 ? totalGrossProfit / totalGrossLoss : 0
  }

  private combineProfitByPeriod(
    longProfitByPeriod: number[],
    shortProfitByPeriod: number[],
  ): number[] {
    const maxLength = Math.max(
      longProfitByPeriod.length,
      shortProfitByPeriod.length,
    )
    const combined: number[] = []

    for (let i = 0; i < maxLength; i++) {
      const longValue = longProfitByPeriod[i] || 0
      const shortValue = shortProfitByPeriod[i] || 0
      combined.push(longValue + shortValue)
    }

    return combined
  }

  public getTestingPeriod() {
    // Use the testing period from long backtest (should be same for both)
    return this.longBacktester.getTestingPeriod()
  }
}

export default HedgeBacktesting
