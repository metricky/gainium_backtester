import type {
  MACDResult,
  BandsResult,
  StochasticResult,
  PivotResult,
  DIVResult,
  SuperTrendResult,
  PCResult,
  PriorPivotResult,
  QFLResult,
  DCResult,
  OBFVGResult,
  LongWickResult,
  OTEResult,
  SessionLevelsResult,
  KDJResult,
  VWAPResult,
  CandleResult,
  OrderBlockResult,
  SqueezeResult,
  OBVResult,
} from '@gainium/indicators'

export const DirName = `../../tmp-backtester`

export enum IndicatorEnum {
  rsi = 'RSI',
  adx = 'ADX',
  bbw = 'BBW',
  bb = 'BB',
  macd = 'MACD',
  stoch = 'Stoch',
  cci = 'CCI',
  ao = 'AO',
  stochRSI = 'StochRSI',
  wr = 'WR',
  bullBear = 'BullBear',
  uo = 'UO',
  ic = 'IC',
  tv = 'TV',
  ma = 'MA',
  sr = 'SR',
  qfl = 'QFL',
  mfi = 'MFI',
  psar = 'PSAR',
  vo = 'VO',
  mom = 'MOM',
  bbwp = 'BBWP',
  ecd = 'ECD',
  xo = 'XO',
  mar = 'MAR',
  bbpb = 'BBPB',
  div = 'DIV',
  st = 'ST',
  pc = 'PC',
  atr = 'ATR',
  pp = 'PP',
  adr = 'ADR',
  ath = 'ATH',
  kc = 'KC',
  kcpb = 'KCPB',
  unpnl = 'UNPNL',
  dc = 'DC',
  obfvg = 'OBFVG',
  session = 'SESSION',
  lw = 'LW',
  ote = 'OTE',
  kdj = 'KDJ',
  vwap = 'VWAP',
  candle = 'CANDLE',
  ob = 'OB',
  sqz = 'SQZ',
  obv = 'OBV',
  cmf = 'CMF',
  chop = 'CHOP',
}

/** Candle colour: which candle the colour is read from (the indicators package's CandleSourceEnum). */
export enum CandleSourceEnum {
  regular = 'regular',
  heikinAshi = 'heikinAshi',
}

/** Candle colour: the colour required (the indicators package's CandleColorEnum). */
export enum CandleColorEnum {
  green = 'green',
  red = 'red',
}

/**
 * Candle colour: `streak` = while the last N candles are all that colour,
 * `start` = only on the N-th candle of the run (the indicators package's
 * CandleTriggerEnum).
 */
export enum CandleTriggerEnum {
  streak = 'streak',
  start = 'start',
}

/** Order Blocks: which block the close is compared with (the indicators package's OBSideEnum). */
export enum OBSideEnum {
  bullish = 'bullish',
  bearish = 'bearish',
}

/** Order Blocks: the level of that block; middle = (top + bottom) / 2 (OBLevelEnum). */
export enum OBLevelEnum {
  top = 'top',
  middle = 'middle',
  bottom = 'bottom',
}

/** Squeeze Momentum: the squeeze state required (the indicators package's SqzSignalEnum). */
export enum SqzSignalEnum {
  fired = 'fired',
  on = 'on',
  off = 'off',
  any = 'any',
}

/** Squeeze Momentum: the momentum requirement (the indicators package's SqzMomentumEnum). */
export enum SqzMomentumEnum {
  positive = 'positive',
  negative = 'negative',
  rising = 'rising',
  falling = 'falling',
  crossUp = 'crossUp',
  crossDown = 'crossDown',
  any = 'any',
}

/**
 * Session Price levels: where the condition is evaluated — inside the
 * session (missing = the behaviour before this setting), outside it, or both
 * (the indicators package's SessionLevelsActiveEnum).
 */
export enum SessionLevelsActiveEnum {
  session = 'session',
  outside = 'outside',
  always = 'always',
}

/**
 * Price Change: how the candle's move is compared with pcValue (and pcValue2)
 * — missing = gt, the behaviour before this setting (the indicators package's
 * PCCompareEnum).
 */
export enum PCCompareEnum {
  gt = 'gt',
  lt = 'lt',
  bw = 'bw',
}

/** VWAP: where the anchored VWAP restarts, in UTC (the indicators package's VWAPAnchorEnum). */
export enum VWAPAnchorEnum {
  day = 'day',
  week = 'week',
  month = 'month',
}

/** VWAP: the line the close is compared with (the indicators package's VWAPLineEnum). */
export enum VWAPLineEnum {
  vwap = 'vwap',
  upper = 'upper',
  lower = 'lower',
}

/** KDJ: a line a condition reads (the indicators package's KDJLineEnum). */
export enum KDJLineEnum {
  k = 'k',
  d = 'd',
  j = 'j',
}

/** KDJ: what the chosen line is compared with — another line, or the fixed level. */
export enum KDJCompareToEnum {
  k = 'k',
  d = 'd',
  j = 'j',
  custom = 'custom',
}

/** ADX: what the condition reads — the ADX line (default) or +DI vs −DI. */
export enum ADXModeEnum {
  adx = 'adx',
  dmi = 'dmi',
}

export enum SessionRuleEnum {
  in = 'in',
  out = 'out',
  /** Price levels: compare two session levels (a candle indicator, not a clock filter) */
  levels = 'levels',
}

/** A value a Session "Price levels" condition can read. */
export enum SessionLevelEnum {
  prevOpen = 'prevOpen',
  prevHigh = 'prevHigh',
  prevMid = 'prevMid',
  prevLow = 'prevLow',
  prevClose = 'prevClose',
  curOpen = 'curOpen',
  /** (highest high + lowest low) / 2 of the session in progress so far */
  curMid = 'curMid',
  price = 'price',
}

export enum LWValueEnum {
  top = 'top',
  bottom = 'bottom',
  any = 'any',
}

/** Which leg direction an OTE Levels condition reads. */
export enum OTELegEnum {
  bullish = 'bullish',
  bearish = 'bearish',
  any = 'any',
}

export enum ECDTriggerEnum {
  bearish = 'bearish',
  bullish = 'bullish',
  both = 'both',
}

export enum TradingviewAnalysisConditionEnum {
  every = 'every',
  entry = 'entry',
}

export enum MAEnum {
  sma = 'sma',
  ema = 'ema',
  wma = 'wma',
  price = 'price',
  dema = 'dema',
  tema = 'tema',
  vwma = 'vwma',
  hma = 'hma',
  rma = 'rma',
  mcginley = 'mcginley',
  kama = 'kama',
  alma = 'alma',
  lsma = 'lsma',
}

export enum TradingviewAnalysisSignalEnum {
  strongBuy = 'strongBuy',
  strongSell = 'strongSell',
  buy = 'buy',
  sell = 'sell',
  bothBuy = 'bothBuy',
  bothSell = 'bothSell',
}

export enum rsiValueEnum {
  k = 'k',
  d = 'd',
}

export enum rsiValue2Enum {
  k = 'k',
  d = 'd',
  custom = 'custom',
}

export enum rsiValue2Enum2 {
  k = 'k',
  custom = 'custom',
}

export enum IndicatorStartConditionEnum {
  cd = 'cd',
  cu = 'cu',
  gt = 'gt',
  lt = 'lt',
  /** value-type indicators only: indicatorValue < value < indicatorValue2 */
  bw = 'bw',
}

/**
 * What a smoothed oscillator condition compares (only when `smoothing` is on):
 * - `value` (default): the condition reads the smoothed line instead of the
 *   raw one, against indicatorValue / percentile as usual.
 * - `line`: the raw line against the smoothed line (gt / lt / cu / cd); the
 *   value fields are ignored and `bw` never fires. Percentile overrides it.
 */
export enum SmoothingCompareEnum {
  value = 'value',
  line = 'line',
}

/**
 * Oscillator smoothing on an indicator config. Only the single-line
 * oscillators (SMOOTHABLE_INDICATORS in @gainium/indicators) use it.
 */
export type Smoothing = {
  smoothing?: string | null
  smoothingLength?: number | null
}

export enum ExchangeIntervals {
  oneM = '1m',
  threeM = '3m',
  fiveM = '5m',
  fifteenM = '15m',
  thirtyM = '30m',
  oneH = '1h',
  twoH = '2h',
  fourH = '4h',
  eightH = '8h',
  oneD = '1d',
  oneW = '1w',
}

export type TradeResponse = {
  aggId: string
  symbol: string
  price: string
  quantity: string
  firstId: number
  lastId: number
  timestamp: number
}

export const timeIntervalMap = {
  [ExchangeIntervals.oneM]: 60 * 1000,
  [ExchangeIntervals.threeM]: 3 * 60 * 1000,
  [ExchangeIntervals.fiveM]: 5 * 60 * 1000,
  [ExchangeIntervals.fifteenM]: 15 * 60 * 1000,
  [ExchangeIntervals.thirtyM]: 30 * 60 * 1000,
  [ExchangeIntervals.oneH]: 60 * 60 * 1000,
  [ExchangeIntervals.twoH]: 2 * 60 * 60 * 1000,
  [ExchangeIntervals.fourH]: 4 * 60 * 60 * 1000,
  [ExchangeIntervals.eightH]: 8 * 60 * 60 * 1000,
  [ExchangeIntervals.oneD]: 24 * 60 * 60 * 1000,
  [ExchangeIntervals.oneW]: 7 * 24 * 60 * 60 * 1000,
}

