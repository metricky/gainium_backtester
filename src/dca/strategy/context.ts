import type {
  ExchangeIntervals,
  FullBar,
  Deal,
  Profit,
  IndicatorsEvents,
  PositionSide,
  EdgeBacktestEnum,
  DCABacktestingResult,
  DCABacktestHooks,
  CooldownStopTriggerEnum,
} from '../../types'
import type { Indicator } from './ti/index'
import type { TrailState } from '../../helper/trailing'

/**
 * Spec 408 §4.1 — a base order trailing before its deal starts. `expiresAt`
 * is set at the first bar the trail sees (expiry counts in candle time from
 * there); `expireMs` is the limit, 0 = none.
 */
export type TrailEntry = TrailState & { symbol: string; expireMs: number }

/**
 * Data type for strategy data arrays
 */
type DataType = { bar: FullBar[]; interval: ExchangeIntervals }

/**
 * Position data structure
 */
type Position = {
  qty: number
  entryPrice: number
  liquidationPrice: number
  side: PositionSide
}

/**
 * Strategy execution context - holds all shared state for a strategy instance
 * This replaces static properties to allow multiple isolated strategy instances
 */
export class StrategyContext {
  // Core execution flags
  public combo = false
  public rangeStatus = false
  public preventOpen = false
  /** spec 022: the pair whose stop-bot signal is on for the current bar */
  public stopPendingSymbol?: string
  public trades?: boolean
  public useFile?: boolean
  public fullResult?: boolean

  // Time and progress tracking
  public portfolioTimes: Set<string> = new Set()
  public candleTimes: Set<string> = new Set()
  public lastIndex = 0
  public transactionIndex = 0
  public start = 0

  // State management
  public status: 'open' | 'closed' | 'monitoring' = 'open'
  public messages: string[] = []
  /** budget cap: refused attempts, and the distinct DCA orders (deal + level)
   * behind them; a waiting deal retries the same order at every new signal */
  public budgetSkipped = { deals: 0, dca: 0, dcaOrders: new Set<string>() }
  public workingShift: { start: number; end?: number }[] = []

  // Data storage
  public data: DataType[] = []
  public dataMap: Map<ExchangeIntervals, Map<string, FullBar>> = new Map()
  /**
   * Spec 419 — candles of indicator data sources (another pair or exchange),
   * by interval, then by source key, in time order. Never part of `data`:
   * they feed sourced indicators only, never prices, fills or the portfolio.
   */
  public sourceDataMap: Map<ExchangeIntervals, Map<string, FullBar[]>> =
    new Map()
  public portfolio: Map<number, number> = new Map()
  /**
   * spec 019 — bar-close equity of every lowest-interval bar, for the max
   * equity drawdown (the `portfolio` chart above keeps only ~100 points).
   * `equityBarKey` is the `${symbol}-${time}` of the lowest-interval bar being
   * processed; the open time's equity is summed over its pairs and folded
   * into `seriesLossE` when the next time starts, so only one time is held.
   */
  public equityBarKey = ''
  public equityTrack = {
    time: -1,
    value: 0,
    symbols: new Set<string>(),
    started: false,
  }
  /**
   * spec 020 — receives each folded open time's equity (time, USD). A hedge
   * sets it on each leg's context to sum the legs per bar for the Combined
   * drawdown. Unset (the default) for every other backtest.
   */
  public equitySink?: (time: number, equity: number) => void
  public indicatorEvents: IndicatorsEvents[] = []
  public indicators: Indicator[] = []

  // Intervals
  public interval?: ExchangeIntervals
  public lowestInterval?: ExchangeIntervals
  public highestInterval?: ExchangeIntervals

  // Deal management
  public dealsBySymbolsStatusId: Map<string, Map<string, Map<string, Deal>>> =
    new Map()
  public lastOpenedDeal = 0
  public lastClosedDeal = 0
  public lastOpenedDealPerSymbol: Map<string, number> = new Map()
  public lastClosedDealPerSymbol: Map<string, number> = new Map()
  /** Last close that qualified for each conditional cooldown-after-stop trigger. */
  public lastClosedDealByTrigger: Map<CooldownStopTriggerEnum, number> =
    new Map()
  public lastClosedDealByTriggerPerSymbol: Map<
    CooldownStopTriggerEnum,
    Map<string, number>
  > = new Map()
  public lastPricesPerSymbol: Map<string, { avg: number; entry: number }> =
    new Map()
  public lastPrice: Map<string, number> = new Map()
  public previousDeal?: Deal

