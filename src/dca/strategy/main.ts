import { activeProfitSplit, profitSplitKeep } from '../../helper/profitSplit'
import { startDcaLevelAnchors } from './ti/levels'
import { groupStandsAlone } from './ti/groupLogic'
import { v4 } from 'uuid'
import { StrategyContextManager } from './context'
import type { TrailEntry } from './context'
import {
  candlePath,
  entryTrailSide,
  isTrailOn,
  startTrail,
  stepProfitTrail,
  stepTrail,
  trailExpireMsOf,
  trailOnExpireOf,
  trailPercOf,
} from '../../helper/trailing'
import { checkNumber } from '../../helper/utils'
import * as calendar from '../../helper/calendar'
import {
  closedOutcomesNewestFirst,
  hasConsecutiveStreak,
} from '../../helper/consecutiveStreak'
import { isWinningDeal } from '../../helper/dealOutcome'
import DCABotFunctions from '../../helper/dcaBotFunctions'
import ComboBotFunctions from '../../helper/comboBotFunctions'
import {
  DCAOrderTypeEnum,
  StrategyEnum,
  BotOrderSideEnum,
  ExchangeEnum,
  ExchangeIntervals,
  CooldownUnits,
  TrailingModeEnum,
  CloseConditionEnum,
  PositionSide,
  BotMarginTypeEnum,
  StartConditionEnum,
  FuturesStrategyEnum,
  BacktestingTransaction,
  DCAConditionEnum,
  IndicatorAction,
  OrderSizeTypeEnum,
  ComboTpBase,
  CooldownOptionsEnum,
  CooldownStopTriggerEnum,
  CloseDCATypeEnum,
  DynamicPriceFilterPriceTypeEnum,
  DynamicPriceFilterDirectionEnum,
  IndicatorEnum,
  ppValueEnum,
  SRCrossingEnum,
  BBCrossingEnum,
  STConditionEnum,
  RiskSlTypeEnum,
  ScaleDcaTypeEnum,
  IndicatorSection,
  BaseSlOnEnum,
  IndicatorsLogicEnum,
  IndicatorStartConditionEnum,
  BotStartTypeEnum,
  RRSlTypeEnum,
} from '../../types'
import { friendlyTime } from '../../helper/timeFunctions'
import { dealStatsOf } from '../../helper/dealStats'
import { MathHelper } from '../../helper/math'
import findUSDRate, {
  findUSDRateBy,
  memoPriceLookup,
  priceLookupWith,
  type PriceLookup,
} from '../../helper/price'
import type { Indicator } from './ti/index'
import type {
  IndicatorSourceBars,
  IndicatorSourceSeries,
} from '../../helper/indicatorSource'
import {
  entryTakenThisBar,
  maxPositionEntriesOf,
  positionEntriesOf,
  positionIsFull,
  singlePositionActive,
} from './singlePosition'

import type {
  DCABotSettings,
  Deal,
  DCAGrid,
  FullGrid,
  Symbols,
  DCABacktestingResult,
  Prices,
  Asset,
  Bar as BarTV,
  Minigrid,
  TradeResponse,
  Profit,
  IndicatorsEvents,
  BuyAndHoldEquity,
  EdgeBacktestEnum,
  FullBar,
  SymbolStats,
  PeriodicStats,
  PreparedDeal,
  MAResult,
  DynamicArPrices,
  Sizes,
  DCABacktestHooks,
  DealSettingsOverride,
  NewDealApprovalAnswer,
} from '../../types'
import {
  BandsResult,
  PivotResult,
  PriorPivotResult,
  QFLResult,
  SuperTrendResult,
} from '@gainium/indicators'

export type Bar = BarTV

const dealSharedArrays = new Set([
  'filledOrders',
  'finishedOrdersHistory',
  'transactions',
  // write-once at deal creation, read-only afterwards
  'initialOrders',
  'hiddenOrders',
])
const minigridSharedArrays = new Set([
  'filledOrders',
  'notUsedFilledOrders',
  // write-once at minigrid creation, read-only afterwards
  'initialOrders',
])

function deepCloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    const out = new Array(value.length)
    for (let i = 0; i < value.length; i++) {
      out[i] = deepCloneValue(value[i])
    }
    return out as unknown as T
  }
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key in source) {
    out[key] = deepCloneValue(source[key])
  }
  return out as T
}

function cloneMinigrid(m: Minigrid): Minigrid {
  if (m.status !== 'open') {
    // Closed minigrids are never mutated again (transitions always build new
    // objects via map/spread), so the whole object can be shared.
    return m
  }
  const source = m as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key in source) {
    const v = source[key]
    if (key === 'symbol') {
      // static reference data, never mutated
      out[key] = v
      continue
    }
    out[key] =
      Array.isArray(v) && minigridSharedArrays.has(key)
        ? v.slice()
        : deepCloneValue(v)
  }
  return out as unknown as Minigrid
}

function cloneDealForProcessing(d: Deal): Deal {
  const source = d as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key in source) {
    const v = source[key]
    if (key === 'symbol') {
      // static reference data, never mutated
      out[key] = v
      continue
    }
    if (Array.isArray(v)) {
      if (dealSharedArrays.has(key)) {
        out[key] = v.slice()
        continue
      }
      if (key === 'mingrids') {
        out[key] = (v as Minigrid[]).map(cloneMinigrid)
        continue
      }
    }
    out[key] = deepCloneValue(v)
  }
  return out as unknown as Deal
}

export type StrategyInput = {
  settings: DCABotSettings
  symbols: Symbols[]
  userFee: number
  prices: Prices
  interval: ExchangeIntervals
  balances?: Asset[] | null
  slippage?: number
  combo?: boolean
  trades?: boolean
  edge?: EdgeBacktestEnum
  previousData?: DCABacktestingResult
  multi?: boolean
  timezone?: string | null
  fullResult?: boolean
  useFile?: boolean
  exchange: ExchangeEnum
  /** 1.8.0 — optional host hooks; inert when absent */
  hooks?: DCABacktestHooks
  /** budget cap — see DCABacktestingInput.enforceBalances */
  enforceBalances?: boolean
}

export type DataType = {
  bar: FullBar[]
  interval: ExchangeIntervals
}

export interface StrategyInterface {
  closeAllDealForAllSymbols(lastTime?: number): void
  closeAllDealsForPair(pair: string, lastTime?: number): void
  getOpenDealIdsForPair(pair: string): string[]
  getUnrealizedProfit(): {
    unrealizedProfit: number
    usage: number
  }
  getUnrealizedProfitByPair(): Map<
    string,
    { unrealizedProfit: number; usage: number }
  >
  getOtherIntervals(): { interval: ExchangeIntervals; countBack: number }[]
  getSourceSeries(): IndicatorSourceSeries[]
  loadData(data: DataType[], start?: number): void
  loadSourceData(series: IndicatorSourceBars[]): void
  test(
    start: number,
    end: number,
    updateProgress?: (value: number, text: string) => void,
    total?: number,
  ): Promise<void>
  preTest(): Promise<void>
  startWorkingShift(start: number): void
  /** spec 022: runs for every strategy of a bar before any processBar */
  beforeBar?(bar: FullBar, interval?: ExchangeIntervals): void
  processBar(
    checkPortfolio: boolean,
    bar: FullBar,
    interval?: ExchangeIntervals,
  ): Promise<void>
  processTrade(
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ): void
  passTradeCandleData?: (
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ) => void
  openDeal(
    price: number,
    startTime: number,
    high: number,
    low: number,
    symbol: string,
    onlyReturn?: boolean,
  ): void
  checkDeals(
    checkPortfolio: boolean,
    b: FullBar,
    cbClose?: (price: number) => void,
    notInBar?: ReadonlySet<string>,
  ): void
  checkInRange(symbol: string, price: number, time: number): boolean
  returnResult(
    firstData: Map<string, FullBar>,
    lastData: Map<string, FullBar>,
    loadingTime: number,
    processingTime: number,
  ): DCABacktestingResult
  long: boolean
  profitBase: boolean
  stop: boolean
  _start: number
  // 1.8.0 host control (only used when hooks are set)
  hostOpenDeals(): Deal[]
  hostAllDeals(): Deal[]
  hostLastPrice(symbol: string): number | undefined
  hostSetDealSettings(
    dealId: string,
    override: DealSettingsOverride,
    time: number,
  ): boolean
  hostSetBotSettings(partial: DealSettingsOverride): void
  hostCloseDeal(dealId: string, price: number, time: number): boolean
  hostRequestEntry(symbol: string, time: number): boolean
}

enum CandleTypeEnum {
  bull = 'bull',
  bear = 'bear',
}

const fundsWarning =
  'The bot used more funds than allocated, this might not be accurate in live trading. Please check your settings.'

const maxDealsPerResult = 50 * 1000

const otherPricesCache = new WeakMap<Prices, Map<string, PriceLookup>>()

/**
 * The price list without `symbol`, as a memoized lookup. `getUsdRate` runs on
 * every lowest-interval bar (spec 019 values the portfolio there), and a fresh
 * scan of the whole list each time made 1m backtests scale with its length.
 * Cached per list, so the cache never outlives it.
 */
const otherPricesOf = (prices: Prices, symbol: string): PriceLookup => {
  let bySymbol = otherPricesCache.get(prices)
  if (!bySymbol) {
    bySymbol = new Map()
    otherPricesCache.set(prices, bySymbol)
  }
  let lookup = bySymbol.get(symbol)
  if (!lookup) {
    lookup = memoPriceLookup(prices.filter((p) => p.symbol !== symbol))
    bySymbol.set(symbol, lookup)
  }
  return lookup
}

export abstract class Strategy implements StrategyInterface {
  // Context-based static properties using getters/setters
  static get combo(): boolean {
    return StrategyContextManager.getActiveContext().combo
  }
  static set combo(value: boolean) {
    StrategyContextManager.getActiveContext().combo = value
  }

  static get portfolioTimes(): Set<string> {
    return StrategyContextManager.getActiveContext().portfolioTimes
  }
  static set portfolioTimes(value: Set<string>) {
    StrategyContextManager.getActiveContext().portfolioTimes = value
  }

  static get candleTimes(): Set<string> {
    return StrategyContextManager.getActiveContext().candleTimes
  }
  static set candleTimes(value: Set<string>) {
    StrategyContextManager.getActiveContext().candleTimes = value
  }

  static get indicatorEvents(): IndicatorsEvents[] {
    return StrategyContextManager.getActiveContext().indicatorEvents
  }
  static set indicatorEvents(value: IndicatorsEvents[]) {
    StrategyContextManager.getActiveContext().indicatorEvents = value
  }

  static get emptyPositon() {
    return StrategyContextManager.getActiveContext().emptyPosition
  }

  public settings: DCABotSettings

  private readonly botFunctions: Map<string, DCABotFunctions> = new Map()
  /** Close orders `getSLOrder` produced for a stop loss (see `closeDeal`). */
  private readonly stopLossCloses: WeakSet<FullGrid> = new WeakSet()

  static get workingShift(): { start: number; end?: number }[] {
    return StrategyContextManager.getActiveContext().workingShift
  }
  static set workingShift(value: { start: number; end?: number }[]) {
    StrategyContextManager.getActiveContext().workingShift = value
  }

  static get rangeStatus(): boolean {
    return StrategyContextManager.getActiveContext().rangeStatus
  }
  static set rangeStatus(value: boolean) {
    StrategyContextManager.getActiveContext().rangeStatus = value
  }

  static get messages(): string[] {
    return StrategyContextManager.getActiveContext().messages
  }
  static set messages(value: string[]) {
    StrategyContextManager.getActiveContext().messages = value
  }

  static get maxUsage() {
    return StrategyContextManager.getActiveContext().maxUsage
  }
  static set maxUsage(value: { deal: number; bot: number; botQuote: number }) {
    StrategyContextManager.getActiveContext().maxUsage = value
  }

  static get dealsBySymbolsStatusId(): Map<
    string,
    Map<string, Map<string, Deal>>
  > {
    return StrategyContextManager.getActiveContext().dealsBySymbolsStatusId
  }
  static set dealsBySymbolsStatusId(
    value: Map<string, Map<string, Map<string, Deal>>>,
  ) {
    StrategyContextManager.getActiveContext().dealsBySymbolsStatusId = value
  }

  static get profits(): Profit[] {
    return StrategyContextManager.getActiveContext().profits
  }
  static set profits(value: Profit[]) {
    StrategyContextManager.getActiveContext().profits = value
  }

  private filterFn: {
    filledOrders: (b: FullBar) => (o: FullGrid) => boolean
    filledTp: (b: FullBar) => (o: FullGrid) => boolean
  }

  static get maxProfit() {
    return StrategyContextManager.getActiveContext().maxProfit
  }
  static set maxProfit(value: { asset: number; usd: number; perc: number }) {
    StrategyContextManager.getActiveContext().maxProfit = value
  }

  static get maxLoss() {
    return StrategyContextManager.getActiveContext().maxLoss
  }
  static set maxLoss(value: { asset: number; usd: number; perc: number }) {
    StrategyContextManager.getActiveContext().maxLoss = value
  }

  static get seriesWin() {
    return StrategyContextManager.getActiveContext().seriesWin
  }
  static set seriesWin(value: {
    count: number
    value: number
    valueUsd: number
    min: number
    minUsd: number
    max: number
    maxUsd: number
    perc: number
  }) {
    StrategyContextManager.getActiveContext().seriesWin = value
  }

  static get equityBarKey(): string {
    return StrategyContextManager.getActiveContext().equityBarKey
  }
  static set equityBarKey(value: string) {
    StrategyContextManager.getActiveContext().equityBarKey = value
  }

  static get equityTrack() {
    return StrategyContextManager.getActiveContext().equityTrack
  }

  static get equitySink() {
    return StrategyContextManager.getActiveContext().equitySink
  }

  static get seriesLossE() {
    return StrategyContextManager.getActiveContext().seriesLossE
  }
  static set seriesLossE(value: {
    valueUsd: number
    minUsd: number
    maxUsd: number
    perc: number
  }) {
    StrategyContextManager.getActiveContext().seriesLossE = value
  }

  static get seriesLoss() {
    return StrategyContextManager.getActiveContext().seriesLoss
  }
  static set seriesLoss(value: {
    count: number
    value: number
    valueUsd: number
    min: number
    minUsd: number
    max: number
    maxUsd: number
    perc: number
  }) {
    StrategyContextManager.getActiveContext().seriesLoss = value
  }

  static get previousDeal(): Deal | undefined {
    return StrategyContextManager.getActiveContext().previousDeal
  }
  static set previousDeal(value: Deal | undefined) {
    StrategyContextManager.getActiveContext().previousDeal = value
  }

  static get maxConsecutiveWins(): number {
    return StrategyContextManager.getActiveContext().maxConsecutiveWins
  }
  static set maxConsecutiveWins(value: number) {
    StrategyContextManager.getActiveContext().maxConsecutiveWins = value
  }

  static get maxConsecutiveLosses(): number {
    return StrategyContextManager.getActiveContext().maxConsecutiveLosses
  }
  static set maxConsecutiveLosses(value: number) {
    StrategyContextManager.getActiveContext().maxConsecutiveLosses = value
  }

  static get totalProfit(): number {
    return StrategyContextManager.getActiveContext().totalProfit
  }
  static set totalProfit(value: number) {
    StrategyContextManager.getActiveContext().totalProfit = value
  }

  static get totalProfitOther(): number {
    return StrategyContextManager.getActiveContext().totalProfitOther
  }
  static set totalProfitOther(value: number) {
    StrategyContextManager.getActiveContext().totalProfitOther = value
  }

  static get totalProfitPerSymbol(): Map<string, number> {
    return StrategyContextManager.getActiveContext().totalProfitPerSymbol
  }
  static set totalProfitPerSymbol(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().totalProfitPerSymbol = value
  }

  static get totalProfitUsdPerSymbol(): Map<string, number> {
    return StrategyContextManager.getActiveContext().totalProfitUsdPerSymbol
  }
  static set totalProfitUsdPerSymbol(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().totalProfitUsdPerSymbol = value
  }

  static get totalProfitUsd(): number {
    return StrategyContextManager.getActiveContext().totalProfitUsd
  }
  static set totalProfitUsd(value: number) {
    StrategyContextManager.getActiveContext().totalProfitUsd = value
  }

  static get lastIndex(): number {
    return StrategyContextManager.getActiveContext().lastIndex
  }
  static set lastIndex(value: number) {
    StrategyContextManager.getActiveContext().lastIndex = value
  }

  static get useFile(): boolean | undefined {
    return StrategyContextManager.getActiveContext().useFile
  }
  static set useFile(value: boolean | undefined) {
    StrategyContextManager.getActiveContext().useFile = value
  }

  static get portfolio(): Map<number, number> {
    return StrategyContextManager.getActiveContext().portfolio
  }
  static set portfolio(value: Map<number, number>) {
    StrategyContextManager.getActiveContext().portfolio = value
  }

  protected math = new MathHelper()

  private readonly userFee: number

  private readonly usdRate: Map<string, number> = new Map()

  private readonly usdRateQuote: Map<string, number> = new Map()

  private readonly usdRateBase: Map<string, number> = new Map()

  private readonly precision: Map<string, number> = new Map()

  private readonly precisionQuote: Map<string, number> = new Map()

  private readonly precisionBase: Map<string, number> = new Map()

  private readonly prices: Prices

  private readonly symbols: Map<string, Symbols> = new Map()

  private readonly balances?: Asset[] | null

  /** budget cap: `balances` is a hard budget */
  private readonly enforceBalances: boolean = false

  /**
   * The zone the day / month / year stats are bucketed in: the input's
   * `timezone`, or UTC — never the zone of the machine running the backtest.
   */
  private readonly calendarZone: string = 'UTC'

  private gridsOnPrice: Map<string, DCAGrid[]> = new Map()

  private pricesCache: Map<
    string,
    ReturnType<DCABotFunctions['utils']['getPrices']>
  > = new Map()

  static get interval(): ExchangeIntervals {
    return StrategyContextManager.getActiveContext().interval!
  }
  static set interval(value: ExchangeIntervals) {
    StrategyContextManager.getActiveContext().interval = value
  }

  static get data(): DataType[] {
    return StrategyContextManager.getActiveContext().data
  }
  static set data(value: DataType[]) {
    StrategyContextManager.getActiveContext().data = value
  }

  static get dataMap(): Map<ExchangeIntervals, Map<string, FullBar>> {
    return StrategyContextManager.getActiveContext().dataMap
  }
  static set dataMap(value: Map<ExchangeIntervals, Map<string, FullBar>>) {
    StrategyContextManager.getActiveContext().dataMap = value
  }

  static get sourceDataMap(): Map<ExchangeIntervals, Map<string, FullBar[]>> {
    return StrategyContextManager.getActiveContext().sourceDataMap
  }
  static set sourceDataMap(
    value: Map<ExchangeIntervals, Map<string, FullBar[]>>,
  ) {
    StrategyContextManager.getActiveContext().sourceDataMap = value
  }

  private readonly slippage?: number

  private defaultUnpnl = 2

  private defaultUnpnlCondition = IndicatorStartConditionEnum.gt

  static get lastOpenedDeal(): number {
    return StrategyContextManager.getActiveContext().lastOpenedDeal
  }
  static set lastOpenedDeal(value: number) {
    StrategyContextManager.getActiveContext().lastOpenedDeal = value
  }

  static get lastClosedDeal(): number {
    return StrategyContextManager.getActiveContext().lastClosedDeal
  }
  static set lastClosedDeal(value: number) {
    StrategyContextManager.getActiveContext().lastClosedDeal = value
  }

  static get lastClosedDealByTrigger(): Map<CooldownStopTriggerEnum, number> {
    return StrategyContextManager.getActiveContext().lastClosedDealByTrigger
  }

  static get lastClosedDealByTriggerPerSymbol(): Map<
    CooldownStopTriggerEnum,
    Map<string, number>
  > {
    return StrategyContextManager.getActiveContext()
      .lastClosedDealByTriggerPerSymbol
  }

  static get lastOpenedDealPerSymbol(): Map<string, number> {
    return StrategyContextManager.getActiveContext().lastOpenedDealPerSymbol
  }
  static set lastOpenedDealPerSymbol(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().lastOpenedDealPerSymbol = value
  }

  static get lastClosedDealPerSymbol(): Map<string, number> {
    return StrategyContextManager.getActiveContext().lastClosedDealPerSymbol
  }
  static set lastClosedDealPerSymbol(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().lastClosedDealPerSymbol = value
  }

  static get lastPricesPerSymbol(): Map<
    string,
    { avg: number; entry: number }
  > {
    return StrategyContextManager.getActiveContext().lastPricesPerSymbol
  }
  static set lastPricesPerSymbol(
    value: Map<string, { avg: number; entry: number }>,
  ) {
    StrategyContextManager.getActiveContext().lastPricesPerSymbol = value
  }

  static get lastPrice(): Map<string, number> {
    return StrategyContextManager.getActiveContext().lastPrice
  }
  static set lastPrice(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().lastPrice = value
  }

  static get lowestInterval(): ExchangeIntervals | undefined {
    return StrategyContextManager.getActiveContext().lowestInterval
  }
  static set lowestInterval(value: ExchangeIntervals | undefined) {
    StrategyContextManager.getActiveContext().lowestInterval = value
  }

  static get highestInterval(): ExchangeIntervals | undefined {
    return StrategyContextManager.getActiveContext().highestInterval
  }
  static set highestInterval(value: ExchangeIntervals | undefined) {
    StrategyContextManager.getActiveContext().highestInterval = value
  }

  static get indicators(): Indicator[] {
    return StrategyContextManager.getActiveContext().indicators
  }
  static set indicators(value: Indicator[]) {
    StrategyContextManager.getActiveContext().indicators = value
  }

  static get trailEntries(): Map<string, TrailEntry> {
    return StrategyContextManager.getActiveContext().trailEntries
  }

  static get next(): Map<string, number> {
    return StrategyContextManager.getActiveContext().next
  }
  static set next(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().next = value
  }

  static get transactionIndex(): number {
    return StrategyContextManager.getActiveContext().transactionIndex
  }
  static set transactionIndex(value: number) {
    StrategyContextManager.getActiveContext().transactionIndex = value
  }

  static get minPrice(): Map<string, number> {
    return StrategyContextManager.getActiveContext().minPrice
  }
  static set minPrice(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().minPrice = value
  }

  static get maxPrice(): Map<string, number> {
    return StrategyContextManager.getActiveContext().maxPrice
  }
  static set maxPrice(value: Map<string, number>) {
    StrategyContextManager.getActiveContext().maxPrice = value
  }

  static get priceMin(): number {
    return StrategyContextManager.getActiveContext().priceMin
  }
  static set priceMin(value: number) {
    StrategyContextManager.getActiveContext().priceMin = value
  }

  static get priceMax(): number {
    return StrategyContextManager.getActiveContext().priceMax
  }
  static set priceMax(value: number) {
    StrategyContextManager.getActiveContext().priceMax = value
  }

  static get start(): number {
    return StrategyContextManager.getActiveContext().start
  }
  static set start(value: number) {
    StrategyContextManager.getActiveContext().start = value
  }

  static get previousValues(): number {
    return StrategyContextManager.getActiveContext().previousValues
  }
  static set previousValues(value: number) {
    StrategyContextManager.getActiveContext().previousValues = value
  }

  static get previousValuesInAsset(): Map<
    string,
    { base: number; quote: number }
  > {
    return StrategyContextManager.getActiveContext().previousValuesInAsset
  }
  static set previousValuesInAsset(
    value: Map<string, { base: number; quote: number }>,
  ) {
    StrategyContextManager.getActiveContext().previousValuesInAsset = value
  }

  static get fullResult(): boolean | undefined {
    return StrategyContextManager.getActiveContext().fullResult
  }
  static set fullResult(value: boolean | undefined) {
    StrategyContextManager.getActiveContext().fullResult = value
  }

  static get preventOpen(): boolean {
    return StrategyContextManager.getActiveContext().preventOpen
  }
  static set preventOpen(value: boolean) {
    StrategyContextManager.getActiveContext().preventOpen = value
  }

  static get stopPendingSymbol(): string | undefined {
    return StrategyContextManager.getActiveContext().stopPendingSymbol
  }
  static set stopPendingSymbol(value: string | undefined) {
    StrategyContextManager.getActiveContext().stopPendingSymbol = value
  }

  static get status(): 'open' | 'closed' | 'monitoring' {
    return StrategyContextManager.getActiveContext().status
  }
  static set status(value: 'open' | 'closed' | 'monitoring') {
    StrategyContextManager.getActiveContext().status = value
  }

  static get position() {
    return StrategyContextManager.getActiveContext().position
  }

  static set position(value) {
    StrategyContextManager.getActiveContext().position = value
  }

  static get balance() {
    return StrategyContextManager.getActiveContext().balance
  }

  static set balance(value) {
    StrategyContextManager.getActiveContext().balance = value
  }

  static get balanceUsd() {
    return StrategyContextManager.getActiveContext().balanceUsd
  }

  static set balanceUsd(value) {
    StrategyContextManager.getActiveContext().balanceUsd = value
  }

  static get initialBalance() {
    return StrategyContextManager.getActiveContext().initialBalance
  }

  static set initialBalance(value) {
    StrategyContextManager.getActiveContext().initialBalance = value
  }

  static get balanceForProfit() {
    return StrategyContextManager.getActiveContext().balanceForProfit
  }

  static set balanceForProfit(value) {
    StrategyContextManager.getActiveContext().balanceForProfit = value
  }

  static get startRate() {
    return StrategyContextManager.getActiveContext().startRate
  }

  static set startRate(value) {
    StrategyContextManager.getActiveContext().startRate = value
  }

  static get initialBalanceUsd() {
    return StrategyContextManager.getActiveContext().initialBalanceUsd
  }

  static set initialBalanceUsd(value) {
    StrategyContextManager.getActiveContext().initialBalanceUsd = value
  }

  static resetData() {
    StrategyContextManager.getActiveContext().resetData()
  }

  // ─── host hooks (1.8.0) — inert unless `hooks` is set ──────────────────────

  static get budgetSkipped() {
    return StrategyContextManager.getActiveContext().budgetSkipped
  }

  static get hooks(): DCABacktestHooks | undefined {
    return StrategyContextManager.getActiveContext().hooks
  }
  static set hooks(value: DCABacktestHooks | undefined) {
    StrategyContextManager.getActiveContext().hooks = value
  }

  /**
   * 1.9.0 — asks the host's entry hook; a hook that throws approves at the
   * configured size. Returns the multiplier to apply (1 = configured size)
   * or null when refused.
   */
  private askHostEntry(
    fn: () => boolean | NewDealApprovalAnswer,
  ): { m: number; scope: 'base' | 'whole' } | null {
    let r: boolean | NewDealApprovalAnswer
    try {
      r = fn()
    } catch {
      return { m: 1, scope: 'whole' }
    }
    if (r === false) {
      return null
    }
    if (r && typeof r === 'object') {
      if (r.approve === false) {
        return null
      }
      const m = Number(r.sizeMultiplier)
      return {
        m: Number.isFinite(m) && m > 0 ? m : 1,
        scope: r.sizeScope === 'base' ? 'base' : 'whole',
      }
    }
    return { m: 1, scope: 'whole' }
  }

  /**
   * 1.9.0 — the multiplier the engine can apply to a new deal, or 1: base /
   * quote / usd size types only, not with risk/reward sizing, within 0.1–3.
   */
  protected applicableSizeMultiplier(m: number): number {
    if (!(m !== 1 && m >= 0.1 && m <= 3)) {
      return 1
    }
    if (this.settings.useRiskReward) {
      return 1
    }
    if (
      ![
        OrderSizeTypeEnum.base,
        OrderSizeTypeEnum.quote,
        OrderSizeTypeEnum.usd,
      ].includes(this.settings.orderSizeType)
    ) {
      return 1
    }
    return m
  }

  /** Asks a host approval hook; a hook that throws approves. */
  private askHost(fn: () => boolean): boolean {
    try {
      return fn() !== false
    } catch {
      return true
    }
  }

  /** The deal's effective settings: the bot's, plus the host's per-deal values. */
  protected dealSettings(d: Deal): DCABotSettings {
    return d.settingsOverride
      ? { ...this.settings, ...d.settingsOverride }
      : this.settings
  }

  /** Trailing TP / SL in force on a deal (the bot's unless the host set values). */
  protected dealTrailing(
    d: Deal,
    botFunctions: DCABotFunctions,
  ): { tp: boolean; sl: boolean } {
    if (!d.settingsOverride) {
      return {
        tp: !!botFunctions.isTrailingTp,
        sl: !!botFunctions.isTrailingSl,
      }
    }
    const s = this.dealSettings(d)
    return {
      tp: !!(
        s.useTp &&
        checkNumber(s.tpPerc) &&
        s.trailingTp &&
        checkNumber(s.trailingTpPerc) &&
        !s.useMultiTp
      ),
      sl: !!(s.useSl && s.trailingSl && checkNumber(s.slPerc)),
    }
  }

  protected dealBaseSlOn(d: Deal) {
    if (!d.settingsOverride) {
      return this.baseSlOn
    }
    if (Strategy.combo) {
      return BaseSlOnEnum.avg
    }
    const s = this.dealSettings(d)
    if (s.trailingSl || s.moveSL) {
      return BaseSlOnEnum.avg
    }
    return s.baseSlOn ?? BaseSlOnEnum.avg
  }

  private findOpenDeal(dealId: string): Deal | undefined {
    return Strategy.getDeals('open').find((d) => d.id === dealId)
  }

  /** Open deals as the engine holds them (read-only for the host). */
  public hostOpenDeals(): Deal[] {
    return Strategy.getDeals('open')
  }

  /** Every deal (open and closed) as the engine holds them. */
  public hostAllDeals(): Deal[] {
    return Strategy.getDeals()
  }

  /** The engine's last price of a pair (the close of its last bar). */
  public hostLastPrice(symbol: string): number | undefined {
    return Strategy.lastPrice.get(symbol)
  }

  /**
   * Sets per-deal values on an open deal (like a deal settings override in
   * the bot engine). Take-profit orders and the stop line follow at once.
   */
  public hostSetDealSettings(
    dealId: string,
    override: DealSettingsOverride,
    time: number,
  ): boolean {
    const d = this.findOpenDeal(dealId)
    const botFunctions = d ? this.botFunctions.get(d.symbol.pair) : undefined
    if (!d || !botFunctions) {
      return false
    }
    d.settingsOverride = { ...(d.settingsOverride ?? {}), ...override }
    if (typeof override.slPerc !== 'undefined') {
      d.slPerc = +(override.slPerc || '0') / 100
    }
    if (Strategy.combo) {
      return true
    }
    const s = this.dealSettings(d)
    const trailing = this.dealTrailing(d, botFunctions)
    const tpOrders =
      s.useTp &&
      !trailing.tp &&
      (s.dealCloseCondition === CloseConditionEnum.tp || this.tpAr)
        ? this.getTP(d, undefined, false, false)
        : []
    if (!trailing.tp && d.trailingMode === TrailingModeEnum.ttp) {
      d.trailingMode = undefined
      d.trailingLevel = 0
    }
    d.activeOrders = [
      ...d.activeOrders.filter(this.filterTpOrders()),
      ...tpOrders.map((o) => ({ ...o, startTime: time })),
    ]
    d.ordersHistory = [
      ...d.ordersHistory.map((o) =>
        o.type === DCAOrderTypeEnum.tp &&
        !o.filledTime &&
        !d.activeOrders.find(
          (g) => g.price === o.price && g.side === o.side && g.qty === o.qty,
        )
          ? { ...o, filledTime: time }
          : o,
      ),
      ...tpOrders.map((o) => ({ ...o, startTime: time, dealId: d.id })),
    ]
    if (trailing.sl || trailing.tp) {
      this.checkTrailing(d, d.lastPrice, time)
    } else {
      const slLine = this.getSlHistoryLine(d, time)
      this.replaceSlHistoryLine(d, slLine, time)
    }
    return true
  }

  /**
   * Changes bot settings for deals opened from now on. Open deals keep the
   * values they had (they are pinned per deal first), as in the bot engine.
   */
  public hostSetBotSettings(partial: DealSettingsOverride): void {
    const keys = Object.keys(partial) as (keyof DealSettingsOverride)[]
    for (const d of Strategy.getDeals('open')) {
      const pinned: DealSettingsOverride = { ...(d.settingsOverride ?? {}) }
      for (const k of keys) {
        if (!(k in pinned)) {
          ;(pinned as Record<string, unknown>)[k] = this.settings[k]
        }
      }
      d.settingsOverride = pinned
    }
    Object.assign(this.settings, partial)
  }

  /**
   * 1.9.0 — the host asks the engine to attempt an entry on `symbol` now, at
   * its last price: every engine gate (max deals, cooldowns, range …) and
   * the entry hook run as for the bot's own start condition. True = a deal
   * opened (1.12.0: or, on a single-position bot, an entry was added to the
   * pair's open position).
   */
  public hostRequestEntry(symbol: string, time: number): boolean {
    const price = Strategy.lastPrice.get(symbol)
    if (!price || !this.symbols.get(symbol)) {
      return false
    }
    const entries = () =>
      Strategy.getDeals('open', symbol).reduce(
        (acc, d) => acc + (d.positionEntries ?? 0),
        0,
      )
    const before = Strategy.getDeals('open').length
    const entriesBefore = entries()
    this.openDeal(price, time, price, price, symbol)
    return (
      Strategy.getDeals('open').length > before || entries() > entriesBefore
    )
  }

  /** Closes one open deal at `price` (a market close by the host). */
  public hostCloseDeal(dealId: string, price: number, time: number): boolean {
    const d = this.findOpenDeal(dealId)
    if (!d) {
      return false
    }
    const b: FullBar = {
      open: price,
      high: price,
      low: price,
      close: price,
      time,
      symbol: d.symbol.pair,
    }
    const order = this.getTP(d, price, true, false, time)[0]
    if (order) {
      this.updatePositionWithOrder(order, d.symbol.pair)
    }
    this.closeDeal(d, b, order)
    this.processDealCloseFromMap(d)
    return true
  }

  private usedOrderId: Set<string> = new Set()

  static trades?: boolean

  public _stop = false

  static get lowestDataForBnHSymbol() {
    return StrategyContextManager.getActiveContext().lowestDataForBnHSymbol
  }

  static set lowestDataForBnHSymbol(value: string) {
    StrategyContextManager.getActiveContext().lowestDataForBnHSymbol = value
  }

  static get multi() {
    return StrategyContextManager.getActiveContext().multi
  }

  static set multi(value: boolean) {
    StrategyContextManager.getActiveContext().multi = value
  }

  static get lowestDataForBnH() {
    return StrategyContextManager.getActiveContext().lowestDataForBnH
  }

  static set lowestDataForBnH(value) {
    StrategyContextManager.getActiveContext().lowestDataForBnH = value
  }

  static get edge() {
    return StrategyContextManager.getActiveContext().edge
  }

  static set edge(value: EdgeBacktestEnum | undefined) {
    StrategyContextManager.getActiveContext().edge = value
  }

  static get previousResult() {
    return StrategyContextManager.getActiveContext().previousResult
  }

  static set previousResult(value: DCABacktestingResult | undefined) {
    StrategyContextManager.getActiveContext().previousResult = value
  }