export enum BBCrossingEnum {
  middle = 'middle',
  upper = 'upper',
  lower = 'lower',
}

export enum SRCrossingEnum {
  support = 'support',
  resistance = 'resistance',
}

export enum IndicatorAction {
  startDeal = 'startDeal',
  closeDeal = 'closeDeal',
  startDca = 'startDca',
  stopBot = 'stopBot',
  startBot = 'startBot',
  riskReward = 'riskReward',
}

export type MAResult = {
  ma: number
  maType: string
  price: number
  /** trend filter on only: MAR's trend code of the MA (see MATrendResult) */
  trend?: number
}

export type Percentile = {
  percentile?: boolean
  percentileLookback?: number
  percentilePercentage?: number
}

type TrendFilter = {
  trendFilter?: boolean
  trendFilterLookback?: number
  trendFilterType?: TrendFilterOperatorEnum
  trendFilterValue?: number
}

type DivergenceOscillators =
  | IndicatorEnum.adx
  | IndicatorEnum.cci
  | IndicatorEnum.mfi
  | IndicatorEnum.rsi
  | IndicatorEnum.wr
  | IndicatorEnum.macd
  | IndicatorEnum.uo
  | IndicatorEnum.ao
  | IndicatorEnum.mom
  | IndicatorEnum.bbw
  | IndicatorEnum.vo
  | IndicatorEnum.bbpb
  | IndicatorEnum.stoch
  | IndicatorEnum.obv
  | IndicatorEnum.cmf

export enum RangeType {
  atr = 'ATR',
  tr = 'TR',
  r = 'R',
}

export type IndicatorConfigBackTesting =
  | { type: IndicatorEnum.lw; lwThreshold: number; lwMaxDuration: number }
  | {
      type: IndicatorEnum.kdj
      kdjLength: number
      kdjKSmooth: number
      kdjDSmooth: number
    }
  | {
      // the band multiplier is a condition setting, not part of the instance
      type: IndicatorEnum.vwap
      vwapAnchor: VWAPAnchorEnum
    }
  | { type: IndicatorEnum.ote; oteLeftBars: number; oteMinLegSize: number }
  | {
      // the stored settings; the loader resolves them as the indicators
      // package's factory does (unusable = no indicator)
      type: IndicatorEnum.obv
      obvMaType?: MAEnum | string | null
      obvMaLength?: number | string | null
    }
  | { type: IndicatorEnum.cmf; cmfLength?: number | string | null }
  | { type: IndicatorEnum.chop; chopLength?: number | string | null }
  | { type: IndicatorEnum.candle; source: CandleSourceEnum }
  | { type: IndicatorEnum.ob; swingLength: number }
  | {
      type: IndicatorEnum.sqz
      length: number
      bbMult: number
      kcLength: number
      kcMult: number
    }
  | {
      type: IndicatorEnum.session
      sessionRule: SessionRuleEnum.levels
      sessionDays: number[]
      sessionStart?: string
      sessionEnd?: string
      sessionTimezone?: string
    }
  | { type: IndicatorEnum.obfvg }
  | { type: IndicatorEnum.dc; length: number }
  | {
      type: IndicatorEnum.st
      factor: number
      atrPeriod: number
    }
  | {
      type: IndicatorEnum.ath
      lookback: number
    }
  | {
      type: IndicatorEnum.pp
      ppHighLeft: number
      ppHighRight: number
      ppLowLeft: number
      ppLowRight: number
      ppMult: number
    }
  | {
      type: IndicatorEnum.pc
      pcUp: number
      pcDown: number
    }
  | {
      type: IndicatorEnum.div
      oscillators: DivergenceOscillators[]
      leftBars?: number
      rightBars?: number
      rangeLower?: number
      rangeUpper?: number
    }
  | { type: IndicatorEnum.ecd }
  | {
      type: IndicatorEnum.tv
      checkLevel?: number
      useAsEntryExitPoints?: boolean
    }
  | ({
      type: IndicatorEnum.ao
    } & Percentile &
      Smoothing)
  | ({
      type: IndicatorEnum.kc | IndicatorEnum.kcpb
      interval: number
      multiplier?: number
      ma?: MAEnum
      range?: RangeType
      rangeLength?: number
    } & Percentile &
      Smoothing)
  | ({
      type: IndicatorEnum.mom
      interval: number
      source: string
    } & Percentile &
      Smoothing)
  | {
      type: IndicatorEnum.bbwp
      interval: number
      lookback: number
      source: string
    }
  | ({
      type:
        | IndicatorEnum.rsi
        | IndicatorEnum.adx
        | IndicatorEnum.mfi
        | IndicatorEnum.cci
        | IndicatorEnum.wr
        | IndicatorEnum.atr
        | IndicatorEnum.adr
      interval: number
      /** ADX only: DMI mode, the result also carries +DI / −DI */
      dmi?: boolean
    } & Percentile &
      Smoothing)
  | ({
      type: IndicatorEnum.bbw | IndicatorEnum.bb | IndicatorEnum.bbpb
      interval: number
      bbwMult?: number
      bbwMa?: MAEnum
      bbwMaLength?: number
    } & Percentile &
      Smoothing)
  | ({
      type: IndicatorEnum.macd
      longInterval: number
      shortInterval: number
      signalInterval: number
      maSource?: MAEnum
      maSignal?: MAEnum
    } & Percentile)
  | ({
      type: IndicatorEnum.ma
      maType: MAEnum
      interval: number
    } & TrendFilter)
  | {
      type: IndicatorEnum.stoch
      length: number
      smoothK: number
      smoothD: number
    }
  | {
      type: IndicatorEnum.stochRSI
      length: number
      rsiLength: number
      smoothK: number
      smoothD: number
    }
  | {
      type: IndicatorEnum.sr
      leftBars: number
      rightBars: number
    }
  | {
      type: IndicatorEnum.qfl
      basePeriods: number
      pumpPeriods: number
      pump: number
      baseCrack: number
    }
  | {
      type: IndicatorEnum.psar
      start: number
      inc: number
      max: number
    }
  | ({
      type: IndicatorEnum.vo
      voLong: number
      voShort: number
    } & Percentile &
      Smoothing)
  | ({
      type: IndicatorEnum.mar
      mar1type: MAEnum
      mar1length: number
      mar2type: MAEnum
      mar2length: number
    } & Percentile &
      TrendFilter &
      Smoothing)
  | ({
      type: IndicatorEnum.uo
      fast: number
      middle: number
      slow: number
    } & Percentile &
      Smoothing)
  | { type: IndicatorEnum.lw; lwThreshold: number; lwMaxDuration: number }
  | { type: IndicatorEnum.ote; oteLeftBars: number; oteMinLegSize: number }

type PercentileResult = {
  percentile?: number
  value: number
  trend?: number
  /** ADX in DMI mode only: +DI / −DI */
  pdi?: number
  mdi?: number
}

export type IndicatorHistory = { time: number } & (
  | { type: IndicatorEnum.obfvg; value: OBFVGResult }
  | { type: IndicatorEnum.pp; value: PriorPivotResult }
  | {
      type:
        | IndicatorEnum.rsi
        | IndicatorEnum.cci
        | IndicatorEnum.ao
        | IndicatorEnum.uo
        | IndicatorEnum.wr
        | IndicatorEnum.adx
        | IndicatorEnum.bbw
        | IndicatorEnum.mfi
        | IndicatorEnum.vo
        | IndicatorEnum.mom
        | IndicatorEnum.mar
        | IndicatorEnum.bbpb
        | IndicatorEnum.kcpb
      value: PercentileResult
    }
  | {
      type:
        | IndicatorEnum.xo
        | IndicatorEnum.bbwp
        | IndicatorEnum.ecd
        | IndicatorEnum.atr
        | IndicatorEnum.adr
        | IndicatorEnum.ath
      value: number
    }
  | { type: IndicatorEnum.st; value: SuperTrendResult }
  | {
      type: IndicatorEnum.div
      value: DIVResult
    }
  | { type: IndicatorEnum.pc; value: PCResult }
  | {
      type: IndicatorEnum.macd
      value: MACDResult
    }
  | {
      type: IndicatorEnum.ma
      value: MAResult
    }
  | { type: IndicatorEnum.tv; value: number }
  | {
      type: IndicatorEnum.bb | IndicatorEnum.kc
      value: { result: BandsResult; price: number }
    }
  | {
      type: IndicatorEnum.stoch | IndicatorEnum.stochRSI
      value: StochasticResult
    }
  | {
      type: IndicatorEnum.sr
      value: PivotResult
    }
  | { type: IndicatorEnum.qfl; value: QFLResult }
  | { type: IndicatorEnum.psar; value: { psar: number; price: number } }
  | { type: IndicatorEnum.dc; value: DCResult }
  | { type: IndicatorEnum.lw; value: LongWickResult }
  | { type: IndicatorEnum.ote; value: OTEResult }
  | { type: IndicatorEnum.kdj; value: KDJResult }
  | { type: IndicatorEnum.vwap; value: VWAPResult }
  | { type: IndicatorEnum.candle; value: CandleResult }
  | { type: IndicatorEnum.ob; value: OrderBlockResult }
  | { type: IndicatorEnum.sqz; value: SqueezeResult }
  | { type: IndicatorEnum.obv; value: OBVResult }
  | { type: IndicatorEnum.cmf | IndicatorEnum.chop; value: { value: number } }
  /** in / out: the clock filter's status; levels: the SessionLevels result */
  | { type: IndicatorEnum.session; value: boolean | SessionLevelsResult }
)