  // Financial tracking
  public profits: Profit[] = []
  public totalProfit = 0
  /** The part of `totalProfit` taken in the pair's other currency. */
  public totalProfitOther = 0
  public totalProfitUsd = 0
  public totalProfitPerSymbol: Map<string, number> = new Map()
  public totalProfitUsdPerSymbol: Map<string, number> = new Map()

  // Statistics
  public maxConsecutiveWins = 0
  public maxConsecutiveLosses = 0
  public maxProfit = {
    asset: 0,
    usd: 0,
    perc: 0,
  }
  public maxLoss = {
    asset: 0,
    usd: 0,
    perc: 0,
  }
  public seriesWin = {
    count: 0,
    value: 0,
    valueUsd: 0,
    min: 0,
    minUsd: 0,
    max: 0,
    maxUsd: 0,
    perc: 0,
  }
  public seriesLossE = {
    valueUsd: 0,
    minUsd: 0,
    maxUsd: 0,
    perc: 0,
  }
  public seriesLoss = {
    count: 0,
    value: 0,
    valueUsd: 0,
    min: 0,
    minUsd: 0,
    max: 0,
    maxUsd: 0,
    perc: 0,
  }

  // Usage tracking
  public maxUsage = {
    deal: 0,
    bot: 0,
    botQuote: 0,
  }

  // Price tracking
  public next: Map<string, number> = new Map()
  /**
   * Spec 408 §4.1 — base orders trailing before their deal starts, at most
   * one per pair (`entryExecution.trail`).
   */
  public trailEntries: Map<string, TrailEntry> = new Map()
  public minPrice: Map<string, number> = new Map()
  public maxPrice: Map<string, number> = new Map()
  public priceMin = 0
  public priceMax = 0

  // Position management
  public emptyPosition: Position = {
    qty: 0,
    entryPrice: 0,
    liquidationPrice: 0,
    side: 'LONG' as PositionSide,
  }
  public position: Map<string, Position> = new Map()
  public balance: Map<string, number> = new Map()
  public balanceUsd = 0
  public initialBalance = 0
  public balanceForProfit = 0
  public startRate = 0
  public initialBalanceUsd = 0
  public previousValues = 0
  public previousValuesInAsset = new Map<
    string,
    { base: number; quote: number }
  >()

  // Additional tracking maps
  public lowestDataForBnH: Map<number, FullBar> = new Map()
  public lowestDataForBnHSymbol = ''
  public edge?: EdgeBacktestEnum
  public previousResult?: DCABacktestingResult
  public multi = false

  // Host hooks (1.8.0) — undefined unless a host sets them
  public hooks?: DCABacktestHooks
  /** open time of the last lowest-interval bar processed (-1: none yet) */
  public hookBarTime = -1
  /** the last time `afterBar` was called for (-1: none yet) */
  public hookAfterBarTime = -1