  constructor(input: StrategyInput) {
    const {
      settings,
      userFee,
      symbols,
      interval,
      balances,
      slippage,
      combo,
      trades,
      edge,
      previousData,
      multi,
      exchange,
    } = input
    let { prices } = input
    if (!combo) {
      Strategy.edge = edge
      Strategy.previousResult = previousData
    }
    Strategy.multi = !!multi
    Strategy.trades = trades
    Strategy.combo = !!combo
    this.settings = settings

    Strategy.status =
      (this.settings.botActualStart === BotStartTypeEnum.price ||
        this.settings.botActualStart === BotStartTypeEnum.indicators) &&
      this.settings.useBotController
        ? 'monitoring'
        : 'open'
    Strategy.preventOpen = !!(
      this.settings.useBotController &&
      this.settings.botActualStart === BotStartTypeEnum.indicators
    )
    this.filterFn = {
      filledOrders: this.long
        ? (b: FullBar) => (o: FullGrid) =>
            (b.high >= o.price && b.low <= o.price) || b.high <= o.price
        : (b: FullBar) => (o: FullGrid) =>
            (b.high >= o.price && b.low <= o.price) || b.low >= o.price,
      filledTp: this.long
        ? (b: FullBar) => (o: FullGrid) =>
            (b.high >= o.price && b.low <= o.price) || b.low >= o.price
        : (b: FullBar) => (o: FullGrid) =>
            (b.high >= o.price && b.low <= o.price) || b.high <= o.price,
    }
    prices = prices.filter((p) => (p.exchange ? p.exchange === exchange : true))
    for (const s of symbols) {
      const bu = Strategy.combo
        ? new ComboBotFunctions(settings, s, userFee, trades)
        : new DCABotFunctions(settings, s, userFee)
      this.symbols.set(s.pair, s)
      this.botFunctions.set(s.pair, bu)
      this.usdRate.set(
        s.pair,
        findUSDRate(
          this.profitBase ? s.baseAsset.name : s.quoteAsset.name,
          prices,
        ),
      )
      this.usdRateQuote.set(s.pair, findUSDRate(s.quoteAsset.name, prices))
      this.usdRateBase.set(s.pair, findUSDRate(s.baseAsset.name, prices))
      this.precision.set(
        s.pair,
        bu.utils.getPrecision(s)[this.profitBase ? 'base' : 'quote'] + 3,
      )
      this.precisionQuote.set(s.pair, bu.utils.getPrecision(s).quote)
      this.precisionBase.set(s.pair, bu.utils.getPrecision(s).base)
    }
    this.userFee = userFee
    this.openDeal = this.openDeal.bind(this)
    this.checkDeals = this.checkDeals.bind(this)
    this.prices = prices
    Strategy.interval = interval
    this.balances = balances
    this.enforceBalances = !!input.enforceBalances
    this.calendarZone = calendar.calendarZone(input.timezone)
    this.slippage = slippage
  }

  public set stop(value: boolean) {
    this._stop = value
  }

  public set settingsUpdate(settings: DCABotSettings) {
    this.settings = settings
  }

  public set _start(value: number) {
    Strategy.start = value
  }

  public loadData(data: DataType[], start?: number): void {
    Strategy.start = start ?? 0
    Strategy.data = data
    Strategy.dataMap = new Map(
      data.map((d) => [
        d.interval,
        new Map(d.bar.map((b) => [`${b.time}@${b.symbol}`, b])),
      ]),
    )
  }

  public getOtherIntervals(): {
    interval: ExchangeIntervals
    countBack: number
  }[] {
    return []
  }

  /** Spec 419 — the source series this strategy's indicators read. */
  public getSourceSeries(): IndicatorSourceSeries[] {
    return []
  }

  /**
   * Spec 419 — candles of the indicator data sources. Kept apart from
   * `Strategy.data`: they never move a price, fill an order or reach the
   * portfolio or the hooks.
   */
  public loadSourceData(series: IndicatorSourceBars[]): void {
    const map: Map<ExchangeIntervals, Map<string, FullBar[]>> = new Map()
    for (const s of series) {
      let byKey = map.get(s.interval)
      if (!byKey) {
        byKey = new Map()
        map.set(s.interval, byKey)
      }
      const bars = [...(byKey.get(s.key) ?? []), ...s.bar]
        .map((b) => ({ ...b, symbol: s.key }))
        .sort((a, b) => a.time - b.time)
      // one candle per time
      const unique = bars.filter(
        (b, k) => k === 0 || b.time !== bars[k - 1].time,
      )
      byKey.set(s.key, unique)
    }
    Strategy.sourceDataMap = map
  }

  public abstract test(start: number, end: number): Promise<void>

  public abstract preTest(): Promise<void>

  public startWorkingShift(start: number): void {
    Strategy.workingShift.push({ start })
  }

  public abstract processBar(
    checkPortfolio: boolean,
    bar: FullBar,
    interval?: ExchangeIntervals,
  ): Promise<void>

  public abstract processTrade(
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ): void

  private checkInDynamicRange(symbol: string, price: number): boolean {
    const { settings } = this
    if (!settings.useDynamicPriceFilter) {
      return true
    }

    const overValue =
      parseFloat(settings.dynamicPriceFilterOverValue || '') ||
      parseFloat(settings.dynamicPriceFilterDeviation || '') ||
      0
    const underValue =
      parseFloat(settings.dynamicPriceFilterUnderValue || '') ||
      parseFloat(settings.dynamicPriceFilterDeviation || '') ||
      0
    if (
      isNaN(overValue) ||
      !isFinite(overValue) ||
      isNaN(underValue) ||
      !isFinite(underValue)
    ) {
      return true
    }
    if (Strategy.getDealsCount('open', symbol) === 0) {
      return true
    }
    const lastData = Strategy.lastPricesPerSymbol.get(symbol)
    if (!lastData) {
      return true
    }
    const latestPrice = price
    // 1.12.0 (spec 139 §3.2.4): a position measures from its LAST ENTRY's
    // fill, never from its average, whatever the price type setting says
    const singlePosition = this.singlePosition
    const referencePrice =
      !singlePosition &&
      settings.dynamicPriceFilterPriceType ===
        DynamicPriceFilterPriceTypeEnum.avg
        ? lastData.avg
        : lastData.entry
    const calculatedOverValue =
      referencePrice + (referencePrice * overValue) / 100
    const calculatedUnderValue =
      referencePrice - (referencePrice * underValue) / 100
    if (settings.useNoOverlapDeals && !singlePosition) {
      const openDeals = Strategy.getDeals('open', symbol)
      if (openDeals.length > 0) {
        const ranges = openDeals.map((d) => ({
          start:
            (settings.dynamicPriceFilterPriceType ===
            DynamicPriceFilterPriceTypeEnum.avg
              ? d.avgPrice
              : d.startPrice) *
            (this.long
              ? settings.dynamicPriceFilterDirection ===
                  DynamicPriceFilterDirectionEnum.over ||
                settings.dynamicPriceFilterDirection ===
                  DynamicPriceFilterDirectionEnum.overAndUnder
                ? 1 + overValue / 100
                : 1
              : settings.dynamicPriceFilterDirection ===
                    DynamicPriceFilterDirectionEnum.under ||
                  settings.dynamicPriceFilterDirection ===
                    DynamicPriceFilterDirectionEnum.overAndUnder
                ? 1 - underValue / 100
                : 1) /* d.startPrice */,
          end:
            /*  ([...d.initialOrders].sort((a, b) =>
              this.long ? a.price - b.price : b.price - a.price,
            )?.[0]?.price || d.startPrice) */ (settings.dynamicPriceFilterPriceType ===
            DynamicPriceFilterPriceTypeEnum.avg
              ? d.avgPrice
              : d.startPrice) *
            (this.long
              ? settings.dynamicPriceFilterDirection ===
                  DynamicPriceFilterDirectionEnum.under ||
                settings.dynamicPriceFilterDirection ===
                  DynamicPriceFilterDirectionEnum.overAndUnder
                ? 1 - underValue / 100
                : 1
              : settings.dynamicPriceFilterDirection ===
                    DynamicPriceFilterDirectionEnum.over ||
                  settings.dynamicPriceFilterDirection ===
                    DynamicPriceFilterDirectionEnum.overAndUnder
                ? 1 + overValue / 100
                : 1),
        }))
        /* const orders = this.botFunctions
          .get(symbol)
          ?.createOrders(
            this.usdRateQuote.get(symbol) ?? 0,
            price,
            true,
            undefined,
            undefined,
            this.getBalances(symbol),
            true,
            [],
            true,
          )
          ?.filter((o) => o.type === DCAOrderTypeEnum.dca)
        const currentDealPrice =
          orders?.sort((a, b) =>
            this.long ? a.price - b.price : b.price - a.price,
          )?.[0]?.price || price */
        const currentRange = {
          start: price,
          end: price /* +currentDealPrice */,
        }
        const isCurrentDealRangeIsInRanges = ranges.some((r) => {
          const isInRange = this.long
            ? (currentRange.start <= r.start && currentRange.start >= r.end) ||
              (currentRange.end <= r.start && currentRange.end >= r.end)
            : (currentRange.start >= r.start && currentRange.start <= r.end) ||
              (currentRange.end >= r.start && currentRange.end <= r.end)
          return isInRange
        })
        if (isCurrentDealRangeIsInRanges) {
          return false
        }
      }
    }
    if (
      settings.dynamicPriceFilterDirection ===
        DynamicPriceFilterDirectionEnum.overAndUnder ||
      !settings.dynamicPriceFilterDirection
    ) {
      return (
        latestPrice > calculatedOverValue || latestPrice < calculatedUnderValue
      )
    } else if (
      settings.dynamicPriceFilterDirection ===
      DynamicPriceFilterDirectionEnum.over
    ) {
      return latestPrice > calculatedOverValue
    } else if (
      settings.dynamicPriceFilterDirection ===
      DynamicPriceFilterDirectionEnum.under
    ) {
      return latestPrice < calculatedUnderValue
    }
    return false
  }

  public checkInRange(symbol: string, price: number, time: number) {
    const {
      maxOpenDeal,
      minOpenDeal,
      useMulti,
      useStaticPriceFilter,
      useDynamicPriceFilter,
    } = this.settings
    if (useMulti && !useDynamicPriceFilter) {
      return true
    }
    const dynamic = this.checkInDynamicRange(symbol, price)
    let staticResult = true
    if (useStaticPriceFilter) {
      if (maxOpenDeal || minOpenDeal) {
        if (maxOpenDeal && !minOpenDeal) {
          staticResult = price <= +maxOpenDeal
        }
        if (minOpenDeal && !maxOpenDeal) {
          staticResult = price >= +minOpenDeal
        }
        if (maxOpenDeal && minOpenDeal) {
          staticResult = price >= +minOpenDeal && price <= +maxOpenDeal
        }
      }
    }
    const result = dynamic && staticResult
    const last = Strategy.workingShift[Strategy.workingShift.length - 1]
    /* const notSetRange =
      useDynamicPriceFilter &&
      !useStaticPriceFilter &&
      (dynamic || (!dynamic && Strategy.getDealsCount('open', symbol) > 0)) */
    if (
      !staticResult &&
      Strategy.workingShift.length > 0 &&
      !Strategy.rangeStatus /* &&
      !notSetRange */
    ) {
      if (!last.end) {
        last.end = time
        Strategy.workingShift = [
          ...Strategy.workingShift.filter((ws) => ws.start !== last.start),
          last,
        ]
      }
      Strategy.rangeStatus = true
    }
    if (staticResult && Strategy.rangeStatus) {
      Strategy.rangeStatus = false
      if (last.end) {
        Strategy.workingShift.push({ start: time })
      }
    }
    return result
  }

  private setDeal(deal: Deal, status: Deal['status'], symbol: string) {
    if (!symbol) {
      return
    }
    const getBySymbol = Strategy.dealsBySymbolsStatusId.get(symbol)
    if (!getBySymbol) {
      Strategy.dealsBySymbolsStatusId.set(
        symbol,
        new Map().set(status, new Map().set(deal.id, deal)),
      )
      return
    }
    const getDeals = getBySymbol.get(status)
    if (!getDeals) {
      getBySymbol.set(status, new Map().set(deal.id, deal))
      return
    }
    getDeals.set(deal.id, deal)
  }

  static getDeals(status?: Deal['status'], symbol?: string): Deal[] {
    if (!status) {
      const d: Deal[] = []
      if (!symbol) {
        for (const [, k] of Strategy.dealsBySymbolsStatusId.entries()) {
          for (const [, deal] of k.entries()) {
            d.push(...Array.from(deal.values()))
          }
        }
      } else {
        for (const [, deal] of (
          Strategy.dealsBySymbolsStatusId.get(symbol) ??
          new Map<string, Map<string, Deal>>()
        ).entries()) {
          d.push(...Array.from(deal.values()))
        }
      }
      return d
    }
    if (symbol) {
      const getBySymbol = Strategy.dealsBySymbolsStatusId.get(symbol)
      if (!getBySymbol) {
        return []
      }
      const getByStatus = getBySymbol.get(status)
      if (!getByStatus) {
        return []
      }
      return Array.from(getByStatus.values())
    }
    const d: Deal[] = []
    for (const [, k] of Strategy.dealsBySymbolsStatusId.entries()) {
      for (const deal of (k.get(status) ?? new Map<string, Deal>()).values()) {
        d.push(deal)
      }
    }
    return d
  }

  static getDealsCount(status?: Deal['status'], symbol?: string): number {
    if (!status) {
      if (!symbol) {
        return Strategy.dealsBySymbolsStatusId.size
      } else {
        const deals = Strategy.dealsBySymbolsStatusId.get(symbol)
        return (
          (deals?.get('open')?.size || 0) + (deals?.get('closed')?.size || 0)
        )
      }
    }
    if (symbol) {
      const getBySymbol = Strategy.dealsBySymbolsStatusId.get(symbol)
      if (!getBySymbol) {
        return 0
      }
      const getByStatus = getBySymbol.get(status)
      if (!getByStatus) {
        return 0
      }
      return getByStatus.size
    }
    let sum = 0
    for (const [, k] of Strategy.dealsBySymbolsStatusId.entries()) {
      sum += k.get(status)?.size || 0
    }
    return sum
  }

  private removeDeal(id: string, status: Deal['status'], symbol: string) {
    const getBySymbol = Strategy.dealsBySymbolsStatusId.get(symbol)
    if (!getBySymbol) {
      return
    }
    const getDeals = getBySymbol.get(status)
    if (!getDeals) {
      return
    }
    getDeals.delete(id)
  }

  private processDealCloseFromMap(deal: Deal) {
    this.removeDeal(deal.id, 'open', deal.symbol.pair)
    this.setDeal(deal, 'closed', deal.symbol.pair)
  }

  private checkMaxDealsPerPair(symbol: string) {
    if (this.singlePosition) {
      // 1.12.0 (spec 139 §2.3.2): one deal per pair by definition — a pair
      // that holds a position routes to an entry before this is asked
      return true
    }
    if (this.useMaxDealsPerSymbolOverAndUnder) {
      const deals = Strategy.getDeals('open', symbol)
      if (!deals.length) {
        return true
      }
      const firstDeal = deals.sort((a, b) => a.startTime - b.startTime)[0]
      if (!firstDeal) {
        return true
      }
      const overDeals = deals.filter(
        (d) => d.id !== firstDeal.id && d.startPrice >= firstDeal.startPrice,
      )
      const underDeals = deals.filter(
        (d) => d.id !== firstDeal.id && d.startPrice < firstDeal.startPrice,
      )
      const maxDealsOver = +(this.settings.maxDealsOverPerSymbol || '1') || 1
      const maxDealsUnder = +(this.settings.maxDealsUnderPerSymbol || '1') || 1
      const latestPrice = Strategy.lastPrice.get(symbol)
      if (!latestPrice) {
        return false
      }
      const isGoingToBeOver = latestPrice >= firstDeal.startPrice
      if (isGoingToBeOver) {
        if (overDeals.length < maxDealsOver) {
          return true
        } else {
          return false
        }
      } else {
        if (underDeals.length < maxDealsUnder) {
          return true
        } else {
          return false
        }
      }
    }
    const { useMulti, maxDealsPerPair } = this.settings
    if (useMulti && maxDealsPerPair && maxDealsPerPair !== '') {
      const max = +maxDealsPerPair
      if (!isNaN(max) && max >= 0) {
        const symbolDealsLength = Strategy.getDealsCount('open', symbol)
        if (symbolDealsLength < max) {
          return true
        }
        return false
      }
    }
    return true
  }

  get useMaxDealsOverAndUnder() {
    return (
      !this.settings.useMulti &&
      this.settings.useDynamicPriceFilter &&
      this.settings.dynamicPriceFilterDirection ===
        DynamicPriceFilterDirectionEnum.overAndUnder &&
      this.settings.useSeparateMaxDealsOverAndUnder
    )
  }
  get useMaxDealsPerSymbolOverAndUnder() {
    return (
      this.settings.useMulti &&
      this.settings.useDynamicPriceFilter &&
      this.settings.dynamicPriceFilterDirection ===
        DynamicPriceFilterDirectionEnum.overAndUnder &&
      this.settings.useSeparateMaxDealsOverAndUnderPerSymbol
    )
  }

  private checkMaxDeals(symbol: string) {
    if (this.useMaxDealsOverAndUnder) {
      const deals = Strategy.getDeals('open', symbol)
      if (!deals.length) {
        return true
      }
      const firstDeal = deals.sort((a, b) => a.startTime - b.startTime)[0]
      if (!firstDeal) {
        return true
      }
      const overDeals = deals.filter(
        (d) => d.id !== firstDeal.id && d.startPrice >= firstDeal.startPrice,
      )
      const underDeals = deals.filter(
        (d) => d.id !== firstDeal.id && d.startPrice < firstDeal.startPrice,
      )
      const maxDealsOver = +(this.settings.maxDealsOver || '1') || 1
      const maxDealsUnder = +(this.settings.maxDealsUnder || '1') || 1
      const latestPrice = Strategy.lastPrice.get(symbol)
      if (!latestPrice) {
        return false
      }
      const isGoingToBeOver = latestPrice >= firstDeal.startPrice
      if (isGoingToBeOver) {
        if (overDeals.length < maxDealsOver) {
          return true
        } else {
          return false
        }
      } else {
        if (underDeals.length < maxDealsUnder) {
          return true
        } else {
          return false
        }
      }
    }
    const { maxNumberOfOpenDeals } = this.settings
    if (maxNumberOfOpenDeals && maxNumberOfOpenDeals !== '') {
      const max = +maxNumberOfOpenDeals
      if (!isNaN(max) && max >= 0) {
        const dealsLength = Strategy.getDealsCount('open')
        if (dealsLength < max) {
          if (this.checkMaxDealsPerPair(symbol)) {
            return true
          }
        }
        return false
      }
    }
    return this.checkMaxDealsPerPair(symbol)
  }

  private checkRiskRewardCondition(
    pair: string,
    price: number,
  ): { tp?: number; sl: number; size: number } | null {
    const {
      riskTpRatio,
      riskSlAmountValue,
      riskSlType,
      riskSlAmountPerc,
      riskMaxPositionSize,
      riskMinPositionSize,
      riskUseTpRatio,
      riskMaxSl,
      riskMinSl,
      rrSlFixedValue,
      rrSlType,
    } = this.settings
    const isRRSLTypeIndicator = rrSlType === RRSlTypeEnum.indicator || !rrSlType
    const isRRSLTypeFixed = rrSlType === RRSlTypeEnum.fixed
    const indicator = isRRSLTypeIndicator
      ? Strategy.indicators.find(
          (i) =>
            i.symbol === pair &&
            i.settings.indicatorAction === IndicatorAction.riskReward,
        )
      : undefined
    if (!indicator && isRRSLTypeIndicator) {
      return null
    }

    const [last] =
      isRRSLTypeIndicator && indicator
        ? [...indicator.data].sort((a, b) => b.time - a.time)
        : []
    if (!last && isRRSLTypeIndicator) {
      return null
    }
    let value = NaN
    if (indicator?.settings) {
      const { type, ppValue, srCrossingValue, bbCrossingValue, stCondition } =
        indicator.settings

      if (type === IndicatorEnum.pp) {
        const data = last.value as PriorPivotResult
        if (ppValue === ppValueEnum.anyH) {
          value = isNaN(data.hh) ? data.lh : data.hh
        }
        if (ppValue === ppValueEnum.hh) {
          value = data.all.hh
        }
        if (ppValue === ppValueEnum.lh) {
          value = data.all.lh
        }
        if (ppValue === ppValueEnum.anyL) {
          value = isNaN(data.ll) ? data.hl : data.ll
        }
        if (ppValue === ppValueEnum.hl) {
          value = data.all.hl
        }
        if (ppValue === ppValueEnum.ll) {
          value = data.all.ll
        }
        if (ppValue === ppValueEnum.anySWH) {
          value = isNaN(data.wh) ? data.sh : data.wh
        }
        if (ppValue === ppValueEnum.wh) {
          value = data.all.wh
        }
        if (ppValue === ppValueEnum.sh) {
          value = data.all.sh
        }
        if (ppValue === ppValueEnum.anySWL) {
          value = isNaN(data.wl) ? data.sl : data.wl
        }
        if (ppValue === ppValueEnum.wl) {
          value = data.all.wl
        }
        if (ppValue === ppValueEnum.sl) {
          value = data.all.sl
        }
      }
      if (type === IndicatorEnum.qfl) {
        const data = last.value as QFLResult
        value = data.base
      }
      if (type === IndicatorEnum.sr) {
        const data = last.value as PivotResult
        value =
          srCrossingValue === SRCrossingEnum.resistance ? data.high : data.low
      }
      if (type === IndicatorEnum.bb || type === IndicatorEnum.kc) {
        const data = last.value as {
          result: BandsResult
          price: number
        }
        value =
          bbCrossingValue === BBCrossingEnum.lower
            ? data.result.lower
            : bbCrossingValue === BBCrossingEnum.middle
              ? data.result.middle
              : data.result.upper
      }
      if (type === IndicatorEnum.ma) {
        const data = last.value as MAResult
        value = data.ma
      }
      if (type === IndicatorEnum.st) {
        const data = last.value as SuperTrendResult
        value =
          stCondition === STConditionEnum.down ? data.all.down : data.all.up
      }
      if (type === IndicatorEnum.psar) {
        const data = last.value as { psar: number; price: number }
        value = data.psar
      }
      if (type === IndicatorEnum.atr) {
        const atrMultiplier = +(indicator?.settings.riskAtrMult ?? '1')
        const data = last.value as number
        value = this.long
          ? price - data * atrMultiplier
          : price + data * atrMultiplier
      }
    }
    if (isRRSLTypeFixed) {
      const sl = +(rrSlFixedValue ?? '-1') / 100
      value = this.long ? price * (1 + sl) : price * (1 - sl)
    }
    if (!isNaN(value)) {
      const symbol = this.symbols.get(pair)
      const precisionPrice = symbol?.priceAssetPrecision
      const precisionQuote = this.precisionQuote.get(pair) ?? 8
      const precisionBase = this.precisionBase.get(pair) ?? 8
      let currentRiskSlPrice = this.math.round(value, precisionPrice)
      const minSl =
        typeof riskMinSl !== 'undefined' && `${riskMinSl}` !== 'null'
          ? Math.abs(+riskMinSl) / 100
          : riskSlType === RiskSlTypeEnum.perc && riskSlAmountPerc
            ? Math.abs(+riskSlAmountPerc) / 100
            : null
      const maxSl = riskMaxSl ? Math.abs(+riskMaxSl) / 100 : 1
      let currentSl = Math.abs((currentRiskSlPrice - price) / price)
      if (minSl && currentSl < minSl) {
        currentSl = minSl * -1
      } else if (maxSl && currentSl > maxSl) {
        currentSl = maxSl * -1
      } else {
        currentSl *= -1
      }
      const riskSlPerc = currentSl
      currentRiskSlPrice = this.math.round(
        price * (1 + riskSlPerc * (this.long ? 1 : -1)),
        symbol?.priceAssetPrecision,
      )
      const rewardTpPerc = Math.abs(riskSlPerc) * +(riskTpRatio ?? '1')
      const rewardTpPrice = this.math.round(
        price * (1 + rewardTpPerc * (this.long ? 1 : -1)),
        precisionPrice,
      )
      const riskPrecision = this.futures
        ? this.coinm
          ? precisionBase
          : precisionQuote
        : this.long
          ? precisionQuote
          : precisionBase

      let riskBalance = symbol
        ? +(
            this.getBalances(symbol.pair)?.find(
              (s) =>
                s.asset ===
                (this.futures
                  ? this.coinm
                    ? symbol.baseAsset.name
                    : symbol.quoteAsset.name
                  : this.long
                    ? symbol.quoteAsset.name
                    : symbol.baseAsset.name),
            )?.free || '0'
          )
        : 0

      if ((riskBalance ?? 0) < 0) {
        return null
      }
      if (!riskBalance) {
        riskBalance =
          ((this.futures
            ? this.coinm
              ? symbol?.baseAsset.minAmount
              : symbol?.quoteAsset.minAmount
            : this.long
              ? symbol?.quoteAsset.minAmount
              : symbol?.baseAsset.minAmount) ?? 0) * 10
      }
      const riskSize = this.math.round(
        riskSlType === RiskSlTypeEnum.fixed
          ? +(riskSlAmountValue ?? 0)
          : (riskBalance ?? 0) * (+(riskSlAmountPerc ?? '1') / 100),
        riskPrecision + 2,
      )
      const positionSize =
        riskSlPerc >= 0 || riskSize === 0
          ? 0
          : this.math.round(
              riskSize / Math.abs(riskSlPerc) / this.leverage,
              riskPrecision,
            )
      if (positionSize <= 0) {
        return null
      }
      let min = +(riskMinPositionSize ?? '0')
      if (min === -1) {
        min = 0
      }
      let max = +(riskMaxPositionSize ?? '0')
      if (max === -1 || max === 0) {
        max = Infinity
      }
      if (positionSize < min || positionSize > max) {
        return null
      }
      if (positionSize > riskBalance) {
        Strategy.messages.push(fundsWarning)
      }
      return {
        size: positionSize,
        sl: currentRiskSlPrice,
        tp: riskUseTpRatio ? rewardTpPrice : undefined,
      }
    }
    return null
  }

  get scaleAr() {
    return (
      (this.settings.dcaCondition === DCAConditionEnum.percentage ||
        !this.settings.dcaCondition) &&
      [ScaleDcaTypeEnum.adr, ScaleDcaTypeEnum.atr].includes(
        this.settings.scaleDcaType ?? ScaleDcaTypeEnum.percentage,
      ) &&
      this.settings.useDca
    )
  }

  /** 1.12.0 — single position per pair is in force (DCA only, not combo). */
  /**
   * Spec 408 §4.1 — the base order trails (`entryExecution.trail`). Not on
   * combo bots (§2.4).
   */
  get entryTrailOn(): boolean {
    return !Strategy.combo && isTrailOn(this.settings.entryExecution)
  }

  /**
   * Spec 408 §4.2 — DCA orders trail (`dcaExecution.trail`). Not on combo
   * bots (§2.4).
   */
  get dcaTrailOn(): boolean {
    return (
      !Strategy.combo &&
      !!this.settings.useDca &&
      isTrailOn(this.settings.dcaExecution)
    )
  }

  get singlePosition(): boolean {
    return singlePositionActive(this.settings, Strategy.combo)
  }

  /**
   * 1.12.0 — how many entries the modelled budget provisions per position: the
   * entry limit, or 1 (the base order) when there is none.
   */
  get positionBudgetEntries(): number {
    return this.singlePosition
      ? Math.max(1, maxPositionEntriesOf(this.settings.maxPositionEntries))
      : 1
  }

  get tpAr() {
    return (
      this.settings.dealCloseCondition === CloseConditionEnum.dynamicAr &&
      this.settings.useTp
    )
  }

  get baseSlOn() {
    if (Strategy.combo) {
      return BaseSlOnEnum.avg
    }
    if (this.settings.trailingSl || this.settings.moveSL) {
      return BaseSlOnEnum.avg
    }
    return this.settings.baseSlOn ?? BaseSlOnEnum.avg
  }

  get slAr() {
    return (
      this.settings.dealCloseConditionSL === CloseConditionEnum.dynamicAr &&
      this.settings.useSl
    )
  }

  private getDynamicLevels(pair: string): DynamicArPrices[] {
    if (!this.scaleAr && !this.tpAr && !this.slAr) {
      return []
    }
    const indicators = Strategy.indicators.filter(
      (i) =>
        i.symbol === pair &&
        ((this.scaleAr &&
          i.settings.indicatorAction === IndicatorAction.startDca) ||
          (this.tpAr &&
            i.settings.indicatorAction === IndicatorAction.closeDeal &&
            i.settings.section !== IndicatorSection.sl) ||
          (this.slAr &&
            i.settings.indicatorAction === IndicatorAction.closeDeal &&
            i.settings.section === IndicatorSection.sl)),
    )
    const result: DynamicArPrices[] = []
    for (const i of indicators) {
      if (!i.data || !i.data.length) {
        continue
      }
      const id = i.id.split('@')[0]
      if (!id) {
        continue
      }
      const [last] = [...i.data].sort((a, b) => b.time - a.time)

      result.push({ id, value: last.value as number })
    }
    if (indicators.length !== result.length) {
      return []
    }
    return result
  }

  private convertCooldown(interval?: number, units?: CooldownUnits) {
    if (!interval || !units) {
      return 0
    }
    return (
      interval *
      (units === CooldownUnits.seconds
        ? 1000
        : units === CooldownUnits.minutes
          ? 60 * 1000
          : units === CooldownUnits.hours
            ? 60 * 60 * 1000
            : 24 * 60 * 60 * 1000)
    )
  }

  private checkCooldownStart(time: number, symbol: string) {
    if (this.settings.cooldownAfterDealStart && this.settings.useCooldown) {
      const cooldownAfterDealStartOption =
        this.settings.cooldownAfterDealStartOption && this.settings.useMulti
          ? this.settings.cooldownAfterDealStartOption
          : CooldownOptionsEnum.bot
      const lastTime =
        cooldownAfterDealStartOption === CooldownOptionsEnum.bot
          ? Strategy.lastOpenedDeal
          : (Strategy.lastOpenedDealPerSymbol.get(symbol) ?? 0)
      return (
        time - lastTime >=
        this.convertCooldown(
          this.settings.cooldownAfterDealStartInterval,
          this.settings.cooldownAfterDealStartUnits,
        )
      )
    }
    return true
  }

  private checkCooldownStop(time: number, symbol: string) {
    if (this.settings.cooldownAfterDealStop && this.settings.useCooldown) {
      const cooldownAfterDealStartOption =
        this.settings.cooldownAfterDealStopOption && this.settings.useMulti
          ? this.settings.cooldownAfterDealStopOption
          : CooldownOptionsEnum.bot
      const trigger = this.settings.cooldownAfterDealStopTrigger
      const conditional =
        trigger === CooldownStopTriggerEnum.sl ||
        trigger === CooldownStopTriggerEnum.loss
      // A conditional trigger measures from the last close that matched it,
      // so a winning close inside the cooldown does not lift it early.
      const lastTime =
        cooldownAfterDealStartOption === CooldownOptionsEnum.bot
          ? conditional
            ? (Strategy.lastClosedDealByTrigger.get(trigger) ?? 0)
            : Strategy.lastClosedDeal
          : conditional
            ? (Strategy.lastClosedDealByTriggerPerSymbol
                .get(trigger)
                ?.get(symbol) ?? 0)
            : (Strategy.lastClosedDealPerSymbol.get(symbol) ?? 0)
      return (
        time - lastTime >=
        this.convertCooldown(
          this.settings.cooldownAfterDealStopInterval,
          this.settings.cooldownAfterDealStopUnits,
        )
      )
    }
    return true
  }

  get leverage() {
    return this.settings.futures
      ? this.settings.marginType !== BotMarginTypeEnum.inherit
        ? (this.settings.leverage ?? 1)
        : 1
      : 1
  }

  get futures() {
    return this.settings.futures
  }

  get coinm() {
    return this.settings.coinm
  }

  private updatePositionWithOrder(order: DCAGrid, s: string) {
    if (!order) {
      return
    }
    if (this.futures) {
      let position = Strategy.position.get(s)
      if (!position) {
        position = Strategy.emptyPositon
      }
      const margin = order.qty
      const sameDirection =
        (position.side === PositionSide.LONG &&
          order.side === BotOrderSideEnum.buy) ||
        (position.side === PositionSide.SHORT &&
          order.side === BotOrderSideEnum.sell)
      const liquidationPrice = (entryPrice: number, pos: PositionSide) =>
        entryPrice *
        (this.leverage > 1
          ? 1 + (1 / this.leverage) * (pos === PositionSide.LONG ? -1 : 1) /* *
              (1 + this.userFee * (position === PositionSide.LONG ? 1 : -1)) */
          : pos === PositionSide.LONG
            ? this.userFee
            : // a 1x short's margin is its whole notional: it is gone when the price doubles
              2)

      if (sameDirection || position.qty === 0) {
        const entryPrice =
          (position.qty * position.entryPrice + order.qty * order.price) /
          (position.qty + order.qty)
        const side = this.long ? PositionSide.LONG : PositionSide.SHORT
        position = {
          side,
          qty: position.qty + margin,
          entryPrice,
          liquidationPrice: liquidationPrice(entryPrice, side),
        }
      } else {
        const diff = position.qty - order.qty
        if (Math.abs(diff) <= Number.EPSILON) {
          position = Strategy.emptyPositon
        } else if (diff < 0) {
          const side =
            position.side === PositionSide.SHORT
              ? PositionSide.LONG
              : PositionSide.SHORT
          position = {
            qty: -diff,
            entryPrice: order.price,
            side,
            liquidationPrice: liquidationPrice(order.price, side),
          }
        } else {
          position.qty -= margin
        }
      }
      Strategy.position.set(s, position)
    }
  }

  private generateGridsOnPrice(
    minigrid: Minigrid,
    price: number,
    side: BotOrderSideEnum,
    s: string,
  ) {
    const { long, settings, symbols } = this
    const symbol = symbols.get(s)
    const botFunctions = this.botFunctions.get(s)
    if (!symbol || !botFunctions) {
      return []
    }
    const {
      settings: {
        lowPrice,
        topPrice,
        budget,
        levels,
        sellDisplacement,
        profitCurrency,
        orderFixedIn,
      },
    } = minigrid
    const gridSettings = {
      lowPrice: `${lowPrice}`,
      topPrice: `${topPrice}`,
      budget: `${budget}`,
      levels: `${levels}`,
      useStartPrice: false,
      startPrice: undefined,
      updatedBudget: true,
      forceLocal: false,
      symbol,
      _lastPrice: price,
      userFee: this.userFee,
      sellDisplacement: `${sellDisplacement}`,
      gridType: 'arithmetic' as const,
      initialPrice: long ? lowPrice : topPrice,
      futures: !!settings.futures,
      profitCurrency,
      orderFixedIn,
      coinm: !!settings.coinm,
      futuresStrategy: long
        ? FuturesStrategyEnum.long
        : FuturesStrategyEnum.short,
      useOrderInAdvance: false,
      combo: true,
      _side: side,
    }
    const feeOrder = settings.futures
      ? undefined
      : typeof settings.feeOrder !== 'undefined' && settings.feeOrder
        ? false
        : undefined
    const key = `${JSON.stringify(
      gridSettings,
    )}, ${true}, ${false}, ${!long}, ${feeOrder}, ${true}`
    const local = this.gridsOnPrice.get(key)
    const grids: DCAGrid[] = (
      local ??
      botFunctions.utils.createGridOrders(
        gridSettings,
        true,
        false,
        !long,
        feeOrder,
        true,
      )
    ).map((g) => ({
      ...g,
      type: DCAOrderTypeEnum.grid,
      relatedTo: minigrid.dcaOrderId,
      minigridId: minigrid.id,
      id: !!local ? botFunctions.utils.id(20) : g.id,
    }))
    if (!local) {
      this.gridsOnPrice.set(key, grids)
    }
    return grids
  }