export type SettingsIndicators = {
  type: IndicatorEnum
  indicatorLength: number
  indicatorValue: string
  /** upper bound for IndicatorStartConditionEnum.bw */
  indicatorValue2?: string
  indicatorCondition: IndicatorStartConditionEnum
  groupId: string
  uuid: string
  /** DCA by indicators: the ladder level of this `startDca` condition (spec 244). */
  dcaLevel?: string
  /** Display only: keep the indicator off the chart. */
  hideOnChart?: boolean
  indicatorInterval: ExchangeIntervals
  /**
   * Data source (spec 419): the pair whose candles this indicator computes
   * on, in the source exchange's native symbol. Unset: the pair the bot
   * trades. Signal only: never a price or a distance on the traded pair (see
   * `indicatorSourceAllowed`).
   */
  sourceSymbol?: string
  /** Exchange of `sourceSymbol`. Unset: the bot's exchange. */
  sourceExchange?: ExchangeEnum
  signal?: TradingviewAnalysisSignalEnum
  condition?: TradingviewAnalysisConditionEnum
  rsiValue?: rsiValueEnum
  rsiValue2?: rsiValue2Enum
  rsiValue2a?: rsiValue2Enum2
  valueInsteadof?: number
  checkLevel?: number
  maType?: MAEnum
  maCrossingValue?: MAEnum
  maCrossingLength?: number
  maCrossingInterval?: ExchangeIntervals
  maUUID?: string
  bbCrossingValue?: BBCrossingEnum
  stochSmoothK?: number
  stochSmoothD?: number
  stochUpper?: string
  stochLower?: string
  stochRSI?: number
  srCrossingValue?: SRCrossingEnum
  leftBars?: number
  rightBars?: number
  basePeriods?: number
  pumpPeriods?: number
  pump?: number
  interval?: number
  baseCrack?: number
  indicatorAction: IndicatorAction
  section?: IndicatorSection
  psarStart?: number
  psarInc?: number
  psarMax?: number
  stochRange?: StochRangeEnum
  minPercFromLast?: string
  orderSize?: string
  keepConditionBars?: string
  voLong?: number
  voShort?: number
  uoFast?: number
  uoMiddle?: number
  uoSlow?: number
  momSource?: string
  bbwpLookback?: number
  ecdTrigger?: ECDTriggerEnum
  xOscillator1?:
    | IndicatorEnum.rsi
    | IndicatorEnum.cci
    | IndicatorEnum.mfi
    | IndicatorEnum.vo
  xOscillator2?:
    | IndicatorEnum.rsi
    | IndicatorEnum.cci
    | IndicatorEnum.mfi
    | IndicatorEnum.vo
  xOscillator2length?: number
  xOscillator2Interval?: ExchangeIntervals
  xOscillator2voLong?: number
  xOscillator2voShort?: number
  xoUUID?: string
  percentile?: boolean
  percentileLookback?: number
  percentilePercentage?: number
  mar1length?: number
  mar1type?: MAEnum
  mar2length?: number
  mar2type?: MAEnum
  bbwMult?: number
  bbwMa?: MAEnum
  bbwMaLength?: number
  macdFast?: number
  macdSlow?: number
  macdMaSource?: MAEnum
  macdMaSignal?: MAEnum
  divOscillators?: DivergenceOscillators[]
  divType?: DivTypeEnum
  divMinCount?: number
  trendFilter?: boolean
  trendFilterLookback?: number
  trendFilterType?: TrendFilterOperatorEnum
  trendFilterValue?: number
  factor?: number
  atrLength?: number
  stCondition?: STConditionEnum
  /**
   * RSI, CCI, MFI, WR, UO, MOM, AO, ADX, BBPB, KCPB, BBW, VO, MAR only.
   * Moving average over the indicator's main line: 'sma' | 'ema' | 'wma' |
   * 'dema' | 'tema' | 'hma' | 'rma' (case-insensitive). Missing, null,
   * 'none' or anything else = off (unchanged behaviour). Ignored on other
   * indicator types.
   */
  smoothing?: string | null
  /** Smoothing length (1..1000); missing, null, 0 or out of range = off. */
  smoothingLength?: number | null
  /** Missing / null = 'value'. See SmoothingCompareEnum. */
  smoothingCompare?: SmoothingCompareEnum | null
  pcUp?: string
  pcDown?: string
  pcCondition?: PCConditionEnum
  pcValue?: string
  /**
   * Price Change: greater than (missing = as before) / lower than / between
   * |pcValue| (and |pcValue2| for bw).
   */
  pcCompare?: PCCompareEnum
  /** Price Change: the second bound for bw, same sign as pcValue. */
  pcValue2?: string
  ppHighLeft?: number
  ppHighRight?: number
  ppLowLeft?: number
  ppLowRight?: number
  ppMult?: number
  ppValue?: ppValueEnum
  ppType?: ppValueTypeEnum
  showHH?: boolean
  showHL?: boolean
  showLH?: boolean
  showLL?: boolean
  riskAtrMult?: string
  dynamicArFactor?: string
  athLookback?: number
  kcMa?: MAEnum
  kcRange?: RangeType
  kcRangeLength?: number
  unpnlValue?: number
  unpnlCondition?: IndicatorStartConditionEnum
  dcValue?: DCValueEnum
  obfvgValue?: OBFVGValueEnum
  obfvgRef?: OBFVGRefEnum
  sessionDays?: number[]
  sessionRule?: SessionRuleEnum
  /** Local HH:MM in sessionTimezone; with sessionEnd, limits the session to those hours. */
  sessionStart?: string
  sessionEnd?: string
  /** IANA time zone the session hours and days are read in (default UTC). */
  sessionTimezone?: string
  /** Session Price levels: left operand (default price). */
  sessionLevelA?: SessionLevelEnum
  /** Session Price levels: right operand (default prevHigh). */
  sessionLevelB?: SessionLevelEnum
  lwThreshold?: string
  lwMaxDuration?: string
  lwValue?: LWValueEnum
  lwCondition?: LWConditionEnum
  /** OTE Levels: bars to the left a swing must dominate. */
  oteLeftBars?: string
  /** OTE Levels: minimum leg size, % of the leg's low. */
  oteMinLegSize?: string
  /** OTE Levels: retracement level price is compared with (0 = leg end, 1 = origin). */
  oteLevel?: string
  oteLeg?: OTELegEnum
  /** VWAP: anchor, missing = day. */
  vwapAnchor?: VWAPAnchorEnum
  /** VWAP: line the close is compared with, missing = vwap. */
  vwapLine?: VWAPLineEnum
  /** VWAP: band width in standard deviations, missing = 1 (condition only). */
  vwapBandMultiplier?: number
  /**
   * ADX: missing / 'adx' = the ADX line as before; 'dmi' = indicatorCondition
   * reads +DI against −DI and indicatorValue is ignored.
   */
  adxMode?: ADXModeEnum
  /** KDJ: RSV window, missing = 9. */
  kdjLength?: number
  /** KDJ: K smoothing, missing = 3. */
  kdjKSmooth?: number
  /** KDJ: D smoothing, missing = 3. */
  kdjDSmooth?: number
  /** KDJ: line the condition reads, missing = k. */
  kdjLine?: KDJLineEnum
  /**
   * KDJ: what that line is compared with, missing = d; 'custom' = the fixed
   * level indicatorValue. The zone filter is stochRange / stochUpper /
   * stochLower, read as the Stochastic condition reads them.
   */
  kdjCompareTo?: KDJCompareToEnum
  /** Candle colour: candle the colour is read from, missing = heikinAshi. */
  candleSource?: CandleSourceEnum
  /** Candle colour: colour required, missing = green. */
  candleColor?: CandleColorEnum
  /** Candle colour: N candles in a row (1..50), missing = 1. */
  candleCount?: number
  /** Candle colour: streak (while) or start (the N-th candle only), missing = streak. */
  candleTrigger?: CandleTriggerEnum
  /** Order Blocks: pivot bars on each side of a swing (2..50), missing = 5. */
  obSwingLength?: number
  /** Order Blocks: block the close is compared with, missing = bullish. */
  obSide?: OBSideEnum
  /** Order Blocks: level of that block, missing = top. */
  obLevel?: OBLevelEnum
  /** Squeeze Momentum: BB length, missing = 20. */
  sqzLength?: number
  /** Squeeze Momentum: BB multiplier (decimals), missing = 2. */
  sqzBBMult?: number
  /** Squeeze Momentum: KC length (also the momentum length), missing = 20. */
  sqzKCLength?: number
  /** Squeeze Momentum: KC multiplier (decimals), missing = 1.5. */
  sqzKCMult?: number
  /** Squeeze Momentum: squeeze state required, missing = fired. */
  sqzSignal?: SqzSignalEnum
  /** Squeeze Momentum: momentum requirement, missing = positive. */
  sqzMomentum?: SqzMomentumEnum
  /** Divergence: pivot bars to the left (1..50); missing = 3, as before. */
  divPivotLeft?: number
  /** Divergence: pivot bars to the right (1..50); missing = 1, as before. */
  divPivotRight?: number
  /** Divergence: fewest bars between pivots (1..500); missing = 1, as before. */
  divRangeLower?: number
  /** Divergence: most bars between pivots (2..500); missing = 60, as before. */
  divRangeUpper?: number
  /**
   * OBV: average of the OBV line (the indicators package's OBV_MA_TYPES),
   * missing = sma. The condition is OBV against this average (cu / cd /
   * gt / lt); OBV has no value field.
   */
  obvMaType?: MAEnum
  /** OBV: length of that average (1..1000), missing = 20. */
  obvMaLength?: number
  /** Chaikin Money Flow: length (1..1000), missing = 20. */
  cmfLength?: number
  /** Choppiness Index: length (2..1000), missing = 14. */
  chopLength?: number
  /**
   * Session Price levels: where the condition is evaluated — missing /
   * 'session' only inside the session (as before), 'outside' only outside it,
   * 'always' on every candle.
   */
  sessionLevelsActive?: SessionLevelsActiveEnum
}