  // Reset all data to initial state
  public resetData(): void {
    this.data = []
    this.portfolio.clear()
    this.portfolioTimes.clear()
    this.equityBarKey = ''
    this.equityTrack = {
      time: -1,
      value: 0,
      symbols: new Set<string>(),
      started: false,
    }
    this.equitySink = undefined
    this.candleTimes.clear()
    this.indicatorEvents = []
    this.workingShift = []
    this.messages = []
    this.budgetSkipped = { deals: 0, dca: 0, dcaOrders: new Set<string>() }
    this.dealsBySymbolsStatusId.clear()
    this.profits = []
    this.rangeStatus = false
    this.lastIndex = 0
    this.transactionIndex = 0
    this.lastOpenedDeal = 0
    this.lastClosedDeal = 0
    this.lastOpenedDealPerSymbol.clear()
    this.lastClosedDealPerSymbol.clear()
    this.lastClosedDealByTrigger.clear()
    this.lastClosedDealByTriggerPerSymbol.clear()
    this.lastPricesPerSymbol.clear()
    this.totalProfit = 0
    this.totalProfitOther = 0
    this.totalProfitUsd = 0
    this.totalProfitPerSymbol.clear()
    this.totalProfitUsdPerSymbol.clear()
    this.maxConsecutiveWins = 0
    this.maxConsecutiveLosses = 0
    this.next.clear()
    this.trailEntries.clear()
    this.minPrice.clear()
    this.maxPrice.clear()
    this.position.clear()
    this.balance.clear()
    this.balanceUsd = 0
    this.initialBalance = 0
    this.balanceForProfit = 0
    this.startRate = 0
    this.initialBalanceUsd = 0
    this.lowestDataForBnH.clear()
    this.dataMap.clear()
    this.sourceDataMap.clear()
    this.indicators = []
    this.previousDeal = undefined
    this.priceMin = 0
    this.priceMax = 0
    this.previousValues = 0
    this.previousValuesInAsset.clear()
    this.edge = undefined
    this.previousResult = undefined
    this.multi = false
    this.lowestDataForBnHSymbol = ''
    this.hooks = undefined
    this.hookBarTime = -1
    this.hookAfterBarTime = -1

    // Reset statistics
    this.maxProfit = { asset: 0, usd: 0, perc: 0 }
    this.maxLoss = { asset: 0, usd: 0, perc: 0 }
    this.seriesWin = {
      count: 0,
      value: 0,
      valueUsd: 0,
      min: 0,
      minUsd: 0,
      max: 0,
      maxUsd: 0,
      perc: 0,
    }
    this.seriesLossE = { valueUsd: 0, minUsd: 0, maxUsd: 0, perc: 0 }
    this.seriesLoss = {
      count: 0,
      value: 0,
      valueUsd: 0,
      min: 0,
      minUsd: 0,
      max: 0,
      maxUsd: 0,
      perc: 0,
    }
    this.maxUsage = { deal: 0, bot: 0, botQuote: 0 }
    this.lastPrice = new Map()
  }

  // Get deals from context
  public getDeals(status?: Deal['status'], symbol?: string): Deal[] {
    const deals: Deal[] = []
    for (const symbolMap of this.dealsBySymbolsStatusId.values()) {
      for (const statusMap of symbolMap.values()) {
        for (const deal of statusMap.values()) {
          if (!status || deal.status === status) {
            if (
              !symbol ||
              deal.symbol.pair === symbol ||
              deal.symbol.pair.includes(symbol)
            ) {
              deals.push(deal)
            }
          }
        }
      }
    }
    return deals
  }

  // Get deals count from context
  public getDealsCount(status?: Deal['status'], symbol?: string): number {
    return this.getDeals(status, symbol).length
  }

  // Clone context for new instances (creates fresh isolated context)
  public clone(): StrategyContext {
    const newContext = new StrategyContext()
    // Don't copy data/state - each instance should have fresh state
    newContext.fullResult = this.fullResult
    newContext.useFile = this.useFile
    newContext.combo = this.combo
    return newContext
  }
}

/**
 * Context manager for handling multiple strategy contexts
 */
export class StrategyContextManager {
  private static contexts = new Map<string, StrategyContext>()
  private static activeContext = 'default'

  // Set the active context for current execution
  public static setActiveContext(contextId: string): void {
    if (!this.contexts.has(contextId)) {
      this.contexts.set(contextId, new StrategyContext())
    }
    this.activeContext = contextId
  }

  // Get the current active context
  public static getActiveContext(): StrategyContext {
    if (!this.contexts.has(this.activeContext)) {
      this.contexts.set(this.activeContext, new StrategyContext())
    }
    return this.contexts.get(this.activeContext)!
  }

  // Get specific context by id
  public static getContext(contextId: string): StrategyContext {
    if (!this.contexts.has(contextId)) {
      this.contexts.set(contextId, new StrategyContext())
    }
    return this.contexts.get(contextId)!
  }

  // Reset a specific context
  public static resetContext(contextId: string): void {
    const context = this.getContext(contextId)
    context.resetData()
  }

  // Clean up context
  public static removeContext(contextId: string): void {
    this.contexts.delete(contextId)
  }

  // Get current active context id
  public static getActiveContextId(): string {
    return this.activeContext
  }
}

// Global default context for backward compatibility
export const globalStrategyContext = new StrategyContext()