  private createMinigrid(
    deal: Deal,
    startOrder: FullGrid,
    lockClose: boolean,
    s: string,
    _initialPrice?: number,
  ): Minigrid | undefined {
    const symbol = this.symbols.get(s)
    if (!symbol) {
      return
    }
    const { settings, userFee, long } = this
    const price = deal.startPrice
    const startPrice = startOrder.price
    const initialPrice = _initialPrice ?? startPrice
    const baseOrder = startOrder.type === DCAOrderTypeEnum.bo
    const stepScale = parseFloat(settings.stepScale)
    const stepVal = startOrder.levelNumber
      ? stepScale ** (startOrder.levelNumber - 1)
      : 1
    const gridStep =
      (baseOrder
        ? price * (+(settings.baseStep ?? settings.step) / 100)
        : price * (+settings.step / 100)) * stepVal
    const lowPrice = this.long ? startPrice : startPrice - gridStep
    const topPrice = this.long ? startPrice + gridStep : startPrice
    const levels = Math.floor(
      +(baseOrder
        ? (settings.baseGridLevels ?? settings.gridLevel ?? '1')
        : (settings.gridLevel ?? '1')),
    )
    const fee = userFee
    const sellDisplacement = fee * 2 * 100
    const profitCurrency = settings.futures ? 'quote' : settings.profitCurrency
    const orderFixedIn = settings.futures
      ? settings.coinm
        ? ('quote' as const)
        : ('base' as const)
      : settings.profitCurrency === 'quote'
        ? ('base' as const)
        : ('quote' as const)
    let asset = {
      base: 0,
      quote: 0,
    }
    const time = startOrder.filledTime ?? +new Date()
    const budget =
      startOrder.minigridBudget ?? startOrder.qty * startOrder.price
    let minigrid: Minigrid = {
      filledBase: 0,
      filledQuote: 0,
      notUsedFilledOrders: [],
      symbol,
      initialOrders: [],
      filledOrders: [],
      activeOrders: [],
      id: this.botFunctions.values().next().value?.utils.id(20) ?? 'unknown',
      dealId: deal.id,
      dcaOrderId: startOrder.id,
      grids: { buy: 0, sell: 0 },
      status: 'open',
      initialBalances: asset,
      currentBalances: asset,
      initialPrice: initialPrice,
      lastPrice: initialPrice,
      lastSide: startOrder.side,
      profit: {
        total: 0,
        totalUsd: 0,
      },
      avgPrice: initialPrice,
      createTime: time,
      updateTime: time,
      assets: { used: asset, required: asset },
      settings: {
        topPrice,
        lowPrice,
        levels,
        budget,
        sellDisplacement,
        profitCurrency,
        orderFixedIn,
        step: deal.step,
      },
      transactions: {
        buy: 0,
        sell: 0,
      },
      lockClose,
    }
    const allOrders = this.generateGridsOnPrice(
      minigrid,
      _initialPrice ?? (long ? lowPrice : topPrice),
      BotOrderSideEnum.buy,
      symbol.pair,
    )
    const buys = allOrders.filter((g) => g.side === BotOrderSideEnum.buy)
    const sells = allOrders.filter((g) => g.side === BotOrderSideEnum.sell)
    const base = sells.reduce((acc, o) => acc + o.qty, 0)
    const quote = buys.reduce((acc, o) => acc + o.qty * o.price, 0)
    asset = {
      base,
      quote,
    }
    minigrid = {
      ...minigrid,
      initialOrders: allOrders,
      activeOrders: allOrders,
      grids: { buy: buys.length, sell: sells.length },
      initialBalances: asset,
      currentBalances: asset,
      assets: { used: asset, required: asset },
    }
    return minigrid
  }

  private getSlHistoryLine(
    deal: Deal,
    startTime?: number,
  ): Deal['ordersHistory'] {
    const botFunctions = this.botFunctions.get(deal.symbol.pair)
    if (!botFunctions) {
      return []
    }
    const trailing = this.dealTrailing(deal, botFunctions)
    if (
      this.dealSettings(deal).useSl &&
      this.dealSettings(deal).dealCloseConditionSL === CloseConditionEnum.tp
    ) {
      if (
        !trailing.sl &&
        !this.settings.useMultiSl &&
        typeof deal.slPerc !== 'undefined'
      ) {
        const price =
          (this.dealBaseSlOn(deal) === BaseSlOnEnum.avg
            ? deal.avgPrice
            : deal.startPrice) *
          (1 - (deal.slPerc * -1 - this.userFee * 2) * (this.long ? 1 : -1))
        return [
          {
            qty: 0,
            price,
            side: this.long ? BotOrderSideEnum.sell : BotOrderSideEnum.buy,
            id: botFunctions.utils.id(10),
            startTime: startTime ?? deal.startTime,
            slLine: true,
            dealId: deal.id,
          },
        ]
      }
      if (
        (trailing.sl || trailing.tp) &&
        !this.settings.useMultiSl &&
        typeof deal.slPerc !== 'undefined'
      ) {
        const price = deal.trailingLevel
          ? deal.trailingLevel
          : deal.avgPrice *
            (1 - deal.slPerc * -1 * (this.long ? 1 : -1) - this.userFee * 2)
        return [
          {
            qty: 0,
            price,
            side: this.long ? BotOrderSideEnum.sell : BotOrderSideEnum.buy,
            id: botFunctions.utils.id(10),
            startTime: startTime ?? deal.startTime,
            slLine: true,
            dealId: deal.id,
          },
        ]
      }
      if (this.settings.useMultiSl) {
        return this.getTP(deal, undefined, undefined, true).map((o) => ({
          qty: 0,
          price: o.price,
          side: o.side,
          id: botFunctions.utils.id(10),
          startTime: startTime ?? deal.startTime,
          slLine: true,
          dealId: deal.id,
        }))
      }
    }
    return []
  }

  /**
   * budget cap: the budget row (asset and passed amount) a new order of
   * this bot spends from, or null when no budget applies.
   */
  private budgetRow(s: string): { asset: string; amount: number } | null {
    if (!this.enforceBalances || Strategy.combo || this.futures) {
      return null
    }
    const symbol = this.symbols.get(s)
    if (!symbol) {
      return null
    }
    // spot: a long buys with quote, a short sells base
    const asset = this.long ? symbol.quoteAsset.name : symbol.baseAsset.name
    const row = (this.balances ?? []).find((b) => b.asset === asset)
    if (!row) {
      return null
    }
    return { asset, amount: +(row.free ?? '0') }
  }

  /**
   * budget cap: free budget = passed amount + profit kept in that
   * asset - what every open deal spending the same asset holds.
   */
  private budgetFree(s: string): number | null {
    const row = this.budgetRow(s)
    if (!row) {
      return null
    }
    const profitInAsset = this.long ? !this.profitBase : this.profitBase
    let held = 0
    for (const d of Strategy.getDeals('open')) {
      const spends = this.long
        ? d.symbol.quoteAsset.name
        : d.symbol.baseAsset.name
      if (spends !== row.asset) {
        continue
      }
      const u = this.getUsage(d).current
      held += this.long ? u.quote : u.base
    }
    return (
      row.amount +
      (profitInAsset ? Strategy.totalProfit - Strategy.totalProfitOther : 0) -
      held
    )
  }

  /** budget cap: what an order takes from the budget */
  private budgetNeed(o: DCAGrid) {
    // a long pays price * qty plus the fee in quote, a short sells qty base
    return this.long ? o.qty * o.price * (1 + this.userFee) : o.qty
  }

  private getBalances(s: string): Asset[] | null | undefined {
    const symbol = this.symbols.get(s)
    if (!symbol) {
      return this.balances
    }
    if (Strategy.balanceUsd === 0) {
      return this.balances
    }

    const asset = this.futures
      ? this.coinm
        ? symbol.baseAsset.name
        : symbol.quoteAsset.name
      : this.long
        ? symbol.quoteAsset.name
        : symbol.baseAsset.name
    const balanceAsset = (this.balances ?? []).find((b) => b.asset === asset)
    const balanceItem = +(balanceAsset?.free ?? '0')
    // profit taken in the pair's other currency does not fund new deals
    const ownProfit = Strategy.totalProfit - Strategy.totalProfitOther
    const fullBalance = balanceItem + ownProfit
    const free = this.futures
      ? fullBalance
      : this.long
        ? balanceItem + ownProfit * (this.profitBase ? 0 : 1)
        : balanceItem + ownProfit * (this.profitBase ? 1 : 0)
    const balance = {
      asset,
      free: `${free}`,
      locked: balanceAsset?.locked ?? '0',
    }
    if (+balance.free < 0) {
      Strategy.messages.push(fundsWarning)
    }
    return this.balances
      ? this.balances.filter((b) => b.asset !== asset).concat(balance)
      : [balance]
  }

  private checkCloseAfterX() {
    if (Strategy.edge) {
      return true
    }
    if (this.settings.useBotController) {
      let close = false
      if (this.settings.useCloseAfterXloss && this.settings.closeAfterXloss) {
        const d = Strategy.getDeals('closed').filter(
          (_d) => _d.profit.totalUsd <= 0,
        ).length
        close = !(d < +this.settings.closeAfterXloss)
      }
      if (
        this.settings.useCloseAfterXwin &&
        this.settings.closeAfterXwin &&
        !close
      ) {
        const d = Strategy.getDeals('closed').filter(
          (_d) => _d.profit.totalUsd > 0,
        ).length
        close = !(d < +this.settings.closeAfterXwin)
      }
      if (
        this.settings.useCloseAfterXprofit &&
        this.settings.closeAfterXprofitCond &&
        this.settings.closeAfterXprofitValue &&
        !close
      ) {
        const val = Strategy.totalProfitUsd
        close = !(this.settings.closeAfterXprofitCond ===
        IndicatorStartConditionEnum.gt
          ? val < +this.settings.closeAfterXprofitValue
          : val > +this.settings.closeAfterXprofitValue)
      }
      const consecutiveWinTarget =
        this.settings.useCloseAfterXconsecutiveWin &&
        this.settings.closeAfterXconsecutiveWin
          ? +this.settings.closeAfterXconsecutiveWin
          : 0
      const consecutiveLossTarget =
        this.settings.useCloseAfterXconsecutiveLoss &&
        this.settings.closeAfterXconsecutiveLoss
          ? +this.settings.closeAfterXconsecutiveLoss
          : 0
      if ((consecutiveWinTarget || consecutiveLossTarget) && !close) {
        const outcomes = closedOutcomesNewestFirst(Strategy.getDeals('closed'))
        close =
          hasConsecutiveStreak(outcomes, true, consecutiveWinTarget) ||
          hasConsecutiveStreak(outcomes, false, consecutiveLossTarget)
      }
      if (this.settings.useCloseAfterX && this.settings.closeAfterX && !close) {
        close = !(Strategy.getDealsCount('closed') < +this.settings.closeAfterX)
      }
      if (
        this.settings.useCloseAfterXopen &&
        this.settings.closeAfterXopen &&
        !close
      ) {
        close = !(Strategy.getDealsCount() < +this.settings.closeAfterXopen)
      }
      return !close
    }
    return true
  }

  private calculateCompoundReduce(initialOrders: DCAGrid[]): Sizes | null {
    const use =
      [OrderSizeTypeEnum.base, OrderSizeTypeEnum.quote].includes(
        this.settings.orderSizeType,
      ) &&
      ((this.settings.strategy === StrategyEnum.long &&
        this.settings.profitCurrency === 'quote') ||
        (this.settings.strategy === StrategyEnum.short &&
          this.settings.profitCurrency === 'base') ||
        this.settings.futures) &&
      (this.settings.useRiskReduction || this.settings.useReinvest)
    if (!use) {
      return null
    }
    /* const findLastDeal = Strategy.getDeals('closed').sort(
      (a, b) => (b.closedTime ?? 0) - (a.closedTime ?? 0),
    )[0]
    if (!findLastDeal) {
      return null
    }

    if (
      (findLastDeal.profit.totalUsd > 0 && !this.settings.useReinvest) ||
      (findLastDeal.profit.totalUsd < 0 && !this.settings.useRiskReduction)
    ) {
      return null
    } */

    // only the share in the traded currency is reinvested; a loss is whole
    const total = Strategy.totalProfit
    const profit =
      total > 0
        ? Math.max(0, Math.min(total, total - Strategy.totalProfitOther))
        : total

    if (
      (profit > 0 && !this.settings.useReinvest) ||
      (profit < 0 && !this.settings.useRiskReduction)
    ) {
      return null
    }

    let maxDeals = +(this.settings.maxNumberOfOpenDeals ?? '0')
    if (!maxDeals || maxDeals <= 0) {
      if (this.settings.useMulti) {
        const maxDealsPerPair = +(this.settings.maxDealsPerPair ?? '0')
        if (!maxDealsPerPair || maxDealsPerPair <= 0) {
          maxDeals = 1
        } else {
          maxDeals = Math.max(1, maxDealsPerPair * this.settings.pair.length)
        }
      }
    }

    const toUse =
      (profit *
        (this.settings.useReinvest
          ? +(this.settings.reinvestValue ?? '50') / 100
          : +(this.settings.riskReductionValue ?? '50') / 100)) /
      maxDeals

    const orders = initialOrders.filter(
      (o) =>
        o.type && [DCAOrderTypeEnum.bo, DCAOrderTypeEnum.dca].includes(o.type),
    )

    const baseOrder = orders.find((o) => o.type === DCAOrderTypeEnum.bo)

    if (!baseOrder) {
      return null
    }

    const totalOrders = orders.reduce((acc, v) => acc + v.qty, 0)

    const sizes: Sizes = {
      base:
        (baseOrder.qty / totalOrders) *
        (toUse *
          (this.settings.profitCurrency === 'base' ? 1 : 1 / baseOrder.price)),
      dca: orders
        .filter((o) => o.type === DCAOrderTypeEnum.dca)
        .map(
          (o) =>
            (o.qty / totalOrders) *
            (toUse *
              (this.settings.profitCurrency === 'base' ? 1 : 1 / o.price)),
        ),
    }

    return sizes
  }

  private checkStartStopPrice(price: number, high: number, low: number) {
    if (
      this.settings.botStart === BotStartTypeEnum.price &&
      Strategy.status === 'open'
    ) {
      if (
        this.settings.stopBotPriceValue &&
        this.settings.stopBotPriceCondition
      ) {
        Strategy.preventOpen =
          this.settings.stopBotPriceCondition === IndicatorStartConditionEnum.gt
            ? Math.max(price, high, low) > +this.settings.stopBotPriceValue
            : Math.min(price, high, low) < +this.settings.stopBotPriceValue
        if (Strategy.preventOpen) {
          Strategy.status =
            this.settings.stopStatus === 'monitoring' ? 'monitoring' : 'closed'
        }
      }
    }
    if (
      this.settings.botActualStart === BotStartTypeEnum.price &&
      Strategy.status === 'monitoring'
    ) {
      if (
        this.settings.startBotPriceCondition &&
        this.settings.startBotPriceValue
      ) {
        Strategy.preventOpen = !(this.settings.startBotPriceCondition ===
        IndicatorStartConditionEnum.gt
          ? Math.max(price, high, low) > +this.settings.startBotPriceValue
          : Math.min(price, high, low) < +this.settings.startBotPriceValue)
        if (!Strategy.preventOpen) {
          Strategy.status = 'open'
        }
      }
    }
  }