export enum LWConditionEnum {
  onStart = 'onStart',
  during = 'during',
}

export enum OBFVGValueEnum {
  bullish = 'bullish',
  bearish = 'bearish',
  any = 'any',
}

export enum OBFVGRefEnum {
  high = 'high',
  low = 'low',
  middle = 'middle',
}

export enum DCValueEnum {
  basis = 'basis',
  lower = 'lower',
  upper = 'upper',
}

export enum ppValueTypeEnum {
  price = 'Price Based',
  event = 'Event Based',
  market = 'Market Based',
}

export enum ppValueEnum {
  hh = 'HH',
  hl = 'HL',
  lh = 'LH',
  ll = 'LL',
  anyH = 'Any High',
  anyL = 'Any Low',
  sl = 'SL',
  wl = 'WL',
  sh = 'SH',
  wh = 'WH',
  anySWL = 'anyL',
  anySWH = 'anyH',
  bullMarket = 'BullM',
  bearMarket = 'BearM',
  sBullBoS = 'SBullBoS',
  sBearBoS = 'SBearBoS',
  sBullCHoCH = 'SBullCHoCH',
  sBearCHoCH = 'SBearCHoCH',
  iBullBoS = 'IBullBoS',
  iBearBoS = 'IBearBoS',
  iBullCHoCH = 'IBullCHoCH',
  iBearCHoCH = 'IBearCHoCH',
  IanyBull = 'IAnyBull',
  IanyBear = 'IAnyBear',
  SanyBull = 'SAnyBull',
  SanyBear = 'SAnyBear',
  bullAnyBoS = 'BullAnyBoS',
  bearAnyBoS = 'BearAnyBoS',
  bullAnyCHoCH = 'BullAnyCHoCH',
  bearAnyCHoCH = 'BearAnyCHoCH',
}

export enum PCConditionEnum {
  up = 'UP',
  down = 'DOWN',
}
export enum STConditionEnum {
  up = 'up',
  down = 'down',
  upToDown = 'upToDown',
  downToUp = 'downToUp',
}

export enum TrendFilterOperatorEnum {
  lower = 'lower',
  higher = 'higher',
  between = 'between',
}

export enum DivTypeEnum {
  bull = 'Bullish',
  bear = 'Bearish',
  hbull = 'Hidden Bullish',
  hbear = 'Hidden Bearish',
  abull = 'Any Bullish',
  abear = 'Any Bearish',
}

export enum StochRangeEnum {
  upper = 'upper',
  lower = 'lower',
  both = 'both',
  none = 'none',
}

export enum IndicatorSection {
  tp = 'tp',
  sl = 'sl',
  dca = 'dca',
  controller = 'controller',
}

export enum CloseConditionEnum {
  tp = 'tp',
  techInd = 'techInd',
  manual = 'manual',
  webhook = 'webhook',
  dynamicAr = 'dynamicAr',
}

export enum StartConditionEnum {
  asap = 'ASAP',
  manual = 'Manual',
  tradingviewSignals = 'TradingviewSignals',
  timer = 'Timer',
  ti = 'TechnicalIndicators',
}

export type Currency = 'quote' | 'base'

export interface BaseSettings {
  name: string
  profitCurrency: Currency
  orderFixedIn: Currency
}

export enum StrategyEnum {
  long = 'LONG',
  short = 'SHORT',
}

export enum OrderTypeEnum {
  limit = 'LIMIT',
  market = 'MARKET',
}

export enum DCATypeEnum {
  regular = 'regular',
  terminal = 'terminal',
  trigger = 'trigger',
}

export enum OrderSizeTypeEnum {
  base = 'base',
  quote = 'quote',
  percTotal = 'percTotal',
  percFree = 'percFree',
  usd = 'usd',
}

export enum CooldownUnits {
  seconds = 'seconds',
  minutes = 'minutes',
  hours = 'hours',
  days = 'days',
}

export enum DCAConditionEnum {
  percentage = 'percentage',
  indicators = 'indicators',
  custom = 'custom',
  dynamicAr = 'dynamicAr',
}

export type DCACustom = {
  step: string
  size: string
  uuid: string
}

export enum CooldownOptionsEnum {
  symbol = 'symbol',
  bot = 'bot',
}

/** Which closed deals start the cooldown after deal stop. */
export enum CooldownStopTriggerEnum {
  any = 'any',
  sl = 'sl',
  loss = 'loss',
}

export enum BaseSlOnEnum {
  start = 'start',
  avg = 'avg',
}

export enum DCAVolumeType {
  scale = 'scale',
  change = 'change',
}

export enum DcaVolumeRequiredChangeRef {
  tp = 'tp',
  avg = 'avg',
}

export type SettingsIndicatorGroup = {
  id: string
  logic: IndicatorsLogicEnum
  action: IndicatorAction
  section?: IndicatorSection
  /**
   * How this group attaches to the previous group of the same action and
   * section (ignored on the first). AND binds tighter than OR. Unset means
   * the bot-level logic (startDealLogic, stopDealLogic, ...).
   */
  join?: IndicatorsLogicEnum
  /** `startDca` groups only: the DCA ladder level they hold (spec 244). */
  dcaLevel?: string
}

export enum RRSlTypeEnum {
  fixed = 'fixed',
  indicator = 'indicator',
}

/**
 * How an order is executed (main-app spec 242), as main-app's `OrderExecution`
 * in `core/types.ts`. The backtester reads only the spec 408 trailing fields;
 * execution modes themselves are not simulated (spec 242 §7.2: limit, chase
 * and split fill at the trigger price).
 */
export type OrderExecutionMode = 'market' | 'limit' | 'chase' | 'split'

/** Spec 408 — what a trailing base order does when its time runs out. */
export type TrailOnExpire = 'cancel' | 'market'

export interface OrderExecution {
  mode: OrderExecutionMode
  repriceSec?: number
  maxChasePerc?: number
  timeoutSec?: number
  slices?: number
  pace?: 'iceberg' | 'twap'
  sliceIntervalSec?: number
  sliceMode?: 'market' | 'chase' | 'limit'
  floorPerc?: number
  onFloor?: 'pause' | 'market'
  /**
   * Spec 408 — trailing. From its start point the bot tracks the best price
   * and sends the order once price turns back by `trailPerc`. Absent / false
   * = off (results exactly as before).
   */
  trail?: boolean
  /** trailing distance %, 0.1–10. Absent = 1. */
  trailPerc?: number
  /** base order only (here): minutes before giving up. 0 / absent = no limit. */
  trailExpireMin?: number
  /** absent = cancel */
  trailOnExpire?: TrailOnExpire
}

export interface DCABotSettings extends BaseSettings {
  minimumDeviation?: string
  dcaCondition?: DCAConditionEnum
  dcaVolumeBaseOn?: DCAVolumeType
  dcaVolumeRequiredChange?: string
  dcaVolumeMaxValue?: string
  dcaVolumeRequiredChangeRef?: DcaVolumeRequiredChangeRef
  baseSlOn?: BaseSlOnEnum
  dcaCustom?: DCACustom[]
  strategy: StrategyEnum
  baseOrderSize: string
  baseOrderPrice?: string
  startOrderType: OrderTypeEnum
  useLimitPrice?: boolean
  startCondition: StartConditionEnum
  tpPerc: string
  slPerc: string
  orderSize: string
  step: string
  ordersCount: string | number
  activeOrdersCount: string | number
  volumeScale: string
  stepScale: string
  useTp: boolean
  useSl: boolean
  useSmartOrders: boolean
  minOpenDeal?: string
  maxOpenDeal?: string
  useDca: boolean
  hodlDay: string
  hodlAt: string
  hodlHourly?: boolean
  /**
   * Weekdays a timer may open deals on, 0 = Sunday … 6 = Saturday, in the
   * user's timezone. Empty or missing means every day. A run that falls on
   * another day moves to the next allowed one.
   */
  hodlWeekdays?: number[]
  hodlNextBuy: number
  maxNumberOfOpenDeals?: string
  indicators: SettingsIndicators[]
  indicatorGroups: SettingsIndicatorGroup[]
  type?: DCATypeEnum
  orderSizeType: OrderSizeTypeEnum
  limitTimeout?: string
  useLimitTimeout?: boolean
  cooldownAfterDealStart?: boolean
  cooldownAfterDealStartUnits?: CooldownUnits
  cooldownAfterDealStartInterval?: number
  cooldownAfterDealStartOption?: CooldownOptionsEnum
  cooldownAfterDealStop?: boolean
  cooldownAfterDealStopUnits?: CooldownUnits
  cooldownAfterDealStopInterval?: number
  cooldownAfterDealStopOption?: CooldownOptionsEnum
  cooldownAfterDealStopTrigger?: CooldownStopTriggerEnum
  moveSL?: boolean
  moveSLTrigger?: string
  moveSLValue?: string
  moveSLForAll?: boolean
  trailingSl?: boolean
  trailingTp?: boolean
  trailingTpPerc?: string
  maxDealsPerPair?: string
  ignoreStartDeals?: boolean
  comboTpBase?: ComboTpBase
  useCloseAfterX?: boolean
  closeAfterX?: string
  useCloseAfterXwin?: boolean
  closeAfterXwin?: string
  useCloseAfterXloss?: boolean
  closeAfterXloss?: string
  useCloseAfterXconsecutiveWin?: boolean
  closeAfterXconsecutiveWin?: string
  useCloseAfterXconsecutiveLoss?: boolean
  closeAfterXconsecutiveLoss?: string
  useCloseAfterXprofit?: boolean
  closeAfterXprofitValue?: string
  closeAfterXprofitCond?: IndicatorStartConditionEnum
  pair: string[]
  useMulti?: boolean
  useCloseAfterXopen?: boolean
  closeAfterXopen?: string
  botStart?: BotStartTypeEnum
  useBotController?: boolean
  stopType?: CloseDCATypeEnum
  stopStatus?: 'closed' | 'monitoring'
  dealCloseCondition?: CloseConditionEnum
  dealCloseConditionSL?: CloseConditionEnum
  useMinTP?: boolean
  minTp?: string
  closeDealType?: CloseDCATypeEnum
  closeOrderType?: OrderTypeEnum
  terminalDealType?: TerminalDealTypeEnum
  useMultiTp?: boolean
  multiTp?: MultiTP[]
  useMultiSl?: boolean
  multiSl?: MultiTP[]
  marginType?: BotMarginTypeEnum
  leverage?: number
  futures?: boolean
  coinm?: boolean
  gridLevel?: string
  baseStep?: string
  baseGridLevels?: string
  useActiveMinigrids?: boolean
  comboActiveMinigrids?: string
  closeByTimer?: boolean
  closeByTimerValue?: number
  closeByTimerUnits?: CooldownUnits
  maxDealsPerHigherTimeframe?: string
  useMaxDealsPerHigherTimeframe?: boolean
  feeOrder?: boolean
  useStaticPriceFilter?: boolean
  useCooldown?: boolean
  useVolumeFilterAll?: boolean
  useDynamicPriceFilter?: boolean
  dynamicPriceFilterDeviation?: string
  dynamicPriceFilterOverValue?: string
  dynamicPriceFilterUnderValue?: string
  dynamicPriceFilterPriceType?: DynamicPriceFilterPriceTypeEnum
  pairPrioritization?: PairPrioritizationEnum
  dynamicPriceFilterDirection?: DynamicPriceFilterDirectionEnum
  useRiskReward?: boolean
  rrSlType?: RRSlTypeEnum
  rrSlFixedValue?: string
  riskSlType?: RiskSlTypeEnum
  riskSlAmountPerc?: string
  riskSlAmountValue?: string
  riskUseTpRatio?: boolean
  riskTpRatio?: string
  riskMaxSl?: string
  riskMinSl?: string
  comboUseSmartGrids?: boolean
  comboSmartGridsCount?: string
  riskMinPositionSize?: string
  riskMaxPositionSize?: string
  scaleDcaType?: ScaleDcaTypeEnum
  startDealLogic?: IndicatorsLogicEnum
  stopDealLogic?: IndicatorsLogicEnum
  stopDealSlLogic?: IndicatorsLogicEnum
  stopBotLogic?: IndicatorsLogicEnum
  useRiskReduction?: boolean
  riskReductionValue?: string
  useReinvest?: boolean
  reinvestValue?: string
  /**
   * Percent of the net profit kept in base, 1-99; the rest in quote. Spot DCA
   * with `profitCurrency` quote on a long and base on a short.
   */
  profitSplitBase?: string | null
  startBotPriceCondition?: IndicatorStartConditionEnum
  startBotPriceValue?: string
  stopBotPriceCondition?: IndicatorStartConditionEnum
  stopBotPriceValue?: string
  startBotLogic?: IndicatorsLogicEnum
  botActualStart?: BotStartTypeEnum
  entryOrderAmount?: EntryOrderAmountEnum
  exitOrderAmount?: EntryOrderAmountEnum
  exitOrderSize?: string
  exitOrderCurrency?: ExitOrderCurrencyEnum
  useNoOverlapDeals?: boolean
  useSeparateMaxDealsOverAndUnder?: boolean
  maxDealsOver?: string
  maxDealsUnder?: string
  useSeparateMaxDealsOverAndUnderPerSymbol?: boolean
  maxDealsOverPerSymbol?: string
  maxDealsUnderPerSymbol?: string
  /**
   * 1.12.0 — single position per pair (DCA only; combo and hedge ignore it).
   * A start signal on a pair whose position is open adds an ENTRY to it
   * (sized and filled like the base order) instead of opening a deal. DCA
   * orders are off while it is on.
   */
  singlePosition?: boolean
  /**
   * Spec 408 — base order execution. Only `trail*` is simulated: with
   * `trail` on a due deal waits for price to turn before it starts.
   */
  entryExecution?: OrderExecution | null
  /**
   * Spec 408 — DCA order execution. Only `trail*` is simulated: with `trail`
   * on, reached DCA levels wait and fill together when price turns.
   */
  dcaExecution?: OrderExecution | null
  /**
   * 1.12.0 — most entries a position holds, counting the base order. Missing,
   * `''` or `'0'` = no limit. Read only with `singlePosition`.
   */
  maxPositionEntries?: string
}

export enum ExitOrderCurrencyEnum {
  base = 'base',
  quote = 'quote',
  position = 'position',
}

export enum EntryOrderAmountEnum {
  predefined = 'predefined',
  webhook = 'webhook',
}

export enum IndicatorsLogicEnum {
  and = 'and',
  or = 'or',
}

export enum ScaleDcaTypeEnum {
  percentage = 'percentage',
  atr = 'atr',
  adr = 'adr',
}

export enum RiskSlTypeEnum {
  perc = 'perc',
  fixed = 'fixed',
}

export enum DynamicPriceFilterDirectionEnum {
  over = 'over',
  under = 'under',
  overAndUnder = 'overAndUnder',
}

export enum PairPrioritizationEnum {
  alphabetical = 'alphabetical',
  random = 'random',
}

export enum DynamicPriceFilterPriceTypeEnum {
  avg = 'avg',
  entry = 'entry',
}

export enum ComboTpBase {
  full = 'full',
  filled = 'filled',
}

export enum BotStartTypeEnum {
  manual = 'manual',
  webhook = 'webhook',
  indicators = 'indicators',
  price = 'price',
}

export enum CloseDCATypeEnum {
  /** Do nothing */
  leave = 'leave',
  /** Cancel orders */
  cancel = 'cancel',
  /** Close deals by LIMIT */
  closeByLimit = 'closeByLimit',
  /** Close deals by Market */
  closeByMarket = 'closeByMarket',
}

export enum TerminalDealTypeEnum {
  simple = 'simple',
  smart = 'smart',
  import = 'import',
}

export type MultiTP = {
  _id?: string
  target: string
  amount: string
  uuid: string
}

export enum BotMarginTypeEnum {
  inherit = 'inherit',
  cross = 'cross',
  isolated = 'isolated',
}

export enum BotOrderSideEnum {
  buy = 'BUY',
  sell = 'SELL',
}

export enum DCAOrderTypeEnum {
  tp = 'TP order',
  sl = 'SL order',
  bo = 'Start order',
  dca = 'DCA order',
  grid = 'Grid',
}

export type GridBreakpoint = {
  price: number
  displacedPrice: number
}

export enum BotTypesEnum {
  dca = 'dca',
  grid = 'grid',
}

export type Symbols = {
  pair: string
  exchange: ExchangeEnum
  baseAsset: {
    minAmount: number
    maxAmount: number
    step: number
    name: string
  }
  quoteAsset: {
    minAmount: number
    name: string
  }
  maxOrders: number
  priceAssetPrecision: number
}

export type Prices = {
  symbol: string
  price: number
  exchange?: ExchangeEnum | 'all'
}[]