  public openDeal(
    price: number,
    startTime: number,
    high: number,
    low: number,
    s: string,
    onlyReturn = false,
    cbIfNotOpened?: () => void,
  ) {
    this.backfillUsdRates(s, price)
    if (
      !onlyReturn &&
      !this.firingTrailEntry &&
      this.entryTrailOn &&
      Strategy.trailEntries.has(s)
    ) {
      // spec 408 §4.1: a further start signal for a pair whose base order
      // trails is ignored
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!onlyReturn) {
      this.checkStartStopPrice(price, high, low)
    }
    // spec 022: the stop-bot signal for this bar stops the pair at its open
    if (
      !onlyReturn &&
      (Strategy.preventOpen || Strategy.stopPendingSymbol === s)
    ) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!this.checkCloseAfterX()) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!onlyReturn && this.singlePosition) {
      // 1.12.0 (spec 139 §3.1): a pair that holds a position takes an entry,
      // never a second deal — whatever start path asked
      const position = Strategy.getDeals('open', s).sort(
        (a, b) => a.startTime - b.startTime,
      )[0]
      if (position) {
        return this.addPositionEntry(
          position,
          price,
          startTime,
          high,
          low,
          s,
          cbIfNotOpened,
        )
      }
    }
    if (!this.checkCooldownStart(startTime, s)) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!this.checkCooldownStop(startTime, s)) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!this.checkInRange(s, price, startTime)) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!this.checkMaxDeals(s)) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    let fixSl = 0
    let fixTp = 0
    let fixSize = 0
    if (this.settings.useRiskReward) {
      const riskReward = this.checkRiskRewardCondition(s, price)
      if (!riskReward) {
        return cbIfNotOpened && cbIfNotOpened()
      }
      fixSl = riskReward.sl
      fixTp = riskReward.tp ?? 0
      fixSize = riskReward.size
    }
    let dynamicAr: DynamicArPrices[] = []
    if (this.scaleAr || this.tpAr || this.slAr) {
      const dynamic = this.getDynamicLevels(s)
      if (!dynamic.length) {
        return cbIfNotOpened && cbIfNotOpened()
      }
      dynamicAr = dynamic
    }
    const symbol = this.symbols.get(s)
    const botFunctions = this.botFunctions.get(s)
    if (!symbol || !botFunctions) {
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!onlyReturn && !this.firingTrailEntry && this.entryTrailOn) {
      // spec 408 §4.1: the deal is due — the base order trails instead of
      // being sent. Every gate runs again when it fires (fireTrailEntry),
      // the host's approval only then.
      this.holdTrailEntry(s, price, startTime)
      return
    }
    const approveNewDeal = Strategy.hooks?.approveNewDeal
    let sizeMultiplier = 1
    let sizeScope: 'base' | 'whole' = 'whole'
    if (!onlyReturn && approveNewDeal) {
      const answer = this.askHostEntry(() =>
        approveNewDeal({ symbol: s, price, time: startTime }),
      )
      if (answer === null) {
        // 1.8.0: every engine gate passed and the host said no
        return cbIfNotOpened && cbIfNotOpened()
      }
      sizeMultiplier = this.applicableSizeMultiplier(answer.m)
      sizeScope = answer.scope
    }
    const prevLastOpened = Strategy.lastOpenedDeal
    const prevLastOpenedSymbol = Strategy.lastOpenedDealPerSymbol.get(s)
    if (!onlyReturn) {
      Strategy.lastOpenedDeal = startTime
      Strategy.lastOpenedDealPerSymbol.set(s, startTime)
    }
    let orderPrice = this.slippage
      ? price * (1 + ((this.long ? 1 : -1) * this.slippage) / 100)
      : price
    orderPrice = this.math.round(
      // spec 408 §3.3 / §8.2: a trailing base order fills at the trigger
      // price (+ slippage), even where the bar jumped past it
      this.firingTrailEntry
        ? orderPrice
        : orderPrice > high
          ? high
          : orderPrice < low
            ? low
            : orderPrice,
      symbol.priceAssetPrecision,
    )
    let initialOrders = botFunctions
      .createOrders(
        this.usdRateQuote.get(s) ?? 0,
        orderPrice,
        true,
        undefined,
        undefined,
        this.getBalances(s),
        true,
        [],
        true,
        fixSl,
        fixTp,
        fixSize,
        dynamicAr,
      )
      .filter(
        (o) =>
          (!this.settings.useRiskReward && !this.slAr
            ? o.type !== DCAOrderTypeEnum.sl
            : true) && o.type !== DCAOrderTypeEnum.grid,
      )
    let sizes = this.calculateCompoundReduce(initialOrders)
    if (sizes) {
      initialOrders = botFunctions
        .createOrders(
          this.usdRateQuote.get(s) ?? 0,
          orderPrice,
          true,
          undefined,
          undefined,
          this.getBalances(s),
          true,
          [],
          true,
          fixSl,
          fixTp,
          fixSize,
          dynamicAr,
          sizes,
        )
        .filter(
          (o) =>
            (!this.settings.useRiskReward && !this.slAr
              ? o.type !== DCAOrderTypeEnum.sl
              : true) && o.type !== DCAOrderTypeEnum.grid,
        )
    }
    if (sizeMultiplier !== 1) {
      // 1.9.0: the host's multiplier scales the base order and (scope
      // `whole`) every DCA order, on top of any compound / risk-reduction sizes
      const bo = initialOrders.find((o) => o.type === DCAOrderTypeEnum.bo)
      const dcas = initialOrders.filter((o) => o.type === DCAOrderTypeEnum.dca)
      const dcaFactor = sizeScope === 'base' ? 0 : sizeMultiplier - 1
      const scaled: Sizes = {
        base: (sizes?.base ?? 0) + (sizeMultiplier - 1) * (bo?.qty ?? 0),
        dca: dcas.map((o, i) => (sizes?.dca?.[i] ?? 0) + dcaFactor * o.qty),
      }
      initialOrders = botFunctions
        .createOrders(
          this.usdRateQuote.get(s) ?? 0,
          orderPrice,
          true,
          undefined,
          undefined,
          this.getBalances(s),
          true,
          [],
          true,
          fixSl,
          fixTp,
          fixSize,
          dynamicAr,
          scaled,
        )
        .filter(
          (o) =>
            (!this.settings.useRiskReward && !this.slAr
              ? o.type !== DCAOrderTypeEnum.sl
              : true) && o.type !== DCAOrderTypeEnum.grid,
        )
      sizes = scaled
    }
    const allInitialOrder = [...initialOrders]
    initialOrders = initialOrders.filter((o) =>
      this.settings.dcaCondition === DCAConditionEnum.indicators
        ? o.type !== DCAOrderTypeEnum.dca
        : true,
    )
    const hiddenDCA = [...initialOrders.filter((o) => o.grey)]
    initialOrders = [...initialOrders.filter((o) => !o.grey)]
    const id = botFunctions.utils.id(20)
    const filledOrders = initialOrders
      .filter((o) => o.type === DCAOrderTypeEnum.bo)
      .map((fo) => ({
        ...fo,
        startTime,
        filledTime: startTime,
        dealId: id,
      }))
    const baseOrder = filledOrders[0]
    if (!baseOrder) {
      return
    }
    const budget = onlyReturn ? null : this.budgetFree(s)
    if (budget !== null && this.budgetNeed(baseOrder) > budget + 1e-12) {
      // budget cap: no money, no deal. The open never happened, so the
      // cooldown clocks set above go back to what they were.
      Strategy.budgetSkipped.deals += 1
      Strategy.lastOpenedDeal = prevLastOpened
      if (prevLastOpenedSymbol === undefined) {
        Strategy.lastOpenedDealPerSymbol.delete(s)
      } else {
        Strategy.lastOpenedDealPerSymbol.set(s, prevLastOpenedSymbol)
      }
      return cbIfNotOpened && cbIfNotOpened()
    }
    if (!onlyReturn) {
      this.updatePositionWithOrder(baseOrder, s)
    }
    initialOrders =
      this.settings.useRiskReward && this.settings.riskUseTpRatio
        ? initialOrders
        : [...initialOrders.filter((o) => o.type !== DCAOrderTypeEnum.tp)]

    const step = baseOrder.price * (+this.settings.step / 100)
    let deal: Deal = {
      finishedOrdersHistory: [],
      lastIndex: 0,
      symbol,
      transactions: [],
      transactionsCount: {
        buy: 0,
        sell: 0,
      },
      step,
      mingrids: [],
      id,
      initialOrders,
      filledOrders,
      hiddenOrders: [],
      activeOrders: [],
      ordersHistory: [],
      status: 'open',
      startTime,
      lastTime: startTime,
      profit: {
        total: 0,
        totalUsd: 0,
        perc: 0,
      },
      levels: {
        all: 1,
        complete: 1,
        max: 1,
      },
      duration: 0,
      splitDuration: {
        d: '',
        h: '',
        min: '',
        s: '',
      },
      usage: {
        current: {
          base: 0,
          quote: 0,
        },
        max: {
          base: 0,
          quote: 0,
        },
      },
      initialBalance: {
        base: 0,
        quote: 0,
      },
      currentBalance: {
        base: 0,
        quote: 0,
      },
      slPerc: +(this.settings.slPerc || '0') / 100,
      avgPrice: orderPrice,
      startPrice: orderPrice,
      lastFilled: 0,
      lastPrice: orderPrice,
      volume: 0,
      equity: 0,
      equityInAsset: {
        base: 0,
        quote: 0,
      },
      portfolio: {
        base: 0,
        quote: 0,
      },
      dynamicAr,
      sizes: sizes ?? undefined,
      ...(sizeMultiplier !== 1 ? { sizeMultiplier, sizeScope } : {}),
      ...(this.singlePosition ? { positionEntries: 1 } : {}),
    }

    if (
      this.settings.useTp &&
      !botFunctions.isTrailingTp &&
      (this.settings.dealCloseCondition === CloseConditionEnum.tp ||
        this.tpAr) &&
      !Strategy.combo
    ) {
      const tp = this.getTP(deal)
      initialOrders = [...initialOrders, ...tp]
    }

    const activeOrders: FullGrid[] = initialOrders
      .filter((o) => !filledOrders.map((fo) => fo.id).includes(o.id))
      .map((o) => ({ ...o, startTime }))

    if (Strategy.combo) {
      const minigrid = this.createMinigrid(deal, baseOrder, false, s)
      if (minigrid) {
        deal.mingrids.push(minigrid)
        for (const o of minigrid.activeOrders) {
          activeOrders.push({ ...o, startTime })
        }
        for (const h of hiddenDCA) {
          const m = this.createMinigrid(deal, h, true, s, baseOrder.price)
          if (m) {
            deal.mingrids.push(m)
            for (const o of m.activeOrders) {
              activeOrders.push({ ...o, startTime })
              initialOrders.push(o)
              allInitialOrder.push(o)
            }
            deal.hiddenOrders.push({
              ...h,
              startTime,
              filledTime: startTime,
              dealId: id,
            })
          }
        }
      }
    }
    const initialBase = this.long
      ? 0
      : allInitialOrder
          .filter(
            (o) =>
              o.type !== DCAOrderTypeEnum.tp && o.type !== DCAOrderTypeEnum.sl,
          )
          .reduce((acc, o) => acc + o.qty, 0)
    const initialQuote = this.long
      ? allInitialOrder
          .filter(
            (o) =>
              o.type !== DCAOrderTypeEnum.tp && o.type !== DCAOrderTypeEnum.sl,
          )
          .reduce((acc, o) => acc + o.qty * o.price, 0)
      : 0
    const currentBase = filledOrders.reduce((acc, o) => acc + o.qty, 0)
    const currentQuote = filledOrders.reduce(
      (acc, o) => acc + o.qty * o.price,
      0,
    )
    const baseUsage =
      filledOrders.reduce((acc, fo) => (acc += fo.qty), 0) +
      hiddenDCA.reduce((acc, fo) => (acc += fo.qty), 0)
    const quoteUsage =
      filledOrders.reduce((acc, fo) => (acc += fo.qty * fo.price), 0) +
      hiddenDCA.reduce((acc, fo) => (acc += fo.qty * fo.price), 0)
    const maxBase = allInitialOrder
      .filter((io) => io.type !== DCAOrderTypeEnum.tp)
      .reduce((acc, io) => (acc += io.qty), 0)
    const maxQuote = allInitialOrder
      .filter((io) => io.type !== DCAOrderTypeEnum.tp)
      .reduce((acc, io) => (acc += io.qty * io.price), 0)
    deal = {
      ...deal,
      activeOrders,
      ordersHistory: [...activeOrders].map((o) => ({ ...o, dealId: id })),
      initialBalance: {
        base: initialBase,
        quote: initialQuote,
      },
      currentBalance: {
        base: !this.long ? initialBase - currentBase : currentBase,
        quote: this.long ? initialQuote - currentQuote : currentQuote,
      },
      levels: {
        all: this.settings.useDca
          ? this.settings.dcaCondition === DCAConditionEnum.indicators
            ? startDcaLevelAnchors(this.settings.indicators).length + 1
            : this.settings.dcaCondition === DCAConditionEnum.custom
              ? (this.settings.dcaCustom ?? []).length + 1
              : initialOrders.filter((o) => o.type === DCAOrderTypeEnum.dca)
                  .length +
                1 +
                hiddenDCA.length
          : 1,
        complete: hiddenDCA.length + 1,
        max: hiddenDCA.length + 1,
      },
      lastFilled: Strategy.combo ? 1 : 0,
      usage: {
        current: {
          base: this.futures
            ? this.coinm
              ? baseUsage
              : 0
            : this.long
              ? 0
              : baseUsage,
          quote: this.futures
            ? this.coinm
              ? 0
              : quoteUsage
            : this.long
              ? quoteUsage
              : 0,
        },
        max: {
          base: this.futures
            ? this.coinm
              ? maxBase
              : 0
            : this.long
              ? 0
              : maxBase,
          quote: this.futures
            ? this.coinm
              ? 0
              : maxQuote
            : this.long
              ? maxQuote
              : 0,
        },
      },
    }
    deal = this.updateDealVolume(deal)

    if (botFunctions.isTrailingSl || botFunctions.isTrailingTp) {
      deal = this.checkTrailing(deal, price, startTime)
    } else {
      if (!Strategy.combo) {
        for (const slLine of this.getSlHistoryLine(deal)) {
          deal.ordersHistory.push(slLine)
        }
      }
    }
    if (this.profitBase && deal.usage.current.base > Strategy.maxUsage.deal) {
      Strategy.maxUsage.deal = deal.usage.current.base
    }
    if (!this.profitBase && deal.usage.current.quote > Strategy.maxUsage.deal) {
      Strategy.maxUsage.deal = deal.usage.current.quote
    }

    if (!onlyReturn) {
      this.setDeal(deal, 'open', s)
      this.setLastDealPerSymbol(s)
    }
    const key = this.futures
      ? this.coinm
        ? deal.symbol.baseAsset.name
        : deal.symbol.quoteAsset.name
      : this.long
        ? deal.symbol.quoteAsset.name
        : deal.symbol.baseAsset.name
    if (!Strategy.balance.has(key)) {
      const usdRateQuote = this.usdRateQuote.get(s) ?? 1
      const usdRate = this.usdRate.get(s) ?? 1

      let balanceForProfit =
        (this.futures
          ? this.coinm
            ? deal.usage.max.base
            : deal.usage.max.quote
          : this.long
            ? deal.usage.max.quote * (this.profitBase ? 1 / deal.startPrice : 1)
            : deal.usage.max.base * (this.profitBase ? 1 : deal.startPrice)) /
        this.leverage
      let balance =
        (this.futures
          ? this.coinm
            ? deal.usage.max.base
            : deal.usage.max.quote
          : this.long
            ? deal.usage.max.quote
            : deal.usage.max.base) / this.leverage
      const { maxNumberOfOpenDeals, maxDealsPerPair, useMulti } = this.settings
      if (
        maxNumberOfOpenDeals &&
        maxNumberOfOpenDeals !== '' &&
        !isNaN(+maxNumberOfOpenDeals) &&
        +maxNumberOfOpenDeals >= 0 &&
        (Strategy.multi || (!Strategy.multi && !useMulti))
      ) {
        balance *= +maxNumberOfOpenDeals
        balanceForProfit *= +maxNumberOfOpenDeals
      }
      if (
        maxDealsPerPair &&
        maxDealsPerPair !== '' &&
        !isNaN(+maxDealsPerPair) &&
        +maxDealsPerPair >= 0 &&
        !Strategy.multi &&
        useMulti &&
        !this.singlePosition
      ) {
        balance *= +maxDealsPerPair
        balanceForProfit *= +maxDealsPerPair
      }
      if (this.positionBudgetEntries > 1) {
        // 1.12.0 (spec 139 §2.2): a position is funded for its entry limit
        balance *= this.positionBudgetEntries
        balanceForProfit *= this.positionBudgetEntries
      }
      const budgetRow = this.budgetRow(s)
      if (budgetRow) {
        // budget cap: the bot is funded with the budget, not with
        // what its deal limit could use
        balance = budgetRow.amount
        balanceForProfit = this.long
          ? budgetRow.amount * (this.profitBase ? 1 / deal.startPrice : 1)
          : budgetRow.amount * (this.profitBase ? 1 : deal.startPrice)
      }

      Strategy.balance.set(key, balance)
      if (Strategy.balanceUsd === 0) {
        Strategy.balanceUsd =
          balanceForProfit *
          (this.profitBase ? deal.startPrice : 1) *
          (this.profitBase ? usdRateQuote : usdRate)
        Strategy.initialBalance = balanceForProfit
        Strategy.balanceForProfit = balanceForProfit
        Strategy.initialBalanceUsd = Strategy.balanceUsd
      }
      if (Strategy.startRate === 0) {
        Strategy.startRate = deal.startPrice
      }
    }
  }

  /**
   * 1.12.0 — spec 139 §3.2–§3.4: a start signal on a pair whose position is
   * open adds one ENTRY to it. The entry passes the engine's gates in the
   * engine's order (one per bar, entry limit, price filters, cooldowns, the
   * host's approval), is sized like the base order and fills like one — a
   * market fill at the price this start path fills base orders at, with the
   * same slippage and fee. The fill then grows the position exactly as a
   * DCA-order fill grows a deal: balances, usage, average, the take-profit
   * rebuilt for the whole position (multi-TP re-split), the stop line moved,
   * and a trailing take-profit's best price reset.
   */
  private addPositionEntry(
    position: Deal,
    price: number,
    time: number,
    high: number,
    low: number,
    s: string,
    cbIfNotOpened?: () => void,
  ) {
    const refuse = () => cbIfNotOpened && cbIfNotOpened()
    // §3.5 in bar time: one entry per bar per pair, none on the opening bar
    if (entryTakenThisBar(position, time)) {
      return refuse()
    }
    // §3.2.1: `maxNumberOfOpenDeals` is not consulted — the pair holds its
    // slot. §3.2.2: the entry limit instead
    if (positionIsFull(position, this.settings.maxPositionEntries)) {
      return refuse()
    }
    // §3.2.3 / §3.2.4: static filter unchanged; the dynamic one measures from
    // the last entry's fill (see `checkInDynamicRange`)
    if (!this.checkInRange(s, price, time)) {
      return refuse()
    }
    // §3.2.5: cooldown after deal start counts from the last entry (an entry
    // writes `lastOpenedDeal*`); cooldown after deal stop is unchanged
    if (!this.checkCooldownStart(time, s) || !this.checkCooldownStop(time, s)) {
      return refuse()
    }
    const symbol = this.symbols.get(s)
    const botFunctions = this.botFunctions.get(s)
    if (!symbol || !botFunctions) {
      return refuse()
    }
    // §3.2.7: the host sees an entry, not a new deal. A size multiplier in the
    // answer is not applied to entries (§11.4)
    const approveNewDeal = Strategy.hooks?.approveNewDeal
    if (
      approveNewDeal &&
      this.askHostEntry(() =>
        approveNewDeal({
          symbol: s,
          price,
          time,
          positionEntry: true,
          dealId: position.id,
        }),
      ) === null
    ) {
      return refuse()
    }
    // §3.3: sized and filled like the bot's base order (no compound /
    // risk-reduction sizes, §11.4)
    let orderPrice = this.slippage
      ? price * (1 + ((this.long ? 1 : -1) * this.slippage) / 100)
      : price
    orderPrice = this.math.round(
      orderPrice > high ? high : orderPrice < low ? low : orderPrice,
      symbol.priceAssetPrecision,
    )
    const entry = botFunctions
      .createOrders(
        this.usdRateQuote.get(s) ?? 0,
        orderPrice,
        true,
        undefined,
        undefined,
        this.getBalances(s),
        true,
        [],
        true,
        0,
        0,
        0,
        position.dynamicAr ?? [],
      )
      .find((o) => o.type === DCAOrderTypeEnum.bo)
    if (!entry || !(entry.qty > 0)) {
      return refuse()
    }
    let d = cloneDealForProcessing(position)
    const order: FullGrid & { dealId: string } = {
      ...entry,
      id: botFunctions.utils.id(20),
      startTime: time,
      filledTime: time,
      dealId: d.id,
      positionEntry: true,
    }
    Strategy.lastOpenedDeal = time
    Strategy.lastOpenedDealPerSymbol.set(s, time)
    this.updatePositionWithOrder(order, s)
    // the engine's `roa` branch: the entry adds to what the deal set aside
    // (initial balances) and the fill moves it into the position
    const cost = order.qty * order.price
    if (this.long) {
      d.initialBalance.quote += cost
    } else {
      d.initialBalance.base += order.qty
    }
    // §6.2: the position's capital grows with every entry
    d.usage.max = {
      base:
        d.usage.max.base +
        (this.futures
          ? this.coinm
            ? order.qty
            : 0
          : this.long
            ? 0
            : order.qty),
      quote:
        d.usage.max.quote +
        (this.futures ? (this.coinm ? 0 : cost) : this.long ? cost : 0),
    }
    d.filledOrders = [...d.filledOrders, order]
    d.lastPrice = order.price
    d.lastTime = time
    // §3.4.1 / §3.4.2
    d.positionEntries = positionEntriesOf(d) + 1
    d.lastEntryPrice = order.price
    d.lastEntryTime = time
    const complete = d.levels.complete + 1
    d.levels = {
      all: Math.max(d.levels.all, complete),
      complete,
      max: Math.max(d.levels.max, complete),
    }
    // §3.4.3: the target moved — a trail re-bases from the next price, as the
    // engine does on a DCA-order or entry fill
    d.bestPrice = 0
    d = this.updateDeal(d, {
      open: price,
      high,
      low,
      close: price,
      time,
      symbol: s,
    })
    // §3.4.4: the take profit for the whole position, as after a DCA order
    if (
      this.settings.useTp &&
      (this.settings.dealCloseCondition === CloseConditionEnum.tp ||
        this.tpAr) &&
      !Strategy.combo
    ) {
      const tpOrdersCurrent = this.getTP(d)
      d.activeOrders = [
        ...d.activeOrders.filter(this.filterTpOrders()),
        ...tpOrdersCurrent,
      ]
    }
    d = this.syncOrdersAfterFill(d, time)
    this.setDeal(d, 'open', s)
    this.setLastDealPerSymbol(s)
    this.updateBotMaxUsage()
  }

  private getUsdRate(symbol: string, price: number, type?: 'base' | 'quote') {
    const s = this.symbols.get(symbol)
    if (!s) {
      return 1
    }
    const others = otherPricesOf(this.prices, symbol)
    const base = type === 'base' || (type === undefined && this.profitBase)
    // findUSDRate tries BASE/USDT before BASE/<quote>, so off a USDT quote it
    // would take the live BASE/USDT price over this pair's own price at the
    // bar. The quote's rate is read without this pair: with it, a quote that
    // has no USDT pair is crossed through it back to the live BASE/USDT price.
    if (base && s.quoteAsset.name !== 'USDT') {
      return price * findUSDRateBy(s.quoteAsset.name, others)
    }
    return findUSDRateBy(
      base ? s.baseAsset.name : s.quoteAsset.name,
      priceLookupWith({ symbol, price }, others),
    )
  }

  private updateDealVolume(deal: Deal /* , bar: FullBar */) {
    const usdRateQuote =
      /* this.getUsdRate(deal.symbol.pair, bar.close, 'quote') */ this.usdRateQuote.get(
        deal.symbol.pair,
      ) ?? 1
    const usdRate =
      /* this.getUsdRate(deal.symbol.pair, bar.close) */ this.usdRate.get(
        deal.symbol.pair,
      ) ?? 1
    const _usageBase =
      this.comboBasedOn === ComboTpBase.full
        ? deal.usage.max.base
        : deal.usage.current.base
    const _usageQuote =
      this.comboBasedOn === ComboTpBase.full
        ? deal.usage.max.quote
        : deal.usage.current.quote
    const usageBase = Strategy.combo ? _usageBase : deal.usage.current.base
    const usageQuote = Strategy.combo ? _usageQuote : deal.usage.current.quote
    deal.volume = this.math.round(
      (this.futures
        ? this.coinm
          ? usageBase
          : usageQuote
        : this.long
          ? usageQuote * (this.profitBase ? 1 / deal.avgPrice : 1)
          : usageBase * (this.profitBase ? 1 : deal.avgPrice)) *
        (this.profitBase ? deal.avgPrice : 1) *
        (this.profitBase ? usdRateQuote : usdRate),
      3,
    )
    return deal
  }

  private updateDealEquity(deal: Deal) {
    if (!deal.closedTime) {
      return deal
    }

    const separatePerSymbol =
      !this.futures &&
      ((this.long && this.profitBase) || (!this.long && !this.profitBase))
    const previousAsset = separatePerSymbol ? deal.symbol.pair : 'all'
    const previousValuesInAsset =
      Strategy.previousValuesInAsset.get(previousAsset)
    const previousValuesInAssetBase = previousValuesInAsset?.base || 0
    const previousValuesInAssetQuote = previousValuesInAsset?.quote || 0
    const newPreviousValue = deal.profit.totalUsd + Strategy.previousValues
    deal.equity = this.math.round(
      newPreviousValue + Strategy.initialBalanceUsd,
      3,
    )
    Strategy.previousValues = newPreviousValue
    const newPreviousValueBaseInAsset = this.profitBase
      ? deal.profit.total + previousValuesInAssetBase
      : 0
    const newPreviousValueQuoteInAsset = this.profitBase
      ? 0
      : deal.profit.total + previousValuesInAssetQuote
    const initialBalance = Strategy.initialBalance
    const startRate = Strategy.startRate
    const base = this.math.round(
      newPreviousValueBaseInAsset +
        (this.long && ((this.futures && !this.coinm) || !this.futures)
          ? 0
          : initialBalance / (!this.profitBase ? startRate : 1)),
      this.precisionBase.get(deal.symbol.pair),
    )
    const quote = this.math.round(
      newPreviousValueQuoteInAsset +
        (this.long && ((this.futures && !this.coinm) || !this.futures)
          ? initialBalance * (this.profitBase ? startRate : 1)
          : 0),
      this.precisionQuote.get(deal.symbol.pair),
    )
    Strategy.previousValuesInAsset.set(previousAsset, {
      base: newPreviousValueBaseInAsset,
      quote: newPreviousValueQuoteInAsset,
    })
    deal.equityInAsset = {
      base,
      quote,
    }
    return deal
  }

  private filterTP(d: Deal, b: FullBar): { deal: Deal; order?: FullGrid } {
    if (Strategy.combo) {
      return { deal: d }
    }
    const botFunctions = this.botFunctions.get(b.symbol)
    const symbol = this.symbols.get(b.symbol)
    if (!botFunctions || !symbol) {
      return { deal: d }
    }
    if (this.dealTrailing(d, botFunctions).tp) {
      return { deal: d }
    }
    const filledTp = d.activeOrders
      .filter((o) => o.type === DCAOrderTypeEnum.tp)
      .filter(this.filterFn.filledTp(b))
    for (const tp of filledTp) {
      this.updatePositionWithOrder(tp, b.symbol)
    }
    if (
      this.settings.useMultiTp &&
      this.settings.multiTp &&
      this.settings.multiTp.length &&
      filledTp.length
    ) {
      const lastTp = filledTp.sort((a, bb) =>
        this.long ? bb.price - a.price : a.price - bb.price,
      )[0]
      d.filledOrders = [
        ...d.filledOrders,
        ...filledTp.map((ftp) => ({ ...ftp, filledTime: b.time })),
      ].map((o) => ({ ...o, dealId: d.id }))
      d.activeOrders = [
        ...d.activeOrders.filter(
          (ao) =>
            !filledTp.map((ftp) => ftp.id).includes(ao.id) &&
            ao.type &&
            ![DCAOrderTypeEnum.dca].includes(ao.type),
        ),
      ]
      for (const tp of filledTp) {
        if (
          tp.tpSlTarget &&
          !(d.tpSlTargetFilled ?? []).includes(tp.tpSlTarget)
        ) {
          d.tpSlTargetFilled = [...(d.tpSlTargetFilled ?? []), tp.tpSlTarget]
        }
      }

      const newTpOrders = this.getTP(d)
      d.activeOrders = [
        ...d.activeOrders.filter(this.filterTpOrders()),
        ...newTpOrders,
      ]
      d.ordersHistory = [
        ...d.ordersHistory.map((oh) => {
          if (oh.filledTime) {
            return oh
          }
          for (const ftp of filledTp) {
            if (ftp.price === oh.price && ftp.type === oh.type) {
              oh.filledTime = b.time
            }
          }
          return oh
        }),
      ]
      const filledBase = filledTp.reduce((acc, o) => acc + o.qty, 0)
      const filledQuote = filledTp.reduce((acc, o) => acc + o.qty * o.price, 0)
      d.currentBalance.base = this.long
        ? d.currentBalance.base - filledBase
        : d.currentBalance.base + filledBase
      d.currentBalance.quote = this.long
        ? d.currentBalance.quote + filledQuote
        : d.currentBalance.quote - filledQuote
      const filled = d.filledOrders
        .filter((t) => !!t.tpSlTarget)
        .map((t) => t.tpSlTarget)
      const allFilled =
        d.tpSlTargetFilled?.filter((t) => filled.includes(t)).length ===
        this.settings.multiTp?.length
      /* const profit = this.getProfit(d)
      if (profit) {
        d.profit = profit
      } */

      return { deal: d, order: allFilled ? lastTp : undefined }
    }

    return { deal: d, order: filledTp[0] }
  }

  private filterTpOrders() {
    return (ao: FullGrid) =>
      ao.type !== DCAOrderTypeEnum.tp && ao.type !== DCAOrderTypeEnum.sl
  }

  private updateDealBalances(d: Deal) {
    const filled = d.filledOrders.reduce(
      (acc, v) => {
        acc.base += v.qty * (v.side === BotOrderSideEnum.buy ? 1 : -1)
        acc.quote +=
          v.qty * v.price * (v.side === BotOrderSideEnum.buy ? -1 : 1)
        return acc
      },
      { base: 0, quote: 0 },
    )
    d.currentBalance.quote = d.initialBalance.quote + filled.quote
    d.currentBalance.base = d.initialBalance.base + filled.base
    return d
  }

  private updateDealBalancesByOrder(d: Deal, o: FullGrid) {
    d.currentBalance.quote +=
      (o.side === BotOrderSideEnum.buy ? -1 : 1) * o.qty * o.price
    d.currentBalance.base += (o.side === BotOrderSideEnum.buy ? 1 : -1) * o.qty
    return d
  }

  private updateDealUsage(d: Deal) {
    const usage = this.getUsage(d)
    if (
      (!this.long || this.coinm) &&
      usage.current.base > Strategy.maxUsage.deal
    ) {
      Strategy.maxUsage.deal = usage.current.base
    }
    if (
      (this.long || (this.futures && !this.coinm)) &&
      usage.current.quote > Strategy.maxUsage.deal
    ) {
      Strategy.maxUsage.deal = usage.current.quote
    }
    d.usage = { ...d.usage, ...usage }
    return d
  }

  private avgPrice(deal?: Deal, minigrid?: Minigrid) {
    const minigrids =
      deal?.mingrids.filter((m) => m.status === 'open').map((m) => m.id) ?? []
    const filledDealOrder = (
      deal ? deal.filledOrders : (minigrid?.filledOrders ?? [])
    )
      .filter(
        (o) =>
          o.side === (this.long ? BotOrderSideEnum.buy : BotOrderSideEnum.sell),
      )
      .filter((o) =>
        deal && Strategy.combo
          ? !o.minigridId || minigrids.includes(o.minigridId)
          : true,
      )
    let base = filledDealOrder.reduce((acc, v) => acc + v.qty, 0)
    let quote = filledDealOrder.reduce((acc, v) => acc + v.qty * v.price, 0)
    if (minigrid) {
      base += this.long
        ? minigrid.initialBalances.base
        : minigrid.initialBalances.quote / minigrid.initialPrice
      quote += this.long
        ? minigrid.initialPrice * minigrid.initialBalances.base
        : minigrid.initialBalances.quote
    }
    return quote / base
  }

  private avgPriceAfterOrder(o: FullGrid, minigrid: Minigrid) {
    if (
      (this.long && o.side === BotOrderSideEnum.sell) ||
      (!this.long && o.side === BotOrderSideEnum.buy)
    ) {
      return minigrid.avgPrice
    }
    let filledBase = minigrid.filledBase
    let filledQuote = minigrid.filledQuote

    filledBase += o.qty
    filledQuote += o.qty * o.price
    minigrid.filledBase = filledBase
    minigrid.filledQuote = filledQuote
    const base =
      filledBase +
      (this.long
        ? minigrid.initialBalances.base
        : minigrid.initialBalances.quote / minigrid.initialPrice)
    const quote =
      filledQuote +
      (this.long
        ? minigrid.initialPrice * minigrid.initialBalances.base
        : minigrid.initialBalances.quote)

    return quote / base
  }

  private replaceAvgPriceHistoryLine(d: Deal, price: number, time: number) {
    d.ordersHistory = d.ordersHistory
      .map((oh) => {
        if (!oh.filledTime && oh.avgLine) {
          oh.filledTime = time
        }
        return oh
      })
      .filter((o) =>
        o.filledTime ? (d.finishedOrdersHistory.push(o), false) : true,
      )
    const botFunctions = this.botFunctions.get(d.symbol.pair)
    d.ordersHistory.push({
      qty: 0,
      price,
      side: BotOrderSideEnum.buy,
      id: botFunctions?.utils.id(10) ?? '',
      startTime: time,
      avgLine: true,
      dealId: d.id,
    })
    return d
  }

  private updateDealAvgPrice(d: Deal, time: number) {
    const avgPrice = this.avgPrice(d)
    if (avgPrice !== d.avgPrice) {
      d.avgPrice = avgPrice
      d = this.replaceAvgPriceHistoryLine(d, avgPrice, time)
    }
    return d
  }

  private updateDealDuration(d: Deal, b: BarTV) {
    d.duration = b.time - d.startTime
    d.splitDuration = friendlyTime(d.duration)
    return d
  }

  get futuresStrategy(): FuturesStrategyEnum | undefined {
    return this.futures
      ? this.long
        ? FuturesStrategyEnum.long
        : FuturesStrategyEnum.short
      : undefined
  }
  private getPrices(
    lowPrice: number,
    topPrice: number,
    symbol: Symbols,
    levels: number,
    sellDisplacement: number,
  ) {
    const botFunctions = this.botFunctions.get(symbol.pair)
    const key = JSON.stringify({
      lowPrice: `${lowPrice}`,
      topPrice: `${topPrice}`,
      sellDisplacement: `${sellDisplacement}`,
      gridType: 'arithmetic',
      levels: `${levels}`,
      symbol,
    })
    const local = this.pricesCache.get(key)
    const result =
      local ??
      botFunctions?.utils.getPrices({
        lowPrice: `${lowPrice}`,
        topPrice: `${topPrice}`,
        sellDisplacement: `${sellDisplacement}`,
        gridType: 'arithmetic',
        levels: `${levels}`,
        symbol,
      }) ??
      []
    if (!local && result.length) {
      this.pricesCache.set(key, result)
    }
    return result
  }
  private createTransaction(
    o: FullGrid,
    minigrid: Minigrid,
  ): {
    profitBase: number
    profitQuote: number
    profitUsdt: number
  } {
    const symbol = this.symbols.get(minigrid.symbol.pair)
    const botFunctions = this.botFunctions.get(minigrid.symbol.pair)
    if (!symbol || !botFunctions) {
      return { profitBase: 0, profitQuote: 0, profitUsdt: 0 }
    }
    const { userFee } = this
    const {
      settings: {
        lowPrice,
        topPrice,
        sellDisplacement,
        levels,
        profitCurrency,
      },
      initialPrice,
      avgPrice,
      notUsedFilledOrders,
    } = minigrid
    const prices = this.getPrices(
      lowPrice,
      topPrice,
      symbol,
      levels,
      sellDisplacement,
    )

    prices[prices.length - 1].buy = this.math.round(
      topPrice,
      symbol.priceAssetPrecision,
    )
    const grids =
      this.generateGridsOnPrice(
        minigrid,
        topPrice * 2,
        BotOrderSideEnum.buy,
        symbol.pair,
      ) ?? []
    const _profitBase = profitCurrency === 'base'
    const { qty, price, side, filledTime, id } = o
    let comBase = side === BotOrderSideEnum.buy ? qty * userFee : 0
    let comQuote = side === BotOrderSideEnum.sell ? qty * price * userFee : 0
    let profitQuote = 0
    let matchedPrice = 0
    let matchQty = 0
    let profitBase = 0
    let matchedId = ''
    let profitUsdt = 0
    let amountBaseBuy = side === BotOrderSideEnum.sell ? 0 : qty
    let amountQuoteBuy = side === BotOrderSideEnum.sell ? 0 : qty * price
    let amountBaseSell = side === BotOrderSideEnum.buy ? 0 : qty
    let amountQuoteSell = side === BotOrderSideEnum.buy ? 0 : qty * price
    if (!this.futures) {
      if (side === BotOrderSideEnum.sell && _profitBase) {
        comBase = comQuote / price
      }
      if (side === BotOrderSideEnum.buy && !_profitBase) {
        comQuote = comBase * price
      }
      let index = prices.findIndex(
        (p) => (side === BotOrderSideEnum.sell ? p.sell : p.buy) === price,
      )
      if (index === -1) {
        index = prices.findIndex(
          (p) => (side === BotOrderSideEnum.sell ? p.buy : p.sell) === price,
        )
      }
      const match = notUsedFilledOrders.find(
        (g) =>
          !this.usedOrderId.has(g.id) &&
          g.price ===
            (side === BotOrderSideEnum.sell
              ? prices[index - 1]?.buy || 0
              : prices[index + 1]?.sell || 0) &&
          g.side !== o.side &&
          (g.filledTime ?? 0) <= (filledTime ?? 0),
      )
      const needMatch = this.long
        ? side === BotOrderSideEnum.buy ||
          (initialPrice &&
            side === BotOrderSideEnum.sell &&
            price <= initialPrice)
        : side === BotOrderSideEnum.sell ||
          (initialPrice &&
            side === BotOrderSideEnum.buy &&
            price >= initialPrice)
      if (!needMatch && !match) {
        this.usedOrderId.add(id)
        minigrid.notUsedFilledOrders = minigrid.notUsedFilledOrders.filter(
          (fo) => ![id].includes(fo.id),
        )
        matchedId = 'initial price'
        matchQty = _profitBase ? (price * qty) / (initialPrice ?? price) : qty
        matchedPrice = initialPrice ?? price
      } else if (match) {
        matchedId = match.id
        matchQty = match.qty
        matchedPrice = match.price
        this.usedOrderId.add(matchedId)
        this.usedOrderId.add(id)
        minigrid.notUsedFilledOrders = minigrid.notUsedFilledOrders.filter(
          (fo) => ![matchedId, id].includes(fo.id),
        )
      }
      if (matchedPrice !== 0) {
        const pnlBase =
          side === BotOrderSideEnum.sell ? matchQty - qty : qty - matchQty
        const pnlQuote =
          side === BotOrderSideEnum.sell
            ? qty * price - matchQty * matchedPrice
            : matchQty * matchedPrice - qty * price
        profitBase +=
          pnlBase +
          pnlQuote / (side === BotOrderSideEnum.buy ? price : matchedPrice)
        profitQuote +=
          pnlQuote +
          pnlBase * (side === BotOrderSideEnum.buy ? price : matchedPrice)
        if (side === 'BUY') {
          amountBaseSell = matchQty
          amountQuoteSell = matchQty * matchedPrice
        }
        if (side === 'SELL') {
          amountBaseBuy = matchQty
          amountQuoteBuy = matchQty * matchedPrice
        }
      }
    } else {
      if (!_profitBase && !this.futures) {
        if (side === BotOrderSideEnum.buy) {
          comQuote = comBase * price
        }
        if (side === BotOrderSideEnum.sell) {
          let index = prices.findIndex((p) => p.sell === price)
          if (index === -1) {
            index = prices.findIndex((p) => p.buy === price)
          }
          const buyMatch = (grids ?? []).find(
            (g) =>
              index !== -1 &&
              g.price === prices[index - 1].buy &&
              g.side === BotOrderSideEnum.buy,
          )
          if (buyMatch) {
            profitBase = buyMatch.qty - qty
            profitQuote =
              qty * price - buyMatch.qty * buyMatch.price + profitBase * price
            matchedPrice = buyMatch.price
            amountBaseBuy = buyMatch.qty
            amountQuoteBuy = buyMatch.qty * buyMatch.price
          }
        }
      }
      if (_profitBase || this.futures) {
        if (o.side === BotOrderSideEnum.sell) {
          comBase = comQuote / price
        }
        if (!this.usedOrderId.has(id)) {
          if (this.futuresStrategy !== FuturesStrategyEnum.neutral) {
            const withMatch =
              (this.futuresStrategy === FuturesStrategyEnum.long &&
                o.side === BotOrderSideEnum.sell) ||
              (this.futuresStrategy === FuturesStrategyEnum.short &&
                o.side === BotOrderSideEnum.buy)
            this.usedOrderId.add(id)
            minigrid.notUsedFilledOrders = minigrid.notUsedFilledOrders.filter(
              (fo) => ![id].includes(fo.id),
            )
            if (withMatch) {
              matchedId = 'position price'
              matchQty = _profitBase ? (price * qty) / (avgPrice || price) : qty
              matchedPrice = avgPrice || price
              const pnlBase =
                o.side === BotOrderSideEnum.sell
                  ? matchQty - qty
                  : qty - matchQty
              const pnlQuote =
                o.side === BotOrderSideEnum.sell
                  ? qty * price - matchQty * matchedPrice
                  : matchQty * matchedPrice - qty * price
              profitBase +=
                pnlBase +
                pnlQuote /
                  (o.side === BotOrderSideEnum.buy ? price : matchedPrice)
              profitQuote +=
                pnlQuote +
                pnlBase *
                  (o.side === BotOrderSideEnum.buy ? price : matchedPrice)
              if (side === 'BUY') {
                amountBaseSell = matchQty
                amountQuoteSell = matchQty * matchedPrice
              }
              if (side === 'SELL') {
                amountBaseBuy = matchQty
                amountQuoteBuy = matchQty * matchedPrice
              }
            }
          } else {
            let index = prices.findIndex(
              (p) =>
                (o.side === BotOrderSideEnum.sell ? p.sell : p.buy) === price,
            )
            if (index === -1) {
              index = prices.findIndex(
                (p) =>
                  (o.side === BotOrderSideEnum.sell ? p.buy : p.sell) === price,
              )
            }

            const match = notUsedFilledOrders.find(
              (g) =>
                g.price ===
                  (o.side === BotOrderSideEnum.sell
                    ? prices[index - 1]?.buy || 0
                    : prices[index + 1]?.sell || 0) &&
                g.side !== side &&
                (g.filledTime ?? 0) < (filledTime ?? 0) &&
                !this.usedOrderId.has(g.id),
            )
            if (match) {
              matchedId = match.id
              this.usedOrderId.add(matchedId)
              this.usedOrderId.add(id)
              minigrid.notUsedFilledOrders =
                minigrid.notUsedFilledOrders.filter(
                  (fo) => ![matchedId, id].includes(fo.id),
                )
              matchQty = match.qty
              matchedPrice = match.price
              const pnlBase =
                side === BotOrderSideEnum.sell ? matchQty - qty : qty - matchQty
              const pnlQuote =
                side === BotOrderSideEnum.sell
                  ? qty * price - matchQty * matchedPrice
                  : matchQty * matchedPrice - qty * price
              profitBase +=
                pnlBase +
                pnlQuote /
                  (side === BotOrderSideEnum.buy ? price : matchedPrice)
              profitQuote +=
                pnlQuote +
                pnlBase * (side === BotOrderSideEnum.buy ? price : matchedPrice)
              if (side === 'BUY') {
                amountBaseSell = matchQty
                amountQuoteSell = matchQty * matchedPrice
              }
              if (side === 'SELL') {
                amountBaseBuy = matchQty
                amountQuoteBuy = matchQty * matchedPrice
              }
            }
          }
        }
      }
    }
    const totalQuote =
      profitQuote - (comQuote === 0 ? comBase * price : comQuote)
    const usdRate = this.usdRateQuote.get(minigrid.symbol.pair) ?? 1
    const precisionBase = this.precisionBase.get(minigrid.symbol.pair) ?? 8
    const precisionQuote = this.precisionQuote.get(minigrid.symbol.pair) ?? 8
    const precision = this.precision.get(minigrid.symbol.pair) ?? 8
    profitUsdt = totalQuote * usdRate
    const transaction: BacktestingTransaction = {
      _id: v4(),
      updateTime: filledTime ?? 0,
      side,
      amountBaseBuy: this.math.convertFromExponential(
        this.math.round(amountBaseBuy, precisionBase),
        precisionBase,
      ),
      amountQuoteBuy: this.math.convertFromExponential(
        this.math.round(amountQuoteBuy, precisionQuote),
        precisionQuote,
      ),
      amountBaseSell: this.math.convertFromExponential(
        this.math.round(amountBaseSell, precisionBase),
        precisionBase,
      ),
      amountQuoteSell: this.math.convertFromExponential(
        this.math.round(amountQuoteSell, precisionQuote),
        precisionQuote,
      ),
      priceSell: this.math.convertFromExponential(
        this.math.round(
          side === BotOrderSideEnum.sell ? price : matchedPrice,
          symbol.priceAssetPrecision,
        ),
        symbol.priceAssetPrecision,
      ),
      priceBuy: this.math.convertFromExponential(
        this.math.round(
          side === BotOrderSideEnum.buy ? price : matchedPrice,
          symbol.priceAssetPrecision,
        ),
        symbol.priceAssetPrecision,
      ),
      profit: this.math.convertFromExponential(
        this.math.round(
          this.profitBase ? profitBase - comBase : profitQuote - comQuote,
          precision + 3,
        ),
        precision + 3,
      ),
      profitUsd: this.math.round(profitUsdt, 2),
      baseAsset: symbol.baseAsset.name,
      quoteAsset: symbol.quoteAsset.name,
      profitAsset: this.futures
        ? this.coinm
          ? symbol.baseAsset.name
          : symbol.quoteAsset.name
        : this.profitBase
          ? symbol.baseAsset.name
          : symbol.quoteAsset.name,
      index: Strategy.transactionIndex,
      idBuy: o.side === BotOrderSideEnum.buy ? o.id : matchedId,
      idSell: o.side === BotOrderSideEnum.buy ? matchedId : o.id,
      executor: o.id,
      cummulativeProfitBase: 0,
      cummulativeProfitQuote: 0,
      cummulativeProfitUsdt: 0,
      freeProfit: 0,
      freeProfitUsd: 0,
      amountFreeBaseBuy: 0,
      amountFreeBaseSell: 0,
      amountFreeQuoteBuy: 0,
      amountFreeQuoteSell: 0,
    }
    Strategy.transactionIndex++
    const findDeal = Strategy.getDeals('open', minigrid.symbol.pair).find(
      (d) => d.id === minigrid.dealId,
    )

    if (findDeal) {
      findDeal.transactions.push(transaction)
      findDeal.mingrids = findDeal.mingrids.map((mg) =>
        mg.id === minigrid.id ? minigrid : mg,
      )
      this.setDeal(findDeal, 'open', minigrid.symbol.pair)
    }

    return {
      profitBase: profitBase - comBase,
      profitQuote: profitQuote - comQuote,
      profitUsdt,
    }
  }

  private setLastDealPerSymbol(symbol: string, ignoreId?: string) {
    const deal = Strategy.getDeals('open', symbol)
      .filter((d) => (ignoreId ? d.id !== ignoreId : true))
      .sort((a, b) => b.startTime - a.startTime)[0]
    if (deal) {
      Strategy.lastPricesPerSymbol.set(symbol, {
        avg: deal.avgPrice,
        // 1.12.0: a position's reference is its last entry's fill
        entry: deal.lastEntryPrice ?? deal.startPrice,
      })
    } else {
      Strategy.lastPricesPerSymbol.delete(symbol)
    }
  }

  private updateDeal(d: Deal, b: FullBar, usage = true, balance = true) {
    if (balance) {
      d = this.updateDealBalances(d)
    }
    if (usage) {
      d = this.updateDealUsage(d)
    }
    d = this.updateDealAvgPrice(d, b.time)
    d = this.updateDealDuration(d, b)
    d = this.updateDealVolume(d)
    this.setLastDealPerSymbol(b.symbol)
    return d
  }

  private async processGridOrders(
    d: Deal,
    b: FullBar,
  ): Promise<{ deal: Deal; closePrice: number; tpOrder?: FullGrid }> {
    if (!Strategy.combo) {
      return { deal: d, closePrice: 0 }
    }
    let allOrders: FullGrid[] = []
    let anyFill = false
    const mIds: string[] = []
    for (const m of d.mingrids.filter(
      (mg) => mg.status === 'open' && mg.symbol.pair === b.symbol,
    )) {
      mIds.push(m.id)
      const botFunctions = this.botFunctions.get(m.symbol.pair)
      let grids = m.activeOrders.filter((g) => g.type === DCAOrderTypeEnum.grid)
      let total = 0
      let totalUsd = 0
      const filledBuy = grids
        .filter((g) => g.side === BotOrderSideEnum.buy && g.price >= b.low)
        .sort((a, B) => B.price - a.price)
      let tpOrder: FullGrid | undefined
      for (const o of filledBuy) {
        if (tpOrder) {
          continue
        }
        o.filledTime = b.time
        m.filledOrders.push(o)
        m.notUsedFilledOrders.push(o)
        d.filledOrders.push({ ...o, dealId: d.id })
        this.updatePositionWithOrder(o, b.symbol)
        m.avgPrice = this.avgPriceAfterOrder(o, m)
        const profit = this.createTransaction(o, m)
        total += this.profitBase ? profit.profitBase : profit.profitQuote
        totalUsd += profit.profitUsdt
        d = this.updateDealBalancesByOrder(d, o)
        const closeOrder = this.getSLOrder(d, b)
        if (closeOrder.order) {
          tpOrder = closeOrder.order
        }
      }
      const lastFilledBuy = filledBuy[filledBuy.length - 1]
      if (lastFilledBuy) {
        const lastPrice = lastFilledBuy.price
        grids = this.generateGridsOnPrice(
          m,
          lastPrice,
          BotOrderSideEnum.buy,
          m.symbol.pair,
        )
        m.lastPrice = lastFilledBuy.price
        m.lastSide = lastFilledBuy.side
      }
      const filledSell = grids
        .filter((g) => g.side === BotOrderSideEnum.sell && g.price <= b.high)
        .sort((a, B) => a.price - B.price)
      for (const o of filledSell) {
        if (tpOrder) {
          continue
        }
        o.filledTime = b.time
        m.filledOrders.push(o)
        m.notUsedFilledOrders.push(o)
        d.filledOrders.push({ ...o, dealId: d.id })
        this.updatePositionWithOrder(o, b.symbol)
        m.avgPrice = this.avgPriceAfterOrder(o, m)
        const profit = this.createTransaction(o, m)
        total += this.profitBase ? profit.profitBase : profit.profitQuote
        totalUsd += profit.profitUsdt
        d = this.updateDealBalancesByOrder(d, o)
        const closeOrder = this.getSLOrder(d, b)
        if (closeOrder.order) {
          tpOrder = closeOrder.order
        }
      }
      if (total !== 0) {
        Strategy.profits.push({ total, totalUsd, time: b.time })
      }
      const lastFilledSell = filledSell[filledSell.length - 1]
      if (lastFilledSell) {
        const lastPrice = lastFilledSell.price
        grids = this.generateGridsOnPrice(
          m,
          lastPrice,
          BotOrderSideEnum.sell,
          m.symbol.pair,
        )
        m.lastPrice = lastFilledSell.price
        m.lastSide = lastFilledSell.side
      }
      if (filledBuy.length || filledSell.length) {
        anyFill = true
        m.activeOrders = grids
        allOrders = [...allOrders, ...grids]
        m.transactions.buy += filledBuy.length
        m.transactions.sell += filledSell.length
        d.transactionsCount.buy += filledBuy.length
        d.transactionsCount.sell += filledSell.length
        const buys = grids.filter((g) => g.side === BotOrderSideEnum.buy)
        const sells = grids.filter((g) => g.side === BotOrderSideEnum.sell)
        m.grids.buy = buys.length
        m.grids.sell = sells.length
        const balance = {
          base: sells.reduce((acc, s) => acc + s.qty, 0),
          quote: buys.reduce((acc, B) => acc + B.qty * B.price, 0),
        }
        m.currentBalances = balance
        m.assets = {
          used: balance,
          required: balance,
        }
        m.profit.total += total
        m.profit.totalUsd += totalUsd
        const closed =
          !m.lockClose && (this.long ? m.grids.sell === 0 : m.grids.buy === 0)
        if (closed) {
          m.status = 'close'
          m.activeOrders = []
          d.lastFilled -= 1
          d.levels.complete = Math.max(d.lastFilled, 0)
          d.levels.max = Math.max(d.lastFilled, d.levels.max)
          m.closeTime = b.time
        }

        d.profit.total += total
        d.profit.totalUsd += totalUsd
        d.mingrids = [...d.mingrids.filter((mm) => mm.id !== m.id), m]
        d.activeOrders = [
          ...d.activeOrders.filter((o) => o.minigridId !== m.id),
          ...m.activeOrders,
        ]
        if (tpOrder) {
          d = this.updateDeal(d, b, false, false)
          return this.closeDeal(d, b, tpOrder)
        }
        if (closed) {
          const order =
            d.filledOrders.find((o) => o.id === m.dcaOrderId) ??
            d.hiddenOrders.find((o) => o.id === m.dcaOrderId)
          if (order?.type === DCAOrderTypeEnum.bo) {
            return {
              ...this.closeDeal(
                d,
                b,
                this.getTP(
                  d,
                  lastFilledSell?.price ?? lastFilledBuy?.price ?? b.close,
                )[0],
              ),
              closePrice:
                lastFilledSell?.price ?? lastFilledBuy?.price ?? b.close,
            }
          }
          if (order) {
            d = this.updateDealUsage(d)
            d = this.updateDealVolume(d)
            d.activeOrders.push({
              ...order,
              filledTime: undefined,
              id: botFunctions?.utils.id(20) ?? '',
            })
            d.ordersHistory = d.ordersHistory.map((o) =>
              o.minigridId === m.id && !o.filledTime
                ? { ...o, filledTime: b.time }
                : { ...o },
            )
            d.ordersHistory.push({
              ...order,
              startTime: b.time,
              filledTime: undefined,
              dealId: d.id,
            })
            d.ordersHistory = d.ordersHistory.filter((o) =>
              o.filledTime ? (d.finishedOrdersHistory.push(o), false) : true,
            )
          }
        }
      }
    }
    if (allOrders.length) {
      d.ordersHistory = d.ordersHistory.map((o) => {
        if (
          mIds.includes(o.minigridId ?? '') &&
          o.type === DCAOrderTypeEnum.grid &&
          !o.filledTime
        ) {
          if (
            !allOrders.find(
              (g) =>
                g.price === o.price && g.side === o.side && g.qty === o.qty,
            )
          ) {
            o.filledTime = b.time
          }
        }
        return o
      })
      d.ordersHistory = [
        ...d.ordersHistory,
        ...allOrders
          .filter(
            (g) =>
              !d.ordersHistory.find(
                (oh) =>
                  g.type === DCAOrderTypeEnum.grid &&
                  !oh.filledTime &&
                  g.price === oh.price &&
                  g.side === oh.side &&
                  g.qty === oh.qty,
              ),
          )
          .map((o) => ({ ...o, startTime: b.time, dealId: d.id })),
      ].filter((o) =>
        o.filledTime ? (d.finishedOrdersHistory.push(o), false) : true,
      )
    }
    if (anyFill) {
      d = this.updateDeal(d, b, false, false)
    } else {
      // No fills: avgPrice/volume/last-deal prices cannot have changed, so the
      // full updateDeal pass is skipped. Only the duration needs refreshing.
      d = this.updateDealDuration(d, b)
    }
    return { deal: d, closePrice: 0 }
  }

  private replaceSlHistoryLine(d: Deal, slLines: FullGrid[], time: number) {
    const localSlLines = d.ordersHistory
      .filter(
        (o) =>
          o.slLine &&
          !o.filledTime &&
          !slLines.find((sl) => sl.price === o.price),
      )
      .map((l) => {
        l.filledTime = time
        return l
      })
    d.ordersHistory = [
      ...d.ordersHistory.filter(
        (o) => !localSlLines.map((l) => l.id).includes(o.id),
      ),
      ...slLines,
      ...localSlLines,
    ].map((o) => ({ ...o, dealId: d.id }))
    return d
  }

  addDCAOrder(index: number, price: number, time: number, symbol: string) {
    const dcaTrail = this.dcaTrailOn
    for (const d of Strategy.getDeals('open', symbol).filter((dd) =>
      dcaTrail
        ? // spec 408 §4.2: the next level after the ones already waiting
          dd.lastFilled + (dd.dcaTrail?.orders.length ?? 0) === index
        : dd.lastFilled + 1 === index + 1,
    )) {
      if (this.settings.dcaCondition === DCAConditionEnum.indicators) {
        const ind = startDcaLevelAnchors(this.settings.indicators)[index]
        if (ind) {
          const botFunctions = this.botFunctions.get(d.symbol.pair)
          if (!botFunctions) {
            continue
          }
          const { minPercFromLast } = ind
          if (minPercFromLast && !isNaN(+minPercFromLast)) {
            const diff = this.long ? d.lastPrice - price : price - d.lastPrice
            const absDiff = diff / d.lastPrice

            if (absDiff >= +minPercFromLast / 100) {
              const orders = botFunctions.createOrders(
                this.usdRateQuote.get(d.symbol.pair) ?? 0,
                d.startPrice,
                true,
                undefined,
                [],
                this.getBalances(d.symbol.pair),
                true,
              )
              const dcaOrder = orders.find((o) => o.levelNumber === index + 1)
              if (dcaOrder && dcaTrail) {
                // spec 408 §3.2: the DCA signal starts (or joins) the trail
                // at the signal price; nothing fills until price turns
                this.joinDcaTrail(
                  d,
                  [{ ...dcaOrder, startTime: time, price }],
                  time,
                )
              } else if (dcaOrder) {
                d.activeOrders.push({ ...dcaOrder, startTime: time, price })
                this.processDCAOrders(d, {
                  open: price,
                  close: price,
                  high: price,
                  low: price,
                  time,
                  symbol,
                })
              }
            }
          }
        }
      }
    }
  }

  // ─── spec 408 — trailing base order and DCA orders ────────────────────────

  /** Set while a trailing base order fires, so openDeal sends it. */
  private firingTrailEntry = false

  /** Spec 408 §4.1: a deal is due on `s`; its base order starts trailing. */
  private holdTrailEntry(s: string, price: number, time: number) {
    const e = this.settings.entryExecution
    const state = startTrail({
      side: entryTrailSide(this.long),
      d: trailPercOf(e),
      price,
      now: time,
    })
    Strategy.trailEntries.set(s, {
      ...state,
      symbol: s,
      expireMs: trailExpireMsOf(e),
    })
  }

  /**
   * Spec 408 §4.1 / §8.1 — moves the pair's trailing base order along one
   * bar of the lowest interval, after the bar was processed. The bar is
   * walked on its price path (candlePath). A trail that started at this
   * bar's open (a start at the open, e.g. an indicator or timer start) walks
   * this bar; one that started at its close (ASAP, a restart after a close)
   * starts with the next bar. The expiry clock starts at the first bar the
   * trail walks and is tested at each bar's open time, before its prices:
   * `cancel` drops the entry (the bot looks for its next deal as usual),
   * `market` starts the deal at that bar's open. A fire starts the deal at
   * the trigger price (+ the slippage model) through openDeal, so every gate
   * of a deal start (and the host's approval) runs then; a refused start
   * drops the entry.
   */
  public advanceTrailEntries(b: FullBar): void {
    const e = Strategy.trailEntries.get(b.symbol)
    if (!e || this._stop || b.time < e.startedAt) {
      return
    }
    if (
      b.time === e.startedAt &&
      !(e.startPrice === b.open && b.open !== b.close)
    ) {
      return
    }
    if (!this.entryTrailOn) {
      Strategy.trailEntries.delete(b.symbol)
      return
    }
    const exec = this.settings.entryExecution
    const side = entryTrailSide(this.long)
    const d = trailPercOf(exec)
    let state: TrailEntry =
      e.expireMs > 0 && e.expiresAt === 0
        ? { ...e, expiresAt: b.time + e.expireMs }
        : e
    for (const price of candlePath(b)) {
      const step = stepTrail(state, { side, d, price, now: b.time })
      if (step.expired) {
        Strategy.trailEntries.delete(b.symbol)
        if (trailOnExpireOf(exec) === 'market') {
          this.fireTrailEntry(b.open, b)
        }
        return
      }
      state = { ...state, best: step.state.best, trigger: step.state.trigger }
      if (step.fired) {
        Strategy.trailEntries.delete(b.symbol)
        this.fireTrailEntry(state.trigger, b)
        return
      }
    }
    Strategy.trailEntries.set(b.symbol, state)
  }

  private fireTrailEntry(price: number, b: FullBar) {
    this.firingTrailEntry = true
    try {
      this.openDeal(price, b.time, b.high, b.low, b.symbol)
    } finally {
      this.firingTrailEntry = false
    }
  }

  /**
   * Spec 408 §4.2 — trailing DCA orders, stepped on `points` (the next
   * prices of the bar's path, in order). At each price the planned DCA
   * orders it reached leave the ladder and join the deal's wait (the first
   * one starts the trail at its level price); then the trail moves and is
   * tested. On fire every waiting level fills (fireDcaTrail).
   */
  private async trailDca(d: Deal, points: number[], b: FullBar): Promise<Deal> {
    if (d.status === 'closed') {
      return d
    }
    const side = entryTrailSide(this.long)
    const perc = trailPercOf(this.settings.dcaExecution)
    for (const price of points) {
      const reached = d.activeOrders.filter(
        (o) =>
          o.type === DCAOrderTypeEnum.dca &&
          (this.long ? price <= o.price : price >= o.price),
      )
      if (reached.length) {
        const ids = new Set(reached.map((o) => o.id))
        d.activeOrders = d.activeOrders.filter((o) => !ids.has(o.id))
        this.joinDcaTrail(d, reached, b.time)
      }
      const t = d.dcaTrail
      if (!t) {
        continue
      }
      const step = stepTrail(
        {
          startedAt: t.startedAt,
          startPrice: t.best,
          best: t.best,
          trigger: t.trigger,
          expiresAt: 0,
        },
        { side, d: perc, price, now: b.time },
      )
      d.dcaTrail = { ...t, best: step.state.best, trigger: step.state.trigger }
      if (step.fired) {
        d = await this.fireDcaTrail(d, b)
      }
    }
    return d
  }

  /** Spec 408 §4.2 — `orders` join the deal's DCA wait (starting it if none). */
  private joinDcaTrail(d: Deal, orders: FullGrid[], time: number) {
    // level order: the level price reaches first comes first
    const sorted = [...orders].sort((a, c) =>
      this.long ? c.price - a.price : a.price - c.price,
    )
    let t = d.dcaTrail
    if (!t) {
      const state = startTrail({
        side: entryTrailSide(this.long),
        d: trailPercOf(this.settings.dcaExecution),
        price: sorted[0].price,
        now: time,
      })
      t = {
        startedAt: state.startedAt,
        best: state.best,
        trigger: state.trigger,
        levels: [],
        orders: [],
      }
    }
    const all = [...t.orders, ...sorted]
    d.dcaTrail = {
      ...t,
      orders: all,
      levels: all.map((o) => o.levelNumber ?? 0).sort((a, c) => a - c),
    }
  }

  /**
   * Spec 408 §4.2 / §8.2 — the wait fires: every waiting level's DCA order
   * fills at the trigger price (+ the slippage model, as a market base
   * order; chase fills there too, spec 242 §7.2) at its planned size, in
   * level order, through the ordinary DCA fill path (budget check per
   * level, take profit rebuilt, stop line moved).
   */
  private async fireDcaTrail(d: Deal, b: FullBar): Promise<Deal> {
    const t = d.dcaTrail
    if (!t) {
      return d
    }
    delete d.dcaTrail
    const symbol = this.symbols.get(d.symbol.pair)
    let price = this.slippage
      ? t.trigger * (1 + ((this.long ? 1 : -1) * this.slippage) / 100)
      : t.trigger
    // §3.3 / §8.2: the trigger price (+ slippage), even where the bar
    // jumped past it — not clamped to the bar
    if (symbol) {
      price = this.math.round(price, symbol.priceAssetPrecision)
    }
    for (const o of t.orders) {
      d.activeOrders.push({ ...o, price })
    }
    return this.processDCAOrders(d, {
      open: price,
      high: price,
      low: price,
      close: price,
      time: b.time,
      symbol: b.symbol,
    })
  }

  private async processDCAOrders(d: Deal, b: FullBar) {
    let filledDCA = d.activeOrders
      .filter(
        (o) =>
          o.type === DCAOrderTypeEnum.dca || o.type === DCAOrderTypeEnum.bo,
      )
      .filter(this.filterFn.filledOrders(b))
      .map((o) => ({ ...o, filledTime: b.time }))
    const budget = filledDCA.length > 0 ? this.budgetFree(d.symbol.pair) : null
    if (budget !== null) {
      // budget cap: in fill order, each DCA order must fit what the
      // orders before it left. A refused order is dropped (live, the
      // exchange rejects it), so it cannot fill later at another price.
      const ordered = [...filledDCA].sort((a, B) =>
        this.long ? B.price - a.price : a.price - B.price,
      )
      let left = budget
      const refused = new Set<string>()
      const kept: typeof filledDCA = []
      for (const o of ordered) {
        const need = o.type === DCAOrderTypeEnum.dca ? this.budgetNeed(o) : 0
        if (need <= left + 1e-12) {
          left -= need
          kept.push(o)
        } else {
          Strategy.budgetSkipped.dca += 1
          Strategy.budgetSkipped.dcaOrders.add(
            `${d.id}:${o.levelNumber ?? d.lastFilled}`,
          )
          refused.add(o.id)
        }
      }
      if (refused.size) {
        d.activeOrders = d.activeOrders.filter((o) => !refused.has(o.id))
      }
      filledDCA = kept
    }
    if (filledDCA.length > 0) {
      for (const o of filledDCA.sort((a, B) =>
        this.long ? B.price - a.price : a.price - B.price,
      )) {
        d.lastFilled = Strategy.combo
          ? o.levelNumber
            ? o.levelNumber + 1
            : d.lastFilled
          : (o.levelNumber ?? d.lastFilled)
        if (Strategy.combo) {
          const m = this.createMinigrid(d, o, false, d.symbol.pair)
          if (m) {
            d.mingrids.push(m)
            for (const ao of m.activeOrders) {
              d.activeOrders.push({ ...ao, startTime: b.time })
            }
          }
        }
        this.updatePositionWithOrder(o, b.symbol)
        d.lastPrice = o.price
        d.lastTime = o.filledTime
      }
      d.filledOrders = [...d.filledOrders, ...filledDCA].map((o) => ({
        ...o,
        dealId: d.id,
      }))
      d = this.updateDeal(d, b)
      if (
        this.settings.useTp &&
        (this.settings.dealCloseCondition === CloseConditionEnum.tp ||
          this.tpAr) &&
        !Strategy.combo
      ) {
        const tpOrdersCurrent = this.getTP(d)
        d.activeOrders = [
          ...d.activeOrders.filter(this.filterTpOrders()),
          ...tpOrdersCurrent,
        ]
      }
      d.levels.max = Math.max(d.lastFilled, d.levels.max)
      d.levels.complete = Strategy.combo
        ? Math.max(d.lastFilled, 0)
        : d.levels.complete + filledDCA.length
      d = this.syncOrdersAfterFill(d, b.time)
    }
    return d
  }

  /**
   * After a fill that grew the deal (a DCA order, or a single-position
   * entry): drop filled orders from the active ones, close the history rows
   * of orders that were replaced, add the new ones and move the stop line.
   */
  private syncOrdersAfterFill(d: Deal, time: number) {
    const filledOrderIds = new Set(d.filledOrders.map((fo) => fo.id))
    d.activeOrders = d.activeOrders.filter((o) => !filledOrderIds.has(o.id))
    d.ordersHistory = d.ordersHistory.map((o) => {
      if (
        (o.type === DCAOrderTypeEnum.dca ||
          o.type === DCAOrderTypeEnum.bo ||
          o.type === DCAOrderTypeEnum.tp) &&
        !o.filledTime
      ) {
        if (
          !d.activeOrders.find(
            (g) => g.price === o.price && g.side === o.side && g.qty === o.qty,
          )
        ) {
          o.filledTime = time
        }
      }
      return o
    })
    d.ordersHistory = [
      ...d.ordersHistory,
      ...d.activeOrders
        .filter(
          (g) =>
            !d.ordersHistory.find(
              (oh) =>
                (oh.type === DCAOrderTypeEnum.dca ||
                  oh.type === DCAOrderTypeEnum.bo ||
                  oh.type === DCAOrderTypeEnum.tp ||
                  oh.type === DCAOrderTypeEnum.grid) &&
                !oh.filledTime &&
                g.price === oh.price &&
                g.side === oh.side &&
                g.qty === oh.qty,
            ),
        )
        .map((o) => ({ ...o, startTime: time })),
    ].map((o) => ({ ...o, dealId: d.id }))
    if (!Strategy.combo) {
      const slLine = this.getSlHistoryLine(d, time)
      d = this.replaceSlHistoryLine(d, slLine, time)
    }
    return d
  }

  get comboBasedOn() {
    return this.settings.comboTpBase &&
      !this.settings.useTp &&
      !this.settings.useSl
      ? ComboTpBase.filled
      : !this.settings.comboTpBase ||
          this.settings.comboTpBase === ComboTpBase.full
        ? ComboTpBase.full
        : ComboTpBase.filled
  }

  private getUnrealizedProfitPerDeal(deal: Deal): {
    unrealizedProfit: number
    usage: number
  } {
    const response = {
      unrealizedProfit: 0,
      usage: 0,
    }
    const { avgPrice, symbol } = deal
    const { comboTpBase, strategy } = this.settings
    if (avgPrice === 0) {
      return response
    }
    const price = Strategy.lastPrice.get(symbol.pair)
    if (!price) {
      return response
    }

    const usdRate = this.getUsdRate(symbol.pair, price, 'quote')
    const unrealizedPnL =
      strategy && price
        ? (this.long
            ? deal.currentBalance.base * price +
              deal.currentBalance.quote -
              deal.initialBalance.quote
            : deal.currentBalance.quote -
              (deal.initialBalance.base - deal.currentBalance.base) * price) *
          usdRate
        : undefined
    let unrealizedProfit = unrealizedPnL
    let usage = price
      ? this.futures
        ? this.coinm
          ? (Strategy.combo ? deal.usage.max.base : deal.usage.current.base) *
            price
          : Strategy.combo
            ? deal.usage.max.quote
            : deal.usage.current.quote
        : this.long
          ? Strategy.combo
            ? deal.usage.max.quote
            : deal.usage.current.quote
          : (Strategy.combo ? deal.usage.max.base : deal.usage.current.base) *
            price
      : undefined
    usage = (usage ?? 0) * usdRate * (this.profitBase ? price : 1)
    if (Strategy.combo) {
      const qty = this.long
        ? deal.currentBalance.base
        : deal.initialBalance.base - deal.currentBalance.base
      const quote =
        (this.long
          ? deal.initialBalance.quote - deal.currentBalance.quote
          : deal.currentBalance.quote) +
        (this.profitBase ? 0 : deal.profit.total * (this.long ? 1 : -1))
      const quoteTp = qty * price
      const base =
        quote / price +
        (this.profitBase ? deal.profit.total * (this.long ? 1 : -1) : 0)
      const commission = this.futures
        ? this.coinm
          ? qty * this.userFee
          : qty * price * this.userFee
        : this.profitBase
          ? qty * this.userFee
          : qty * price * this.userFee

      const comboBasedOn =
        !comboTpBase || comboTpBase === ComboTpBase.full
          ? ComboTpBase.full
          : ComboTpBase.filled
      const usageBase =
        comboBasedOn === ComboTpBase.full
          ? deal.usage.max.base
          : deal.usage.current.base
      const usageQuote =
        comboBasedOn === ComboTpBase.full
          ? deal.usage.max.quote
          : deal.usage.current.quote
      const total =
        deal.profit.total +
        (this.profitBase ? qty - base : quoteTp - quote) *
          (this.long ? 1 : -1) -
        commission

      const denominator = this.futures
        ? this.coinm
          ? usageBase
          : usageQuote
        : this.long
          ? usageQuote * (this.profitBase ? 1 / price : 1)
          : usageBase * (this.profitBase ? 1 : price)
      unrealizedProfit = total * usdRate * (this.profitBase ? price : 1)
      usage = denominator * usdRate * (this.profitBase ? price : 1)
    }
    return {
      unrealizedProfit: unrealizedProfit || 0,
      usage,
    }
  }

  public getUnrealizedProfit() {
    let unrealizedProfit = 0
    let usage = 0
    for (const d of Strategy.getDeals('open')) {
      const up = this.getUnrealizedProfitPerDeal(d)
      unrealizedProfit += up.unrealizedProfit
      usage += up.usage
    }
    return { unrealizedProfit, usage }
  }

  /** Open deals' unrealized P&L and usage summed per pair. */
  public getUnrealizedProfitByPair() {
    const byPair = new Map<
      string,
      { unrealizedProfit: number; usage: number }
    >()
    for (const d of Strategy.getDeals('open')) {
      const up = this.getUnrealizedProfitPerDeal(d)
      const acc = byPair.get(d.symbol.pair) ?? { unrealizedProfit: 0, usage: 0 }
      acc.unrealizedProfit += up.unrealizedProfit
      acc.usage += up.usage
      byPair.set(d.symbol.pair, acc)
    }
    return byPair
  }

  private getSLOrder(d: Deal, b: FullBar): { deal: Deal; order?: FullGrid } {
    const foundInSl =
      this.settings.dealCloseConditionSL === CloseConditionEnum.techInd
        ? this.settings.indicators.find(
            (i) =>
              i.type === IndicatorEnum.unpnl &&
              i.section === IndicatorSection.sl,
          )
        : undefined
    const foundInTp =
      this.settings.dealCloseCondition === CloseConditionEnum.techInd
        ? this.settings.indicators.find(
            (i) =>
              i.type === IndicatorEnum.unpnl &&
              i.section !== IndicatorSection.sl,
          )
        : undefined
    const hasUnPnl = foundInSl || foundInTp
    const botFunctions = this.botFunctions.get(d.symbol.pair)
    const symbol = this.symbols.get(d.symbol.pair)
    if (!symbol || !botFunctions) {
      return { deal: d }
    }
    const trailing = this.dealTrailing(d, botFunctions)
    const dealSettings = this.dealSettings(d)
    if (
      dealSettings.dealCloseConditionSL !== CloseConditionEnum.tp &&
      !this.slAr &&
      !this.settings.useRiskReward &&
      !Strategy.combo &&
      !d.moveSlActivated &&
      !hasUnPnl &&
      !trailing.sl &&
      !trailing.tp
    ) {
      return { deal: d }
    }
    let close = false
    let closePrice = 0
    let slOrder: FullGrid | undefined
    let lock = false
    // whether the close is a stop loss — the live engine's `sl` close
    // trigger. Trailing take profit and unrealised-P&L indicator closes
    // are not.
    let stopLoss = false
    if (
      this.settings.useMultiSl &&
      this.settings.multiSl &&
      this.settings.multiSl.length > 0 &&
      !Strategy.combo &&
      this.settings.dealCloseConditionSL === CloseConditionEnum.tp
    ) {
      const slOrders = this.getTP(d, undefined, false, true)
      const filledSl = slOrders.filter((o) =>
        this.long ? o.price >= b.low : o.price <= b.high,
      )
      if (slOrders.length && filledSl.length) {
        d.ordersHistory = d.ordersHistory.map((o) => {
          if (o.slLine && filledSl.find((fsl) => fsl.price === o.price)) {
            o.filledTime = b.time
          }
          return o
        })
        const lastSl = filledSl.sort((a, bb) =>
          this.long ? a.price - bb.price : bb.price - a.price,
        )[0]
        d.filledOrders = [
          ...d.filledOrders,
          ...filledSl.map((fsl) => ({ ...fsl, filledTime: b.time })),
        ].map((o) => ({ ...o, dealId: d.id }))
        const filledBase = filledSl.reduce((acc, o) => acc + o.qty, 0)
        const filledQuote = filledSl.reduce(
          (acc, o) => acc + o.qty * o.price,
          0,
        )
        d.activeOrders = [
          ...d.activeOrders.filter(
            (deal) => deal.type && ![DCAOrderTypeEnum.dca].includes(deal.type),
          ),
        ]
        for (const sl of filledSl) {
          if (
            sl.tpSlTarget &&
            !(d.tpSlTargetFilled ?? []).includes(sl.tpSlTarget)
          ) {
            this.updatePositionWithOrder(sl, b.symbol)
            d.tpSlTargetFilled = [...(d.tpSlTargetFilled ?? []), sl.tpSlTarget]
          }
        }
        const newTpOrders = this.getTP(d)
        d.activeOrders = [
          ...d.activeOrders.filter(this.filterTpOrders()),
          ...newTpOrders,
        ]
        d.currentBalance.base = this.long
          ? d.currentBalance.base - filledBase
          : d.currentBalance.base + filledBase
        d.currentBalance.quote = this.long
          ? d.currentBalance.quote + filledQuote
          : d.currentBalance.quote - filledQuote
        const filled = d.filledOrders
          .filter((t) => !!t.tpSlTarget)
          .map((t) => t.tpSlTarget)
        const allFilled =
          d.tpSlTargetFilled?.filter((t) => filled.includes(t)).length ===
          this.settings.multiSl?.length
        /* const profit = this.getProfit(d)
        if (profit) {
          d.profit = profit
        } */
        if (allFilled) {
          this.stopLossCloses.add(lastSl)
        }
        return { deal: d, order: allFilled ? lastSl : undefined }
      }
    } else if (
      ((trailing.sl && d.trailingMode === TrailingModeEnum.tsl) ||
        (trailing.tp && d.trailingMode === TrailingModeEnum.ttp)) &&
      !Strategy.combo
    ) {
      if (d.trailingMode && d.trailingLevel) {
        if (
          (this.long && b.low <= d.trailingLevel) ||
          (!this.long && b.high >= d.trailingLevel)
        ) {
          // main-app spec 049 (spec 408 §6.1): a trailing TAKE PROFIT never
          // closes at or below break even — it is disarmed instead and
          // re-arms once price is back at the take-profit price. The price
          // tested is the level, where the close fills (spec 408 §3.3). A
          // trailing stop loss closes wherever it is.
          if (
            d.trailingMode === TrailingModeEnum.ttp &&
            !this.aboveBreakEven(d, d.trailingLevel)
          ) {
            d = this.disarmTrailing(d, b.time)
          } else {
            close = true
            closePrice = d.trailingLevel
            stopLoss = d.trailingMode === TrailingModeEnum.tsl
            // spec 408 §3.3 / §8.2: fills at the level, not clamped to the
            // bar where it jumped past it
            lock = true
          }
        }
      }
    } else if (
      dealSettings.useSl &&
      typeof d.slPerc !== 'undefined' &&
      // the deal's own stop condition: a host may switch a deal's stop on
      // as a price stop while the bot's stop is off (any stored condition)
      (dealSettings.dealCloseConditionSL === CloseConditionEnum.tp ||
        (this.settings.moveSL && d.moveSlActivated)) &&
      !Strategy.combo
    ) {
      const sl = d.slPerc
      const refPrice =
        this.dealBaseSlOn(d) === BaseSlOnEnum.avg ? d.avgPrice : d.startPrice
      const diff = this.long ? b.low - refPrice : refPrice - b.high
      if (diff / refPrice - this.userFee * 2 <= sl) {
        close = true
        stopLoss = true
        closePrice = refPrice * (this.long ? 1 - -sl : 1 + -sl)
      }
    } else if (this.settings.useRiskReward && !Strategy.combo) {
      const order = d.activeOrders.find((o) => o.type === DCAOrderTypeEnum.sl)
      if (order) {
        close = this.long
          ? order.price >= Math.min(b.low, b.close, b.open)
          : order.price <= Math.max(b.high, b.close, b.open)
        if (close) {
          closePrice = order.price
          slOrder = order
          lock = true
          stopLoss = true
        }
      }
    } else if (this.slAr) {
      const order = this.getTP(d, undefined, true, true)[0]
      if (order) {
        close = this.long
          ? order.price >= Math.min(b.low, b.close, b.open)
          : order.price <= Math.max(b.high, b.close, b.open)
        if (close) {
          closePrice = order.price
          slOrder = order
          lock = true
          stopLoss = true
        }
      }
    } else if (Strategy.combo) {
      if (dealSettings.useSl || dealSettings.useTp) {
        const slPerc = +(dealSettings.slPerc || '0')
        const tpPerc = +(dealSettings.tpPerc || '0')
        const useTp =
          dealSettings.useTp &&
          this.settings.dealCloseCondition === CloseConditionEnum.tp
        const useSl =
          dealSettings.useSl &&
          dealSettings.dealCloseConditionSL === CloseConditionEnum.tp
        const { qty, quote, commission, denominator, perc } = this.comboPnlAt(
          d,
          b.close,
        )
        if (
          isFinite(Math.abs(perc)) &&
          !isNaN(perc) &&
          !isNaN(this.math.round(perc * 100)) &&
          useSl &&
          slPerc >= perc * 100
        ) {
          close = true
          stopLoss = true
          const requiredPrice = this.profitBase
            ? -(quote * (this.long ? 1 : -1)) /
              (denominator * (slPerc / 100) +
                commission -
                qty * (this.long ? 1 : -1))
            : (denominator * (slPerc / 100) +
                commission +
                quote * (this.long ? 1 : -1)) /
              (qty * (this.long ? 1 : -1))
          closePrice = requiredPrice
        }
        if (
          isFinite(Math.abs(perc)) &&
          !isNaN(perc) &&
          !isNaN(this.math.round(perc * 100)) &&
          useTp &&
          // spec 408 §6.3: a trailing take profit closes below, not here
          !this.comboTrailingTpOn(d) &&
          tpPerc <= perc * 100
        ) {
          close = true
          stopLoss = false
          const requiredPrice = this.profitBase
            ? -(quote * (this.long ? 1 : -1)) /
              (denominator * (tpPerc / 100) +
                commission -
                qty * (this.long ? 1 : -1))
            : (denominator * (tpPerc / 100) +
                commission +
                quote * (this.long ? 1 : -1)) /
              (qty * (this.long ? 1 : -1))
          closePrice = requiredPrice
        }
        if (
          !close &&
          useTp &&
          this.comboTrailingTpOn(d) &&
          isFinite(Math.abs(perc)) &&
          !isNaN(perc) &&
          !isNaN(this.math.round(perc * 100))
        ) {
          // spec 408 §6.3: the combo trailing take profit follows the deal's
          // net profit %, the same figure (and the same evaluation point) the
          // plain combo take profit closes on, so the two agree on when the
          // target is first reached. The grid keeps trading while it trails;
          // a fire closes at the price where profit is the fire level.
          const step = stepProfitTrail(d.comboTrail ?? null, {
            value: perc * 100,
            tpPerc,
            d: +(dealSettings.trailingTpPerc ?? '0'),
          })
          if (step.state) {
            d.comboTrail = step.state
          } else if (d.comboTrail) {
            delete d.comboTrail
          }
          if (step.fired && step.state) {
            close = true
            stopLoss = false
            const fireAt = step.state.fireAt
            closePrice = this.profitBase
              ? -(quote * (this.long ? 1 : -1)) /
                (denominator * (fireAt / 100) +
                  commission -
                  qty * (this.long ? 1 : -1))
              : (denominator * (fireAt / 100) +
                  commission +
                  quote * (this.long ? 1 : -1)) /
                (qty * (this.long ? 1 : -1))
          }
        }

        /* if (close) {
          console.log(
            b,
            'sl order',
            qty,
            'base',
            base,
            'qty',
            quoteTp,
            'qtp',
            quote,
            'q',
            d.profit.total,
            'deal',
            perc,
            'perc',
            total,
            'total',
            denominator,
            'deno',
            commission,
            'fee',
            closePrice,
            'close price',
          )
        } */
      }
    }
    if (hasUnPnl && !close) {
      const slGroups = this.settings.indicatorGroups.filter(
        (g) =>
          g.action === IndicatorAction.closeDeal &&
          g.section === IndicatorSection.sl,
      )
      const tpGroups = this.settings.indicatorGroups.filter(
        (g) =>
          g.action === IndicatorAction.closeDeal &&
          g.section !== IndicatorSection.sl,
      )
      const slGroup = foundInSl
        ? slGroups.find((g) => g.id === foundInSl?.groupId)
        : undefined
      const tpGroup = foundInTp
        ? tpGroups.find((g) => g.id === foundInTp?.groupId)
        : undefined
      const slIndicatorsInGroup = slGroup
        ? this.settings.indicators.filter(
            (i) =>
              i.indicatorAction === IndicatorAction.closeDeal &&
              i.section === IndicatorSection.sl &&
              i.groupId === slGroup.id,
          )
        : undefined
      const tpIndicatorsInGroup = tpGroup
        ? this.settings.indicators.filter(
            (i) =>
              i.indicatorAction === IndicatorAction.closeDeal &&
              i.section !== IndicatorSection.sl &&
              i.groupId === tpGroup.id,
          )
        : undefined
      const slGroupLogicOr = slGroup?.logic === IndicatorsLogicEnum.or
      const tpGroupLogicOr = tpGroup?.logic === IndicatorsLogicEnum.or
      // Whether the unrealized-P&L indicator's group can close on its own.
      const slLogicOr = groupStandsAlone(
        slGroups,
        slGroup?.id,
        this.settings.stopDealSlLogic,
      )
      const tpLogicOr = groupStandsAlone(
        tpGroups,
        tpGroup?.id,
        this.settings.stopDealLogic,
      )
      const slInidcators = foundInSl
        ? this.settings.indicators.filter(
            (i) =>
              i.indicatorAction === IndicatorAction.closeDeal &&
              i.section === IndicatorSection.sl,
          )
        : undefined
      const tpInidcators = foundInTp
        ? this.settings.indicators.filter(
            (i) =>
              i.indicatorAction === IndicatorAction.closeDeal &&
              i.section !== IndicatorSection.sl,
          )
        : undefined
      if (
        (foundInSl &&
          ((slInidcators?.length ?? 0) === 1 ||
            ((slIndicatorsInGroup?.length ?? 0) === 1 && slLogicOr) ||
            (slGroups.length === 1 && slGroupLogicOr) ||
            (slLogicOr && slGroupLogicOr))) ||
        (foundInTp &&
          ((tpInidcators?.length ?? 0) === 1 ||
            ((tpIndicatorsInGroup?.length ?? 0) === 1 && tpLogicOr) ||
            (tpGroups.length === 1 && tpGroupLogicOr) ||
            (tpLogicOr && tpGroupLogicOr)))
      ) {
        const slConditionGt =
          (foundInSl
            ? (foundInSl?.unpnlCondition ?? this.defaultUnpnlCondition)
            : null) === IndicatorStartConditionEnum.gt
        const tpConditionGt =
          (foundInTp
            ? (foundInTp?.unpnlCondition ?? this.defaultUnpnlCondition)
            : null) === IndicatorStartConditionEnum.gt

        const slValue = (foundInSl?.unpnlValue ?? this.defaultUnpnl) / 100
        const tpValue = (foundInTp?.unpnlValue ?? this.defaultUnpnl) / 100
        const min = Math.max(
          foundInSl && !slConditionGt ? slValue : -Infinity,
          foundInTp && !tpConditionGt ? tpValue : -Infinity,
        )
        const max = Math.min(
          foundInSl && slConditionGt ? slValue : Infinity,
          foundInTp && tpConditionGt ? tpValue : Infinity,
        )
        const diff = this.long ? b.close - d.avgPrice : d.avgPrice - b.close
        const unPnl = diff / d.avgPrice - this.userFee * 2
        const high = unPnl >= max
        const low = unPnl <= min
        close = high || low
        closePrice =
          ((high ? max : min) * (this.long ? 1 : -1) + 1) * d.avgPrice
      }
    }
    if (close) {
      const orderPrice = lock
        ? closePrice
        : closePrice *
          (Strategy.combo || (d.trailingLevel && d.trailingMode)
            ? 1
            : this.long
              ? 1 + this.userFee * 2
              : 1 - this.userFee * 2)
      const min = Math.min(b.low, b.close, b.open)
      const max = Math.max(b.high, b.close, b.open)
      const fillPrice = lock
        ? closePrice
        : orderPrice >= min && orderPrice <= max
          ? orderPrice
          : orderPrice >= max
            ? max
            : min
      // Combo targets are P&L percentages, not price changes. Validate the
      // closing order's notional at its fill price, including leveraged losses.
      const comboProfitBase = Strategy.combo && this.profitBase
      slOrder =
        lock && slOrder && !comboProfitBase
          ? slOrder
          : this.getTP(
              d,
              Strategy.combo ? fillPrice : undefined,
              false,
              true,
            )[0]
      if (!comboProfitBase) {
        slOrder.price = fillPrice
      }
      if (this.profitSplit) {
        // sized at the price it closes at, as the live engine does
        slOrder.qty = this.splitCloseQty(d, slOrder.price)
      }
      this.updatePositionWithOrder(slOrder, b.symbol)
      if (stopLoss) {
        this.stopLossCloses.add(slOrder)
      }
      return { deal: d, order: slOrder }
    }
    return { deal: d }
  }

  private checkMinTp(price: number, d: Deal, section: 'tp' | 'sl') {
    let value: number | undefined
    let isGt = true
    if (
      section !== 'sl' &&
      this.settings.useMinTP &&
      this.settings.dealCloseCondition === CloseConditionEnum.techInd &&
      this.settings.minTp &&
      checkNumber(this.settings.minTp)
    ) {
      value = +(this.settings.minTp ?? '0') / 100
    }
    if (section === 'sl') {
      const foundUnpnl =
        this.settings.dealCloseConditionSL === CloseConditionEnum.techInd
          ? this.settings.indicators.find(
              (i) =>
                i.type === IndicatorEnum.unpnl &&
                i.section === IndicatorSection.sl,
            )
          : undefined
      if (foundUnpnl) {
        isGt =
          (foundUnpnl.unpnlCondition ?? this.defaultUnpnlCondition) ===
          IndicatorStartConditionEnum.gt
        value = (foundUnpnl.unpnlValue ?? this.defaultUnpnl) / 100
      }
    }
    if (section === 'tp') {
      const foundUnpnl =
        this.settings.dealCloseCondition === CloseConditionEnum.techInd
          ? this.settings.indicators.find(
              (i) =>
                i.type === IndicatorEnum.unpnl &&
                i.section !== IndicatorSection.sl,
            )
          : undefined
      // Applies while the P&L indicator is ANDed with others; a P&L group
      // standing alone between ORs closes by itself instead.
      const unpnlAnded =
        !!foundUnpnl &&
        !groupStandsAlone(
          this.settings.indicatorGroups.filter(
            (g) =>
              g.action === IndicatorAction.closeDeal &&
              g.section !== IndicatorSection.sl,
          ),
          foundUnpnl.groupId,
          this.settings.stopDealLogic,
        )
      if (foundUnpnl && unpnlAnded) {
        isGt =
          (foundUnpnl.unpnlCondition ?? this.defaultUnpnlCondition) ===
          IndicatorStartConditionEnum.gt
        value = (foundUnpnl.unpnlValue ?? this.defaultUnpnl) / 100
      }
    }
    if (typeof value !== 'undefined') {
      const diff = this.long ? price - d.avgPrice : d.avgPrice - price
      const current = diff / d.avgPrice - this.userFee * 2
      return isGt ? current >= value : current <= value
    }
    return true
  }

  closeAllDealForAllSymbols(lastTime?: number) {
    for (const symbol of this.symbols.keys()) {
      this.closeAllDealsForPair(symbol, lastTime)
    }
  }

  getOpenDealIdsForPair(pair: string): string[] {
    return Strategy.getDeals('open', pair).map((d) => d.id)
  }

  closeAllDealsForPair(pair: string, lastTime?: number) {
    const lastPrice = Strategy.lastPrice.get(pair)
    if (!lastPrice) {
      return
    }
    const b: FullBar = {
      open: lastPrice,
      close: lastPrice,
      high: lastPrice,
      low: lastPrice,
      time: lastTime || Date.now(),
      symbol: pair,
    }
    this.closeAllDeals(b, true, false, true)
  }

  /**
   * Closes the pair's open deals at `b.open`. `enteredAfterOpen` (spec 021):
   * deals that entered later in bar `b` than its open (an ASAP/timer base
   * order fills at the bar close); they are left open, a close at `b.open`
   * would exit them at a price from before their entry.
   */
  closeAllDeals(
    b: FullBar,
    sl = false,
    ignoreTp = false,
    stop = false,
    enteredAfterOpen?: ReadonlySet<string>,
  ) {
    const allDeals = Strategy.getDeals('open', b.symbol).filter(
      (d) =>
        !enteredAfterOpen?.has(d.id) &&
        ((!stop && this.checkMinTp(b.open, d, sl ? 'sl' : 'tp')) || stop),
    )
    const approveDealClose = Strategy.hooks?.approveDealClose
    for (const d of allDeals) {
      if (
        approveDealClose &&
        !sl &&
        !stop &&
        !this.askHost(() =>
          approveDealClose({
            dealId: d.id,
            symbol: d.symbol.pair,
            price: b.open,
            time: b.time,
            trigger: 'indicator',
          }),
        )
      ) {
        // 1.8.0: a take-profit close signal the host held — the deal stays open
        continue
      }
      this.closeSignalDeal(d, b, ignoreTp)
    }
  }

  private closeSignalDeal(d: Deal, b: FullBar, ignoreTp: boolean) {
    const position = Strategy.emptyPositon
    Strategy.position.set(b.symbol, position)
    const tp = ignoreTp ? undefined : this.getTP(d, b.open, true, false)[0]
    this.closeDeal(d, b, tp)
    this.processDealCloseFromMap(d)
  }

  stopByIndicator(b: FullBar) {
    Strategy.preventOpen = true
    const action = this.settings.stopType || CloseDCATypeEnum.closeByMarket
    Strategy.status =
      this.settings.stopStatus === 'monitoring' ? 'monitoring' : Strategy.status
    if (
      action === CloseDCATypeEnum.closeByMarket ||
      action === CloseDCATypeEnum.closeByLimit
    ) {
      return this.closeAllDeals(b, true, false, true)
    }
    if (action === CloseDCATypeEnum.cancel) {
      this.closeAllDeals(b, true, true, true)
    }
  }

  private closeMinigrid(minigrid: Minigrid): Minigrid {
    return { ...minigrid, status: 'close' }
  }

  private closeDeal(
    d: Deal,
    b: FullBar,
    tpOrder?: FullGrid,
    liquidationPrice?: number,
  ): { deal: Deal; closePrice: number } {
    let closePrice = b.close
    let profit: ReturnType<typeof this.getProfit> | undefined
    d.status = 'closed'
    if (d.dcaTrail) {
      // spec 408 §4.2: the deal closing drops a trailing DCA wait
      delete d.dcaTrail
    }
    d.closedTime = tpOrder?.filledTime ?? b.time
    d.ordersHistory = d.ordersHistory.map((o) =>
      o.filledTime ? { ...o } : { ...o, filledTime: b.time },
    )
    d.duration = d.closedTime - d.startTime
    d.splitDuration = friendlyTime(d.duration)
    d.mingrids = d.mingrids.map((m) => this.closeMinigrid(m))
    d.liquidationPrice = liquidationPrice
    d.lastIndex = Strategy.lastIndex
    Strategy.lastIndex++
    if (tpOrder && tpOrder.qty > 0) {
      const { price } = tpOrder
      closePrice = price
      d.closePrice = price
      d.lastPrice = price
      d.lastTime = tpOrder.filledTime ?? b.time
      d.filledOrders = [
        ...d.filledOrders.filter((fo) => fo.id !== tpOrder.id),
        { ...tpOrder, filledTime: b.time },
      ].map((o) => ({ ...o, dealId: d.id }))
      const _profit = this.getProfit(d, b.time)
      if (_profit) {
        d.profit = _profit
        profit = d.profit
      }
    } else {
      const usageBase =
        this.comboBasedOn === ComboTpBase.full
          ? d.usage.max.base
          : d.usage.current.base
      const usageQuote =
        this.comboBasedOn === ComboTpBase.full
          ? d.usage.max.quote
          : d.usage.current.quote
      const denominator =
        (this.futures
          ? this.coinm
            ? usageBase
            : usageQuote
          : this.long
            ? usageQuote * (this.profitBase ? 1 / d.lastPrice : 1)
            : usageBase * (this.profitBase ? 1 : d.lastPrice)) / this.leverage
      d.profit.perc = this.math.round((d.profit.total / denominator) * 100, 2)
      const precision = this.precision.get(d.symbol.pair) ?? 8
      d.profit.total = this.math.round(d.profit.total, precision + 3)
      d.profit.totalUsd = this.math.round(d.profit.totalUsd, 2)
      profit = d.profit
    }
    d = this.updateDealEquity(d)
    const key = this.profitBase
      ? d.symbol.baseAsset.name
      : d.symbol.quoteAsset.name
    let balance = Strategy.balanceForProfit
    const initialBalance = Strategy.initialBalance
    if (profit) {
      const other = this.profitInOther(d, profit.total)
      Strategy.balance.set(
        key,
        (Strategy.balance.get(key) ?? 0) + profit.total - other.value,
      )
      if (other.value !== 0) {
        const otherKey = this.profitBase
          ? d.symbol.quoteAsset.name
          : d.symbol.baseAsset.name
        Strategy.balance.set(
          otherKey,
          (Strategy.balance.get(otherKey) ?? 0) + other.amount,
        )
        Strategy.totalProfitOther += other.value
      }
      Strategy.balanceForProfit += profit.total
      balance = Strategy.balanceForProfit
      Strategy.balanceUsd += profit.totalUsd
      if (profit.total > 0 && profit.total > Strategy.maxProfit.asset) {
        Strategy.maxProfit.asset = profit.total
        Strategy.maxProfit.usd = profit.totalUsd
        Strategy.maxProfit.perc = profit.perc
      }
      if (profit.total < 0 && profit.total < Strategy.maxLoss.asset) {
        Strategy.maxLoss.asset = profit.total
        Strategy.maxLoss.usd = profit.totalUsd
        Strategy.maxLoss.perc = profit.perc
      }
      /* if (profit.totalUsd > 0 && profit.totalUsd > Strategy.maxProfitUsd) {
        Strategy.maxProfitUsd = profit.totalUsd
      }
      if (profit.totalUsd < 0 && profit.totalUsd < Strategy.maxLossUsd) {
        Strategy.maxLossUsd = profit.totalUsd
      } */
      if (!Strategy.previousDeal && profit.total > 0) {
        Strategy.maxConsecutiveWins = 1
        Strategy.seriesWin.value = balance - initialBalance
        Strategy.seriesWin.valueUsd =
          Strategy.balanceUsd - Strategy.initialBalanceUsd
        Strategy.seriesWin.min = initialBalance
        Strategy.seriesWin.max = balance
        Strategy.seriesWin.minUsd = Strategy.initialBalanceUsd
        Strategy.seriesWin.maxUsd = Strategy.balanceUsd
        Strategy.seriesWin.perc = profit.totalUsd / Strategy.balanceUsd
      }
      if (!Strategy.previousDeal && profit.total < 0) {
        Strategy.maxConsecutiveLosses = 1
        Strategy.seriesLoss.value = initialBalance - balance
        Strategy.seriesLoss.valueUsd =
          Strategy.initialBalanceUsd - Strategy.balanceUsd
        Strategy.seriesLoss.min = balance
        Strategy.seriesLoss.max = initialBalance
        Strategy.seriesLoss.minUsd = Strategy.balanceUsd
        Strategy.seriesLoss.maxUsd = Strategy.initialBalanceUsd
        Strategy.seriesLoss.perc = profit.totalUsd / Strategy.balanceUsd
      }
      if (profit.total > 0) {
        if (Strategy.previousDeal && Strategy.previousDeal.profit.total < 0) {
          Strategy.seriesWin.count = 0
          Strategy.seriesLoss.count = 0
        }
        Strategy.seriesWin.count += 1
      }
      if (profit.total < 0) {
        if (Strategy.previousDeal && Strategy.previousDeal.profit.total > 0) {
          Strategy.seriesWin.count = 0
          Strategy.seriesLoss.count = 0
        }
        Strategy.seriesLoss.count += 1
      }
      Strategy.totalProfit += profit.total
      Strategy.totalProfitUsd += profit.totalUsd
      Strategy.totalProfitPerSymbol.set(
        d.symbol.pair,
        (Strategy.totalProfitPerSymbol.get(d.symbol.pair) ?? 0) + profit.total,
      )
      Strategy.totalProfitUsdPerSymbol.set(
        d.symbol.pair,
        (Strategy.totalProfitUsdPerSymbol.get(d.symbol.pair) ?? 0) +
          profit.totalUsd,
      )
    }

    if (Strategy.balanceUsd > Strategy.seriesWin.maxUsd) {
      Strategy.seriesWin.maxUsd = Strategy.balanceUsd
      Strategy.seriesWin.max = balance
      if (Strategy.seriesWin.min === 0) {
        Strategy.seriesWin.min =
          Strategy.seriesLoss.min === 0
            ? initialBalance
            : Math.min(Strategy.seriesLoss.min, initialBalance)
        Strategy.seriesWin.minUsd =
          Strategy.seriesLoss.minUsd === 0
            ? Strategy.initialBalanceUsd
            : Math.min(Strategy.seriesLoss.minUsd, Strategy.initialBalanceUsd)
      }
      const tempValueUsd = Strategy.seriesWin.maxUsd - Strategy.seriesWin.minUsd
      if (tempValueUsd > Strategy.seriesWin.valueUsd) {
        Strategy.seriesWin.perc = Math.abs(
          tempValueUsd / Strategy.seriesWin.minUsd,
        )
        Strategy.seriesWin.valueUsd = tempValueUsd
        Strategy.seriesWin.value =
          Strategy.seriesWin.max - Strategy.seriesWin.min
      }
    }
    if (Strategy.balanceUsd < Strategy.seriesWin.minUsd) {
      Strategy.seriesWin.min = balance
      Strategy.seriesWin.max = balance
      Strategy.seriesWin.minUsd = Strategy.balanceUsd
      Strategy.seriesWin.maxUsd = Strategy.balanceUsd
    }
    if (Strategy.balanceUsd < Strategy.seriesLoss.minUsd) {
      Strategy.seriesLoss.min = balance
      Strategy.seriesLoss.minUsd = Strategy.balanceUsd
      if (Strategy.seriesLoss.max === 0) {
        Strategy.seriesLoss.max =
          Strategy.seriesWin.max === 0
            ? initialBalance
            : Math.max(Strategy.seriesWin.max, initialBalance)
        Strategy.seriesLoss.maxUsd =
          Strategy.seriesWin.maxUsd === 0
            ? Strategy.initialBalanceUsd
            : Math.max(Strategy.seriesWin.maxUsd, Strategy.initialBalanceUsd)
      }
      const tempValueUsd =
        Strategy.seriesLoss.maxUsd - Strategy.seriesLoss.minUsd
      if (tempValueUsd > Strategy.seriesLoss.valueUsd) {
        Strategy.seriesLoss.perc = Math.abs(
          tempValueUsd / Strategy.seriesLoss.maxUsd,
        )
        Strategy.seriesLoss.valueUsd = tempValueUsd
        Strategy.seriesLoss.value =
          Strategy.seriesLoss.max - Strategy.seriesLoss.min
      }
    }
    if (Strategy.balanceUsd > Strategy.seriesLoss.maxUsd) {
      Strategy.seriesLoss.max = balance
      Strategy.seriesLoss.min = balance
      Strategy.seriesLoss.maxUsd = Strategy.balanceUsd
      Strategy.seriesLoss.minUsd = Strategy.balanceUsd
    }
    if (Strategy.seriesWin.count > Strategy.maxConsecutiveWins) {
      Strategy.maxConsecutiveWins = Strategy.seriesWin.count
    }
    if (Strategy.seriesLoss.count > Strategy.maxConsecutiveLosses) {
      Strategy.maxConsecutiveLosses = Strategy.seriesLoss.count
    }
    Strategy.previousDeal = d
    Strategy.lastClosedDeal = b.time
    Strategy.lastClosedDealPerSymbol.set(d.symbol.pair, b.time)
    const matched: CooldownStopTriggerEnum[] = []
    if ((tpOrder && this.stopLossCloses.has(tpOrder)) || liquidationPrice) {
      matched.push(CooldownStopTriggerEnum.sl)
    }
    if (profit && profit.total < 0) {
      matched.push(CooldownStopTriggerEnum.loss)
    }
    for (const trigger of matched) {
      Strategy.lastClosedDealByTrigger.set(trigger, b.time)
      const perSymbol =
        Strategy.lastClosedDealByTriggerPerSymbol.get(trigger) ?? new Map()
      perSymbol.set(d.symbol.pair, b.time)
      Strategy.lastClosedDealByTriggerPerSymbol.set(trigger, perSymbol)
    }
    this.setLastDealPerSymbol(d.symbol.pair, d.id)
    return { deal: d, closePrice }
  }

  private getCandleType(b: FullBar) {
    return b.close >= b.open ? CandleTypeEnum.bull : CandleTypeEnum.bear
  }

  private checkTrailing(d: Deal, price: number, time: number) {
    const botFunctions = this.botFunctions.get(d.symbol.pair)
    if (!botFunctions) {
      return d
    }
    if (Strategy.combo && this.comboTrailingTpOn(d)) {
      // spec 408 §6.3: a combo trail follows net profit %, in getSLOrder
      return d
    }
    const trailing = this.dealTrailing(d, botFunctions)
    if (!(trailing.sl || trailing.tp)) {
      return d
    }
    const { trailingSl, trailingTp, trailingTpPerc, tpPerc, slPerc } =
      this.dealSettings(d)
    const sellDisplacement = this.userFee * 2
    if (!d.bestPrice && d.bestPriceSet) {
      d.bestPrice = Math.max(price, d.startPrice)
      d.bestPriceSet = true
    } else if (
      (this.long && price > (d.bestPrice || 0)) ||
      (!this.long && price < (d.bestPrice || Infinity))
    ) {
      d.bestPrice = price
    }
    if (!d.trailingMode && trailingSl) {
      d.trailingMode = TrailingModeEnum.tsl
    }
    if (d.trailingMode !== TrailingModeEnum.ttp && trailingTp) {
      const unPnL = this.long
        ? (price - d.avgPrice) / d.avgPrice
        : (d.avgPrice - price) / d.avgPrice
      // arms at the engine's trailing take-profit price, average × (1 + take
      // profit + the round-trip fee), reached or passed
      if (trailingTpPerc && unPnL >= +tpPerc / 100 + sellDisplacement) {
        d.trailingMode = TrailingModeEnum.ttp
        // spec 408 §3 / engine: the trail follows the extreme reached SINCE
        // ARMING — an older extreme kept by a trailing stop loss must not
        // pin the level
        d.bestPrice = price
      }
    }
    if (!d.trailingMode) {
      d.bestPrice = 0
    }
    // spec 408 §3: trigger = best × (1 ∓ d/100), as the engine computes it —
    // no fee in the distance (the fee is in the arming price above)
    const sl = (+slPerc / 100) * (this.long ? 1 : -1)
    const tp = (+(trailingTpPerc ?? '0') / 100) * (this.long ? 1 : -1)
    const newTrailingLevel = d.bestPrice
      ? d.trailingMode === TrailingModeEnum.tsl && slPerc
        ? d.bestPrice * (1 + sl)
        : d.trailingMode === TrailingModeEnum.ttp && trailingTpPerc
          ? d.bestPrice * (1 - tp)
          : 0
      : 0
    if (newTrailingLevel !== d.trailingLevel && !Strategy.combo) {
      d.trailingLevel = newTrailingLevel
      const newSl = this.getSlHistoryLine(d, time)
      d = this.replaceSlHistoryLine(d, newSl, time)
    }

    return d
  }

  /** A combo deal's P&L if it closed at `price` (the combo TP / SL formula). */
  private comboPnlAt(d: Deal, price: number) {
    const qty = Math.max(
      this.long
        ? d.currentBalance.base
        : d.initialBalance.base - d.currentBalance.base,
      0,
    )
    const quote = this.long
      ? d.initialBalance.quote - d.currentBalance.quote
      : d.currentBalance.quote
    const quoteTp = qty * price
    const base = quote / price
    const commission = this.profitBase
      ? qty * this.userFee
      : qty * price * this.userFee
    const total =
      (this.profitBase ? qty - base : quoteTp - quote) * (this.long ? 1 : -1) -
      commission
    const usageBase =
      this.comboBasedOn === ComboTpBase.full
        ? d.usage.max.base
        : d.usage.current.base
    const usageQuote =
      this.comboBasedOn === ComboTpBase.full
        ? d.usage.max.quote
        : d.usage.current.quote
    const denominator =
      (this.futures
        ? this.coinm
          ? usageBase
          : usageQuote
        : this.long
          ? usageQuote * (this.profitBase ? 1 / price : 1)
          : usageBase * (this.profitBase ? 1 : price)) / this.leverage
    const perc = total / denominator
    return { qty, quote, commission, denominator, perc }
  }

  /**
   * Spec 408 §6.3 — combo bots trail their take profit: single target,
   * Percentage (`dealCloseCondition = tp`). Combo stop loss never trails.
   */
  private comboTrailingTpOn(d: Deal): boolean {
    const s = this.dealSettings(d)
    return !!(
      Strategy.combo &&
      s.useTp &&
      this.settings.dealCloseCondition === CloseConditionEnum.tp &&
      s.trailingTp &&
      checkNumber(s.trailingTpPerc) &&
      checkNumber(s.tpPerc) &&
      !s.useMultiTp
    )
  }

  /** Spec 408 / main-app spec 049 — drop an armed trailing take profit. */
  private disarmTrailing(d: Deal, time: number) {
    d.trailingMode = undefined
    d.trailingLevel = 0
    d.bestPrice = 0
    return this.replaceSlHistoryLine(d, this.getSlHistoryLine(d, time), time)
  }

  /**
   * Main-app spec 049 / 050 `closeIsAboveBreakEven`: a trailing take profit
   * closes only above the average plus the round-trip fee.
   */
  private aboveBreakEven(d: Deal, price: number): boolean {
    const avg = d.avgPrice
    if (!Number.isFinite(price) || !Number.isFinite(avg) || avg <= 0) {
      return false
    }
    const diff = this.long ? price - avg : avg - price
    return diff / avg - this.userFee * 2 > 0
  }

  /** Local DCA/Combo opt-out only; never interpret legacy TTP name flags. */
  private liquidationDisabled(): boolean {
    const name = this.settings.name ?? ''
    const separator = name.search(/[|#]/)
    if (separator < 0) {
      return false
    }
    let disabled = false
    for (const token of name.slice(separator + 1).split(/[\s,;|#]+/)) {
      const flag = /^liqoff=(0|1)$/i.exec(token)
      if (flag) {
        disabled = flag[1] === '1'
      }
    }
    return disabled
  }

  private checkPosition(b: FullBar) {
    if (!this.futures) {
      return
    }
    let current = Strategy.position.get(b.symbol)
    if (!current) {
      return
    }
    const long = current.side === PositionSide.LONG
    const price = long ? b.low : b.high
    const minPrice = Strategy.minPrice.get(b.symbol) ?? 0
    const maxPrice = Strategy.maxPrice.get(b.symbol) ?? 0
    if (minPrice === 0 || minPrice > b.low) {
      Strategy.minPrice.set(b.symbol, b.low)
    }
    if (maxPrice === 0 || maxPrice < b.high) {
      Strategy.maxPrice.set(b.symbol, b.high)
    }
    const close =
      !this.liquidationDisabled() &&
      (long
        ? current.liquidationPrice > price
        : current.liquidationPrice < price)
    if (close) {
      const allDeals = Strategy.getDeals('open', b.symbol)
      for (const d of allDeals) {
        const tp = this.getTP(d, current.liquidationPrice, true, false)[0]
        this.closeDeal(d, b, tp, current.liquidationPrice)
        this.processDealCloseFromMap(d)
      }
      current = Strategy.emptyPositon
      Strategy.position.set(b.symbol, current)
      if (this.settings.startCondition === StartConditionEnum.asap) {
        this.openDeal(current.liquidationPrice, b.time, b.high, b.low, b.symbol)
      }
    }
  }

  private checkCloseTimer(d: Deal, b: FullBar) {
    if (
      this.settings.closeByTimer &&
      this.settings.closeByTimerUnits &&
      this.settings.useTp
    ) {
      const closeTime =
        d.startTime +
        (this.settings.closeByTimerValue ?? 1) *
          (this.settings.closeByTimerUnits === CooldownUnits.seconds
            ? 1000
            : this.settings.closeByTimerUnits === CooldownUnits.minutes
              ? 60 * 1000
              : this.settings.closeByTimerUnits === CooldownUnits.hours
                ? 60 * 60 * 1000
                : 24 * 60 * 60 * 1000)
      if (closeTime <= b.time) {
        const order = this.getTP(d, b.open, true, false, closeTime)[0]
        this.updatePositionWithOrder(order, b.symbol)
        return order
      }
    }
  }

  private replacePortfolioValue(time: number, val: number, shared: number) {
    const current = Strategy.portfolio.get(time)
    if (current) {
      return Strategy.portfolio.set(time, current + val - shared)
    }
    return Strategy.portfolio.set(time, val)
  }

  public checkPortfolio(time: number, _price: number, symbol: string) {
    const key = `${symbol}-${time}`
    if (Strategy.portfolioTimes.has(key)) {
      return
    }
    Strategy.portfolioTimes.add(key)
    const { value, shared } = this.portfolioValue(_price, symbol)
    return this.replacePortfolioValue(time, value, shared)
  }

  /**
   * The pair's bar-close equity in USD (wallet + open deals' unrealized PnL)
   * and the part of it shared with the other pairs (the common wallet asset),
   * which a second pair at the same time must not count again.
   */
  private portfolioValue(
    _price: number,
    symbol: string,
  ): { value: number; shared: number } {
    const openDeal = Strategy.getDeals('open', symbol)
    const fullSymbol = this.symbols.get(symbol)
    const baseBalance =
      Strategy.balance.get(fullSymbol?.baseAsset.name ?? '') ?? 0
    const quoteBalance =
      Strategy.balance.get(fullSymbol?.quoteAsset.name ?? '') ?? 0
    const baseRate = this.getUsdRate(symbol, _price, 'base')
    const quoteRate = this.getUsdRate(symbol, _price, 'quote')
    const baseUsd = baseBalance * baseRate
    const quoteUsd = quoteBalance * quoteRate
    const rate = this.profitBase ? baseRate : quoteRate
    const balanceUsd = this.math.round(baseUsd + quoteUsd)
    const shared = this.futures
      ? this.coinm
        ? baseUsd
        : quoteUsd
      : this.long
        ? quoteUsd
        : baseUsd
    if (!openDeal.length) {
      return { value: balanceUsd, shared }
    }
    // futures too: the per-symbol position's entry is a blend that drifts from
    // the open deals' own entries as other deals close, and it must not be
    // counted once per open deal — sum each open deal's own PnL instead
    let value = 0
    for (const o of openDeal) {
      const price = _price
      const tp = this.getTP(o, price, true, false)[0]
      const { price: tpPrice } = tp
      const qty = tp?.qty ?? 0
      if (qty === 0) {
        continue
      }
      const filledOrders = o.filledOrders.filter(
        (fo) =>
          fo.type &&
          [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(fo.type),
      )
      const filledTPOrders = o.filledOrders.filter(
        (fo) =>
          fo.type &&
          [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(fo.type),
      )
      const quote = Strategy.combo
        ? (this.long
            ? o.initialBalance.quote - o.currentBalance.quote
            : o.currentBalance.quote) +
          (this.profitBase ? 0 : o.profit.total * (this.long ? 1 : -1))
        : filledOrders.reduce((acc, fo) => (acc += fo.qty * fo.price), 0) -
          filledTPOrders.reduce((acc, fo) => (acc += fo.qty * fo.price), 0)
      const base = Strategy.combo
        ? this.long
          ? o.currentBalance.base
          : o.initialBalance.base - o.currentBalance.base
        : filledOrders.reduce((acc, fo) => (acc += fo.qty), 0) -
          filledTPOrders.reduce((acc, fo) => (acc += fo.qty), 0)
      const comboBase =
        quote / tpPrice +
        (this.profitBase ? o.profit.total * (this.long ? 1 : -1) : 0)
      const quoteTp = qty * tpPrice
      const commission = Strategy.combo
        ? this.profitBase
          ? qty * this.userFee
          : qty * tpPrice * this.userFee
        : o.filledOrders.reduce(
            (acc, v) =>
              (acc += this.profitBase
                ? v.qty * this.userFee
                : v.qty * v.price * this.userFee),
            0,
          )
      const unPnl =
        o.profit.total +
        (Strategy.combo
          ? (this.profitBase ? base - comboBase : quoteTp - quote) *
            (this.long ? 1 : -1)
          : (this.profitBase
              ? base -
                qty +
                ((qty * tpPrice - quote) / tpPrice) * (this.long ? 1 : -1)
              : qty * tpPrice -
                quote +
                (this.profitSplit ? base - qty : qty - base) *
                  tpPrice *
                  (this.long ? 1 : -1)) * (this.long ? 1 : -1)) -
        commission
      value += unPnl * rate
    }
    if (isNaN(value)) {
      value = 0
    }
    return { value: this.math.round(value + balanceUsd), shared }
  }

  /**
   * spec 019 — adds the pair's bar-close equity to the equity of its bar's
   * open time, valued exactly as the chart point (`checkPortfolio`) is, on
   * every lowest-interval bar. A new open time folds the previous one, whose
   * pairs are then all summed, into the max equity drawdown.
   */
  private trackEquity(time: number, price: number, symbol: string) {
    const track = Strategy.equityTrack
    if (track.time !== time) {
      this.foldEquityDrawdown()
      track.time = time
      track.value = 0
      track.symbols.clear()
    }
    if (track.symbols.has(symbol)) {
      return
    }
    const { value, shared } = this.portfolioValue(price, symbol)
    // the same sum as replacePortfolioValue: the first pair brings the wallet
    track.value = track.symbols.size ? track.value + value - shared : value
    track.symbols.add(symbol)
  }

  /** folds the pending open time's equity into `seriesLossE` (peak → trough) */
  private foldEquityDrawdown() {
    const track = Strategy.equityTrack
    if (!track.symbols.size) {
      return
    }
    const y = track.value
    track.symbols.clear()
    Strategy.equitySink?.(track.time, y)
    if (!track.started) {
      track.started = true
      Strategy.seriesLossE = { valueUsd: 0, minUsd: y, maxUsd: y, perc: 0 }
      return
    }
    if (y > Strategy.seriesLossE.maxUsd) {
      Strategy.seriesLossE = { ...Strategy.seriesLossE, minUsd: y, maxUsd: y }
      return
    }
    const tempValue = Strategy.seriesLossE.maxUsd - y
    if (tempValue > Strategy.seriesLossE.valueUsd) {
      Strategy.seriesLossE = {
        ...Strategy.seriesLossE,
        valueUsd: tempValue,
        minUsd: y,
        perc: tempValue / Strategy.seriesLossE.maxUsd,
      }
    }
  }

  /**
   * `notInBar` (spec 023): ids of deals that entered at `b`'s close in this
   * bar. Every price of `b` traded before their entry, so they are left out
   * of the TP/SL/DCA walk of `b` and first checked on the next bar.
   */
  public async checkDeals(
    checkPortfolio: boolean,
    b: FullBar,
    cbClose?: (price: number) => void,
    notInBar?: ReadonlySet<string>,
  ) {
    if (this._stop) {
      return
    }
    const key = `${b.symbol}-${b.time}`
    if (Strategy.candleTimes.has(key)) {
      return
    }
    Strategy.candleTimes.add(key)
    if (Strategy.candleTimes.size > 100) {
      const oldest = Strategy.candleTimes.keys().next().value
      if (oldest) {
        Strategy.candleTimes.delete(oldest)
      }
    }
    if (!this.settings.useMulti && !Strategy.edge) {
      if (Strategy.priceMin === 0 || b.low < Strategy.priceMin) {
        Strategy.priceMin = b.low
      }
      if (Strategy.priceMax === 0 || b.high > Strategy.priceMax) {
        Strategy.priceMax = b.high
      }
    }
    if (!Strategy.lowestDataForBnHSymbol) {
      Strategy.lowestDataForBnHSymbol = b.symbol
    }
    if (b.symbol === Strategy.lowestDataForBnHSymbol) {
      Strategy.lowestDataForBnH.set(b.time, b)
    }
    const fullSymbol = this.symbols.get(b.symbol)
    if (fullSymbol) {
      this.backfillUsdRates(b.symbol, b.close)
      const k = this.futures
        ? this.coinm
          ? fullSymbol.baseAsset.name
          : fullSymbol.quoteAsset.name
        : this.long
          ? fullSymbol.quoteAsset.name
          : fullSymbol.baseAsset.name
      if (!Strategy.balance.has(k)) {
        this.openDeal(b.close, b.time, b.high, b.low, b.symbol, true)
      }
    }
    if (checkPortfolio) {
      this.checkPortfolio(b.time, b.close, b.symbol)
    }
    // spec 019: the drawdown sees every lowest-interval bar, the chart ~100
    if (Strategy.equityBarKey === key) {
      Strategy.equityBarKey = ''
      this.trackEquity(b.time, b.close, b.symbol)
    }
    for (let d of Strategy.getDeals('open', b.symbol)) {
      if (notInBar?.has(d.id)) {
        continue
      }
      d = cloneDealForProcessing(d)
      let tpOrder: FullGrid | undefined
      tpOrder = this.checkCloseTimer(d, b)
      const bOpenHigh = { ...b, low: b.open }
      const bLowClose = { ...b, high: b.close }
      const bHighClose = { ...b, low: b.close }
      const bOpenLow = { ...b, high: b.open }
      const candleType = this.getCandleType(b)
      let closePrice = 0
      // spec 408 §4.2: trailing DCA orders walk the same candle path as the
      // rest of this loop — levels join on the way against the deal, the
      // trail fires on the way back (before the take profit is tested)
      const dcaTrail = this.dcaTrailOn
      if (this.long && !tpOrder) {
        if (candleType === CandleTypeEnum.bull) {
          // open -> low. Check DCA and SL
          const r = await this.processGridOrders(d, b)
          d = r.deal
          closePrice = r.closePrice
          if (d.status !== 'closed') {
            d = dcaTrail
              ? await this.trailDca(d, [b.open, b.low], b)
              : await this.processDCAOrders(d, b)
            const slReturn = this.getSLOrder(d, b)
            d = slReturn.deal
            if (slReturn.order) {
              tpOrder = slReturn.order
            }
            // low -> high. Check TP and move SL and check trailing
            if (!tpOrder) {
              if (dcaTrail) {
                d = await this.trailDca(d, [b.high], b)
              }
              const tpReturn = this.filterTP(d, bOpenHigh)
              d = tpReturn.deal
              tpOrder = tpReturn.order
              d = this.checkValue(b, d)
              d = this.checkTrailing(d, b.high, b.time)
            }
            // high -> close. Check SL if it was moved
            if (!tpOrder) {
              const slNext = this.getSLOrder(d, bHighClose)
              d = slNext.deal
              if (slNext.order) {
                tpOrder = slNext.order
              }
            }
            if (dcaTrail && !tpOrder) {
              d = await this.trailDca(d, [b.close], b)
            }
          }
        }
        if (candleType === CandleTypeEnum.bear) {
          // open -> high movement. Check TP and move SL and check trailing
          if (dcaTrail) {
            d = await this.trailDca(d, [b.open, b.high], b)
          }
          const tpReturn = this.filterTP(d, bOpenHigh)
          d = tpReturn.deal
          tpOrder = tpReturn.order
          d = this.checkValue(bOpenHigh, d)
          d = this.checkTrailing(d, b.high, b.time)
          // high -> low movement. Check SL if it was moved. If SL not filled check DCA
          if (!tpOrder) {
            const r = await this.processGridOrders(d, b)
            d = r.deal
            closePrice = r.closePrice
            if (d.status !== 'closed') {
              d = dcaTrail
                ? await this.trailDca(d, [b.low], b)
                : await this.processDCAOrders(d, b)
              const slReturn = this.getSLOrder(d, b)
              d = slReturn.deal
              if (slReturn.order) {
                tpOrder = slReturn.order
              }
            }
          }
          // low -> close movement. Check TP
          if (!tpOrder) {
            if (dcaTrail) {
              d = await this.trailDca(d, [b.close], b)
            }
            const tpReturnNext = this.filterTP(d, bLowClose)
            d = tpReturnNext.deal
            tpOrder = tpReturnNext.order
          }
        }
      } else if (!tpOrder) {
        if (candleType === CandleTypeEnum.bull) {
          // open -> low movement. Check TP and move SL and check trailing
          if (dcaTrail) {
            d = await this.trailDca(d, [b.open, b.low], b)
          }
          const tpReturn = this.filterTP(d, bOpenLow)
          d = tpReturn.deal
          tpOrder = tpReturn.order
          d = this.checkValue(bOpenLow, d)
          d = this.checkTrailing(d, b.low, b.time)
          // low -> high movement. Check moved SL, If SL not filled, check DCA
          if (!tpOrder) {
            const r = await this.processGridOrders(d, b)
            d = r.deal
            closePrice = r.closePrice
            if (d.status !== 'closed') {
              d = dcaTrail
                ? await this.trailDca(d, [b.high], b)
                : await this.processDCAOrders(d, b)
              const slReturn = this.getSLOrder(d, b)
              d = slReturn.deal
              if (slReturn.order) {
                tpOrder = slReturn.order
              }
            }
          }
          // high -> close. Check TP
          if (!tpOrder) {
            if (dcaTrail) {
              d = await this.trailDca(d, [b.close], b)
            }
            const tpReturnNext = this.filterTP(d, bHighClose)
            d = tpReturnNext.deal
            tpOrder = tpReturnNext.order
          }
        }
        if (candleType === CandleTypeEnum.bear) {
          // open -> high movement. Check for filled DCA and SL
          const r = await this.processGridOrders(d, bOpenHigh)
          d = r.deal
          closePrice = r.closePrice
          if (d.status !== 'closed') {
            d = dcaTrail
              ? await this.trailDca(d, [b.open, b.high], b)
              : await this.processDCAOrders(d, bOpenHigh)
            const slReturn = this.getSLOrder(d, bOpenHigh)
            d = slReturn.deal
            if (slReturn.order) {
              tpOrder = slReturn.order
            }

            // high -> low movement. Check for filled TP and move SL and check trailing
            if (!tpOrder) {
              if (dcaTrail) {
                d = await this.trailDca(d, [b.low], b)
              }
              const tpReturn = this.filterTP(d, b)
              d = tpReturn.deal
              tpOrder = tpReturn.order
              d = this.checkValue(b, d)
              d = this.checkTrailing(d, b.low, b.time)
            }
            // low -> close. Check SL if it was moved
            if (!tpOrder) {
              const slReturnNext = this.getSLOrder(d, bLowClose)
              d = slReturnNext.deal
              if (slReturnNext.order) {
                tpOrder = slReturnNext.order
              }
            }
            if (dcaTrail && !tpOrder) {
              d = await this.trailDca(d, [b.close], b)
            }
          }
        }
      }
      if (tpOrder) {
        const r = this.closeDeal(d, b, tpOrder)
        d = r.deal
        closePrice = r.closePrice
      }
      if (d.status === 'closed') {
        this.processDealCloseFromMap(d)
        if (closePrice && cbClose) {
          cbClose(closePrice)
        }
      } else {
        this.setDeal(d, d.status, b.symbol)
      }
    }
    this.checkPosition(b)
    this.updateBotMaxUsage()
  }

  /** The bot's peak usage over its open deals (after every bar, and an entry). */
  private updateBotMaxUsage() {
    const openDeals = Strategy.getDeals('open')
    if ((this.long || this.futures) && !this.coinm) {
      const all = openDeals.reduce(
        (acc, deal) => (acc += deal.usage.current.quote),
        0,
      )
      if (all > Strategy.maxUsage.bot) {
        Strategy.maxUsage.bot = all
        Strategy.maxUsage.botQuote = all
      }
    } else if (!this.long || this.coinm) {
      const all = openDeals.reduce(
        (acc, deal) => (acc += deal.usage.current.base),
        0,
      )
      if (all > Strategy.maxUsage.bot) {
        Strategy.maxUsage.bot = all
        Strategy.maxUsage.botQuote = openDeals.reduce(
          (acc, deal) =>
            acc +
            deal.filledOrders
              .filter(
                (df) =>
                  df.type &&
                  [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(df.type),
              )
              .reduce((acco, v) => acco + v.qty * v.price, 0),
          0,
        )
      }
    }
  }

  private checkValue(b: FullBar, d: Deal) {
    if (d.changed) {
      return d
    }
    const botFunctions = this.botFunctions.get(d.symbol.pair)
    if (!botFunctions) {
      return d
    }
    if (this.dealTrailing(d, botFunctions).sl) {
      return d
    }
    if (
      this.settings.moveSL &&
      typeof this.settings.moveSLTrigger !== 'undefined' &&
      typeof this.settings.moveSLValue !== 'undefined' &&
      (this.settings.dealCloseConditionSL === CloseConditionEnum.tp ||
        !d.moveSlActivated)
    ) {
      const trigger = +this.settings.moveSLTrigger / 100
      const value = +this.settings.moveSLValue / 100
      // the favourable extreme of the segment: live moves the stop as soon as
      // a tick touches the trigger, so a wick through it counts
      const last = this.long ? b.high : b.low
      const { avgPrice } = d
      const diff = this.long
        ? last - (avgPrice ?? last)
        : (avgPrice ?? last) - last
      const perc = diff / (avgPrice ?? 0)
      if (
        !isNaN(perc) &&
        isFinite(perc) &&
        perc - this.userFee * 2 >= trigger
      ) {
        d.changed = true
        d.slPerc = value
        d.moveSlActivated = true
        const slOrder = this.getSlHistoryLine(d, b.time)
        d = this.replaceSlHistoryLine(d, slOrder, b.time)
      }
    }
    return d
  }

  /** Percent of each deal's net profit kept in base, or undefined. */
  private get profitSplit(): number | undefined {
    if (!this.settings.profitSplitBase || Strategy.combo) {
      return
    }
    return activeProfitSplit({ ...this.settings, futures: this.futures })
  }

  /** Coins that close the deal at `price`, with its base share of the profit. */
  private splitCloseQty(deal: Deal, price: number): number {
    const symbol = this.symbols.get(deal.symbol.pair)
    const entries = deal.filledOrders.filter(
      (o) =>
        o.type && [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(o.type),
    )
    const closes = deal.filledOrders.filter(
      (o) =>
        o.type && [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(o.type),
    )
    const entryQty = entries.reduce((acc, o) => acc + o.qty, 0)
    const full = entryQty - closes.reduce((acc, o) => acc + o.qty, 0)
    if (!symbol || !this.profitSplit || !(entryQty > 0)) {
      return full
    }
    const keep = profitSplitKeep({
      long: this.long,
      share: this.profitSplit,
      entryQty,
      avgPrice: entries.reduce((acc, o) => acc + o.qty * o.price, 0) / entryQty,
      closes,
      price,
      fee: this.userFee,
      step: +symbol.baseAsset.step,
    })
    return keep > 0
      ? this.math.round(this.long ? full - keep : full + keep, 12)
      : full
  }

  /**
   * The part of a closed deal's profit taken in the pair's other currency:
   * `amount` in that currency, `value` in the profit currency.
   */
  private profitInOther(deal: Deal, total: number) {
    const none = { amount: 0, value: 0 }
    const price = deal.closePrice ?? deal.lastPrice
    if (!this.profitSplit || !(total > 0) || !(price > 0)) {
      return none
    }
    const coins = deal.filledOrders.reduce((acc, o) => {
      if (!o.type) return acc
      if ([DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(o.type)) {
        return acc + o.qty
      }
      return [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(o.type)
        ? acc - o.qty
        : acc
    }, 0)
    if (this.long) {
      return coins > 0
        ? { amount: coins, value: Math.min(total, coins * price) }
        : none
    }
    const value = Math.max(0, total + Math.min(0, coins))
    return { amount: value * price, value }
  }

  private getTP(
    deal: Deal,
    _price?: number,
    aggregate = false,
    sl = false,
    time?: number,
  ) {
    const {
      settings: { useMultiTp, multiTp, useMultiSl, multiSl },
    } = this
    const { tpPerc } = this.dealSettings(deal)
    const symbol = this.symbols.get(deal.symbol.pair)
    const botFunctions = this.botFunctions.get(deal.symbol.pair)
    if (!symbol || !botFunctions) {
      return []
    }
    const { filledOrders, tpSlTargetFilled, avgPrice, slPerc } = deal
    const precision = botFunctions.utils.getBaseAssetPrecision(symbol)
    const filledRegular = filledOrders.filter(
      (o) =>
        o.type && [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(o.type),
    )
    const filledTP = filledOrders.filter(
      (o) =>
        o.type && [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(o.type),
    )
    const qty = Strategy.combo
      ? this.long
        ? this.profitBase
          ? (deal.initialBalance.quote - deal.currentBalance.quote) /
            (_price || deal.avgPrice)
          : deal.currentBalance.base
        : this.profitBase
          ? deal.currentBalance.quote / (_price || deal.avgPrice)
          : deal.initialBalance.base - deal.currentBalance.base
      : filledRegular.reduce((acc, g) => acc + g.qty, 0) -
        filledTP.reduce((acc, g) => acc + g.qty, 0)
    const origQty = qty
    const quote = Strategy.combo
      ? deal.currentBalance.quote
      : filledRegular.reduce((acc, g) => acc + g.qty * g.price, 0) -
        filledTP.reduce((acc, g) => acc + g.qty * g.price, 0)
    const sellDisplacement = this.userFee * 2
    const priceDisplacement = this.long
      ? 1 + sellDisplacement
      : 1 - sellDisplacement
    const price = Strategy.combo
      ? deal.avgPrice * priceDisplacement
      : (sl && this.dealBaseSlOn(deal) === BaseSlOnEnum.start
          ? deal.startPrice
          : quote / qty) * priceDisplacement
    let tpPrice = this.math.round(
      _price ??
        price *
          (1 + (this.long ? 1 : -1) * (sl ? +(slPerc || '0') : +tpPerc / 100)),
      symbol.priceAssetPrecision,
    )
    if (tpPrice === deal.avgPrice) {
      tpPrice = this.math.round(
        (tpPrice +
          (this.long ? 1 : -1) *
            Number(`${1}e-${symbol.priceAssetPrecision}`)) *
          (this.long ? 1 + sellDisplacement : 1 - sellDisplacement),
        symbol.priceAssetPrecision,
      )
    }
    const tpOrder: FullGrid = {
      qty,
      price: tpPrice,
      type: DCAOrderTypeEnum.tp,
      side: this.long ? BotOrderSideEnum.sell : BotOrderSideEnum.buy,
      id: botFunctions.utils.id(20),
      filledTime: time,
    }
    if (this.tpAr && !sl && !_price) {
      const indicator = this.settings.indicators.find(
        (ind) =>
          ind.indicatorAction === IndicatorAction.closeDeal &&
          ind.section !== IndicatorSection.sl,
      )
      if (indicator) {
        let value = (deal.dynamicAr ?? []).find(
          (d) => d.id === indicator.uuid,
        )?.value
        if (value && !isNaN(value) && isFinite(value)) {
          value *= +(indicator.dynamicArFactor || '1')
          tpOrder.price = this.math.round(
            deal.avgPrice + value * (this.long ? 1 : -1),
            symbol?.priceAssetPrecision ?? 8,
          )
        }
      }
    }
    if (this.slAr && sl && !_price) {
      const indicator = this.settings.indicators.find(
        (ind) =>
          ind.indicatorAction === IndicatorAction.closeDeal &&
          ind.section === IndicatorSection.sl,
      )
      if (indicator) {
        let value = (deal.dynamicAr ?? []).find(
          (d) => d.id === indicator.uuid,
        )?.value
        if (value && !isNaN(value) && isFinite(value)) {
          value *= +(indicator.dynamicArFactor || '1')
          tpOrder.price = this.math.round(
            deal.startPrice + value * (this.long ? -1 : 1),
            symbol?.priceAssetPrecision ?? 8,
          )
        }
      }
    }
    if (qty < 0 && Strategy.combo) {
      return [{ ...tpOrder, qty: 0 }]
    }
    if (this.profitSplit) {
      const target =
        !sl && !aggregate && useMultiTp && multiTp?.length === 1
          ? avgPrice *
            (1 + (this.long ? 1 : -1) * (+multiTp[0].target / 100)) *
            priceDisplacement
          : undefined
      tpOrder.qty = this.splitCloseQty(deal, target ?? tpOrder.price)
    } else if (this.profitBase) {
      const newQty = this.math.round(
        (origQty * deal.avgPrice) / tpOrder.price,
        precision,
        true,
      )
      tpOrder.qty = this.coinm
        ? newQty
        : this.long
          ? Math.min(tpOrder.qty, newQty)
          : sl
            ? Math.min(tpOrder.qty, newQty)
            : Math.max(tpOrder.qty, newQty)
    }
    // Binance and Bybit linear futures allow reduce-only closes below the
    // opening notional minimum, including their paper counterparts.
    if (
      tpOrder.price * tpOrder.qty < symbol.quoteAsset.minAmount &&
      Strategy.combo &&
      !(
        this.futures &&
        !this.coinm &&
        [
          ExchangeEnum.binanceUsdm,
          ExchangeEnum.paperBinanceUsdm,
          ExchangeEnum.bybitUsdm,
          ExchangeEnum.paperBybitUsdm,
        ].includes(symbol.exchange)
      )
    ) {
      return [{ ...tpOrder, qty: 0 }]
    }
    /* if (
      tpOrder.price * tpOrder.qty < symbol.quoteAsset.minAmount &&
      !this.futures
    ) {
      tpOrder.qty = this.math.round(
        symbol.quoteAsset.minAmount / tpOrder.price,
        precision,
        false,
        true,
      )
    } */
    let tpOrders = [tpOrder]
    if (aggregate) {
      return tpOrders
    }
    if (!sl && useMultiTp) {
      let restQty = tpOrder.qty
      let end = false
      tpOrders = []
      const usedTp = (multiTp ?? [])
        .filter((mtp) => (tpSlTargetFilled ?? []).includes(mtp.uuid))
        .reduce((acc, tp) => acc + +tp.amount, 0)

      ;(multiTp ?? [])
        .sort((a, b) => +a.target - +b.target)
        .map((tp) => {
          if (end || tpSlTargetFilled?.includes(tp.uuid)) {
            return null
          }
          let priceTp = this.math.round(
            avgPrice *
              (1 + (this.long ? 1 : -1) * (+tp.target / 100)) *
              priceDisplacement,
            symbol.priceAssetPrecision,
          )
          if (priceTp === avgPrice) {
            priceTp = this.math.round(
              avgPrice +
                (this.long ? 1 : -1) *
                  Number(`${1}e-${symbol.priceAssetPrecision}`),
              symbol.priceAssetPrecision,
            )
          }
          let qtyTp = this.math.round(
            tpOrder.qty * (+tp.amount / (100 - usedTp)),
            precision,
          )
          if (qtyTp > restQty) {
            qtyTp = restQty
          }
          /* if (qtyTp < symbol.baseAsset.minAmount) {
            qtyTp = symbol.baseAsset.minAmount
          }
          if (priceTp * qtyTp < symbol.quoteAsset.minAmount) {
            qtyTp = symbol.quoteAsset.minAmount / priceTp
          } */
          const modQty = this.math.remainder(
            this.math.round(qtyTp, 12),
            symbol.baseAsset.step,
          )
          if (modQty !== 0) {
            qtyTp = this.math.round(
              qtyTp - modQty + symbol.baseAsset.step,
              precision,
              true,
            )
          }
          restQty -= qtyTp
          if (
            restQty < symbol.baseAsset.minAmount ||
            restQty * priceTp < symbol.quoteAsset.minAmount ||
            restQty < 0
          ) {
            end = true
            qtyTp =
              restQty > 0 && restQty > symbol.baseAsset.step
                ? this.math.round(qtyTp + restQty, precision)
                : qtyTp
          }
          return {
            ...tpOrder,
            qty: qtyTp,
            price: priceTp,
            id: botFunctions.utils.id(20),
            tpSlTarget: tp.uuid,
          }
        })
        .forEach((o) => {
          if (o) {
            tpOrders.push(o)
          }
        })
    }
    if (
      sl &&
      useMultiSl &&
      this.settings.dealCloseConditionSL === CloseConditionEnum.tp
    ) {
      let restQty = tpOrder.qty
      let end = false
      tpOrders = []
      const usedSL = (multiSl ?? [])
        .filter((msl) => (tpSlTargetFilled ?? []).includes(msl.uuid))
        .reduce((acc, _sl) => acc + +_sl.amount, 0)
      ;(multiSl ?? [])
        .sort((a, b) => +b.target - +a.target)
        .map((tp) => {
          if (end || deal?.tpSlTargetFilled?.includes(tp.uuid)) {
            return null
          }
          let priceSl = this.math.round(
            avgPrice *
              (1 + (this.long ? 1 : -1) * (+tp.target / 100)) *
              priceDisplacement,
            symbol.priceAssetPrecision,
          )
          if (priceSl === avgPrice) {
            priceSl = this.math.round(
              avgPrice +
                (this.long ? 1 : -1) *
                  Number(`${1}e-${symbol.priceAssetPrecision}`),
              symbol.priceAssetPrecision,
            )
          }
          let qtySl = this.math.round(
            tpOrder.qty * (+tp.amount / (100 - usedSL)),
            precision,
          )
          if (qtySl > restQty) {
            qtySl = restQty
          }
          if (qtySl < symbol.baseAsset.minAmount) {
            qtySl = symbol.baseAsset.minAmount
          }
          if (priceSl * qtySl < symbol.quoteAsset.minAmount) {
            qtySl = symbol.quoteAsset.minAmount / priceSl
          }
          const modQty = this.math.remainder(
            this.math.round(qtySl, 12),
            symbol.baseAsset.step,
          )
          if (modQty !== 0) {
            qtySl = this.math.round(
              qtySl - modQty + symbol.baseAsset.step,
              precision,
              true,
            )
          }
          restQty -= qtySl
          if (
            restQty < symbol.baseAsset.minAmount ||
            restQty * priceSl < symbol.quoteAsset.minAmount ||
            restQty < 0
          ) {
            end = true
            qtySl =
              restQty > 0 && restQty > symbol.baseAsset.step
                ? this.math.round(qtySl + restQty, precision)
                : qtySl
          }

          return {
            ...tpOrder,
            qty: qtySl,
            price: priceSl,
            id: botFunctions.utils.id(20),
            tpSlTarget: tp.uuid,
            type: DCAOrderTypeEnum.sl,
          }
        })
        .forEach((o) => {
          if (o) {
            tpOrders.push(o)
          }
        })
    }
    return tpOrders
  }

  private getUsage(d: Deal) {
    const _b = Strategy.combo ? (this.profitBase ? d.profit.total : 0) : 0
    const _q = Strategy.combo ? (!this.profitBase ? d.profit.total : 0) : 0
    const base = this.futures
      ? this.coinm
        ? this.long
          ? d.currentBalance.base
          : d.initialBalance.base - (d.currentBalance.base - _b)
        : 0
      : this.long
        ? 0
        : d.initialBalance.base - (d.currentBalance.base - _b)

    const quote = this.futures
      ? this.coinm
        ? 0
        : !this.long
          ? d.currentBalance.quote
          : d.initialBalance.quote - (d.currentBalance.quote - _q)
      : this.long
        ? d.initialBalance.quote - (d.currentBalance.quote - _q)
        : 0

    const usage = {
      current: {
        base: this.futures ? (this.coinm ? base : 0) : this.long ? 0 : base,
        quote: this.futures ? (this.coinm ? 0 : quote) : this.long ? quote : 0,
      },
    }
    return usage
  }

  private getProfit(d: Deal, time: number) {
    const { filledOrders } = d
    const { userFee } = this
    const usdRate =
      this.getUsdRate(
        d.symbol.pair,
        d.lastPrice,
        this.profitBase ? 'base' : 'quote',
      ) ?? 1
    const precision = this.precision.get(d.symbol.pair) ?? 8
    const commission = filledOrders
      .filter((o) => (Strategy.combo ? o.type === DCAOrderTypeEnum.tp : true))
      .reduce(
        (acc, v) =>
          (acc += this.profitBase
            ? v.qty * userFee
            : v.qty * v.price * userFee),
        0,
      )
    const regularOrders = filledOrders.filter(
      (fo) =>
        fo.type &&
        [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(fo.type),
    )

    const quote = Strategy.combo
      ? this.long
        ? d.initialBalance.quote - d.currentBalance.quote
        : d.currentBalance.quote
      : regularOrders.reduce((acc, ro) => (acc += ro.qty * ro.price), 0)
    const base = Strategy.combo
      ? Math.max(
          this.long
            ? d.currentBalance.base
            : d.initialBalance.base - d.currentBalance.base,
          0,
        )
      : regularOrders.reduce((acc, ro) => (acc += ro.qty), 0)
    const tpOrder = filledOrders.filter(
      (fo) =>
        fo.type && [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(fo.type),
    )
    const qty = tpOrder.reduce((acc, tpo) => acc + tpo.qty, 0)
    const quoteTp = tpOrder.reduce((acc, tpo) => acc + tpo.qty * tpo.price, 0)
    let price = quoteTp / qty
    price = isNaN(price) ? tpOrder[0]?.price : price
    const pureProfit =
      (this.profitBase
        ? base - qty + (quoteTp - quote) / price
        : quoteTp -
          quote +
          (this.profitSplit ? base - qty : qty - base) * price) *
        (this.long ? 1 : -1) -
      (d.liquidationPrice ? 0 : commission)
    if (pureProfit !== 0 && Strategy.combo) {
      Strategy.profits.push({
        total: pureProfit,
        totalUsd: pureProfit * usdRate,
        time,
      })
    }
    const total = pureProfit

    const totalUsd = total * usdRate
    const usageBase =
      this.comboBasedOn === ComboTpBase.full
        ? d.usage.max.base
        : d.usage.current.base
    const usageQuote =
      this.comboBasedOn === ComboTpBase.full
        ? d.usage.max.quote
        : d.usage.current.quote
    const denominator = Strategy.combo
      ? this.futures
        ? this.coinm
          ? usageBase
          : usageQuote
        : this.long
          ? usageQuote * (this.profitBase ? 1 / d.lastPrice : 1)
          : usageBase * (this.profitBase ? 1 : d.lastPrice)
      : this.profitBase
        ? base
        : quote
    const perc = this.math.round(
      (total / denominator) * 100 * /* Strategy.combo ? 1 : */ this.leverage,
      2,
      false,
      true,
    )
    /* console.log(
      'profit',
      base,
      'base',
      qty,
      'qty',
      quoteTp,
      'qtp',
      quote,
      'q',
      d.profit.total,
      'deal',
      perc,
      'perc',
      total,
      'total',
      denominator,
      'deno',
      commission,
      'fee',
      { ...d },
    ) */
    return {
      total: this.math.round(total, precision, false, true),
      totalUsd: this.math.round(totalUsd, 2),
      perc,
    }
  }

  get long() {
    return this.settings.strategy === StrategyEnum.long
  }

  get profitBase() {
    return (
      (this.futures && this.coinm) ||
      (!this.futures && this.settings.profitCurrency === 'base')
    )
  }

  /**
   * 1.27.2: a periodic-stats bucket (month / year) as % of the same capital as
   * the headline `netProfitTotalPerc` — the whole budget, on a fixed base, so
   * the periods add up to the headline. Drawdown / runup are the largest
   * peak-to-trough / trough-to-peak swing of the period's banked profit, on
   * that base. (The base was `initialBalanceUsd` — the first deal's pair
   * budget only — compounded period over period.)
   *
   * 1.28.0: the swing is walked in close order (the deals come in start
   * order), and deals that close on the same bar are one step — so a period's
   * path is a subsequence of the headline's and never swings further than it.
   */
  private getPeriodResult(deals: Deal[], base: number) {
    const closed = [...deals].sort(
      (a, b) => (a.closedTime ?? 0) - (b.closedTime ?? 0),
    )
    let cumulative = 0
    let peak = 0
    let trough = 0
    let maxDrawdown = 0
    let maxRunup = 0
    for (const [i, d] of closed.entries()) {
      cumulative += d.profit.totalUsd
      if (closed[i + 1]?.closedTime === d.closedTime) {
        continue
      }
      peak = Math.max(peak, cumulative)
      trough = Math.min(trough, cumulative)
      maxDrawdown = Math.max(maxDrawdown, peak - cumulative)
      maxRunup = Math.max(maxRunup, cumulative - trough)
    }
    const perc = (usd: number) =>
      base > 0 ? this.math.round((usd / base) * 100) : 0
    const netResult = perc(cumulative)
    return {
      netResult,
      drawdown: Math.min(netResult, -perc(maxDrawdown)),
      runup: Math.max(netResult, perc(maxRunup)),
    }
  }

  /**
   * USD rate of the currency usage is measured in. With `at`, the rate at that
   * symbol's price (e.g. the last bar of the test) instead of the host's live
   * price list.
   */
  /**
   * The host's live price list may not carry an asset (a tokenised stock
   * such as RAAPL on Bitget). findUSDRate then returns 0, and on a short spot
   * bot — budgeted in the base — every USD figure, the % base and the equity
   * shift collapse to 0. A rate the list could not supply is taken from the
   * pair's own price at its first bar; a rate the list did supply is kept.
   */
  private backfillUsdRates(symbol: string, price: number) {
    if (!(price > 0)) {
      return
    }
    const fill = (map: Map<string, number>, type?: 'base' | 'quote') => {
      const cur = map.get(symbol)
      if (cur !== undefined && cur > 0 && isFinite(cur)) {
        return
      }
      const rate = this.getUsdRate(symbol, price, type)
      if (rate > 0 && isFinite(rate)) {
        map.set(symbol, rate)
      }
    }
    fill(this.usdRate)
    fill(this.usdRateBase, 'base')
    fill(this.usdRateQuote, 'quote')
  }

  private getRate(at?: { symbol: string; price: number }) {
    const usdRateQuote = at
      ? this.getUsdRate(at.symbol, at.price, 'quote')
      : (this.usdRateQuote.values().next().value ?? 1)
    const usdRateBase = at
      ? this.getUsdRate(at.symbol, at.price, 'base')
      : (this.usdRateBase.values().next().value ?? 1)
    const usdRate = at
      ? this.getUsdRate(at.symbol, at.price)
      : (this.usdRate.values().next().value ?? 1)
    return this.futures
      ? usdRate
      : this.long
        ? this.profitBase
          ? usdRateQuote
          : usdRate
        : this.profitBase
          ? usdRate
          : usdRateBase
  }

  private getMaxLeverage(s: string) {
    if (!this.futures) {
      return
    }
    const symbol = this.symbols.get(s)
    const botFunctions = this.botFunctions.get(s)
    if (!symbol || !botFunctions) {
      return
    }
    const startPrice = this.long
      ? (Strategy.maxPrice.get(s) ?? 0)
      : (Strategy.minPrice.get(s) ?? 0)
    const extremum = this.long
      ? (Strategy.minPrice.get(s) ?? 0)
      : (Strategy.maxPrice.get(s) ?? 0)
    if (!startPrice || !extremum) {
      return
    }
    const dealOrders = botFunctions.createOrders(
      this.usdRateQuote.get(s) ?? 0,
      startPrice,
      true,
      undefined,
      undefined,
      this.balances,
      true,
    )
    const regular = dealOrders
      .filter(
        (d) =>
          d.type === DCAOrderTypeEnum.bo || d.type === DCAOrderTypeEnum.dca,
      )
      .filter((o) => (this.long ? o.price > extremum : o.price < extremum))
    if (regular.length) {
      const avgPrice = regular[regular.length - 1]?.avgPrice || 0
      const maxLeverage = this.long
        ? 1 / (1 - extremum / avgPrice)
        : 1 / (extremum / avgPrice - 1)
      return Math.max(this.math.round(maxLeverage, 0, true), 1)
    }
  }

  private getConfidenceGrade(): { level: string; number: number } {
    const number = Strategy.getDeals('closed').filter(
      (d) => d.closedTime && d.closedTime > d.startTime,
    ).length
    return {
      level:
        number < 107
          ? 'F'
          : number >= 107 && number < 133
            ? 'E'
            : number >= 133 && number < 164
              ? 'D'
              : number >= 164 && number < 208
                ? 'C'
                : number >= 208 && number < 273
                  ? 'B'
                  : number >= 273 && number < 385
                    ? 'A'
                    : 'A+',
      number,
    }
  }

  private getBuyAndHold(
    firstDataMap?: Map<string, FullBar>,
    lastDataMap?: Map<string, FullBar>,
  ) {
    if (!firstDataMap || !lastDataMap) {
      return
    }
    const firstData = firstDataMap.get(Strategy.lowestDataForBnHSymbol)
    const lastData = lastDataMap.get(Strategy.lowestDataForBnHSymbol)
    if (!lastData || !firstData) {
      return
    }
    const usdRateQuote = this.usdRateQuote.get(firstData.symbol) ?? 1
    const usdRate = this.usdRate.get(firstData.symbol) ?? 1
    const firstPrice = firstData?.close
    const lastPrice = lastData?.close
    const buyAndHoldUsage =
      (Strategy.initialBalance ?? 0) * (this.profitBase ? firstPrice : 1)
    const buyAndHold =
      firstPrice && lastPrice
        ? (buyAndHoldUsage / firstPrice) * lastPrice - buyAndHoldUsage
        : 0
    /* const buyAndHoldLastEquity =
      (firstPrice && lastPrice
        ? (buyAndHoldUsage / firstPrice) * lastPrice
        : 0) * this.leverage */
    const lowestData = Array.from(Strategy.lowestDataForBnH.values())
    const buyAndHoldEquity: BuyAndHoldEquity[] = []
    /*     buyAndHoldEquity.push({ value: buyAndHoldUsage, time: firstData.time })
    buyAndHoldEquity.push({ value: buyAndHoldLastEquity, time: lastData.time }) */
    if (lowestData.length > 2) {
      const steps = Math.min(Math.floor(lowestData.length / 2), 500)
      const step = Math.floor(lowestData.length / steps)
      const data: FullBar[] = []
      data.push(firstData)
      for (const i of [...Array(steps).keys()]) {
        const d = lowestData[i * step]
        if (
          d &&
          buyAndHoldEquity.filter((bh) => bh.time === d.time).length === 0
        ) {
          data.push(d)
        }
      }
      if (
        buyAndHoldEquity.filter((bh) => bh.time === lastData.time).length === 0
      ) {
        data.push(lastData)
      }

      buyAndHoldEquity.push({
        value: this.math.round(
          buyAndHoldUsage * (this.profitBase ? usdRateQuote : usdRate),
          4,
        ),
        time: firstData.time,
      })
      for (const d of data) {
        const lp = d.close
        const bh = this.math.round(
          firstPrice && lp
            ? (buyAndHoldUsage / firstPrice) *
                lp *
                (this.profitBase ? usdRateQuote : usdRate)
            : 0,
          3,
        )
        buyAndHoldEquity.push({ value: bh, time: d.time })
      }
    }
    return {
      buyAndHold,
      buyAndHoldUsd: buyAndHold * (this.profitBase ? usdRateQuote : usdRate),
      buyAndHoldUsage,
      buyAndHoldEquity: buyAndHoldEquity.sort((a, b) => a.time - b.time),
    }
  }

  private calculateCwr(deals: Deal[], lastDataItem: FullBar): number {
    const dealsByStart = deals.sort((a, b) => a.startTime - b.startTime)
    const [first] = dealsByStart
    if (!first) {
      return 0
    }
    const zone = this.calendarZone
    let dayStart = calendar.startOfDay(first.startTime, zone)
    const x: number[] = []
    const y: number[] = []
    let cwr = 0
    for (
      let i = dayStart, prev = 0, day = 1;
      prev <= (lastDataItem?.time ?? -1);
      i = dayStart, day++
    ) {
      const _deals = Strategy.getDeals('closed').filter(
        (d) => d.closedTime && d.closedTime >= prev && d.closedTime < i,
      )

      const profit = _deals.reduce((acc, v) => (acc += v.profit.total), 0)
      const usage = _deals.reduce(
        (acc, v) =>
          (acc += this.futures
            ? this.coinm
              ? Strategy.combo
                ? v.usage.max.base
                : v.usage.current.base
              : Strategy.combo
                ? v.usage.max.quote
                : v.usage.current.quote
            : this.long
              ? (Strategy.combo ? v.usage.max.quote : v.usage.current.quote) *
                (this.profitBase ? 1 / v.startPrice : 1)
              : (Strategy.combo ? v.usage.max.base : v.usage.current.base) *
                (this.profitBase ? 1 : v.startPrice)),
        0,
      )
      x.push(day)
      y.push((y[y.length - 1] ?? 0) + (usage === 0 ? 0 : profit / usage))

      dayStart = calendar.nextDay(dayStart, zone)

      prev = i
    }
    const beta =
      x.reduce((acc, v, i) => acc + v * y[i], 0) /
      x.reduce((acc, v) => acc + v ** 2, 0)

    const yPredict = x.map((v) => v * beta)

    const ssTot = y.reduce((acc, v) => acc + v ** 2, 0)

    const ssRes = y.reduce((acc, v, i) => acc + (v - yPredict[i]) ** 2, 0)

    const rSq = 1 - ssRes / ssTot

    const durationInPeriod = x.length

    const annualizedReturn = y[y.length - 1] * (365 / durationInPeriod)

    cwr = this.math.round(annualizedReturn * rSq, 4)

    return cwr
  }

  private prepareDeals(
    deals: Deal[],
    unrealizedByDeal?: Map<string, PreparedDeal['unrealized']>,
  ): PreparedDeal[] {
    if (Strategy.fullResult) {
      return deals
    }
    return deals.map((d) => ({
      symbol: d.symbol,
      transactionsCount: d.transactionsCount,
      transactions: d.transactions.map((t) => ({
        _id: t._id,
        updateTime: t.updateTime,
        side: t.side,
        amountBaseBuy: t.amountBaseBuy,
        amountQuoteBuy: t.amountQuoteBuy,
        amountBaseSell: t.amountBaseSell,
        amountQuoteSell: t.amountQuoteSell,
        priceBuy: t.priceBuy,
        priceSell: t.priceSell,
        profit: t.profit,
        profitUsd: t.profitUsd,
        baseAsset: t.baseAsset,
        quoteAsset: t.quoteAsset,
        profitAsset: t.profitAsset,
        index: t.index,
      })),
      mingrids: d.mingrids.map((m) => ({
        id: m.id,
        status: m.status,
        initialPrice: m.initialPrice,
        lastPrice: m.lastPrice,
        profit: m.profit,
        avgPrice: m.avgPrice,
        createTime: m.createTime,
        updateTime: m.updateTime,
        closeTime: m.closeTime,
        transactions: m.transactions,
        settings: {
          profitCurrency: m.settings.profitCurrency,
        },
      })),
      id: d.id,
      filledOrders: d.filledOrders.map((o) => ({
        price: o.price,
        side: o.side,
        id: o.id,
        qty: o.qty,
        filledTime: o.filledTime,
        startTime: o.startTime,
        dealId: o.dealId,
        type: o.type,
        minigridId: o.minigridId,
        ...(o.positionEntry ? { positionEntry: true } : {}),
      })),
      ordersHistory: [...d.ordersHistory, ...d.finishedOrdersHistory].map(
        (o) => ({
          price: o.price,
          side: o.side,
          id: o.id,
          filledTime: o.filledTime,
          startTime: o.startTime,
          dealId: o.dealId,
          avgLine: o.avgLine,
          type: o.type,
          minigridId: o.minigridId,
        }),
      ),
      status: d.status,
      startTime: d.startTime,
      closedTime: d.closedTime,
      profit: d.profit,
      usage: d.usage,
      levels: d.levels,
      duration: d.duration,
      splitDuration: d.splitDuration,
      number: d.number,
      avgPrice: d.avgPrice,
      startPrice: d.startPrice,
      liquidationPrice: d.liquidationPrice,
      closePrice: d.closePrice,
      volume: d.volume,
      equity: d.equity,
      equityInAsset: d.equityInAsset,
      ...(d.positionEntries ? { positionEntries: d.positionEntries } : {}),
      ...(d.status === 'open' && unrealizedByDeal?.has(d.id)
        ? { unrealized: unrealizedByDeal.get(d.id) }
        : {}),
    }))
  }

  private calculatePriceDeviation() {
    if (Strategy.priceMax === 0 || Strategy.priceMin === 0) {
      return 0
    }
    return this.math.round(
      ((Strategy.priceMax - Strategy.priceMin) / Strategy.priceMax) * 100,
      3,
    )
  }

  public returnResult(
    firstData: Map<string, FullBar>,
    lastData: Map<string, FullBar>,
    loadingTime: number,
    processingTime: number,
  ): DCABacktestingResult {
    // spec 019: the last open time of the test counts toward the drawdown
    this.foldEquityDrawdown()
    this.gridsOnPrice = new Map()
    this.pricesCache = new Map()
    const startResultProcessing = new Date().getTime()
    // the result is built on this instance, which may never have seen a bar
    // (per-symbol instances run them): backfill its rates from each pair's
    // first bar, as the instance that opened the deals did
    for (const [symbol, bar] of firstData) {
      this.backfillUsdRates(symbol, bar.close)
    }
    let allDeals = Strategy.getDeals()
    allDeals = allDeals.map((d) => {
      const symbol = this.symbols.get(d.symbol.pair)
      if (!symbol) {
        return d
      }
      return {
        ...d,
        avgPrice: this.math.round(d.avgPrice, symbol.priceAssetPrecision),
        closePrice: d.closePrice
          ? this.math.round(d.closePrice, symbol.priceAssetPrecision)
          : d.closePrice,
        startPrice: this.math.round(d.startPrice, symbol.priceAssetPrecision),
        duration:
          d.status === 'open'
            ? (lastData.get(d.symbol.pair)?.time ?? new Date().getTime()) -
              d.startTime
            : d.duration,
        splitDuration:
          d.status === 'open'
            ? friendlyTime(
                (lastData.get(d.symbol.pair)?.time ?? new Date().getTime()) -
                  d.startTime,
              )
            : d.splitDuration,
      }
    })
    let maxTheoreticalUsage =
      allDeals.length > 0
        ? allDeals[0].initialOrders
            .filter((io) => io.type !== DCAOrderTypeEnum.tp)
            .reduce(
              (acc, d) =>
                this.futures
                  ? this.coinm
                    ? (acc += d.qty)
                    : (acc += d.qty * d.price)
                  : !this.long
                    ? (acc += d.qty)
                    : (acc += d.qty * d.price),
              0,
            )
        : 0
    const {
      maxNumberOfOpenDeals: maxNumberOfOpenDealsString,
      maxDealsPerPair,
      useMulti,
    } = this.settings
    let maxNumberOfOpenDeals = 1
    if (
      maxNumberOfOpenDealsString &&
      maxNumberOfOpenDealsString !== '' &&
      !isNaN(+maxNumberOfOpenDealsString) &&
      +maxNumberOfOpenDealsString >= 0 &&
      (Strategy.multi || (!Strategy.multi && !useMulti))
    ) {
      maxNumberOfOpenDeals = +maxNumberOfOpenDealsString
    }
    if (
      maxDealsPerPair &&
      maxDealsPerPair !== '' &&
      !isNaN(+maxDealsPerPair) &&
      +maxDealsPerPair >= 0 &&
      !Strategy.multi &&
      useMulti &&
      !this.singlePosition
    ) {
      maxNumberOfOpenDeals = +maxDealsPerPair
    }
    maxTheoreticalUsage *= +maxNumberOfOpenDeals
    // 1.12.0: a position may hold up to its entry limit
    maxTheoreticalUsage *= this.positionBudgetEntries
    maxTheoreticalUsage /= this.leverage
    const precision = this.precision.values().next().value ?? 8
    const precisionQuote = this.precisionQuote.values().next().value ?? 8
    const totalProfit = this.math.round(Strategy.totalProfit, precision)
    const totalProfitUsd = this.math.round(Strategy.totalProfitUsd, 2)
    const totalDuration = allDeals.reduce((acc, d) => (acc += d.duration), 0)
    const lastDataItem = lastData?.values().next().value
    const firstDataItem = firstData?.get(lastDataItem?.symbol ?? '')
    const workingTime = Strategy.workingShift.reduce(
      (acc, ws) =>
        (acc += (ws.end || lastDataItem?.time || ws.start) - ws.start),
      0,
    )
    const closedDeals = allDeals.filter((d) => d.status === 'closed')
    const avgDuration =
      allDeals.length > 0
        ? this.math.round(totalDuration / allDeals.length, 0)
        : 0
    const openedDeals = allDeals.filter((d) => d.status === 'open')
    const workingDays = this.math.round(workingTime / (24 * 60 * 60 * 1000), 4)
    const profitDeals = allDeals.filter(
      (d) => isWinningDeal(d) && d.status === 'closed',
    )
    const lossDeals = allDeals.filter(
      (d) => !isWinningDeal(d) && d.status === 'closed',
    )
    const profitDuration = profitDeals.reduce(
      (acc, d) => (acc += d.duration),
      0,
    )
    const avgProfitDuration =
      profitDeals.length > 0
        ? this.math.round(profitDuration / profitDeals.length, 0)
        : 0
    const maxProfitDuration = Math.max(...profitDeals.map((d) => d.duration), 0)
    let stDevProfit = this.math.stDev(profitDeals.map((d) => d.profit.perc))
    stDevProfit = isNaN(stDevProfit) ? 0 : stDevProfit
    const lossDuration = lossDeals.reduce((acc, d) => (acc += d.duration), 0)
    const avgLossDuration =
      lossDeals.length > 0
        ? this.math.round(lossDuration / lossDeals.length, 0)
        : 0
    const maxLossDuration = Math.max(...lossDeals.map((d) => d.duration), 0)

    const allProfit = profitDeals.reduce((acc, d) => (acc += d.profit.total), 0)
    const allProfitUsd = profitDeals.reduce(
      (acc, d) => (acc += d.profit.totalUsd),
      0,
    )
    const allLoss = lossDeals.reduce((acc, d) => (acc += d.profit.total), 0)
    const allLossUsd = lossDeals.reduce(
      (acc, d) => (acc += d.profit.totalUsd),
      0,
    )
    const avgUsable =
      allDeals.length > 0
        ? this.math.round(
            allDeals.reduce(
              (acc, d) =>
                this.futures
                  ? this.coinm
                    ? (acc += d.usage.current.base)
                    : (acc += d.usage.current.quote)
                  : !this.long
                    ? (acc += d.usage.current.base)
                    : (acc += d.usage.current.quote),
              0,
            ) /
              allDeals.length /
              this.leverage,
            precision,
          )
        : 0
    let unrealizedPnL = 0
    let unrealizedPnLUsd = 0
    let unrealizedUsage = 0
    const unrealizedByDeal = new Map<string, PreparedDeal['unrealized']>()

    if (openedDeals.length > 0) {
      for (const od of openedDeals) {
        const symbol = this.symbols.get(od.symbol.pair)
        if (!symbol) {
          continue
        }
        // Value at the last candle; the host's price list is only a fallback.
        // Its keys need not match symbol.pair (Kraken lists BTC-USDT for
        // BTCUSDT), and requiring a match dropped the deal from the stat.
        const markPrice =
          lastData.get(od.symbol.pair)?.close ??
          this.prices.find((p) => p.symbol === symbol.pair)?.price
        if (markPrice != null) {
          const tp = this.getTP(od, markPrice, true, false)[0]
          const { price: tpPrice } = tp
          const qty = tp?.qty ?? 0
          if (qty === 0) {
            continue
          }
          const filledOrders = od.filledOrders.filter(
            (fo) =>
              fo.type &&
              [DCAOrderTypeEnum.dca, DCAOrderTypeEnum.bo].includes(fo.type),
          )
          const filledTPOrders = od.filledOrders.filter(
            (fo) =>
              fo.type &&
              [DCAOrderTypeEnum.tp, DCAOrderTypeEnum.sl].includes(fo.type),
          )
          const quote = Strategy.combo
            ? (this.long
                ? od.initialBalance.quote - od.currentBalance.quote
                : od.currentBalance.quote) +
              (this.profitBase ? 0 : od.profit.total * (this.long ? 1 : -1))
            : filledOrders.reduce((acc, fo) => (acc += fo.qty * fo.price), 0) -
              filledTPOrders.reduce((acc, fo) => (acc += fo.qty * fo.price), 0)
          const base = Strategy.combo
            ? this.long
              ? od.currentBalance.base
              : od.initialBalance.base - od.currentBalance.base
            : filledOrders.reduce((acc, fo) => (acc += fo.qty), 0) -
              filledTPOrders.reduce((acc, fo) => (acc += fo.qty), 0)
          const comboBase =
            quote / tpPrice +
            (this.profitBase ? od.profit.total * (this.long ? 1 : -1) : 0)
          const quoteTp = qty * tpPrice
          const commission = Strategy.combo
            ? this.profitBase
              ? qty * this.userFee
              : qty * tpPrice * this.userFee
            : od.filledOrders.reduce(
                (acc, v) =>
                  (acc += this.profitBase
                    ? v.qty * this.userFee
                    : v.qty * v.price * this.userFee),
                0,
              )
          const unPnl =
            od.profit.total +
            (Strategy.combo
              ? (this.profitBase ? base - comboBase : quoteTp - quote) *
                (this.long ? 1 : -1)
              : (this.profitBase
                  ? base - qty + (qty * tpPrice - quote) / tpPrice
                  : qty * tpPrice - quote + (qty - base) * tpPrice) *
                (this.long ? 1 : -1)) -
            commission

          // Convert at the last bar's price, the same price the deal is valued
          // at — not the host's live price list, which is today's price.
          const markAt = { symbol: od.symbol.pair, price: markPrice }
          const usdRateCurrent = this.getUsdRate(markAt.symbol, markAt.price)
          unrealizedPnL += unPnl
          unrealizedPnLUsd += unPnl * usdRateCurrent
          const dealUsage =
            ((Strategy.combo
              ? this.futures
                ? this.coinm
                  ? od.usage.max.base /* * (this.profitBase ? 1 : tpPrice) */
                  : od.usage.max.quote /* / (this.profitBase ? tpPrice : 1) */
                : this.long
                  ? od.usage.max.quote /* / (this.profitBase ? tpPrice : 1) */
                  : od.usage.max.base /* * (this.profitBase ? 1 : tpPrice) */
              : this.futures
                ? this.coinm
                  ? od.usage.current
                      .base /* * (this.profitBase ? 1 : tpPrice) */
                  : od.usage.current
                      .quote /* / (this.profitBase ? tpPrice : 1) */
                : this.long
                  ? od.usage.current
                      .quote /*  / (this.profitBase ? tpPrice : 1) */
                  : od.usage.current
                      .base) /* * (this.profitBase ? 1 : tpPrice) */ /
              this.leverage) *
            this.getRate(markAt)
          unrealizedUsage += dealUsage
          unrealizedByDeal.set(od.id, {
            total: this.math.round(
              unPnl,
              this.precisionQuote.get(od.symbol.pair),
            ),
            totalUsd: this.math.round(unPnl * usdRateCurrent, 2),
            perc:
              dealUsage > 0
                ? this.math.round(((unPnl * usdRateCurrent) / dealUsage) * 100)
                : 0,
          })
          /* const baseAmount = od.currentBalance.base / this.leverage
          const quoteAmount = od.currentBalance.quote / this.leverage
          const baseRate = this.getUsdRate(od.symbol.pair, tpPrice, 'base')
          const quoteRate = this.getUsdRate(od.symbol.pair, tpPrice, 'quote')
          od.portfolio = {
            base: this.math.round(baseAmount * baseRate, 3),
            quote: this.math.round(quoteAmount * quoteRate, 3),
          }
          od.lastTime = lastDataItem?.time
          Strategy.deals = Strategy.deals.map((d) => {
            if (d.id === od.id) {
              return od
            }
            return d
          }) */
        }
      }
      /*  if (this.futures) {
        for (const od of openedDeals) {
          od.portfolio = {
            base: this.coinm
              ? this.math.round(unrealizedPnLUsd + Strategy.balanceUsd, 3)
              : 0,
            quote: this.coinm
              ? 0
              : this.math.round(unrealizedPnLUsd + Strategy.balanceUsd, 3),
          }
          Strategy.deals = Strategy.deals.map((d) => {
            if (d.id === od.id) {
              return od
            }
            return d
          })
        }
      } */
    }
    const levels = allDeals.map((d) => d.levels.max)
    const maxDealUsage = this.math.round(
      Math.max(Strategy.maxUsage.deal, avgUsable) / this.leverage,
      precision,
    )
    const maxBotUsage = this.math.round(
      Strategy.maxUsage.bot / this.leverage,
      precision,
    )
    const priceDeviation = (orders: FullGrid[]) => {
      const initialOrders = orders
        .filter(
          (io) =>
            io.type === DCAOrderTypeEnum.bo || io.type === DCAOrderTypeEnum.dca,
        )
        .sort((a, b) => a.price - b.price)
      if (initialOrders.length > 1) {
        const [first] = initialOrders
        const [last] = initialOrders.reverse()
        return this.math.round(
          ((last.price - first.price) / last.price) * 100,
          1,
        )
      }
      return 0
    }
    const coveredPriceDeviation = () => {
      if (allDeals.length > 0) {
        return priceDeviation(allDeals[0].initialOrders)
      }
      return 0
    }
    const actualPriceDeviation = () => {
      if (allDeals.length > 0) {
        return priceDeviation(
          allDeals.sort((a, b) => b.levels.max - a.levels.max)[0].filledOrders,
        )
      }
      return 0
    }
    const profitByPeriod: number[] = []
    let periodRatio = 1
    if (workingDays > 3 && closedDeals.length > 0) {
      const dealsByStart = closedDeals.sort((a, b) => a.startTime - b.startTime)
      const [first] = dealsByStart
      const zone = this.calendarZone
      let periodStart = calendar.startOfDay(first.startTime, zone)
      periodRatio = 365
      if (workingDays - 90 > 0) {
        periodStart = calendar.startOfMonth(first.startTime, zone)
        periodRatio = 12
      }
      for (
        let i = periodStart, prev = 0;
        prev <= (lastDataItem?.time ?? -1);
        i = periodStart
      ) {
        const deals = allDeals.filter(
          (d) => d.closedTime && d.closedTime >= prev && d.closedTime < i,
        )

        const profit = deals.reduce((acc, v) => (acc += v.profit.total), 0)
        profitByPeriod.push(profit)
        if (periodRatio === 365) {
          periodStart = calendar.nextDay(periodStart, zone)
        }
        if (periodRatio === 12) {
          periodStart = calendar.nextMonth(periodStart, zone)
        }
        prev = i
      }
    }
    const lastPrice = lastDataItem?.close

    const maxTheoreticalUsageValue = this.math.round(
      Math.max(maxTheoreticalUsage, maxDealUsage, maxBotUsage),
      precision,
    )
    // budget cap: with a hard budget the capital is that budget, the
    // same as for order sizes taken from the balance
    const budgeted = [...this.symbols.keys()].some(
      (s) => this.budgetRow(s) !== null,
    )
    // the capital is valued at the run's first bar, as buy & hold is: off a
    // live rate a short spot bot (capital in the base) was worth today's
    // price at t0, a head start over buy & hold that never existed
    const capitalSymbol = this.symbols.keys().next().value
    const capitalBar = capitalSymbol ? firstData.get(capitalSymbol) : undefined
    const capitalRateAt =
      capitalSymbol && capitalBar && capitalBar.close > 0
        ? { symbol: capitalSymbol, price: capitalBar.close }
        : undefined
    const maxTheoreticalUsageWithRate =
      budgeted ||
      [OrderSizeTypeEnum.percFree, OrderSizeTypeEnum.percTotal].includes(
        this.settings.orderSizeType,
      )
        ? Strategy.initialBalanceUsd
        : maxTheoreticalUsageValue * this.getRate(capitalRateAt)
    // 1.28.0: the run starts from the whole budget, not from
    // `initialBalanceUsd` (the first deal's pair budget only), and the headline
    // drawdown / run-up are % of that fixed budget — the base of
    // `netProfitTotalPerc` and the periodic stats — not of the running peak
    const equityShift = maxTheoreticalUsageWithRate - Strategy.initialBalanceUsd
    const budgetPerc = (usd: number) =>
      this.math.round(
        maxTheoreticalUsageWithRate > 0
          ? (usd / maxTheoreticalUsageWithRate) * 100
          : 0,
        2,
        false,
        true,
      )
    allDeals = allDeals.map((d) =>
      d.closedTime
        ? { ...d, equity: this.math.round(d.equity + equityShift, 3) }
        : d,
    )
    /* Strategy.deals = Strategy.deals.map((d) => {
      if (!Strategy.combo) {
        d.ordersHistory = d.ordersHistory.filter(
          (oh) =>
            oh.type !== DCAOrderTypeEnum.bo && oh.type !== DCAOrderTypeEnum.dca,
        )
      }
      return d
    }) */
    const confidenceGrade = this.getConfidenceGrade()
    const buyAndHold = this.getBuyAndHold(firstData, lastData)
    const symbolStats: SymbolStats[] = []
    if (allDeals.length < maxDealsPerResult) {
      for (const s of this.symbols.keys()) {
        const deals = allDeals.filter((d) => d.symbol.pair === s)
        const maxSymbolValue =
          this.settings.orderSizeType === OrderSizeTypeEnum.percFree ||
          this.settings.orderSizeType === OrderSizeTypeEnum.percTotal
            ? Strategy.initialBalanceUsd
            : Math.max(
                .../* this.settings.orderSizeType === OrderSizeTypeEnum.percFree ||
          this.settings.orderSizeType === OrderSizeTypeEnum.percTotal
            ? [deals.sort((a, b) => a.startTime - b.startTime)[0]].filter(
                (d) => !!d,
              )
            : */ deals.map(
                  (d) =>
                    (this.futures
                      ? this.coinm
                        ? d.usage.current.base
                        : d.usage.current.quote
                      : !this.long
                        ? d.usage.current.base
                        : d.usage.current.quote) / this.leverage,
                ),
              ) *
              this.getRate() *
              Math.max(1, +(this.settings.maxDealsPerPair ?? '1'))
        const profitDealsStats = deals.filter(
          (d) => isWinningDeal(d) && d.status === 'closed',
        )
        const lossDealsStats = deals.filter(
          (d) => !isWinningDeal(d) && d.status === 'closed',
        )
        const closedDealsStats = deals.filter(
          (d) => d.status === 'closed',
        ).length
        const profit = Strategy.totalProfitPerSymbol.get(s) ?? 0
        const profitUsd = Strategy.totalProfitUsdPerSymbol.get(s) ?? 0
        const precisionStats = this.precision.get(s) ?? 8
        const symbol = this.symbols.get(s)
        const maxDealDuration = deals.length
          ? friendlyTime(Math.max(...deals.map((cd) => cd.duration)))
          : { d: '', h: '', min: '', s: '' }
        const totalDealsDuration = deals.reduce(
          (acc, d) => (acc += d.duration),
          0,
        )
        const avgDealDuration = deals.length
          ? friendlyTime(this.math.round(totalDealsDuration / deals.length, 0))
          : { d: '', h: '', min: '', s: '' }
        const grossProfit =
          maxSymbolValue === 0
            ? 0
            : (profitDealsStats.reduce((acc, d) => acc + d.profit.totalUsd, 0) /
                maxSymbolValue) *
              100
        const grossLoss =
          maxSymbolValue === 0
            ? 0
            : Math.abs(
                lossDealsStats.reduce((acc, d) => acc + d.profit.totalUsd, 0) /
                  maxSymbolValue,
              ) * 100
        symbolStats.push({
          pair: s,
          deals: {
            profit: profitDealsStats.length,
            loss: lossDealsStats.length,
            open: deals.filter((d) => d.status === 'open').length,
          },
          netProfit: {
            total: this.math.round(profit, precisionStats),
            totalUsd: this.math.round(profitUsd),
            perc:
              maxSymbolValue === 0
                ? 0
                : this.math.round((profitUsd / maxSymbolValue) * 100),
          },
          dailyReturn: {
            total: this.math.round(profit / workingDays, precisionStats),
            totalUsd: this.math.round(profitUsd / workingDays),
            perc:
              maxSymbolValue === 0
                ? 0
                : this.math.round(
                    (profitUsd / workingDays / maxSymbolValue) * 100,
                  ),
          },
          profitAsset: this.profitBase
            ? (symbol?.baseAsset?.name ?? '')
            : (symbol?.quoteAsset?.name ?? ''),
          winRate: closedDeals
            ? this.math.round(
                (profitDealsStats.length / closedDealsStats) * 100,
              )
            : 0,
          maxDealDuration,
          avgDealDuration,
          profitFactor:
            grossLoss === 0
              ? `${Infinity}`
              : `${this.math.round(grossProfit / grossLoss, 3)}`,
        })
      }
    }
    const periodicStats: PeriodicStats[] = []
    const firstDataTime = Strategy.start || (firstDataItem?.time ?? +new Date())
    const lastDataTime =
      (lastDataItem?.time as number | undefined) ?? +new Date()

    if (allDeals.length < maxDealsPerResult) {
      // Step to the start of the next CALENDAR month, not by a fixed 28 days:
      // a 28d step is shorter than every real month, so the last sample point
      // can land well before `lastDataTime` and the trailing month never gets
      // a bucket (see the sibling yearly loop, which solves the same problem by
      // overshooting its bound by one period).
      let i = firstDataTime
      while (i < lastDataTime) {
        const monthlyStart = calendar.startOfMonth(i, this.calendarZone)
        const nextMonth = calendar.nextMonth(monthlyStart, this.calendarZone)
        // `nextMonth` is always > `i` (i lies inside [monthlyStart, nextMonth)),
        // so the loop always advances.
        i = +nextMonth
        const findMonth = periodicStats.find(
          (p) => p.startTime === +monthlyStart && p.period === 'month',
        )
        if (findMonth) {
          continue
        }
        const monthlyDeals = allDeals.filter(
          (d) =>
            d.closedTime &&
            d.closedTime >= +monthlyStart &&
            d.closedTime <= +nextMonth - 1,
        )
        const { netResult, drawdown, runup } = this.getPeriodResult(
          monthlyDeals,
          maxTheoreticalUsageWithRate,
        )
        periodicStats.push({
          period: 'month',
          startTime: +monthlyStart,
          netResult,
          drawdown,
          runup,
          deals: {
            profit: monthlyDeals.filter(isWinningDeal).length,
            loss: monthlyDeals.filter((d) => !isWinningDeal(d)).length,
          },
        })
      }
    }

    if (allDeals.length < maxDealsPerResult) {
      for (
        let i = firstDataTime;
        i < lastDataTime + 365 * 24 * 60 * 60 * 1000;
        i += 365 * 24 * 60 * 60 * 1000
      ) {
        const yearStart = calendar.startOfYear(i, this.calendarZone)
        const findYear = periodicStats.find(
          (p) => p.startTime === +yearStart && p.period === 'year',
        )
        if (findYear) {
          continue
        }
        if (
          !allDeals.filter((d) => d.closedTime && d.closedTime >= +yearStart)
            .length
        ) {
          continue
        }
        const nextYear = calendar.nextYear(yearStart, this.calendarZone)
        const yearlyDeals = allDeals.filter(
          (d) =>
            d.closedTime &&
            d.closedTime >= +yearStart &&
            d.closedTime <= +nextYear - 1,
        )
        const { netResult, drawdown, runup } = this.getPeriodResult(
          yearlyDeals,
          maxTheoreticalUsageWithRate,
        )
        periodicStats.push({
          period: 'year',
          startTime: +yearStart,
          netResult,
          drawdown,
          runup,
          deals: {
            profit: yearlyDeals.filter(isWinningDeal).length,
            loss: yearlyDeals.filter((d) => !isWinningDeal(d)).length,
          },
        })
      }
    }

    const quoteRate = lastPrice ?? 0
    const maxRealUsage = this.math.round(
      Math.max(maxDealUsage, maxBotUsage / maxNumberOfOpenDeals),
      precision,
    )
    const ratiosRate =
      (this.settings?.futures
        ? this.settings.coinm
          ? quoteRate
          : 1
        : this.settings.strategy === StrategyEnum.long
          ? 1
          : quoteRate) /
      (this.settings.profitCurrency === 'base' || this.settings.coinm
        ? quoteRate
        : 1)
    const ratiosUsage = ratiosRate * maxRealUsage
    const sortino = this.math.santinoRatio(
      profitByPeriod,
      ratiosUsage,
      periodRatio,
    )
    const sharpe = this.math.sharpeRatio(
      profitByPeriod,
      ratiosUsage,
      periodRatio,
    )
    let stDevDownLoss = this.math.downsideStDev(
      lossDeals.map((d) => d.profit.perc),
      2 / periodRatio,
    )
    stDevDownLoss = isNaN(stDevDownLoss) ? 0 : stDevDownLoss
    let stDevLoss = this.math.stDev(lossDeals.map((d) => d.profit.perc))
    stDevLoss = isNaN(stDevLoss) ? 0 : stDevLoss
    /* if (lastDataItem) {
      this.replacePortfolioValue(
        lastDataItem.time,
        Strategy.balanceUsd + unrealizedPnLUsd,
      )
    } */
    const maxDealDuration = allDeals.length
      ? Math.max(...allDeals.map((cd) => cd.duration))
      : 0
    const avgNetDailyPerc =
      workingDays > 0
        ? this.math.round(
            (totalProfitUsd / workingDays / maxTheoreticalUsageWithRate) * 100,
            2,
          )
        : 0
    let annualizedReturn = 0
    if (
      avgNetDailyPerc &&
      !isNaN(avgNetDailyPerc) &&
      isFinite(avgNetDailyPerc)
    ) {
      const compound =
        [OrderSizeTypeEnum.percFree, OrderSizeTypeEnum.percTotal].includes(
          this.settings.orderSizeType,
        ) || this.settings.useReinvest
      annualizedReturn = compound
        ? ((1 + avgNetDailyPerc / 100) ** 365 - 1) * 100
        : avgNetDailyPerc * 365
      if (annualizedReturn > Number.MAX_SAFE_INTEGER) {
        annualizedReturn = Infinity
      } else {
        annualizedReturn = this.math.round(annualizedReturn, 2)
      }
    }
    const skipped = Strategy.budgetSkipped
    if (skipped.deals || skipped.dca) {
      Strategy.messages.push(
        `Budget limit: refused for lack of funds ${skipped.deals} deal start attempt(s) and ${skipped.dca} DCA order attempt(s) (${skipped.dcaOrders.size} distinct DCA order(s), deal + level).`,
      )
    }
    let budgetLimit: DCABacktestingResult['budgetLimit']
    for (const s of this.symbols.keys()) {
      const row = this.budgetRow(s)
      if (row) {
        budgetLimit = {
          asset: row.asset,
          budget: row.amount,
          dealsSkipped: skipped.deals,
          dcaRefused: skipped.dcaOrders.size,
          dcaRefusedAttempts: skipped.dca,
        }
        break
      }
    }
    const result: DCABacktestingResult = {
      messages: [...new Set(Strategy.messages)],
      ...(budgetLimit ? { budgetLimit } : {}),
      portfolio: Array.from(Strategy.portfolio, (v) => ({
        x: v[0],
        y: this.math.round(v[1] + equityShift),
      })),
      buyAndHoldEquity: buyAndHold?.buyAndHoldEquity ?? [],
      indicatorsEvents: [...Strategy.indicatorEvents],
      symbolStats,
      deals: this.prepareDeals(
        [...allDeals]
          .sort((a, b) =>
            Strategy.edge
              ? Math.random() > 0.5
                ? -1
                : 1
              : b.startTime - a.startTime,
          )
          .map((d, ind) => ({
            ...d,
            number: ind + 1,
            mingrids: d.mingrids.map((m) => ({
              ...m,
              activeOrders: [],
              filledOrders: [],
            })),
          })),
        unrealizedByDeal,
      ),
      maxLeverage: allDeals.filter((d) => !!d.liquidationPrice).length
        ? Math.min(
            ...Array.from(this.symbols.keys()).map(
              (s) => this.getMaxLeverage(s) ?? 1,
            ),
          )
        : 0,
      financial: {
        netProfitTotal: totalProfit,
        netProfitTotalUsd: totalProfitUsd,
        netProfitTotalPerc: this.math.round(
          (totalProfitUsd / maxTheoreticalUsageWithRate) * 100,
          2,
        ),
        grossProfit: this.math.round(allProfit, precision),
        grossProfitUsd: this.math.round(allProfitUsd, 2),
        grossProfitPerc: this.math.round(
          (allProfitUsd / maxTheoreticalUsageWithRate) * 100,
          2,
        ),
        grossLoss: this.math.round(allLoss, precision),
        grossLossUsd: this.math.round(allLossUsd, 2),
        grossLossPerc: this.math.round(
          (allLossUsd / maxTheoreticalUsageWithRate) * 100,
          2,
        ),
        avgGrossProfit:
          profitDeals.length > 0
            ? this.math.round(allProfit / profitDeals.length, precision)
            : 0,
        avgGrossProfitUsd:
          profitDeals.length > 0
            ? this.math.round(allProfitUsd / profitDeals.length, 2)
            : 0,
        avgGrossProfitPerc:
          profitDeals.length > 0
            ? this.math.round(
                (allProfitUsd /
                  profitDeals.length /
                  maxTheoreticalUsageWithRate) *
                  100,
                2,
              )
            : 0,
        avgGrossLoss:
          lossDeals.length > 0
            ? this.math.round(allLoss / lossDeals.length, precision)
            : 0,
        avgGrossLossUsd:
          lossDeals.length > 0
            ? this.math.round(allLossUsd / lossDeals.length, 2)
            : 0,
        avgGrossLossPerc:
          lossDeals.length > 0
            ? this.math.round(
                (allLossUsd / lossDeals.length / maxTheoreticalUsageWithRate) *
                  100,
                2,
              )
            : 0,
        avgNetProfit:
          closedDeals.length > 0
            ? this.math.round(totalProfit / closedDeals.length, precision)
            : 0,
        avgNetProfitUsd:
          closedDeals.length > 0
            ? this.math.round(totalProfitUsd / closedDeals.length, 2)
            : 0,
        avgNetProfitPerc:
          closedDeals.length > 0
            ? this.math.round(
                (totalProfitUsd /
                  closedDeals.length /
                  maxTheoreticalUsageWithRate) *
                  100,
                2,
              )
            : 0,
        avgNetDaily:
          workingDays > 0
            ? this.math.round(totalProfit / workingDays, precision)
            : 0,
        avgNetDailyUsd:
          workingDays > 0
            ? this.math.round(totalProfitUsd / workingDays, 2)
            : 0,
        avgNetDailyPerc,
        annualizedReturn,
        unrealizedPnL: this.math.round(unrealizedPnL, precision),
        unrealizedPnLUsd: this.math.round(unrealizedPnLUsd, 2),
        unrealizedPnLPerc: this.math.round(
          (unrealizedPnLUsd / unrealizedUsage) * 100,
        ),
        unrealizedUsage,
        maxDealLoss: this.math.round(Strategy.maxLoss.asset, precision),
        maxDealLossPerc: this.math.round(Strategy.maxLoss.perc, 2),
        maxDealProfit: this.math.round(Strategy.maxProfit.asset, precision),
        maxDealProfitPerc: this.math.round(Strategy.maxProfit.perc, 2),
        maxDealLossUsd: this.math.round(Strategy.maxLoss.usd, 2),
        maxDealProfitUsd: this.math.round(Strategy.maxProfit.usd, 2),
        maxDrawDown: -this.math.round(Strategy.seriesLoss.value, precision),
        maxDrawDownUsd: -this.math.round(Strategy.seriesLoss.valueUsd, 2),
        maxDrawDownPerc: budgetPerc(Strategy.seriesLoss.valueUsd),
        maxDrawDownEquityUsd: -this.math.round(
          Strategy.seriesLossE.valueUsd,
          2,
        ),
        maxDrawDownEquityPerc: budgetPerc(Strategy.seriesLossE.valueUsd),
        maxRunUp: this.math.round(Strategy.seriesWin.value, precision),
        maxRunUpUsd: this.math.round(Strategy.seriesWin.valueUsd, 2),
        maxRunUpPerc: budgetPerc(Strategy.seriesWin.valueUsd),
        initialBalanceUsd: this.math.round(maxTheoreticalUsageWithRate, 4),
        stDevLosingTrade: stDevLoss,
        stDownDevLosingTrade: stDevDownLoss,
        stDevWinningTrade: stDevProfit,
      },
      noData: !firstData.size && !lastData.size,
      duration: {
        avgLosingTrade: avgLossDuration,
        avgWinningTrade: avgProfitDuration,
        maxLosingTrade: maxLossDuration,
        maxWinningTrade: maxProfitDuration,
        avgDealDuration: avgDuration,
        avgSplitDealDuration:
          avgDuration > 0
            ? friendlyTime(avgDuration)
            : { d: '', h: '', min: '', s: '' },
        firstDataTime,
        lastDataTime,
        loadingDataTime: this.math.round(loadingTime, 3),
        processingDataTime: this.math.round(
          processingTime +
            (new Date().getTime() - startResultProcessing) / 1000,
          3,
        ),
        botWorkingTime:
          workingTime > 0
            ? friendlyTime(workingTime)
            : { d: '', h: '', min: '', s: '' },
        maxDealDuration:
          allDeals.length > 0
            ? friendlyTime(maxDealDuration)
            : { d: '', h: '', min: '', s: '' },
        maxDealDurationTime: maxDealDuration,
        botWorkingTimeNumber: workingTime,
      },
      usage: {
        maxTheoreticalUsageWithRate,
        maxTheoreticalUsage: this.math.round(
          Math.max(
            maxDealUsage,
            maxBotUsage / maxNumberOfOpenDeals,
            maxTheoreticalUsageValue / maxNumberOfOpenDeals,
          ),
          precision,
        ),
        maxRealUsage,
        avgRealUsage: avgUsable,
      },
      numerical: {
        priceDeviation: this.calculatePriceDeviation(),
        confidenceGrade: confidenceGrade.level,
        dealsForConfidenceGrade: confidenceGrade.number,
        all: allDeals.length,
        profit: profitDeals.length,
        loss: lossDeals.length,
        open: openedDeals.length,
        closed: closedDeals.length,
        maxConsecutiveLosses: Strategy.maxConsecutiveLosses,
        maxConsecutiveWins: Strategy.maxConsecutiveWins,
        maxDCATriggered: Math.max(...levels),
        avgDCATriggered:
          allDeals.length > 0
            ? Math.ceil(
                levels.reduce((acc, v) => (acc += v), 0) / allDeals.length,
              )
            : 0,
        dealsPerDay:
          workingDays > 0
            ? this.math.round(closedDeals.length / workingDays, 1, false, true)
            : 0,
        coveredPriceDeviation: Math.max(
          coveredPriceDeviation(),
          actualPriceDeviation(),
        ),
        actualPriceDeviation: actualPriceDeviation(),
        liquidationEvents: allDeals.filter((d) => !!d.liquidationPrice).length,
      },
      ratios: {
        cwr: lastDataItem ? this.calculateCwr(closedDeals, lastDataItem) : 0,
        profitFactor:
          allLoss !== 0
            ? this.math.round(Math.abs(allProfit / allLoss), 3)
            : Infinity,
        profitByPeriod,
        buyAndHold: {
          value: this.math.round(buyAndHold?.buyAndHold ?? 0, precisionQuote),
          valueUsd: this.math.round(buyAndHold?.buyAndHoldUsd ?? 0, 2),
          perc: this.math.round(
            ((buyAndHold?.buyAndHold ?? 0) /
              (buyAndHold?.buyAndHoldUsage ?? 1)) *
              100,
            2,
          ),
        },
        periodRatio,
        sharpe: isNaN(sharpe) || !isFinite(sharpe) ? 0 : sharpe,
        sortino: isNaN(sortino) || !isFinite(sharpe) ? 0 : sortino,
      },
      interval: Strategy.interval,
      quoteRate,
      profits: Strategy.profits,
      multi: Strategy.multi,
      multiPairs: Strategy.multi
        ? Array.from(this.symbols.keys()).length
        : undefined,
      periodicStats,
    }
    // the prepared deals, as the dashboard's analysis reads them
    result.dealStats = dealStatsOf(result.deals)
    Strategy.resetData()
    return result
  }
}