export enum ExchangeEnum {
  binance = 'binance',
  kucoin = 'kucoin',
  ftx = 'ftx',
  bybit = 'bybit',
  binanceUS = 'binanceUS',
  ftxUS = 'ftxUS',
  paperBinance = 'paperBinance',
  paperKucoin = 'paperKucoin',
  paperFtx = 'paperFtx',
  paperBybit = 'paperBybit',
  binanceCoinm = 'binanceCoinm',
  binanceUsdm = 'binanceUsdm',
  paperBinanceCoinm = 'paperBinanceCoinm',
  paperBinanceUsdm = 'paperBinanceUsdm',
  binanceAll = 'binanceAll',
  binanceSpot = 'binanceSpot',
  paperBinanceAll = 'paperBinanceAll',
  paperBinanceSpot = 'paperBinanceSpot',
  bybitCoinm = 'bybitInverse',
  bybitUsdm = 'bybitLinear',
  paperBybitCoinm = 'paperBybitInverse',
  paperBybitUsdm = 'paperBybitLinear',
  bybitAll = 'bybitAll',
  bybitSpot = 'bybitSpot',
  paperBybitAll = 'paperBybitAll',
  paperBybitSpot = 'paperBybitSpot',
  okx = 'okx',
  okxLinear = 'okxLinear',
  okxInverse = 'okxInverse',
  paperOkx = 'paperOkx',
  paperOkxLinear = 'paperOkxLinear',
  paperOkxInverse = 'paperOkxInverse',
  okxAll = 'okxAll',
  okxSpot = 'okxSpot',
  paperOkxAll = 'paperOkxAll',
  paperOkxSpot = 'paperOkxSpot',
  coinbase = 'coinbase',
  paperCoinbase = 'paperCoinbase',
  kucoinInverse = 'kucoinInverse',
  kucoinLinear = 'kucoinLinear',
  paperKucoinInverse = 'paperKucoinInverse',
  paperKucoinLinear = 'paperKucoinLinear',
  kucoinAll = 'kucoinAll',
  paperKucoinAll = 'paperKucoinAll',
  kucoinSpot = 'kucoinSpot',
  paperKucoinSpot = 'paperKucoinSpot',
  bitget = 'bitget',
  paperBitget = 'paperBitget',
  bitgetUsdm = 'bitgetUsdm',
  bitgetCoinm = 'bitgetCoinm',
  paperBitgetUsdm = 'paperBitgetUsdm',
  paperBitgetCoinm = 'paperBitgetCoinm',
  bitgetAll = 'bitgetAll',
  bitgetSpot = 'bitgetSpot',
  paperBitgetAll = 'paperBitgetAll',
  paperBitgetSpot = 'paperBitgetSpot',
  mexc = 'mexc',
  paperMexc = 'paperMexc',
  hyperliquid = 'hyperliquid',
  hyperliquidLinear = 'hyperliquidLinear',
  paperHyperliquid = 'paperHyperliquid',
  paperHyperliquidLinear = 'paperHyperliquidLinear',
  hyperliquidAll = 'hyperliquidAll',
  paperHyperliquidAll = 'paperHyperliquidAll',
  kraken = 'kraken',
  krakenUsdm = 'krakenUsdm',
  paperKraken = 'paperKraken',
  paperKrakenUsdm = 'paperKrakenUsdm',
  krakenAll = 'krakenAll',
  krakenSpot = 'krakenSpot',
  paperKrakenAll = 'paperKrakenAll',
  paperKrakenSpot = 'paperKrakenSpot',
  krakenCoinm = 'krakenCoinm',
  paperKrakenCoinm = 'paperKrakenCoinm',
  asterUsdm = 'asterUsdm',
  paperAsterUsdm = 'paperAsterUsdm',
  aster = 'aster',
  paperAster = 'paperAster',
}

export type DCAGrid = {
  qty: number
  price: number
  note?: string
  side: BotOrderSideEnum
  id: string
  priceDeviation?: string
  avgPrice?: number
  requiredPrice?: number
  type?: DCAOrderTypeEnum
  base?: number
  quote?: number
  tpSlTarget?: string
  label?: string
  relatedTo?: string
  minigridId?: string
  levelNumber?: number
  minigridBudget?: number
  grey?: boolean
  /** 1.12.0 — a single-position entry after the base order (type `bo`) */
  positionEntry?: boolean
}

export type Asset = {
  asset: string
  free: string
  locked: string
  exchange?: string
  exchangeName?: string
  exchangeUUID?: string
}

export enum TrailingModeEnum {
  ttp = 'ttp',
  tsl = 'tsl',
}

export const enum PositionSide {
  BOTH = 'BOTH',
  SHORT = 'SHORT',
  LONG = 'LONG',
}

export type FullGrid = DCAGrid & {
  filledTime?: number
  startTime?: number
  dealId?: string
}

export type SplitTime = {
  d: string
  h: string
  min: string
  s: string
}

export type Minigrid = {
  filledBase: number
  filledQuote: number
  symbol: Symbols
  initialOrders: FullGrid[]
  filledOrders: FullGrid[]
  notUsedFilledOrders: FullGrid[]
  activeOrders: FullGrid[]
  id: string
  dealId: string
  dcaOrderId: string
  grids: { buy: number; sell: number }
  status: 'open' | 'close'
  initialBalances: Balance
  currentBalances: Balance
  initialPrice: number
  lastPrice: number
  lastSide: BotOrderSideEnum
  profit: {
    total: number
    totalUsd: number
  }
  avgPrice: number
  createTime: number
  updateTime: number
  closeTime?: number
  assets: { used: Balance; required: Balance }
  settings: {
    topPrice: number
    lowPrice: number
    levels: number
    budget: number
    sellDisplacement: number
    profitCurrency: Currency
    orderFixedIn: Currency
    step: number
  }
  transactions: {
    buy: number
    sell: number
  }
  lockClose: boolean
}

export type PreparedMinigrid = {
  id: string
  status: 'open' | 'close'
  initialPrice: number
  lastPrice: number
  profit: {
    total: number
    totalUsd: number
  }
  avgPrice: number
  createTime: number
  updateTime: number
  closeTime?: number
  transactions: {
    buy: number
    sell: number
  }
  settings: {
    profitCurrency: Currency
  }
}

export type OrderHistory = FullGrid & {
  slLine?: boolean
  avgLine?: boolean
  dealId: string
}

export type Deal = {
  moveSlActivated?: boolean
  symbol: Symbols
  transactions: BacktestingTransaction[]
  transactionsCount: {
    buy: number
    sell: number
  }
  mingrids: Minigrid[]
  initialOrders: FullGrid[]
  id: string
  filledOrders: (FullGrid & { dealId: string })[]
  hiddenOrders: (FullGrid & { dealId: string })[]
  activeOrders: FullGrid[]
  ordersHistory: OrderHistory[]
  finishedOrdersHistory: OrderHistory[]
  status: 'open' | 'closed'
  startTime: number
  closedTime?: number
  profit: {
    total: number
    totalUsd: number
    perc: number
  }
  usage: {
    current: Balance
    max: Balance
  }
  levels: {
    all: number
    complete: number
    max: number
  }
  step: number
  duration: number
  splitDuration: SplitTime
  number?: number
  avgPrice: number
  startPrice: number
  liquidationPrice?: number
  closePrice?: number
  lastPrice: number
  lastTime: number
  currentBalance: Balance
  initialBalance: Balance
  slPerc?: number
  changed?: boolean
  bestPrice?: number
  trailingLevel?: number
  trailingMode?: TrailingModeEnum
  bestPriceSet?: boolean
  tpSlTargetFilled?: string[]
  lastFilled: number
  volume: number
  equity: number
  equityInAsset: {
    base: number
    quote: number
  }
  portfolio: {
    base: number
    quote: number
  }
  lastIndex: number
  dynamicAr?: DynamicArPrices[]
  sizes?: Sizes
  /** 1.9.0 — the size multiplier a host approval applied (absent = 1) */
  sizeMultiplier?: number
  /** 1.10.0 — what it scaled (absent with a multiplier = whole) */
  sizeScope?: 'base' | 'whole'
  /** 1.8.0 — values a host set on this deal; absent = the bot's settings */
  settingsOverride?: DealSettingsOverride
  /**
   * 1.12.0 — single position: entries the position holds, counting the base
   * order (absent on a bot without single position).
   */
  positionEntries?: number
  /** 1.12.0 — fill price of the position's last entry (dynamic filter reference) */
  lastEntryPrice?: number
  /** 1.12.0 — bar time of the position's last entry */
  lastEntryTime?: number
  /**
   * Spec 408 §4.2 — DCA levels reached and waiting for price to turn
   * (`dcaExecution.trail`). Absent when nothing waits; never on a closed deal.
   */
  dcaTrail?: DcaTrail
  /**
   * Spec 408 §6.3 — a combo deal's armed trailing take profit, in net profit
   * % (`peak`, fire level `fireAt` = peak − trailingTpPerc points). A field
   * of its own, so `trailingLevel` keeps meaning a price.
   */
  comboTrail?: { peak: number; fireAt: number }
}

/** Spec 408 §4.2 — a deal's trailing DCA wait (main-app `DcaTrail` + the orders). */
export type DcaTrail = {
  startedAt: number
  best: number
  trigger: number
  /** DCA level numbers waiting, ascending */
  levels: number[]
  /** the planned DCA orders of those levels, filled together on fire */
  orders: FullGrid[]
}

export type PreparedGrid = {
  price: number
  side: BotOrderSideEnum
  id: string
  filledTime?: number
  startTime?: number
  dealId?: string
  // Order origin, so chart consumers can tell a base/DCA/TP order apart
  // from a combo minigrid order (e.g. `DCAOrderTypeEnum.grid`). `minigridId`
  // ties a grid order to its `mingrids[]` entry.
  type?: DCAOrderTypeEnum
  minigridId?: string
  /** Filled base quantity, so charts can size a fill by its value. */
  qty?: number
  /** 1.12.0 — a single-position entry after the base order */
  positionEntry?: boolean
}

export type PreparedDeal = {
  symbol: Symbols
  transactions: PreparedTransaction[]
  transactionsCount?: {
    buy: number
    sell: number
  }
  mingrids: PreparedMinigrid[]
  id: string
  filledOrders: PreparedGrid[]
  ordersHistory: (PreparedGrid & {
    avgLine?: boolean
  })[]
  status: 'open' | 'closed'
  startTime: number
  closedTime?: number
  profit: {
    total: number
    totalUsd: number
    perc: number
  }
  usage: {
    current: Balance
    max: Balance
  }
  levels: {
    all: number
    complete: number
    max: number
  }
  duration: number
  splitDuration: SplitTime
  number?: number
  avgPrice: number
  startPrice: number
  liquidationPrice?: number
  closePrice?: number
  volume: number
  equity: number
  equityInAsset: {
    base: number
    quote: number
  }
  /** 1.12.0 — single position: entries the position held, counting the base order */
  positionEntries?: number
  /** 1.22.0 — open deals only: P&L if closed at the last price; perc is of the deal's usage */
  unrealized?: {
    total: number
    totalUsd: number
    perc: number
  }
}

type Balance = {
  base: number
  quote: number
}

export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

export enum EdgeBacktestEnum {
  random = 'random',
  randomMulti = 'randomMulti',
}

export type DCABacktestingInput = BacktestingInput<DCABotSettings> & {
  edge?: EdgeBacktestEnum
  previousData?: DCABacktestingResult
  /**
   * Optional host hooks (1.8.0). Absent — the default everywhere, including
   * every dashboard — the engine runs exactly as before.
   */
  hooks?: DCABacktestHooks
  /**
   * budget cap: treat `balances` as the bot's real budget. A base order
   * or a DCA order that the free amount of the asset it spends cannot pay for
   * is skipped, as the live bot's balance check does, and the profit % is
   * measured against that budget. Free = the passed `free` amount + profit
   * kept in that asset - what open deals hold. Spot DCA bots only (combo and
   * futures ignore it). Absent or false: the engine runs exactly as before.
   */
  enforceBalances?: boolean
}

/** A deal the start condition is about to open (all engine gates passed). */
export type NewDealApprovalContext = {
  symbol: string
  /** the price the deal would open at */
  price: number
  /** the engine time of the open (bar time) */
  time: number
  /**
   * 1.12.0 — set when the request adds an entry to the open position of a
   * single-position bot instead of opening a deal (`dealId` = the position).
   * A size multiplier in the answer is ignored for an entry.
   */
  positionEntry?: boolean
  dealId?: string
}

/** A signal-based (indicator) take-profit close about to happen. */
export type DealCloseApprovalContext = {
  dealId: string
  symbol: string
  /** the price the close would fill at */
  price: number
  time: number
  trigger: 'indicator'
}

/** The engine finished every bar of the lowest interval at `time`. */
export type BarHookContext = {
  /** open time of the bar(s) just processed */
  time: number
  interval: ExchangeIntervals
}

/**
 * Optional hooks for a host that drives the engine (main-app's server-side
 * runner). They are synchronous: the engine asks and continues with the
 * answer on the same bar, exactly where it would have acted. `true` (or a hook
 * that throws) is the engine's own behaviour.
 */
/**
 * 1.9.0 — an approval may carry a size multiplier for the new deal: its base
 * order and every DCA order are scaled by it (base / quote / usd size types,
 * not with risk/reward sizing; 0.1–3). A plain boolean still works.
 */
export type NewDealApprovalAnswer = {
  approve: boolean
  sizeMultiplier?: number
  /**
   * 1.10.0 — what the multiplier scales: `whole` (default) the base order and
   * every DCA order, `base` the base order only (DCA orders keep their size).
   */
  sizeScope?: 'base' | 'whole'
}

export type DCABacktestHooks = {
  approveNewDeal?: (
    ctx: NewDealApprovalContext,
  ) => boolean | NewDealApprovalAnswer
  approveDealClose?: (ctx: DealCloseApprovalContext) => boolean
  afterBar?: (ctx: BarHookContext) => void
}

/** Per-deal values a host may set (1.8.0); absent = the bot's settings. */
export type DealSettingsOverride = Partial<
  Pick<
    DCABotSettings,
    | 'tpPerc'
    | 'slPerc'
    | 'useSl'
    | 'trailingTp'
    | 'trailingTpPerc'
    | 'trailingSl'
  >
>

export type BacktestingInput<T> = {
  exchange: ExchangeEnum
  symbols: Symbols[]
  interval?: ExchangeIntervals
  balances?: Asset[] | null
  from?: number
  to?: number
  slippage?: number
  userFee: number
  prices: Prices
  settings: T
  combo?: boolean
  trades?: boolean
  multi?: boolean
  /**
   * IANA zone the day / month / year stats (CWR, Sharpe, Sortino, profit by
   * period, periodic stats) are bucketed in. Missing or invalid = UTC; the
   * zone of the machine running the backtest is never used, so a server and
   * a browser given the same input report the same stats.
   */
  timezone?: string | null
  fullResult?: boolean
  useFile?: boolean
}

export type LoadDataFn = (
  pair: string,
  baseAsset: string,
  quteAsset: string,
  resolution: ResolutionString,
  periodToUse: PeriodParams,
  exchange: ExchangeEnum,
  index?: number,
  total?: number,
) => Promise<Bar[]>

export type Profit = {
  total: number
  totalUsd: number
  time: number
}

export type ValueChangeHistory = {
  value: number
  time: number
}

export type IndicatorsEvents = {
  type: IndicatorAction
  time: number
  side: BotOrderSideEnum
  price: number
  symbol: string
}

export type BuyAndHoldEquity = {
  value: number
  time: number
}

export type SymbolStatsProfit = {
  total: number
  totalUsd: number
  perc: number
}

export type SymbolStats = {
  pair: string
  deals: {
    profit: number
    loss: number
    open: number
  }
  netProfit: SymbolStatsProfit
  dailyReturn: SymbolStatsProfit
  profitAsset: string
  winRate: number
  profitFactor: string
  maxDealDuration: SplitTime
  avgDealDuration: SplitTime
}

export type PeriodicStats = {
  period: string
  startTime: number
  netResult: number
  drawdown: number
  runup: number
  deals: {
    profit: number
    loss: number
  }
}

/** Count, mean and sample sd of deal returns (profit %). */
export type ReturnStats = {
  n: number
  mean: number
  sd: number
}

/**
 * 1.29.0 — fixed-size summary of the closed deals (helper/dealStats). Saved
 * with a backtest in place of the deal list, which has no upper bound.
 * Returns are each deal's profit %; durations are ms.
 */
export type DealStats = {
  closed: number
  winners: number
  mean: number
  sd: number
  min: number
  max: number
  p5: number
  p25: number
  p50: number
  p75: number
  p95: number
  /** Equal-width bins from `from`, `step` wide; one bin when every return is equal. */
  histogram: { from: number; step: number; counts: number[] }
  duration: { mean: number; p50: number; p95: number; max: number }
}

export type DCABacktestingResult = {
  // pair: string
  portfolio?: { x: number; y: number }[]
  buyAndHoldEquity?: BuyAndHoldEquity[]
  indicatorsEvents?: IndicatorsEvents[]
  deals: PreparedDeal[]
  profits?: Profit[]
  noData?: boolean
  maxLeverage?: number
  financial: {
    netProfitTotal: number
    netProfitTotalUsd: number
    netProfitTotalPerc: number
    grossProfit: number
    grossProfitUsd: number
    grossProfitPerc: number
    grossLoss: number
    grossLossUsd: number
    grossLossPerc: number
    avgGrossProfit: number
    avgGrossProfitUsd: number
    avgGrossProfitPerc: number
    avgGrossLoss: number
    avgGrossLossUsd: number
    avgGrossLossPerc: number
    avgNetProfit: number
    avgNetProfitUsd: number
    avgNetProfitPerc: number
    avgNetDaily: number
    avgNetDailyUsd: number
    avgNetDailyPerc: number
    unrealizedPnL: number
    unrealizedPnLUsd: number
    unrealizedPnLPerc: number
    unrealizedUsage: number
    maxDealProfit: number
    maxDealLoss: number
    maxDealProfitUsd: number
    maxDealProfitPerc: number
    maxDealLossUsd: number
    maxDealLossPerc: number
    maxRunUp: number
    maxRunUpUsd: number
    maxRunUpPerc: number
    maxDrawDown: number
    maxDrawDownUsd: number
    maxDrawDownPerc: number
    maxDrawDownEquityUsd?: number
    maxDrawDownEquityPerc?: number
    initialBalanceUsd: number
    stDevWinningTrade?: number
    stDevLosingTrade?: number
    stDownDevLosingTrade?: number
    annualizedReturn?: number
  }
  duration: {
    avgDealDuration: number
    avgSplitDealDuration: SplitTime
    firstDataTime: number
    lastDataTime: number
    loadingDataTime: number
    processingDataTime: number
    botWorkingTime: SplitTime
    maxDealDuration: SplitTime
    maxDealDurationTime: number
    periodName?: string
    botWorkingTimeNumber: number
    avgWinningTrade?: number
    maxWinningTrade?: number
    avgLosingTrade?: number
    maxLosingTrade?: number
  }
  usage: {
    maxTheoreticalUsageWithRate: number
    maxTheoreticalUsage: number
    maxRealUsage: number
    avgRealUsage: number
  }
  numerical: {
    all: number
    profit: number
    loss: number
    open: number
    closed: number
    maxConsecutiveWins: number
    maxConsecutiveLosses: number
    maxDCATriggered: number
    avgDCATriggered: number
    dealsPerDay: number
    coveredPriceDeviation: number
    actualPriceDeviation: number
    liquidationEvents?: number
    confidenceGrade?: string
    dealsForConfidenceGrade?: number
    priceDeviation?: number
  }
  ratios: {
    profitFactor: number
    profitByPeriod: number[]
    buyAndHold: {
      value: number
      valueUsd: number
      perc: number
    }
    periodRatio: number
    sharpe: number
    sortino: number
    cwr: number
  }
  interval: ExchangeIntervals
  quoteRate: number
  precision?: number
  _id?: string
  shared?: boolean
  multi?: boolean
  multiPairs?: number
  symbolStats?: SymbolStats[]
  periodicStats?: PeriodicStats[]
  dealStats?: DealStats
  messages?: string[]
  /**
   * budget cap — present only when `enforceBalances` applied a budget.
   * `dcaRefused` counts distinct DCA orders (deal + level);
   * `dcaRefusedAttempts` counts every refusal, retries included.
   */
  budgetLimit?: {
    asset: string
    budget: number
    dealsSkipped: number
    dcaRefused: number
    dcaRefusedAttempts: number
  }
}

export enum FuturesStrategyEnum {
  long = 'LONG',
  short = 'SHORT',
  neutral = 'NEUTRAL',
}

export type Settings = {
  pair: string
  name: string
  topPrice: string | number
  lowPrice: string | number
  levels: string | number
  gridStep: string | number
  budget: string | number
  ordersInAdvance?: string | number
  useOrderInAdvance: boolean
  prioritize: 'gridStep' | 'level'
  profitCurrency: Currency
  orderFixedIn: Currency
  sellDisplacement: string | number
  gridType: GridType
  tpSl?: boolean
  tpSlCondition?: TpSlCondition
  tpSlAction?: TpSlAction
  sl?: boolean
  slCondition?: TpSlCondition
  slAction?: TpSlAction
  tpPerc?: string | number
  slPerc?: string | number
  tpTopPrice?: string | number
  slLowPrice?: string | number
  updatedBudget?: boolean
  startPrice?: string
  useStartPrice?: boolean
  marginType?: BotMarginTypeEnum
  leverage?: number
  futures?: boolean
  coinm?: boolean
  newProfit?: boolean
  strategy?: StrategyEnum
  futuresStrategy?: FuturesStrategyEnum
  /** Spec 430: move the grid up one step when price breaks above it. */
  trailingUp?: boolean
  trailingUpLimit?: string | number | null
  /** Spec 430: add buy levels below the grid, down to the limit. */
  trailingDown?: boolean
  trailingDownLimit?: string | number | null
}

export type GridType = 'geometric' | 'arithmetic'

export type TpSlCondition = 'valueChanged' | 'priceReached'

export type TpSlAction = 'stop' | 'stopAndSell'

export type BacktestingTransaction = {
  _id: string
  updateTime: number
  side: BotOrderSideEnum
  amountBaseBuy: string
  amountQuoteBuy: string
  amountBaseSell: string
  amountQuoteSell: string
  amountFreeBaseBuy: number
  amountFreeQuoteBuy: number
  amountFreeBaseSell: number
  amountFreeQuoteSell: number
  priceBuy: string
  priceSell: string
  profit: string
  profitUsd: number
  freeProfit: number
  freeProfitUsd: number
  baseAsset: string
  quoteAsset: string
  profitAsset: string
  index: number
  idBuy: string
  idSell: string
  cummulativeProfitBase: number
  cummulativeProfitQuote: number
  cummulativeProfitUsdt: number
  executor: string
}

export type PreparedTransaction = {
  updateTime: number
  side: BotOrderSideEnum
  amountBaseBuy: string
  amountQuoteBuy: string
  amountBaseSell: string
  amountQuoteSell: string
  priceBuy: string
  priceSell: string
  profit: string
  profitUsd: number
  baseAsset: string
  quoteAsset: string
  profitAsset: string
  index: number
  _id: string
}

export type Grid = {
  price: number
  side: BotOrderSideEnum
  qty: number
  id: string
}

export type FullGridWithTime = FullGrid & { filledTime: number }

export type GridBacktestingResult = {
  buyAndHoldEquity?: BuyAndHoldEquity[]
  values: ValueChangeHistory[]
  firstUsdRate: number
  lastUsdRate: number
  transaction: PreparedTransaction[]
  filledOrders?: Grid[]
  orders: (PreparedGrid & { qty: number })[]
  ordersHistory?: (PreparedGrid & {
    avgLine?: boolean
  })[]
  /** Spec 430: what grid trailing did during the run. */
  trailing?: {
    movesUp: number
    levelsAddedDown: number
    extraQuote: number
    moves: {
      at: number
      dir: 'up' | 'down'
      low: number
      top: number
      levels: number
    }[]
    stopped: null | {
      dir: 'up' | 'down'
      reason: 'limit' | 'minOrder' | 'balance'
      at: number
    }
    originLow: number
    originTop: number
  }
  noData?: boolean
  financial: {
    freeProfitTotal: number
    freeProfitTotalUsd: number
    profitTotal: string
    profitTotalUsd: number
    profitTotalPerc: number
    budgetUsd: number
    avgNetDaily: string
    avgNetDailyUsd: number
    avgNetDailyPerc: number
    annualizedReturn?: number
    avgTransactionProfit: string
    avgTransactionProfitUsd: number
    avgTransactionProfitPerc: number
    initialBalances: string
    initialBalancesByAsset: {
      base: string
      quote: string
    }
    initialBalancesUsd: number
    currentBalances: string
    currentBalancesByAsset: {
      base: string
      quote: string
    }
    currentBalancesUsd: number
    valueChange: string
    valueChangeUsd: number
    valueChangePerc: number
    startPrice: string
    lastPrice: string
    breakevenPrice: number
  }
  duration: {
    firstDataTime: number
    lastDataTime: number
    loadingDataTime: number
    processingDataTime: number
    botWorkingTime: SplitTime
    periodName?: string
    botWorkingTimeNumber: number
  }
  numerical: {
    all: number
    transactionsPerDay: number
    buy: number
    sell: number
  }
  ratios: {
    profitByPeriod: number[]
    buyAndHold: {
      value: number
      valueUsd: number
      perc: number
    }
    periodRatio: number
    sharpe: number
    sortino: number
  }
  interval?: ExchangeIntervals
  quoteRate: number
  precision?: number
  _id?: string
  shared?: boolean
  position: {
    count: number
    qty: number
    price: number
    side: string
    pnl: {
      value: number
      perc: number
    }
  }
}

export type Precision = {
  base: number
  quote: number
  price: number
}

export type GRIDBacktestingInput = BacktestingInput<Settings>

export type OrderData = {
  userId: string
  botId: string
  id: string
  clientOrderId: string
  cummulativeQuoteQty: string
  executedQty: string
  icebergQty: string
  isWorking: boolean
  orderId?: number
  origQty: string
  price: string
  side: string
  status: string
  stopPrice: string
  symbol: string
  baseAsset: string
  quoteAsset: string
  time: number
  timeInForce: string
  type: string
  updateTime: number
  transactTime: number
  typeOrder:
    | 'swap'
    | 'regular'
    | 'dealStart'
    | 'dealTP'
    | 'dealRegular'
    | 'stop'
    | 'stab'
  dealId: string
  exchangeUUID: string
  exchange: ExchangeEnum
  paperContext?: boolean
  tpSlTarget?: string
}

export const tvIntervalMap = {
  [ExchangeIntervals.oneM]: '1',
  [ExchangeIntervals.threeM]: '3',
  [ExchangeIntervals.fiveM]: '5',
  [ExchangeIntervals.fifteenM]: '15',
  [ExchangeIntervals.thirtyM]: '30',
  [ExchangeIntervals.oneH]: '60',
  [ExchangeIntervals.twoH]: '120',
  [ExchangeIntervals.fourH]: '240',
  [ExchangeIntervals.eightH]: '480',
  [ExchangeIntervals.oneD]: '1D',
  [ExchangeIntervals.oneW]: '1W',
}

export interface PeriodParams {
  from: number
  to: number
  countBack: number
  firstDataRequest: boolean
}

export declare type Nominal<T, Name extends string> = T & {
  [Symbol.species]: Name
}
export declare type ResolutionString = Nominal<string, 'ResolutionString'>

export type FullBar = Bar & { symbol: string }

export type SavedBar = FullBar & { interval: ExchangeIntervals }

export type DynamicArPrices = { id: string; value: number }

export type Sizes = {
  base: number
  dca: number[]
}

export type HedgeBotSettings = Pick<
  DCABotSettings,
  | 'useTp'
  | 'tpPerc'
  | 'useSl'
  | 'slPerc'
  | 'comboTpBase'
  | 'dealCloseConditionSL'
  | 'dealCloseCondition'
>

export interface HedgeBacktestingInput {
  longSettings: DCABacktestingInput
  shortSettings: DCABacktestingInput
  sharedSettings?: HedgeBotSettings
}

// Updated input type for test method to support separate long/short bars
export interface HedgeTestBarsInput {
  long: { bar: FullBar[]; interval: ExchangeIntervals }[]
  short: { bar: FullBar[]; interval: ExchangeIntervals }[]
}

/** One pair closed by the hedge take profit / stop loss: the long and short
 *  deals that closed together, by their deal ids in longResult/shortResult. */
export interface HedgeClose {
  pair: string
  time: number
  reason: 'tp' | 'sl'
  /** The pair's combined unrealized PnL at the close, % of its usage. */
  perc: number
  longDealIds: string[]
  shortDealIds: string[]
}

export interface HedgeBacktestingResult {
  longResult: DCABacktestingResult
  shortResult: DCABacktestingResult
  hedgeResult: Pick<
    DCABacktestingResult,
    'financial' | 'duration' | 'usage' | 'numerical' | 'ratios'
  >
  /** Pairs the hedge take profit / stop loss closed, in time order. Absent
   *  on results from versions that did not record them. */
  hedgeCloses?: HedgeClose[]
}
