import {
  dcaLevelTriggered,
  startDcaLevelGroups,
  startDcaLevels,
} from './levels'
import { combineIndicatorGroups } from './groupLogic'
import { Strategy, StrategyInterface } from '../main'
import InternalIndicator from './indicatorLoader'
import { getSmoothingMode, lineOperands, withSmoothing } from './smoothing'
import {
  IndicatorEnum,
  TradingviewAnalysisConditionEnum,
  MAEnum,
  TradingviewAnalysisSignalEnum,
  rsiValueEnum,
  rsiValue2Enum,
  IndicatorStartConditionEnum,
  ExchangeIntervals,
  timeIntervalMap,
  BBCrossingEnum,
  SRCrossingEnum,
  IndicatorAction,
  IndicatorSection,
  StochRangeEnum,
  DCAConditionEnum,
  StrategyEnum,
  BotOrderSideEnum,
  ECDTriggerEnum,
  DivTypeEnum,
  TrendFilterOperatorEnum,
  STConditionEnum,
  StartConditionEnum,
  CloseConditionEnum,
  BotStartTypeEnum,
  ppValueEnum,
  ppValueTypeEnum,
  ScaleDcaTypeEnum,
  RangeType,
  IndicatorsLogicEnum,
  DCValueEnum,
  OBFVGRefEnum,
  OBFVGValueEnum,
  SessionRuleEnum,
  LWConditionEnum,
  ADXModeEnum,
  VWAPAnchorEnum,
  VWAPLineEnum,
  KDJLineEnum,
  KDJCompareToEnum,
  CandleSourceEnum,
} from '../../../types'

import type {
  ExchangeEnum,
  IndicatorHistory,
  IndicatorConfigBackTesting,
  MAResult,
  SettingsIndicators,
  TradeResponse,
  FullBar,
  SettingsIndicatorGroup,
} from '../../../types'
import type { DataType, StrategyInput } from '../main'
import {
  indicatorSourceAllowed,
  indicatorSourceKey,
} from '../../../helper/indicatorSource'
import type { IndicatorSourceSeries } from '../../../helper/indicatorSource'
import {
  DIVResult,
  OBFVGResult,
  PCResult,
  priceChangeCondition,
  PercentileResult,
  PriorPivotResult,
  QFLResult,
  SuperTrendResult,
  LongWickResult,
  OTEResult,
  oteCondition,
  SessionLevelsResult,
  sessionLevelsCondition,
  SmoothedResult,
  isInSession,
  ADXResult,
  dmiCondition,
  KDJResult,
  kdjCondition,
  VWAPResult,
  vwapCondition,
  resolveVWAPAnchor,
  trendFilterCondition,
  CandleResult,
  candleCondition,
  resolveCandleSource,
  OrderBlockResult,
  orderBlockCondition,
  resolveOBSwingLength,
  SqueezeResult,
  squeezeCondition,
  resolveSqueezeSettings,
  OBVResult,
  obvCondition,
} from '@gainium/indicators'

type Status = {
  status: boolean
  statusSince: number
  statusTo: number
  numberOfSignals?: number
}

/**
 * A Session with rule in / out (missing = in) is a clock filter: no candle
 * indicator, its status is stamped per bar from the bar's time. A Session with
 * rule levels (Price levels) is a normal candle indicator. A bot may carry both.
 */
const isClockSession = (i: SettingsIndicators) =>
  i.type === IndicatorEnum.session && i.sessionRule !== SessionRuleEnum.levels

/** A stored optional number: missing / null / '' is unset (undefined). */
const setNumber = (v: number | string | null | undefined) =>
  v === undefined || v === null || v === '' ? undefined : +v

/**
 * The indicator config of the types and modes added in 1.24.0 / 1.25.0
 * (KDJ, VWAP, the MA trend filter, ADX DMI mode, Candle colour, Order
 * Blocks, Squeeze Momentum, Divergence pivots), applied over the config the
 * build loop makes for the entry. Everything else — and an MA without the
 * trend filter, an ADX without DMI mode, a Divergence without pivot fields —
 * is returned untouched, so it builds as before.
 */
const withIndicatorModes = (
  i: SettingsIndicators,
  config: IndicatorConfigBackTesting,
): IndicatorConfigBackTesting => {
  // math only, defaulted as the indicators package's factory does; the
  // colour / count / trigger, side / level and signal / momentum are
  // condition settings
  if (i.type === IndicatorEnum.candle) {
    return {
      type: IndicatorEnum.candle,
      source: resolveCandleSource(i.candleSource) as string as CandleSourceEnum,
    }
  }
  if (i.type === IndicatorEnum.ob) {
    return {
      type: IndicatorEnum.ob,
      swingLength: resolveOBSwingLength(i.obSwingLength),
    }
  }
  if (i.type === IndicatorEnum.sqz) {
    return {
      type: IndicatorEnum.sqz,
      ...resolveSqueezeSettings(
        i.sqzLength,
        i.sqzBBMult,
        i.sqzKCLength,
        i.sqzKCMult,
      ),
    }
  }
  if (config.type === IndicatorEnum.div) {
    // a pivot / range field reaches the DIV only when it is set, so an entry
    // without them builds (and warms up) exactly as before
    const fields = {
      leftBars: setNumber(i.divPivotLeft),
      rightBars: setNumber(i.divPivotRight),
      rangeLower: setNumber(i.divRangeLower),
      rangeUpper: setNumber(i.divRangeUpper),
    }
    const set = Object.fromEntries(
      Object.entries(fields).filter(([, v]) => v !== undefined),
    )
    return Object.keys(set).length ? { ...config, ...set } : config
  }
  if (i.type === IndicatorEnum.kdj) {
    return {
      type: IndicatorEnum.kdj,
      kdjLength: +(i.kdjLength || 9),
      kdjKSmooth: +(i.kdjKSmooth || 3),
      kdjDSmooth: +(i.kdjDSmooth || 3),
    }
  }
  // OBV / CMF / CHOP: the stored settings, resolved by the loader as the
  // indicators package's factory resolves them
  if (i.type === IndicatorEnum.obv) {
    return {
      type: IndicatorEnum.obv,
      obvMaType: i.obvMaType,
      obvMaLength: i.obvMaLength,
    }
  }
  if (i.type === IndicatorEnum.cmf) {
    return { type: IndicatorEnum.cmf, cmfLength: i.cmfLength }
  }
  if (i.type === IndicatorEnum.chop) {
    return { type: IndicatorEnum.chop, chopLength: i.chopLength }
  }
  if (i.type === IndicatorEnum.vwap) {
    return {
      type: IndicatorEnum.vwap,
      vwapAnchor: resolveVWAPAnchor(i.vwapAnchor) as string as VWAPAnchorEnum,
    }
  }
  if (config.type === IndicatorEnum.ma && i.trendFilter) {
    return {
      ...config,
      trendFilter: i.trendFilter,
      trendFilterLookback: i.trendFilterLookback,
      trendFilterType: i.trendFilterType,
      trendFilterValue: i.trendFilterValue,
    }
  }
  if (config.type === IndicatorEnum.adx && i.adxMode === ADXModeEnum.dmi) {
    return { ...config, dmi: true }
  }
  return config
}

export type Indicator = {
  instance: InternalIndicator
  data: IndicatorHistory[]
  id: string
  settings: SettingsIndicators
  interval: ExchangeIntervals
  statuses: Status[]
  status: Status
  ignore: boolean
  symbol: string
  groupId: string
  /**
   * Spec 419 — the series the indicator is fed from: the traded pair
   * (`symbol`), or `src:<sourceSymbol>@<exchange>` when it reads another
   * pair or exchange. `symbol` stays the traded pair either way.
   */
  dataKey: string
  /** Set when `dataKey` is a source series. */
  source?: { symbol: string; exchange: ExchangeEnum }
}

class TIStrategy extends Strategy implements StrategyInterface {
  private lowestData: DataType[] = []
  private firstBar: Map<string, number> = new Map()
  private nextBarTime: Map<string, number> = new Map()
  private higherBars: WeakMap<
    Map<string, FullBar>,
    {
      size: number
      bySymbol: Map<string, { bars: FullBar[]; ordered: boolean }>
    }
  > = new WeakMap()
  private nextAction = false
  private indicatorGroupsToUse: SettingsIndicatorGroup[] = []
  private hasSessionInd = false
  /**
   * Where each indicator id sits in `Strategy.indicators`. Entries are only
   * ever replaced in place by one with the same id, so the positions hold
   * for the whole run; they are still checked on every use.
   */
  private indicatorPositions: Map<string, number[]> = new Map()
  private indicatorPositionsSize = -1
  /** spec 419: how many source candles each sourced indicator has had */
  private sourceCursor: WeakMap<InternalIndicator, number> = new WeakMap()
  private hasSourced = false
  constructor(input: StrategyInput) {
    /* input.settings.indicators = input.settings.indicators.filter(
      (i) => i.indicatorAction !== IndicatorAction.stopBot,
    ) */
    super(input)
    this.processBar = this.processBar.bind(this)
    const { indicators, indicatorGroups } = input.settings
    this.indicatorGroupsToUse = (indicatorGroups ?? []).filter((ig) => {
      const ind = (indicators ?? []).filter((i) => i.groupId === ig.id)
      return ind.length > 0
    })
    this.hasSessionInd = !!indicators?.find(isClockSession)
    let sourceIgnored = false
    for (const s of input.symbols) {
      for (const i of indicators.filter(
        (_i) => _i.type !== IndicatorEnum.unpnl && !isClockSession(_i),
      )) {
        const {
          type,
          indicatorLength,
          checkLevel,
          condition,
          maType,
          maUUID,
          uuid,
          maCrossingValue,
          maCrossingInterval,
          maCrossingLength,
          indicatorInterval,
          stochRSI,
          stochSmoothD,
          stochSmoothK,
          leftBars,
          rightBars,
          basePeriods,
          pumpPeriods,
          pump,
          baseCrack,
          psarInc,
          psarMax,
          psarStart,
          voLong,
          voShort,
          uoFast,
          uoMiddle,
          uoSlow,
          momSource,
          bbwpLookback,
          xOscillator1,
          xOscillator2,
          xOscillator2Interval,
          xOscillator2length,
          xOscillator2voLong,
          xOscillator2voShort,
          xoUUID,
          percentile,
          percentileLookback: _percentileLookback,
          percentilePercentage: _percentilePercentage,
          mar1type,
          mar1length,
          mar2type,
          mar2length,
          bbwMa,
          bbwMaLength,
          bbwMult,
          macdFast,
          macdSlow,
          macdMaSignal,
          macdMaSource,
          divOscillators,
          trendFilter,
          trendFilterType,
          trendFilterLookback,
          trendFilterValue,
          factor,
          atrLength,
          indicatorAction,
          section,
          pcValue,
          ppHighLeft,
          ppHighRight,
          ppLowLeft,
          ppLowRight,
          ppMult,
          athLookback,
          kcMa,
          kcRange,
          kcRangeLength,
          lwThreshold,
          lwMaxDuration,
          oteLeftBars,
          oteMinLegSize,
          sessionDays,
          sessionStart,
          sessionEnd,
          sessionTimezone,
        } = i
        // the live engine's fallbacks (main-app conditions/config.ts)
        const percentileLookback = _percentileLookback ?? 150
        const percentilePercentage = _percentilePercentage ?? 80
        const scaleAr =
          (this.settings.dcaCondition === DCAConditionEnum.percentage ||
            !this.settings.dcaCondition) &&
          [ScaleDcaTypeEnum.adr, ScaleDcaTypeEnum.atr].includes(
            this.settings.scaleDcaType ?? ScaleDcaTypeEnum.percentage,
          ) &&
          this.settings.useDca &&
          indicatorAction === IndicatorAction.startDca
        const tpAr =
          indicatorAction === IndicatorAction.closeDeal &&
          section !== IndicatorSection.sl &&
          this.settings.dealCloseCondition === CloseConditionEnum.dynamicAr &&
          this.settings.useTp
        const slAr =
          indicatorAction === IndicatorAction.closeDeal &&
          section === IndicatorSection.sl &&
          this.settings.dealCloseConditionSL === CloseConditionEnum.dynamicAr &&
          this.settings.useSl
        if (
          (this.settings.startCondition !== StartConditionEnum.ti &&
            indicatorAction === IndicatorAction.startDeal) ||
          (!this.settings.useRiskReward &&
            indicatorAction === IndicatorAction.riskReward) ||
          ((!this.settings.useTp ||
            (this.settings.dealCloseCondition !== CloseConditionEnum.techInd &&
              this.settings.dealCloseCondition !==
                CloseConditionEnum.dynamicAr)) &&
            indicatorAction === IndicatorAction.closeDeal &&
            section !== IndicatorSection.sl) ||
          ((!this.settings.useSl ||
            (this.settings.dealCloseConditionSL !==
              CloseConditionEnum.techInd &&
              this.settings.dealCloseConditionSL !==
                CloseConditionEnum.dynamicAr)) &&
            indicatorAction === IndicatorAction.closeDeal &&
            section === IndicatorSection.sl) ||
          ((!this.settings.useDca ||
            !(
              this.settings.dcaCondition === DCAConditionEnum.indicators ||
              scaleAr
            )) &&
            indicatorAction === IndicatorAction.startDca) ||
          ((!this.settings.useBotController ||
            this.settings.botStart !== BotStartTypeEnum.indicators) &&
            indicatorAction === IndicatorAction.stopBot) ||
          ((!this.settings.useBotController ||
            this.settings.botActualStart !== BotStartTypeEnum.indicators) &&
            indicatorAction === IndicatorAction.startBot)
        ) {
          continue
        }
        // smoothing fields are added only for a smoothable oscillator with
        // smoothing on; every other config is exactly as before
        const indicatorConfig: IndicatorConfigBackTesting =
          type === IndicatorEnum.lw
            ? {
                type: IndicatorEnum.lw,
                lwThreshold: +(lwThreshold ?? 2),
                lwMaxDuration: +(lwMaxDuration ?? 1000),
              }
            : type === IndicatorEnum.ote
              ? {
                  type: IndicatorEnum.ote,
                  oteLeftBars: +(oteLeftBars || 10),
                  oteMinLegSize: +(oteMinLegSize || 1),
                }
              : type === IndicatorEnum.obfvg
                ? { type }
                : type === IndicatorEnum.dc
                  ? { type, length: indicatorLength }
                  : type === IndicatorEnum.macd
                    ? {
                        type,
                        shortInterval: macdFast ?? 12,
                        longInterval: macdSlow ?? 26,
                        signalInterval: indicatorLength,
                        percentile,
                        percentileLookback,
                        percentilePercentage,
                        maSignal: macdMaSignal ?? MAEnum.ema,
                        maSource: macdMaSource ?? MAEnum.ema,
                      }
                    : type === IndicatorEnum.tv
                      ? {
                          type,
                          checkLevel,
                          useAsEntryExitPoints:
                            condition ===
                            TradingviewAnalysisConditionEnum.entry,
                        }
                      : type === IndicatorEnum.pp
                        ? {
                            type,
                            ppHighLeft: +(ppHighLeft ?? 5),
                            ppHighRight: +(ppHighRight ?? 5),
                            ppLowLeft: +(ppLowLeft ?? 5),
                            ppLowRight: +(ppLowRight ?? 5),
                            ppMult: +(ppMult ?? 1),
                          }
                        : type === IndicatorEnum.kc
                          ? {
                              type,
                              interval: indicatorLength,
                              ma: kcMa || MAEnum.ema,
                              multiplier: bbwMult || 2,
                              range: kcRange || RangeType.atr,
                              rangeLength: kcRangeLength || 20,
                            }
                          : type === IndicatorEnum.kcpb
                            ? {
                                type,
                                interval: indicatorLength,
                                ma: kcMa || MAEnum.ema,
                                multiplier: bbwMult || 2,
                                range: kcRange || RangeType.atr,
                                rangeLength: kcRangeLength || 20,
                                percentile,
                                percentileLookback,
                                percentilePercentage,
                              }
                            : type === IndicatorEnum.pc
                              ? {
                                  type,
                                  pcUp: Math.abs(+(pcValue ?? '5')),
                                  pcDown: Math.abs(+(pcValue ?? '5')),
                                }
                              : type === IndicatorEnum.st
                                ? {
                                    type,
                                    factor: factor ?? 3,
                                    atrPeriod: atrLength ?? 10,
                                  }
                                : type === IndicatorEnum.div
                                  ? {
                                      type,
                                      oscillators: divOscillators ?? [],
                                    }
                                  : type === IndicatorEnum.ma
                                    ? {
                                        type,
                                        interval: indicatorLength,
                                        maType: maType || MAEnum.ema,
                                      }
                                    : type === IndicatorEnum.bb
                                      ? {
                                          type,
                                          interval: indicatorLength,
                                          bbwMa: bbwMa || MAEnum.sma,
                                          bbwMaLength: bbwMaLength || 20,
                                          bbwMult: bbwMult || 2,
                                        }
                                      : type === IndicatorEnum.bbw
                                        ? {
                                            type,
                                            interval: indicatorLength,
                                            bbwMa: bbwMa || MAEnum.sma,
                                            bbwMaLength: bbwMaLength || 20,
                                            bbwMult: bbwMult || 2,
                                            percentile,
                                            percentileLookback,
                                            percentilePercentage,
                                          }
                                        : type === IndicatorEnum.ath
                                          ? {
                                              type,
                                              lookback: athLookback ?? 100,
                                            }
                                          : type === IndicatorEnum.bbpb
                                            ? {
                                                type,
                                                interval: indicatorLength,
                                                bbwMa: bbwMa || MAEnum.sma,
                                                bbwMaLength: bbwMaLength || 20,
                                                bbwMult: bbwMult || 2,
                                                percentile,
                                                percentileLookback,
                                                percentilePercentage,
                                              }
                                            : type === IndicatorEnum.xo
                                              ? xOscillator1 ===
                                                IndicatorEnum.vo
                                                ? {
                                                    type: xOscillator1,
                                                    voLong: voLong ?? 10,
                                                    voShort: voShort ?? 5,
                                                  }
                                                : {
                                                    type:
                                                      xOscillator1 ||
                                                      IndicatorEnum.rsi,
                                                    interval: indicatorLength,
                                                  }
                                              : type === IndicatorEnum.stoch
                                                ? {
                                                    type,
                                                    length: indicatorLength,
                                                    smoothD: stochSmoothD ?? 1,
                                                    smoothK: stochSmoothK ?? 3,
                                                  }
                                                : type ===
                                                    IndicatorEnum.stochRSI
                                                  ? {
                                                      type,
                                                      length: indicatorLength,
                                                      smoothD:
                                                        stochSmoothD ?? 3,
                                                      smoothK:
                                                        stochSmoothK ?? 3,
                                                      rsiLength: stochRSI ?? 14,
                                                    }
                                                  : type === IndicatorEnum.uo
                                                    ? {
                                                        type,
                                                        fast: uoFast ?? 7,
                                                        middle: uoMiddle ?? 14,
                                                        slow: uoSlow ?? 28,
                                                        percentile,
                                                        percentileLookback,
                                                        percentilePercentage,
                                                      }
                                                    : type === IndicatorEnum.mom
                                                      ? {
                                                          type,
                                                          interval:
                                                            indicatorLength,
                                                          source:
                                                            momSource ??
                                                            'close',
                                                          percentile,
                                                          percentileLookback,
                                                          percentilePercentage,
                                                        }
                                                      : type ===
                                                          IndicatorEnum.mar
                                                        ? {
                                                            type,
                                                            mar1type:
                                                              mar1type ||
                                                              MAEnum.ema,
                                                            mar1length:
                                                              mar1length || 20,
                                                            mar2type:
                                                              mar2type ||
                                                              MAEnum.price,
                                                            mar2length:
                                                              mar2length || 20,
                                                            percentile,
                                                            percentileLookback,
                                                            percentilePercentage,
                                                            trendFilter,
                                                            trendFilterLookback,
                                                            trendFilterType,
                                                            trendFilterValue,
                                                          }
                                                        : type ===
                                                            IndicatorEnum.bbwp
                                                          ? {
                                                              type,
                                                              interval:
                                                                indicatorLength,
                                                              source:
                                                                momSource ??
                                                                'close',
                                                              lookback:
                                                                bbwpLookback ??
                                                                252,
                                                            }
                                                          : type ===
                                                              IndicatorEnum.sr
                                                            ? {
                                                                type,
                                                                leftBars:
                                                                  leftBars ??
                                                                  15,
                                                                rightBars:
                                                                  rightBars ??
                                                                  15,
                                                              }
                                                            : type ===
                                                                IndicatorEnum.mfi
                                                              ? {
                                                                  type,
                                                                  interval:
                                                                    indicatorLength ??
                                                                    14,
                                                                  percentile,
                                                                  percentileLookback,
                                                                  percentilePercentage,
                                                                }
                                                              : type ===
                                                                  IndicatorEnum.atr
                                                                ? {
                                                                    type,
                                                                    interval:
                                                                      indicatorLength ??
                                                                      14,
                                                                  }
                                                                : type ===
                                                                    IndicatorEnum.adr
                                                                  ? {
                                                                      type,
                                                                      interval:
                                                                        indicatorLength ??
                                                                        14,
                                                                    }
                                                                  : type ===
                                                                      IndicatorEnum.qfl
                                                                    ? {
                                                                        type,
                                                                        basePeriods:
                                                                          basePeriods ??
                                                                          36,
                                                                        pumpPeriods:
                                                                          pumpPeriods ??
                                                                          8,
                                                                        pump:
                                                                          (pump ??
                                                                            3) /
                                                                          100,
                                                                        baseCrack:
                                                                          (baseCrack ??
                                                                            3) /
                                                                          100,
                                                                      }
                                                                    : type ===
                                                                        IndicatorEnum.psar
                                                                      ? {
                                                                          type,
                                                                          max:
                                                                            psarMax ??
                                                                            0.2,
                                                                          inc:
                                                                            psarInc ??
                                                                            0.02,
                                                                          start:
                                                                            psarStart ??
                                                                            0.02,
                                                                        }
                                                                      : type ===
                                                                          IndicatorEnum.vo
                                                                        ? {
                                                                            type,
                                                                            voLong:
                                                                              voLong ??
                                                                              10,
                                                                            voShort:
                                                                              voShort ??
                                                                              5,
                                                                            percentile,
                                                                            percentileLookback,
                                                                            percentilePercentage,
                                                                          }
                                                                        : type ===
                                                                            IndicatorEnum.ecd
                                                                          ? {
                                                                              type,
                                                                            }
                                                                          : type ===
                                                                              IndicatorEnum.session
                                                                            ? {
                                                                                type,
                                                                                sessionRule:
                                                                                  SessionRuleEnum.levels,
                                                                                sessionDays:
                                                                                  sessionDays ?? [
                                                                                    1,
                                                                                    2,
                                                                                    3,
                                                                                    4,
                                                                                    5,
                                                                                  ],
                                                                                sessionStart,
                                                                                sessionEnd,
                                                                                sessionTimezone,
                                                                              }
                                                                            : ({
                                                                                type,
                                                                                interval:
                                                                                  indicatorLength,
                                                                                percentile,
                                                                                percentileLookback,
                                                                                percentilePercentage,
                                                                              } as IndicatorConfigBackTesting)
        const ind = new InternalIndicator(
          withSmoothing(i, withIndicatorModes(i, indicatorConfig)),
        )
        // spec 419: a data source, unless its use is refused (§4), where
        // the stored source is ignored and the traded pair is read
        let sourceKey = indicatorSourceKey(i, s.pair, input.exchange)
        if (sourceKey && !indicatorSourceAllowed(i, this.settings)) {
          sourceKey = undefined
          sourceIgnored = true
        }
        const dataKey = sourceKey ?? s.pair
        const source =
          sourceKey && i.sourceSymbol
            ? {
                symbol: i.sourceSymbol,
                exchange: i.sourceExchange ?? input.exchange,
              }
            : undefined
        Strategy.indicators.push({
          instance: ind,
          data: [],
          id: `${uuid}@${s.pair}`,
          settings: i,
          interval:
            type === IndicatorEnum.adr
              ? ExchangeIntervals.oneD
              : indicatorInterval,
          statuses: [],
          status: { status: false, statusSince: 0, statusTo: 0 },
          ignore: false,
          symbol: s.pair,
          groupId: i.groupId,
          dataKey,
          source,
        })
        if (
          type === IndicatorEnum.ma &&
          maCrossingValue !== MAEnum.price &&
          maCrossingInterval &&
          maCrossingLength &&
          maUUID &&
          maCrossingValue &&
          indicatorAction !== IndicatorAction.riskReward &&
          !scaleAr &&
          !tpAr &&
          !slAr
        ) {
          const indicatorChild = new InternalIndicator({
            type,
            maType: maCrossingValue,
            interval: maCrossingLength,
          })
          Strategy.indicators.push({
            instance: indicatorChild,
            data: [],
            id: `${maUUID}@${s.pair}`,
            settings: i,
            interval: maCrossingInterval,
            statuses: [],
            status: { status: false, statusSince: 0, statusTo: 0 },
            ignore: true,
            symbol: s.pair,
            groupId: '',
            // the MA-crossing / second-oscillator child reads its
            // parent's source (spec 419 §2 rule 4)
            dataKey,
            source,
          })
        }
        if (
          type === IndicatorEnum.xo &&
          xOscillator2 &&
          xOscillator2Interval &&
          xOscillator2length &&
          indicatorAction !== IndicatorAction.riskReward &&
          !scaleAr &&
          !tpAr &&
          !slAr
        ) {
          const indicatorChild = new InternalIndicator(
            xOscillator2 === IndicatorEnum.vo
              ? {
                  type: xOscillator2,
                  voLong: xOscillator2voLong ?? voLong ?? 10,
                  voShort: xOscillator2voShort ?? voShort ?? 5,
                }
              : {
                  type: xOscillator2 || IndicatorEnum.mfi,
                  interval: xOscillator2length || indicatorLength,
                },
          )
          Strategy.indicators.push({
            instance: indicatorChild,
            data: [],
            id: `${xoUUID}@${s.pair}`,
            settings: i,
            interval: xOscillator2Interval || indicatorInterval,
            statuses: [],
            status: { status: false, statusSince: 0, statusTo: 0 },
            ignore: true,
            symbol: s.pair,
            groupId: '',
            // the MA-crossing / second-oscillator child reads its
            // parent's source (spec 419 §2 rule 4)
            dataKey,
            source,
          })
        }
      }
    }
    this.hasSourced = Strategy.indicators.some((i) => !!i.source)
    if (sourceIgnored) {
      Strategy.messages.push(
        'An indicator data source was ignored: it is not available where the indicator sets a price or a distance, so that indicator reads the traded pair.',
      )
    }
    // Add session mock indicators (in / out clock filters) for each symbol
    for (const sessionIndicator of (indicators ?? []).filter(isClockSession)) {
      for (const s of input.symbols) {
        Strategy.indicators.push({
          instance: null as unknown as InternalIndicator,
          data: [{ time: 0, value: false, type: IndicatorEnum.session }],
          id: `${sessionIndicator.uuid}@${s.pair}`,
          settings: sessionIndicator,
          interval: ExchangeIntervals.oneM,
          statuses: [],
          status: { status: false, statusSince: 0, statusTo: 0 },
          ignore: false,
          symbol: s.pair,
          groupId: sessionIndicator.groupId,
          dataKey: s.pair,
        })
      }
    }
    this.updateIndicatorData = this.updateIndicatorData.bind(this)
    this.checkIndicators = this.checkIndicators.bind(this)
    Strategy.lowestInterval = Strategy.interval
    Strategy.highestInterval = input.settings.indicators
      .filter((i) => i.indicatorAction === IndicatorAction.startDeal)
      .map((i) => i.indicatorInterval)
      .sort((a, b) => timeIntervalMap[b] - timeIntervalMap[a])?.[0]
  }

  public override getOtherIntervals(): {
    interval: ExchangeIntervals
    countBack: number
  }[] {
    const intervals = Strategy.indicators.flatMap((i) => {
      if (!i.instance) return []
      const int = [
        {
          interval: i.settings.indicatorInterval,
          countBack: i.instance.length,
        },
      ]
      if (
        i.settings.type === IndicatorEnum.ma &&
        i.settings.maCrossingValue !== MAEnum.price &&
        i.settings.maCrossingInterval
      ) {
        int.push({
          interval: i.settings.maCrossingInterval,
          countBack: i.instance.length,
        })
      }
      if (
        i.settings.type === IndicatorEnum.xo &&
        i.settings.xOscillator2Interval &&
        i.settings.indicatorInterval !== i.settings.xOscillator2Interval
      ) {
        int.push({
          interval: i.settings.xOscillator2Interval,
          countBack: i.instance.length,
        })
      }
      return int
    })

    if (
      Strategy.lowestInterval &&
      !intervals.map((i) => i.interval).includes(Strategy.lowestInterval)
    ) {
      intervals.push({ interval: Strategy.lowestInterval, countBack: 0 })
    }
    return intervals
  }

  /**
   * Spec 419 — one entry per distinct (source, interval) the sourced
   * indicators read, with the warm-up they need.
   */
  public override getSourceSeries(): IndicatorSourceSeries[] {
    const map: Map<string, IndicatorSourceSeries> = new Map()
    for (const i of Strategy.indicators) {
      if (!i.source || !i.instance) continue
      const id = `${i.interval}@${i.dataKey}`
      const known = map.get(id)
      map.set(id, {
        key: i.dataKey,
        symbol: i.source.symbol,
        exchange: i.source.exchange,
        interval: i.interval,
        countBack: Math.max(known?.countBack ?? 0, i.instance.length),
      })
    }
    return [...map.values()]
  }

  public async test(): Promise<void> {
    const data = [...Strategy.data].sort(
      (a, b) => timeIntervalMap[a.interval] - timeIntervalMap[b.interval],
    )
    const [lowest] = data
    Strategy.lowestInterval = lowest.interval
    Strategy.interval = lowest.interval
    for (const b of lowest.bar) {
      await this.processBar(false, b)
    }
  }

  public async preTest(): Promise<void> {
    if (this.lowestData.length === 0) {
      this.lowestData = [...Strategy.data].sort(
        (a, b) => timeIntervalMap[b.interval] - timeIntervalMap[a.interval],
      )
    }
  }

  private checkStatuses(time: number) {
    // the entries are updated where they are: the list comes out with the
    // same entries in the same places, so it is not rebuilt. Each entry
    // still gets a new `statuses` array, as copies of an entry share theirs.
    for (const i of Strategy.indicators) {
      const pending = i.statuses
      let findStatus: Status | undefined
      for (const s of pending) {
        if (time >= s.statusSince && time < s.statusTo) {
          findStatus = s
          break
        }
      }
      const kept: Status[] = []
      if (findStatus) {
        for (const s of pending) {
          if (
            s.statusSince !== findStatus.statusSince &&
            s.statusTo !== findStatus.statusTo
          ) {
            kept.push(s)
          }
        }
        i.statuses = kept
        i.status = findStatus
      } else {
        for (const s of pending) {
          if (s.statusTo > time) {
            kept.push(s)
          }
        }
        i.statuses = kept
        if (i.status.statusTo < time) {
          i.status = {
            status: false,
            statusSince: 0,
            statusTo: 0,
          }
        }
      }
    }
  }

  public processTrade(
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ): void {
    if (
      Strategy.workingShift.length === 0 &&
      ((Strategy.start && trade.timestamp >= Strategy.start) || !Strategy.start)
    ) {
      this.startWorkingShift(trade.timestamp)
    }
    this.checkStatuses(trade.timestamp)
    this.checkInRange(trade.symbol, +trade.price, trade.timestamp)
    if (candles.length) {
      for (const c of candles) {
        if (!c.candle) {
          continue
        }

        // a sourced indicator (spec 419) never reads the traded pair's
        // candles
        const indicator = Strategy.indicators.find(
          (i) =>
            i.interval === c.interval &&
            i.symbol === c.candle?.[0]?.symbol &&
            !i.source,
        )
        for (const _c of c.candle) {
          if (indicator && indicator.instance) {
            indicator.instance.updateValue(
              {
                o: _c.open,
                h: _c.high,
                l: _c.low,
                c: _c.close,
                v: _c.volume ?? 0,
              },
              _c.time,
              this.updateIndicatorData(indicator),
            )
          }
          const isProcess = _c.time >= Strategy.start
          if (!isProcess) {
            continue
          }
          this.checkIndicators(_c)
        }
      }
    }
    this.checkDeals(false, {
      open: +trade.price,
      high: +trade.price,
      low: +trade.price,
      close: +trade.price,
      time: trade.timestamp,
      symbol: trade.symbol,
    })
  }

  /**
   * One pair's candles of a higher interval, in the order they were loaded,
   * and whether that order is by time. Indexed once per loaded data set.
   */
  private higherBarsOf(
    data: Map<string, FullBar>,
    symbol: string,
  ): { bars: FullBar[]; ordered: boolean } | undefined {
    let index = this.higherBars.get(data)
    if (!index || index.size !== data.size) {
      const bySymbol: Map<string, { bars: FullBar[]; ordered: boolean }> =
        new Map()
      for (const b of data.values()) {
        const entry = bySymbol.get(b.symbol)
        if (!entry) {
          bySymbol.set(b.symbol, { bars: [b], ordered: true })
          continue
        }
        if (!(b.time > entry.bars[entry.bars.length - 1].time)) {
          entry.ordered = false
        }
        entry.bars.push(b)
      }
      index = { size: data.size, bySymbol }
      this.higherBars.set(data, index)
    }
    return index.bySymbol.get(symbol)
  }

  public async processBar(
    checkPortfolio: boolean,
    bar: FullBar,
    interval?: ExchangeIntervals,
  ): Promise<void> {
    Strategy.lastPrice.set(bar.symbol, bar.close)
    if (
      Strategy.workingShift.length === 0 &&
      ((Strategy.start && bar.time >= Strategy.start) || !Strategy.start)
    ) {
      this.startWorkingShift(bar.time)
    }
    this.checkStatuses(bar.time)
    this.checkInRange(bar.symbol, bar.close, bar.time)
    let hasLowest = this.hasSessionInd
    let hasRest = false
    if (Strategy.useFile && interval) {
      for (const i of Strategy.indicators.filter(
        (_i) =>
          _i.interval === interval &&
          _i.symbol === bar.symbol &&
          _i.instance &&
          !_i.source,
      )) {
        i.instance.updateValue(
          {
            o: bar.open,
            h: bar.high,
            l: bar.low,
            c: bar.close,
            v: bar.volume ?? 0,
          },
          bar.time,
          this.updateIndicatorData(i),
        )
      }
    } else {
      const lowestIndicators = Strategy.indicators.filter(
        (i) =>
          i.interval === Strategy.lowestInterval &&
          i.symbol === bar.symbol &&
          !i.source,
      )
      hasLowest = hasLowest || lowestIndicators.length > 0
      const restIndicators = Strategy.indicators.filter(
        (i) =>
          i.interval !== Strategy.lowestInterval &&
          i.symbol === bar.symbol &&
          !i.source,
      )
      for (const i of lowestIndicators.filter((_i) => _i.instance)) {
        i.instance.updateValue(
          {
            o: bar.open,
            h: bar.high,
            l: bar.low,
            c: bar.close,
            v: bar.volume ?? 0,
          },
          bar.time,
          this.updateIndicatorData(i),
        )
      }
      const range = [
        bar.time + 1,
        bar.time +
          timeIntervalMap[Strategy.lowestInterval ?? Strategy.interval],
      ]
      /*  if (restIndicators.length === 0) {
      this.checkDeals(bar)
    } */
      for (const i of restIndicators) {
        const nextBarTime = this.nextBarTime.get(i.id)
        if (
          nextBarTime &&
          !(nextBarTime >= range[0] && nextBarTime <= range[1])
        ) {
          continue
        }
        const _data = Strategy.dataMap.get(i.interval)
        if (_data) {
          // this pair's candles of the interval, in the order they were
          // loaded; the candles of every pair used to be copied and filtered
          // here at each step
          const own = this.higherBarsOf(_data, bar.symbol)
          const data = own?.bars ?? []
          let bars: FullBar[] = []
          const withHistory =
            (this.firstBar.get(bar.symbol) ?? 0) < restIndicators.length
          if (withHistory) {
            this.firstBar.set(
              bar.symbol,
              (this.firstBar.get(bar.symbol) ?? 0) + 1,
            )
          }
          if (own?.ordered) {
            // in time order: the first candle at or after the range start
            // splits history from the range
            let lo = 0
            let hi = data.length
            while (lo < hi) {
              const mid = (lo + hi) >>> 1
              if (data[mid].time < range[0]) {
                lo = mid + 1
              } else {
                hi = mid
              }
            }
            if (withHistory) {
              bars = data.slice(0, lo)
            }
            for (; lo < data.length && data[lo].time <= range[1]; lo++) {
              bars.push(data[lo])
            }
          } else {
            if (withHistory) {
              bars = data.filter((b) => b.time < range[0])
            }
            for (const d of data) {
              if (d.time >= range[0] && d.time <= range[1]) {
                bars.push(d)
              }
            }
          }

          hasRest = bars.length > 0

          for (const b of bars) {
            if (!i.instance) continue
            i.instance.updateValue(
              {
                o: b.open,
                h: b.high,
                l: b.low,
                c: b.close,
                v: b.volume ?? 0,
              },
              b.time,
              this.updateIndicatorData(i),
            )
            this.nextBarTime.set(i.id, b.time + timeIntervalMap[i.interval])
            //this.checkDeals(b)
          }
        }
      }
    }
    // spec 419: sourced indicators, fed the same way in memory and file
    // mode, at the traded pair's bars of the lowest interval
    if (
      this.hasSourced &&
      (!interval || interval === Strategy.lowestInterval) &&
      this.feedSourced(bar)
    ) {
      hasLowest = true
    }
    let isProcess = bar.time >= Strategy.start
    if (Strategy.useFile) {
      isProcess = isProcess && interval === Strategy.lowestInterval
    }
    if (!isProcess) {
      return
    }

    // spec 023: the start strategy ran before this one and may have opened a
    // deal at this bar's close (ASAP). Every price of the bar traded before
    // that entry, so the deal is first checked on the next bar, as a live
    // bot would. Taken before this strategy opens anything itself, so its
    // own opens (indicator start, the reopen below) are checked as before.
    const enteredAtClose =
      this.settings.startCondition === StartConditionEnum.asap
        ? new Set(
            Strategy.getDeals('open', bar.symbol)
              .filter((d) => d.startTime >= bar.time)
              .map((d) => d.id),
          )
        : undefined

    if (this.nextAction || Strategy.useFile) {
      this.checkIndicators(bar)
    }

    this.nextAction = hasLowest || hasRest

    await this.checkDeals(
      checkPortfolio,
      bar,
      (price: number) => {
        if (this.settings.startCondition === StartConditionEnum.asap) {
          this.openDeal(price, bar.time, bar.high, bar.low, bar.symbol)
          if (Strategy.combo) {
            this.checkDeals(false, bar)
          }
        }
      },
      enteredAtClose,
    )
  }

  /**
   * Spec 419 — feeds the sourced indicators of `bar`'s pair every candle of
   * their source series they have not had yet, up to the moment `bar`
   * stands for: a candle of the lowest interval at the same open time, a
   * candle of a higher interval as the higher-interval lookup feeds one
   * (open time up to the end of `bar`). Source candles only ever reach the
   * indicator; they never set a price. Returns whether the pair has any
   * sourced indicator (they count as updated every bar, so the conditions
   * are checked at every bar, in memory and in file mode alike).
   */
  private feedSourced(bar: FullBar): boolean {
    let any = false
    const lowestMs =
      timeIntervalMap[Strategy.lowestInterval ?? Strategy.interval]
    for (const i of Strategy.indicators) {
      if (!i.source || i.symbol !== bar.symbol || !i.instance) continue
      any = true
      const series = Strategy.sourceDataMap.get(i.interval)?.get(i.dataKey)
      if (!series?.length) continue
      const limit =
        i.interval === (Strategy.lowestInterval ?? Strategy.interval)
          ? bar.time
          : bar.time + lowestMs
      let k = this.sourceCursor.get(i.instance) ?? 0
      for (; k < series.length && series[k].time <= limit; k++) {
        const b = series[k]
        i.instance.updateValue(
          {
            o: b.open,
            h: b.high,
            l: b.low,
            c: b.close,
            v: b.volume ?? 0,
          },
          b.time,
          this.updateIndicatorData(i),
        )
      }
      this.sourceCursor.set(i.instance, k)
    }
    return any
  }

  private positionsOf(id: string): number[] {
    const list = Strategy.indicators
    let positions = this.indicatorPositions.get(id)
    let valid = !!positions && list.length === this.indicatorPositionsSize
    if (positions && valid) {
      for (const p of positions) {
        if (list[p].id !== id) {
          valid = false
          break
        }
      }
    }
    if (!valid) {
      this.indicatorPositions = new Map()
      this.indicatorPositionsSize = list.length
      for (let p = 0; p < list.length; p++) {
        const at = this.indicatorPositions.get(list[p].id)
        if (at) {
          at.push(p)
        } else {
          this.indicatorPositions.set(list[p].id, [p])
        }
      }
      positions = this.indicatorPositions.get(id)
    }
    return positions ?? []
  }

  private updateIndicatorData(i: Indicator) {
    return (d: IndicatorHistory[]) => {
      i.data = d
      // every entry with this id becomes `i` (it normally is `i` already);
      // nothing keeps the list itself, so it is updated in place rather than
      // rebuilt on every value
      const list = Strategy.indicators
      for (const p of this.positionsOf(i.id)) {
        list[p] = i
      }
    }
  }

  private updateSessionIndicatorStatus(nextBar: FullBar) {
    if (!this.hasSessionInd) return
    Strategy.indicators = Strategy.indicators.map((ind) => {
      if (isClockSession(ind.settings) && ind.symbol === nextBar.symbol) {
        const sessionSettings = ind.settings
        const inSession = isInSession(
          nextBar.time,
          sessionSettings.sessionDays ?? [1, 2, 3, 4, 5],
          sessionSettings.sessionRule ?? SessionRuleEnum.in,
          {
            start: sessionSettings.sessionStart,
            end: sessionSettings.sessionEnd,
            timezone: sessionSettings.sessionTimezone,
          },
        )
        ind.status = {
          status: inSession,
          statusSince: 0,
          statusTo: inSession ? nextBar.time + 60_000 * 60 * 24 * 365 : 0,
        }
        ind.data = [
          { time: nextBar.time, value: inSession, type: IndicatorEnum.session },
        ]
      }
      return ind
    })
  }

  /**
   * The stop-bot indicator signal for `nextBar`'s pair: the stop indicators
   * whose status is on at the bar, and whether their groups combine to a
   * stop. The status was set at an earlier bar, so the signal is known
   * before anything happens in this bar.
   */
  private stopBotSignal(nextBar: FullBar): {
    active: Indicator[]
    fire: boolean
  } {
    const stopBot = [...Strategy.indicators].filter(
      (i) =>
        i.settings.indicatorAction === IndicatorAction.stopBot &&
        !i.ignore &&
        i.symbol === nextBar.symbol,
    )
    const active = stopBot.filter(
      (i) =>
        i.status.status &&
        i.status.statusSince <= nextBar.time &&
        i.status.statusTo >= nextBar.time,
    )
    const stopBotGroups = this.indicatorGroupsToUse.filter(
      (ig) => ig.action === IndicatorAction.stopBot,
    )
    const stopBotGroupsStatus = !stopBot.length
      ? []
      : stopBotGroups.map((ig) => {
          const findAll = stopBot.filter((i) => i.groupId === ig.id)
          const findAllStatus = active.filter((i) => i.groupId === ig.id)
          return !!(ig.logic === IndicatorsLogicEnum.or
            ? findAllStatus.length > 0
            : findAll.length && findAll.length === findAllStatus.length)
        })
    const fire = !!(
      combineIndicatorGroups(
        stopBotGroups,
        stopBotGroupsStatus,
        this.settings.stopBotLogic,
      ) && stopBotGroupsStatus.length
    )
    return { active, fire }
  }

  /**
   * Spec 022: the start strategies run before this one in a bar (ASAP fills
   * at the bar close, timer at the open). When the stop-bot signal for this
   * bar is on, the stop in `checkIndicators` closes the pair's deals at the
   * bar open and blocks new ones. Mark the pair before they run, so they do
   * not open a deal that the stop would close at a price from before its
   * entry. The gates mirror `processBar`, which runs the stop.
   */
  public beforeBar(bar: FullBar, interval?: ExchangeIntervals): void {
    Strategy.stopPendingSymbol = undefined
    if (this.settings.startCondition === StartConditionEnum.ti) {
      return
    }
    let isProcess = bar.time >= Strategy.start
    if (Strategy.useFile) {
      isProcess = isProcess && interval === Strategy.lowestInterval
    }
    if (
      !isProcess ||
      !(this.nextAction || Strategy.useFile) ||
      Strategy.status !== 'open' ||
      Strategy.preventOpen
    ) {
      return
    }
    // both are repeated by processBar for this bar and give the same result
    this.checkStatuses(bar.time)
    this.updateSessionIndicatorStatus(bar)
    if (this.stopBotSignal(bar).fire) {
      Strategy.stopPendingSymbol = bar.symbol
    }
  }

  private checkIndicators(nextBar: FullBar) {
    this.updateSessionIndicatorStatus(nextBar)
    // spec 021: deals already entered in this bar were opened by the start
    // strategy that ran before this one (ASAP/timer fill at the bar close),
    // after the bar open the close signals below act at
    const enteredAfterOpen = new Set(
      Strategy.getDeals('open', nextBar.symbol)
        .filter((d) => d.startTime >= nextBar.time)
        .map((d) => d.id),
    )

    const startIndicators = Strategy.indicators.filter(
      (si) => si.settings.indicatorAction === IndicatorAction.startDeal,
    )
    const closeIndicators = Strategy.indicators.filter(
      (ci) => ci.settings.indicatorAction === IndicatorAction.closeDeal,
    )
    const dcaIndicators = Strategy.indicators.filter(
      (ci) => ci.settings.indicatorAction === IndicatorAction.startDca,
    )
    const stopIndicators = Strategy.indicators.filter(
      (ci) => ci.settings.indicatorAction === IndicatorAction.stopBot,
    )
    const botStartIndicators = Strategy.indicators.filter(
      (ci) => ci.settings.indicatorAction === IndicatorAction.startBot,
    )
    const riskIndicators = Strategy.indicators.filter(
      (ci) => ci.settings.indicatorAction === IndicatorAction.riskReward,
    )
    if (
      this.settings.useRiskReward &&
      this.settings.startCondition === StartConditionEnum.asap &&
      !this.settings.useStaticPriceFilter &&
      !this.settings.useDynamicPriceFilter &&
      riskIndicators.filter((i) => i.data.length > 0).length
    ) {
      const dealsPerSymbols = Strategy.getDealsCount(undefined, nextBar.symbol)
      if (!dealsPerSymbols) {
        this.openDeal(
          nextBar.open,
          nextBar.time,
          nextBar.high,
          nextBar.low,
          nextBar.symbol,
        )
      }
    }
    if (
      (startIndicators.filter((i) => i.data.length > 0).length ||
        closeIndicators.filter((i) => i.data.length > 0).length ||
        (stopIndicators.filter((i) => i.data.length > 0).length &&
          Strategy.status === 'open' &&
          !Strategy.preventOpen) ||
        dcaIndicators.filter((i) => i.data.length > 0).length ||
        (botStartIndicators.filter((i) => i.data.length > 0).length &&
          Strategy.preventOpen &&
          Strategy.status === 'monitoring')) &&
      nextBar
    ) {
      // helper children of an MA/XO crossing are registered with `ignore: true`
      // and are read by id where the crossing needs them; only the user's own
      // indicators are evaluated here
      const currentState = [...Strategy.indicators].filter(
        (i) => !i.ignore && i.data.length > 0 && i.symbol === nextBar.symbol,
      )
      //Strategy.indicators = Strategy.indicators.map((i) => ({ ...i, data: [] }))
      for (const i of currentState) {
        if (isClockSession(i.settings)) continue
        let action = false
        let skipAction = false
        let trendFilterAction = false
        const {
          settings: {
            indicatorValue,
            indicatorValue2,
            indicatorCondition,
            type,
            checkLevel,
            signal,
            maUUID,
            maCrossingValue,
            maType,
            bbCrossingValue,
            stochLower,
            stochUpper,
            rsiValue,
            rsiValue2,
            valueInsteadof,
            srCrossingValue,
            stochRange,
            keepConditionBars,
            ecdTrigger,
            xoUUID,
            xOscillator1,
            percentile,
            divMinCount,
            divType,
            trendFilter,
            trendFilterType,
            stCondition,
            pcValue,
            pcValue2,
            pcCompare,
            ppValue,
            ppType,
            indicatorAction,
            section,
            dcValue,
            obfvgRef,
            obfvgValue,
            lwCondition,
            lwValue,
            oteLevel,
            oteLeg,
            sessionLevelA,
            sessionLevelB,
            adxMode,
            vwapLine,
            vwapBandMultiplier,
            kdjLine,
            kdjCompareTo,
            candleColor,
            candleCount,
            candleTrigger,
            obSide,
            obLevel,
            sqzSignal,
            sqzMomentum,
            sessionLevelsActive,
          },
          data,
        } = i
        // oscillator smoothing: 'off' (raw line), 'value' (conditions read the
        // smoothed line, which the indicator emits as `value`) or 'line'
        // (raw line vs smoothed line)
        const smoothingMode = getSmoothingMode(i.settings)
        if (
          indicatorAction === IndicatorAction.riskReward &&
          Strategy.indicators.length > this.settings.pair.length
        ) {
          continue
        }
        if (
          indicatorAction === IndicatorAction.startDca &&
          (this.settings.dcaCondition === DCAConditionEnum.percentage ||
            !this.settings.dcaCondition) &&
          [ScaleDcaTypeEnum.adr, ScaleDcaTypeEnum.atr].includes(
            this.settings.scaleDcaType ?? ScaleDcaTypeEnum.percentage,
          )
        ) {
          continue
        }
        if (
          indicatorAction === IndicatorAction.closeDeal &&
          section !== IndicatorSection.sl &&
          this.settings.dealCloseCondition === CloseConditionEnum.dynamicAr &&
          this.settings.useTp
        ) {
          continue
        }
        if (
          indicatorAction === IndicatorAction.closeDeal &&
          section === IndicatorSection.sl &&
          this.settings.dealCloseConditionSL === CloseConditionEnum.dynamicAr &&
          this.settings.useSl
        ) {
          continue
        }
        if (type === IndicatorEnum.obfvg) {
          const [l, p] = [...data].sort((a, b) => b.time - a.time)
          const last = l.value as OBFVGResult
          const prev = p.value as OBFVGResult
          const lastBull =
            obfvgRef === OBFVGRefEnum.high
              ? last.bullishFVGHigh
              : obfvgRef === OBFVGRefEnum.low
                ? last.bullishFVGLow
                : last.bullishFVGMiddle
          const lastBear =
            obfvgRef === OBFVGRefEnum.high
              ? last.bearishFVGHigh
              : obfvgRef === OBFVGRefEnum.low
                ? last.bearishFVGLow
                : last.bearishFVGMiddle
          const prevBull =
            obfvgRef === OBFVGRefEnum.high
              ? prev.bullishFVGHigh
              : obfvgRef === OBFVGRefEnum.low
                ? prev.bullishFVGLow
                : prev.bullishFVGMiddle
          const prevBear =
            obfvgRef === OBFVGRefEnum.high
              ? prev.bearishFVGHigh
              : obfvgRef === OBFVGRefEnum.low
                ? prev.bearishFVGLow
                : prev.bearishFVGMiddle
          const lastPrice = last.price
          const prevPrice = prev.price
          const bullCd =
            !isNaN(lastBull) &&
            !isNaN(prevBull) &&
            !isNaN(lastPrice) &&
            !isNaN(prevPrice) &&
            ((this.math.gt(prevPrice, prevBull) &&
              this.math.lt(lastPrice, lastBull)) ||
              (this.math.gt(prevPrice, prevBull) &&
                this.math.lte(lastPrice, lastBull)))
          const bearCd =
            !isNaN(lastBear) &&
            !isNaN(prevBear) &&
            !isNaN(lastPrice) &&
            !isNaN(prevPrice) &&
            ((this.math.gt(prevPrice, prevBear) &&
              this.math.lt(lastPrice, lastBear)) ||
              (this.math.gt(prevPrice, prevBear) &&
                this.math.lte(lastPrice, lastBear)))
          const bullCu =
            !isNaN(lastBull) &&
            !isNaN(prevBull) &&
            !isNaN(lastPrice) &&
            !isNaN(prevPrice) &&
            ((this.math.lt(prevPrice, prevBull) &&
              this.math.gt(lastPrice, lastBull)) ||
              (this.math.lt(prevPrice, prevBull) &&
                this.math.gte(lastPrice, lastBull)))
          const bearCu =
            !isNaN(lastBear) &&
            !isNaN(prevBear) &&
            !isNaN(lastPrice) &&
            !isNaN(prevPrice) &&
            ((this.math.lt(prevPrice, prevBear) &&
              this.math.gt(lastPrice, lastBear)) ||
              (this.math.lt(prevPrice, prevBear) &&
                this.math.gte(lastPrice, lastBear)))
          const bullGt =
            !isNaN(lastBull) &&
            !isNaN(prevPrice) &&
            this.math.gt(lastPrice, lastBull)
          const bearGt =
            !isNaN(lastBear) &&
            !isNaN(lastPrice) &&
            this.math.gt(lastPrice, lastBear)
          const bullLt =
            !isNaN(lastBull) &&
            !isNaN(lastPrice) &&
            this.math.lt(lastPrice, lastBull)
          const bearLt =
            !isNaN(lastBear) &&
            !isNaN(lastPrice) &&
            this.math.lt(lastPrice, lastBear)

          action =
            indicatorCondition === IndicatorStartConditionEnum.cd
              ? obfvgValue === OBFVGValueEnum.bearish
                ? bearCd
                : obfvgValue === OBFVGValueEnum.any
                  ? bullCd || bearCd
                  : bullCd
              : indicatorCondition === IndicatorStartConditionEnum.cu
                ? obfvgValue === OBFVGValueEnum.bearish
                  ? bearCu
                  : obfvgValue === OBFVGValueEnum.any
                    ? bullCu || bearCu
                    : bullCu
                : indicatorCondition === IndicatorStartConditionEnum.gt
                  ? obfvgValue === OBFVGValueEnum.bearish
                    ? bearGt
                    : obfvgValue === OBFVGValueEnum.any
                      ? bullGt || bearGt
                      : bullGt
                  : indicatorCondition === IndicatorStartConditionEnum.lt
                    ? obfvgValue === OBFVGValueEnum.bearish
                      ? bearLt
                      : obfvgValue === OBFVGValueEnum.any
                        ? bullLt || bearLt
                        : bullLt
                    : false
        } else if (type === IndicatorEnum.pc) {
          const [last] = [...data].sort((a, b) => b.time - a.time)
          action = priceChangeCondition(last?.value as PCResult, {
            value: pcValue,
            value2: pcValue2,
            compare: pcCompare,
          })
        } else if (type === IndicatorEnum.ote) {
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = oteCondition(
            ld?.value as OTEResult,
            pd?.value as OTEResult,
            {
              level: +(oteLevel || 0.705),
              leg: oteLeg,
              condition: indicatorCondition,
            },
          )
        } else if (type === IndicatorEnum.vwap) {
          // the close against the chosen line, within one anchor period
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = vwapCondition(
            ld?.value as VWAPResult,
            pd?.value as VWAPResult,
            {
              line: vwapLine ?? VWAPLineEnum.vwap,
              bandMultiplier: vwapBandMultiplier ?? 1,
              condition: indicatorCondition,
            },
          )
        } else if (type === IndicatorEnum.kdj) {
          // a line against another line or a level, with Stochastic's zone
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = kdjCondition(
            ld?.value as KDJResult,
            pd?.value as KDJResult,
            {
              line: kdjLine ?? KDJLineEnum.k,
              compareTo: kdjCompareTo ?? KDJCompareToEnum.d,
              level: indicatorValue,
              condition: indicatorCondition,
              zone: stochRange,
              stochUpper,
              stochLower,
            },
          )
        } else if (type === IndicatorEnum.obv) {
          // OBV against its own average (never a level); indicatorValue is
          // not read
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = obvCondition(
            ld?.value as OBVResult,
            pd?.value as OBVResult,
            {
              condition: indicatorCondition,
            },
          )
        } else if (type === IndicatorEnum.adx && adxMode === ADXModeEnum.dmi) {
          // DMI mode: +DI against −DI; indicatorValue is not read
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = dmiCondition(
            ld?.value as ADXResult,
            pd?.value as ADXResult,
            {
              condition: indicatorCondition,
            },
          )
        } else if (type === IndicatorEnum.session) {
          // Price levels (clock sessions were skipped above)
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = sessionLevelsCondition(
            ld?.value as SessionLevelsResult,
            pd?.value as SessionLevelsResult,
            {
              a: sessionLevelA,
              b: sessionLevelB,
              condition: indicatorCondition,
              // missing = only inside the session, as before
              active: sessionLevelsActive,
            },
          )
        } else if (type === IndicatorEnum.candle) {
          // the newest candle's colour and run; indicatorCondition is not read
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = candleCondition(
            ld?.value as CandleResult,
            pd?.value as CandleResult,
            {
              color: candleColor,
              count: candleCount,
              trigger: candleTrigger,
            },
          )
        } else if (type === IndicatorEnum.ob) {
          // the close against a level of the latest active block of one side;
          // a crossing needs the same block on both bars
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = orderBlockCondition(
            ld?.value as OrderBlockResult,
            pd?.value as OrderBlockResult,
            {
              side: obSide,
              level: obLevel,
              condition: indicatorCondition,
            },
          )
        } else if (type === IndicatorEnum.sqz) {
          // squeeze state AND momentum; indicatorCondition is not read
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          action = squeezeCondition(
            ld?.value as SqueezeResult,
            pd?.value as SqueezeResult,
            {
              signal: sqzSignal,
              momentum: sqzMomentum,
            },
          )
        } else if (type === IndicatorEnum.lw) {
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          const last = ld?.value as LongWickResult
          const prev = pd?.value as LongWickResult
          if (last && prev) {
            const useTop =
              typeof lwValue === 'undefined' ||
              lwValue === 'top' ||
              lwValue === 'any'
            const useBottom =
              typeof lwValue === 'undefined' ||
              lwValue === 'bottom' ||
              lwValue === 'any'
            const cond =
              typeof lwCondition === 'undefined'
                ? LWConditionEnum.during
                : lwCondition
            action =
              (useTop &&
                (cond === LWConditionEnum.during
                  ? !isNaN(last.bull)
                  : isNaN(prev.bull) && !isNaN(last.bull))) ||
              (useBottom &&
                (cond === LWConditionEnum.during
                  ? !isNaN(last.bear)
                  : isNaN(prev.bear) && !isNaN(last.bear)))
          }
        } else if (type === IndicatorEnum.st) {
          const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
          const lastData = ld.value as SuperTrendResult
          const prevData = pd.value as SuperTrendResult
          action =
            (stCondition === STConditionEnum.up && lastData.direction === -1) ||
            (stCondition === STConditionEnum.down &&
              lastData.direction === 1) ||
            (stCondition === STConditionEnum.upToDown &&
              prevData.direction === -1 &&
              lastData.direction === 1) ||
            (stCondition === STConditionEnum.downToUp &&
              prevData.direction === 1 &&
              lastData.direction === -1)
        } else if (type === IndicatorEnum.div) {
          const [lastData] = [...data].sort((a, b) => b.time - a.time)
          const result = lastData.value as DIVResult
          const min = divMinCount ?? 2
          action =
            ((divType === DivTypeEnum.bear || divType === DivTypeEnum.abear) &&
              result.negdivergence >= min) ||
            ((divType === DivTypeEnum.hbear || divType === DivTypeEnum.abear) &&
              result.negdivergencehidden >= min) ||
            ((divType === DivTypeEnum.bull || divType === DivTypeEnum.abull) &&
              result.posdivergence >= min) ||
            ((divType === DivTypeEnum.hbull || divType === DivTypeEnum.abull) &&
              result.posdivergencehidden >= min)
        } else if (type === IndicatorEnum.qfl) {
          const [lastData] = [...data].sort((a, b) => b.time - a.time)
          action = (lastData.value as QFLResult).action
        } else if (type === IndicatorEnum.tv && checkLevel && signal) {
          /**
           * TradingViews Technical Analysis
           *
           * Result:
           *  - 0 - neutral
           *
           *  - 1 - Buy
           *
           *  - 2 - Strong buy
           *
           *  - 3 - Sell
           *
           *  - 4 - Strong sell
           *
           *  - 5 - No action (for useEntryExitPoints)
           */
          const [lastData] = [...data].sort((a, b) => b.time - a.time)
          const tvta = lastData.value as number
          if (signal === TradingviewAnalysisSignalEnum.buy && tvta === 1) {
            action = true
          } else if (
            signal === TradingviewAnalysisSignalEnum.strongBuy &&
            tvta === 2
          ) {
            action = true
          } else if (
            signal === TradingviewAnalysisSignalEnum.bothBuy &&
            (tvta === 2 || tvta === 1)
          ) {
            action = true
          } else if (
            signal === TradingviewAnalysisSignalEnum.sell &&
            tvta === 3
          ) {
            action = true
          } else if (
            signal === TradingviewAnalysisSignalEnum.strongSell &&
            tvta === 4
          ) {
            action = true
          } else if (
            signal === TradingviewAnalysisSignalEnum.bothSell &&
            (tvta === 3 || tvta === 4)
          ) {
            action = true
          }
        } else if (type === IndicatorEnum.ecd && ecdTrigger) {
          /**
           * Engulfing candle detector
           *
           * Result:
           *  - 0 - na
           *
           *  - 1 - Bearish
           *
           *  - 2 - Bullish
           *
           */
          const [lastData] = [...data].sort((a, b) => b.time - a.time)
          const ecd = lastData.value as number
          if (
            ecd === 1 &&
            [ECDTriggerEnum.bearish, ECDTriggerEnum.both].includes(ecdTrigger)
          ) {
            action = true
          } else if (
            ecd === 2 &&
            [ECDTriggerEnum.bullish, ECDTriggerEnum.both].includes(ecdTrigger)
          ) {
            action = true
          }
        } else if (
          (indicatorValue !== undefined ||
            type === IndicatorEnum.ma ||
            smoothingMode === 'line') &&
          indicatorCondition
        ) {
          let value = indicatorValue !== undefined ? +indicatorValue : 0
          let prevValue = value
          const [lastData, prevData] = [...data].sort((a, b) => b.time - a.time)
          let last = 0
          let prev = 0
          let checkValue = true
          if (
            (lastData.type === IndicatorEnum.rsi ||
              lastData.type === IndicatorEnum.ao ||
              lastData.type === IndicatorEnum.wr ||
              lastData.type === IndicatorEnum.cci ||
              lastData.type === IndicatorEnum.uo ||
              lastData.type === IndicatorEnum.mom ||
              lastData.type === IndicatorEnum.mfi ||
              lastData.type === IndicatorEnum.adx ||
              lastData.type === IndicatorEnum.bbw ||
              lastData.type === IndicatorEnum.bbpb ||
              lastData.type === IndicatorEnum.kcpb ||
              lastData.type === IndicatorEnum.vo ||
              lastData.type === IndicatorEnum.mar) &&
            (prevData.type === IndicatorEnum.rsi ||
              prevData.type === IndicatorEnum.ao ||
              prevData.type === IndicatorEnum.cci ||
              prevData.type === IndicatorEnum.uo ||
              prevData.type === IndicatorEnum.mom ||
              prevData.type === IndicatorEnum.wr ||
              prevData.type === IndicatorEnum.mfi ||
              prevData.type === IndicatorEnum.adx ||
              prevData.type === IndicatorEnum.bbw ||
              prevData.type === IndicatorEnum.bbpb ||
              prevData.type === IndicatorEnum.kcpb ||
              prevData.type === IndicatorEnum.vo ||
              prevData.type === IndicatorEnum.mar)
          ) {
            last = lastData.value.value
            prev = prevData.value.value
            if (smoothingMode === 'line') {
              // raw line (last/prev) tested against the smoothed line
              // (value/prevValue) with the usual gt/lt/cu/cd below
              const operands = lineOperands(
                lastData.value as SmoothedResult,
                prevData.value as SmoothedResult,
              )
              if (
                !operands ||
                indicatorCondition === IndicatorStartConditionEnum.bw
              ) {
                skipAction = true
                action = false
              } else {
                ;({ last, prev, value, prevValue } = operands)
              }
            }
            if (percentile) {
              const tmpValue = lastData.value.percentile
              const tmpPrevValue = prevData.value.percentile
              if (
                typeof tmpValue === 'undefined' ||
                typeof tmpPrevValue === 'undefined'
              ) {
                last = 0
                prev = 0
                value = 0
                prevValue = 0
              } else {
                value = tmpValue
                prevValue = tmpPrevValue
              }
            }
            if (trendFilter) {
              trendFilterAction =
                (trendFilterType === TrendFilterOperatorEnum.lower &&
                  lastData.value.trend === 1) ||
                (trendFilterType === TrendFilterOperatorEnum.higher &&
                  lastData.value.trend === 2) ||
                (trendFilterType === TrendFilterOperatorEnum.between &&
                  lastData.value.trend === 3)
            }
          }
          if (
            (lastData.type === IndicatorEnum.cmf &&
              prevData.type === IndicatorEnum.cmf) ||
            (lastData.type === IndicatorEnum.chop &&
              prevData.type === IndicatorEnum.chop)
          ) {
            // MFI's comparison of the line with indicatorValue; no
            // percentile, smoothing or trend filter on these two
            last = lastData.value?.value
            prev = prevData.value?.value
            if (!Number.isFinite(last) || !Number.isFinite(prev)) {
              // settings the indicators package refuses build no indicator
              skipAction = true
              action = false
            }
          }
          if (
            lastData.type === IndicatorEnum.bbwp &&
            prevData.type === IndicatorEnum.bbwp
          ) {
            last = lastData.value
            prev = prevData.value
          }
          if (
            lastData.type === IndicatorEnum.dc &&
            prevData.type === IndicatorEnum.dc
          ) {
            last = lastData.value.price
            prev = prevData.value.price
            value =
              dcValue === DCValueEnum.lower
                ? lastData.value.low
                : dcValue === DCValueEnum.upper
                  ? lastData.value.high
                  : lastData.value.basis
            prevValue =
              dcValue === DCValueEnum.lower
                ? prevData.value.low
                : dcValue === DCValueEnum.upper
                  ? prevData.value.high
                  : prevData.value.basis
          }
          if (
            lastData.type === IndicatorEnum.atr &&
            prevData.type === IndicatorEnum.atr
          ) {
            last = lastData.value
            prev = prevData.value
          }
          if (
            lastData.type === IndicatorEnum.ath &&
            prevData.type === IndicatorEnum.ath
          ) {
            last = lastData.value
            prev = prevData.value
            value = Math.abs(+(indicatorValue ?? '10')) * -1
            prevValue = value
          }
          if (
            lastData.type === IndicatorEnum.adr &&
            prevData.type === IndicatorEnum.adr
          ) {
            last = lastData.value
            prev = prevData.value
          }
          if (
            lastData.type === IndicatorEnum.macd &&
            prevData.type === IndicatorEnum.macd
          ) {
            last = lastData.value.histogram
            prev = prevData.value.histogram
          }
          if (
            lastData.type === IndicatorEnum.ma &&
            prevData.type === IndicatorEnum.ma
          ) {
            last = lastData.value.ma
            prev = prevData.value.ma
            if (trendFilter) {
              // MA trend filter: the shared gate, ANDed with the condition
              // below (see `if (trendFilter)` after the comparisons)
              trendFilterAction = trendFilterCondition(lastData.value, {
                trendFilterType,
              })
            }
            if (maCrossingValue === MAEnum.price) {
              value = lastData.value.price
              prevValue = prevData.value.price
            } else if (lastData.value.maType === maType) {
              const findMA = Strategy.indicators.find(
                (ii) => ii.id === `${maUUID}@${nextBar.symbol}`,
              )
              if (findMA) {
                // eslint-disable-next-line prefer-const
                let [_, dataMA, prevMAData] = [
                  ...findMA.instance.currentData,
                ].sort((a, b) => b.time - a.time)
                if (
                  findMA.interval === i.interval ||
                  timeIntervalMap[findMA.interval] < timeIntervalMap[i.interval]
                ) {
                  ;[dataMA, prevMAData] = [...findMA.instance.currentData].sort(
                    (a, b) => b.time - a.time,
                  )
                }
                prevValue = prevMAData ? (prevMAData.value as MAResult).ma : 0
                value = dataMA ? (dataMA.value as MAResult).ma : 0
                if (
                  (prevValue === 0 && value !== 0) ||
                  (value === 0 && prevValue !== 0)
                ) {
                  value = 0
                  prevValue = 0
                }
              }
            } else {
              value = 0
              prevValue = 0
              last = 0
              prev = 0
            }
          }
          if (
            i.settings.type === IndicatorEnum.xo &&
            lastData.type === xOscillator1 &&
            prevData.type === xOscillator1
          ) {
            last = lastData.value.value
            prev = prevData.value.value

            const findXO = Strategy.indicators.find(
              (ii) => ii.id === `${xoUUID}@${nextBar.symbol}`,
            )
            if (findXO) {
              // eslint-disable-next-line prefer-const
              let [_, dataXO, prevXOData] = [
                ...findXO.instance.currentData,
              ].sort((a, b) => b.time - a.time)
              if (
                findXO.interval === i.interval ||
                timeIntervalMap[findXO.interval] < timeIntervalMap[i.interval]
              ) {
                ;[dataXO, prevXOData] = [...findXO.instance.currentData].sort(
                  (a, b) => b.time - a.time,
                )
              }
              prevValue = prevXOData
                ? (prevXOData.value as PercentileResult).value
                : 0
              value = dataXO ? (dataXO.value as PercentileResult).value : 0
            } else {
              last = 0
              prev = 0
              value = 0
              prevValue = 0
            }
          }
          if (
            lastData.type === IndicatorEnum.psar &&
            prevData.type === IndicatorEnum.psar
          ) {
            last = lastData.value.price
            prev = prevData.value.price
            value = lastData.value.psar
            prevValue = prevData.value.psar
          }
          if (
            (lastData.type === IndicatorEnum.bb ||
              lastData.type === IndicatorEnum.kc) &&
            (prevData.type === IndicatorEnum.bb ||
              prevData.type === IndicatorEnum.kc)
          ) {
            last = lastData.value.price
            prev = prevData.value.price
            value =
              bbCrossingValue === BBCrossingEnum.lower
                ? lastData.value.result.lower
                : bbCrossingValue === BBCrossingEnum.middle
                  ? lastData.value.result.middle
                  : lastData.value.result.upper
            prevValue =
              bbCrossingValue === BBCrossingEnum.lower
                ? prevData.value.result.lower
                : bbCrossingValue === BBCrossingEnum.middle
                  ? prevData.value.result.middle
                  : prevData.value.result.upper
          }
          if (
            lastData.type === IndicatorEnum.sr &&
            prevData.type === IndicatorEnum.sr
          ) {
            last = lastData.value.price
            prev = prevData.value.price
            value =
              srCrossingValue === SRCrossingEnum.resistance
                ? lastData.value.high
                : lastData.value.low
            prevValue =
              srCrossingValue === SRCrossingEnum.resistance
                ? lastData.value.high
                : lastData.value.low
          }
          if (
            lastData.type === IndicatorEnum.bb &&
            prevData.type === IndicatorEnum.bb
          ) {
            last = lastData.value.price
            prev = prevData.value.price
            value =
              bbCrossingValue === BBCrossingEnum.lower
                ? lastData.value.result.lower
                : bbCrossingValue === BBCrossingEnum.middle
                  ? lastData.value.result.middle
                  : lastData.value.result.upper
            prevValue =
              bbCrossingValue === BBCrossingEnum.lower
                ? prevData.value.result.lower
                : bbCrossingValue === BBCrossingEnum.middle
                  ? prevData.value.result.middle
                  : prevData.value.result.upper
          }
          if (type === IndicatorEnum.pp) {
            const [ld, pd] = [...data].sort((a, b) => b.time - a.time)
            const _lastData = ld.value as PriorPivotResult
            const _prevData = pd.value as PriorPivotResult
            if (!ppType || ppType === ppValueTypeEnum.price) {
              last = _lastData.price
              prev = _prevData.price
              value =
                ppValue === ppValueEnum.anyH
                  ? isNaN(_lastData.hh)
                    ? _lastData.lh
                    : _lastData.hh
                  : ppValue === ppValueEnum.anyL
                    ? isNaN(_lastData.ll)
                      ? _lastData.hl
                      : _lastData.ll
                    : ppValue === ppValueEnum.hh
                      ? _lastData.hh
                      : ppValue === ppValueEnum.hl
                        ? _lastData.hl
                        : ppValue === ppValueEnum.ll
                          ? _lastData.ll
                          : _lastData.lh
              prevValue =
                ppValue === ppValueEnum.anyH
                  ? isNaN(_prevData.hh)
                    ? _prevData.lh
                    : _prevData.hh
                  : ppValue === ppValueEnum.anyL
                    ? isNaN(_prevData.ll)
                      ? _prevData.hl
                      : _prevData.ll
                    : ppValue === ppValueEnum.hh
                      ? _prevData.hh
                      : ppValue === ppValueEnum.hl
                        ? _prevData.hl
                        : ppValue === ppValueEnum.ll
                          ? _prevData.ll
                          : _prevData.lh
              if (isNaN(value) || isNaN(prevValue)) {
                last = 0
                prev = 0
                value = 0
                prevValue = 0
              }
            }
            if (ppType === ppValueTypeEnum.event) {
              skipAction = true
              action =
                ((ppValue === ppValueEnum.sBullCHoCH ||
                  ppValue === ppValueEnum.SanyBull ||
                  ppValue === ppValueEnum.bullAnyCHoCH) &&
                  _lastData.sBullCHoCH) ||
                ((ppValue === ppValueEnum.sBearCHoCH ||
                  ppValue === ppValueEnum.SanyBear ||
                  ppValue === ppValueEnum.bearAnyCHoCH) &&
                  _lastData.sBearCHoCH) ||
                ((ppValue === ppValueEnum.sBullBoS ||
                  ppValue === ppValueEnum.SanyBull ||
                  ppValue === ppValueEnum.bullAnyBoS) &&
                  _lastData.sBullBoS) ||
                ((ppValue === ppValueEnum.sBearBoS ||
                  ppValue === ppValueEnum.SanyBear ||
                  ppValue === ppValueEnum.bearAnyBoS) &&
                  _lastData.sBearBoS) ||
                ((ppValue === ppValueEnum.iBullCHoCH ||
                  ppValue === ppValueEnum.IanyBull ||
                  ppValue === ppValueEnum.bullAnyCHoCH) &&
                  _lastData.iBullCHoCH) ||
                ((ppValue === ppValueEnum.iBearCHoCH ||
                  ppValue === ppValueEnum.IanyBear ||
                  ppValue === ppValueEnum.bearAnyCHoCH) &&
                  _lastData.iBearCHoCH) ||
                ((ppValue === ppValueEnum.iBullBoS ||
                  ppValue === ppValueEnum.IanyBull ||
                  ppValue === ppValueEnum.bullAnyBoS) &&
                  _lastData.iBullBoS) ||
                ((ppValue === ppValueEnum.iBearBoS ||
                  ppValue === ppValueEnum.IanyBear ||
                  ppValue === ppValueEnum.bearAnyBoS) &&
                  _lastData.iBearBoS)
            }
            if (ppType === ppValueTypeEnum.market) {
              skipAction = true
              action =
                (ppValue === ppValueEnum.bullMarket &&
                  _lastData.market === 'bull') ||
                (ppValue === ppValueEnum.bearMarket &&
                  _lastData.market === 'bear')
            }
          }
          if (
            (lastData.type === IndicatorEnum.stoch &&
              prevData.type === IndicatorEnum.stoch) ||
            (lastData.type === IndicatorEnum.stochRSI &&
              prevData.type === IndicatorEnum.stochRSI)
          ) {
            if (rsiValue === rsiValueEnum.k) {
              last = lastData.value.stochK
              prev = prevData.value.stochK
            } else if (rsiValue === rsiValueEnum.d) {
              last = lastData.value.stochD
              prev = prevData.value.stochD
            }
            if (rsiValue2 === rsiValue2Enum.d) {
              value = lastData.value.stochD
              prevValue = prevData.value.stochD
            } else if (rsiValue2 === rsiValue2Enum.k) {
              value = lastData.value.stochK
              prevValue = prevData.value.stochK
            } else if (rsiValue2 === rsiValue2Enum.custom) {
              value = valueInsteadof ?? 1
              prevValue = valueInsteadof ?? 1
              checkValue = false
            }
          }

          if (
            (indicatorCondition === IndicatorStartConditionEnum.cu ||
              indicatorCondition === IndicatorStartConditionEnum.cd) &&
            data.length >= 2 &&
            !skipAction
          ) {
            if (indicatorCondition === IndicatorStartConditionEnum.cd) {
              action =
                (this.math.gt(value, last) && this.math.lt(prevValue, prev)) ||
                (this.math.gt(value, last) && this.math.lte(prevValue, prev))
            }
            if (indicatorCondition === IndicatorStartConditionEnum.cu) {
              action =
                (this.math.lt(value, last) && this.math.gt(prevValue, prev)) ||
                (this.math.lt(value, last) && this.math.gte(prevValue, prev))
            }
          }
          if (
            indicatorCondition === IndicatorStartConditionEnum.gt &&
            !skipAction
          ) {
            action = this.math.gt(last, value)
          }
          if (
            indicatorCondition === IndicatorStartConditionEnum.lt &&
            !skipAction
          ) {
            action = this.math.lt(last, value)
          }
          if (
            indicatorCondition === IndicatorStartConditionEnum.bw &&
            !skipAction
          ) {
            const upper =
              indicatorValue2 !== undefined && indicatorValue2 !== ''
                ? type === IndicatorEnum.ath
                  ? // a drawdown is negative, like the Value above
                    Math.abs(+indicatorValue2) * -1
                  : +indicatorValue2
                : NaN
            action =
              !isNaN(upper) &&
              this.math.gt(last, Math.min(value, upper)) &&
              this.math.lt(last, Math.max(value, upper))
          }

          if (
            ((lastData.type === IndicatorEnum.stoch &&
              prevData.type === IndicatorEnum.stoch) ||
              (lastData.type === IndicatorEnum.stochRSI &&
                prevData.type === IndicatorEnum.stochRSI)) &&
            action &&
            checkValue &&
            stochRange !== StochRangeEnum.none
          ) {
            const upper =
              stochRange === StochRangeEnum.lower
                ? 100
                : stochRange === StochRangeEnum.upper
                  ? +(stochLower ?? '')
                  : +(stochUpper ?? '')
            const lower =
              stochRange === StochRangeEnum.upper
                ? 0
                : stochRange === StochRangeEnum.lower
                  ? +(stochUpper ?? '')
                  : +(stochLower ?? '')

            action =
              !isNaN(upper) &&
              !isNaN(lower) &&
              ((last > upper &&
                value > upper &&
                prev > upper &&
                prevValue > upper) ||
                (last < lower &&
                  value < lower &&
                  prev < lower &&
                  prevValue < lower))
          }
        }
        if (trendFilter) {
          action = trendFilterAction && action
        }
        const [last] = [...data].sort((a, b) => b.time - a.time)
        const step = timeIntervalMap[i.interval]
        const toMultiplier = keepConditionBars
          ? isNaN(+keepConditionBars)
            ? 0
            : +keepConditionBars < 0
              ? 0
              : +keepConditionBars
          : 0

        const status = {
          status: action,
          statusSince: last.time + step,
          statusTo: last.time + step * 2 - 1,
        }
        i.statuses.push(status)
        if (toMultiplier > 0 && action) {
          let ind = 0
          for (const _v of [...Array(toMultiplier)]) {
            i.statuses.push({
              status: action,
              statusSince: last.time + step * (ind + 2),
              statusTo: last.time + step * (ind + 3) - 1,
            })
            ind++
          }
        }
        Strategy.indicators = [...Strategy.indicators].map((si) =>
          si.id === i.id ? { ...i, data: [] } : si,
        )
      }
    }
    if (nextBar) {
      /* const data = this.lowestData
      const lowest = data[data.length - 1]
      const lowestBar = lowest?.bar?.find(
        (l) => l.time === nextBar.time && l.symbol === nextBar.symbol,
      ) */
      const closeDealSl = [...Strategy.indicators].filter(
        (i) =>
          i.settings.indicatorAction === IndicatorAction.closeDeal &&
          i.settings.section === IndicatorSection.sl &&
          !i.ignore &&
          i.symbol === nextBar.symbol,
      )
      const closeDealTp = [...Strategy.indicators].filter(
        (i) =>
          i.settings.indicatorAction === IndicatorAction.closeDeal &&
          i.settings.section !== IndicatorSection.sl &&
          !i.ignore &&
          i.symbol === nextBar.symbol,
      )
      const startDeal = [...Strategy.indicators].filter(
        (i) =>
          i.settings.indicatorAction === IndicatorAction.startDeal &&
          !i.ignore &&
          i.symbol === nextBar.symbol,
      )
      const startBot = [...Strategy.indicators].filter(
        (i) =>
          i.settings.indicatorAction === IndicatorAction.startBot &&
          !i.ignore &&
          i.symbol === nextBar.symbol,
      )
      const startDca = [...Strategy.indicators].filter(
        (i) =>
          i.settings.indicatorAction === IndicatorAction.startDca &&
          !i.ignore &&
          i.symbol === nextBar.symbol,
      )
      const filterFn = (i: Indicator) =>
        i.status.status &&
        i.status.statusSince <= nextBar.time &&
        i.status.statusTo >= nextBar.time
      const closeDealSlStatus = closeDealSl.filter(filterFn)
      const closeDealTpStatus = closeDealTp.filter(filterFn)
      const startDealStatus = startDeal.filter(filterFn)
      // spec 022: the same predicate gates the start strategies before the bar
      const { active: stopBotStatus, fire: stopBotFire } =
        this.stopBotSignal(nextBar)
      const startBotStatus = startBot.filter(filterFn)
      const startDcaStatus = startDca.filter(filterFn)
      const closeDealSlGroups = this.indicatorGroupsToUse.filter(
        (ig) =>
          ig.action === IndicatorAction.closeDeal &&
          ig.section === IndicatorSection.sl,
      )
      const closeDealSlGroupsStatus = !closeDealSl.length
        ? []
        : closeDealSlGroups.map((ig) => {
            const findAll = closeDealSl.filter((i) => i.groupId === ig.id)
            const findAllStatus = closeDealSlStatus.filter(
              (i) => i.groupId === ig.id,
            )
            return !!(ig.logic === IndicatorsLogicEnum.or
              ? findAllStatus.length > 0
              : findAll.length && findAll.length === findAllStatus.length)
          })
      if (
        combineIndicatorGroups(
          closeDealSlGroups,
          closeDealSlGroupsStatus,
          this.settings.stopDealSlLogic,
        ) &&
        closeDealSlGroupsStatus.length
      ) {
        Strategy.indicatorEvents.push({
          type: IndicatorAction.closeDeal,
          side:
            this.settings.strategy === StrategyEnum.long
              ? BotOrderSideEnum.sell
              : BotOrderSideEnum.buy,
          time: nextBar.time,
          price:
            this.settings.strategy === StrategyEnum.long
              ? /* lowestBar?.high ?? */ nextBar.high
              : /* lowestBar?.low ?? */ nextBar.low,
          symbol: nextBar.symbol,
        })
        this.closeAllDeals(
          {
            open: /* lowestBar?.open ?? */ nextBar.open,
            time: nextBar.time,
            high: /* lowestBar?.open ?? */ nextBar.high,
            low: /* lowestBar?.low ?? */ nextBar.low,
            close: /* lowestBar?.close ?? */ nextBar.close,
            symbol: nextBar.symbol,
          },
          true,
          false,
          !this.settings.indicators.filter(
            (_i) =>
              _i.type === IndicatorEnum.unpnl &&
              _i.section === IndicatorSection.sl,
          ).length,
          enteredAfterOpen,
        )

        Strategy.indicators = Strategy.indicators.map((i) => {
          if (closeDealSlStatus.map((ai) => ai.id).includes(i.id)) {
            return {
              ...i,
              status: {
                ...i.status,
                status: i.status.statusTo
                  ? i.status.statusTo >
                    timeIntervalMap[i.interval] + nextBar.time
                    ? i.status.status
                    : false
                  : false,
              },
            }
          }
          return i
        })
      }
      // the stop acts here: from now on preventOpen holds the pair
      Strategy.stopPendingSymbol = undefined
      if (stopBotFire && Strategy.status === 'open' && !Strategy.preventOpen) {
        this.stopByIndicator({
          open: /* lowestBar?.open ?? */ nextBar.open,
          time: nextBar.time,
          high: /*  lowestBar?.open ??  */ nextBar.high,
          low: /*  lowestBar?.low ?? */ nextBar.low,
          close: /* lowestBar?.close ??  */ nextBar.close,
          symbol: nextBar.symbol,
        })

        Strategy.indicators = Strategy.indicators.map((i) => {
          if (stopBotStatus.map((ai) => ai.id).includes(i.id)) {
            return {
              ...i,
              status: {
                ...i.status,
                status: i.status.statusTo
                  ? i.status.statusTo >
                    timeIntervalMap[i.interval] + nextBar.time
                    ? i.status.status
                    : false
                  : false,
              },
            }
          }
          return i
        })
      }
      const startBotGroups = this.indicatorGroupsToUse.filter(
        (ig) => ig.action === IndicatorAction.startBot,
      )
      const startBotGroupsStatus = !startBot.length
        ? []
        : startBotGroups.map((ig) => {
            const findAll = startBot.filter((i) => i.groupId === ig.id)
            const findAllStatus = startBotStatus.filter(
              (i) => i.groupId === ig.id,
            )
            return !!(ig.logic === IndicatorsLogicEnum.or
              ? findAllStatus.length > 0
              : findAll.length && findAll.length === findAllStatus.length)
          })
      if (
        combineIndicatorGroups(
          startBotGroups,
          startBotGroupsStatus,
          this.settings.startBotLogic,
        ) &&
        startBotGroupsStatus.length &&
        Strategy.preventOpen &&
        Strategy.status === 'monitoring'
      ) {
        Strategy.preventOpen = false
        Strategy.status = 'open'
        Strategy.indicators = Strategy.indicators.map((i) => {
          if (startBotStatus.map((ai) => ai.id).includes(i.id)) {
            return {
              ...i,
              status: {
                ...i.status,
                status: i.status.statusTo
                  ? i.status.statusTo >
                    timeIntervalMap[i.interval] + nextBar.time
                    ? i.status.status
                    : false
                  : false,
              },
            }
          }
          return i
        })
      }
      const closeDealTpGroups = this.indicatorGroupsToUse.filter(
        (ig) =>
          ig.action === IndicatorAction.closeDeal &&
          ig.section !== IndicatorSection.sl,
      )
      const closeDealTpGroupsStatus = !closeDealTp.length
        ? []
        : closeDealTpGroups.map((ig) => {
            const findAll = closeDealTp.filter((i) => i.groupId === ig.id)
            const findAllStatus = closeDealTpStatus.filter(
              (i) => i.groupId === ig.id,
            )
            return !!(ig.logic === IndicatorsLogicEnum.or
              ? findAllStatus.length > 0
              : findAll.length && findAll.length === findAllStatus.length)
          })
      if (
        combineIndicatorGroups(
          closeDealTpGroups,
          closeDealTpGroupsStatus,
          this.settings.stopDealLogic,
        ) &&
        closeDealTpGroupsStatus.length
      ) {
        Strategy.indicatorEvents.push({
          type: IndicatorAction.closeDeal,
          side:
            this.settings.strategy === StrategyEnum.long
              ? BotOrderSideEnum.sell
              : BotOrderSideEnum.buy,
          time: nextBar.time,
          price:
            this.settings.strategy === StrategyEnum.long
              ? /* lowestBar?.high ?? */ nextBar.high
              : /*  lowestBar?.low ?? */ nextBar.low,
          symbol: nextBar.symbol,
        })
        this.closeAllDeals(
          {
            open: /* lowestBar?.open ?? */ nextBar.open,
            time: nextBar.time,
            high: /*  lowestBar?.open ??  */ nextBar.high,
            low: /*  lowestBar?.low ?? */ nextBar.low,
            close: /* lowestBar?.close ??  */ nextBar.close,
            symbol: nextBar.symbol,
          },
          false,
          false,
          false,
          enteredAfterOpen,
        )

        Strategy.indicators = Strategy.indicators.map((i) => {
          if (closeDealTpStatus.map((ai) => ai.id).includes(i.id)) {
            return {
              ...i,
              status: {
                ...i.status,
                status: i.status.statusTo
                  ? i.status.statusTo >
                    timeIntervalMap[i.interval] + nextBar.time
                    ? i.status.status
                    : false
                  : false,
              },
            }
          }
          return i
        })
      }
      const startDealGroups = this.indicatorGroupsToUse.filter(
        (ig) => ig.action === IndicatorAction.startDeal,
      )
      const startDealGroupsStatus = !startDeal.length
        ? []
        : startDealGroups.map((ig) => {
            const findAll = startDeal.filter((i) => i.groupId === ig.id)
            const findAllStatus = startDealStatus.filter(
              (i) => i.groupId === ig.id,
            )
            return !!(ig.logic === IndicatorsLogicEnum.or
              ? findAllStatus.length > 0
              : findAll.length && findAll.length === findAllStatus.length)
          })
      if (
        combineIndicatorGroups(
          startDealGroups,
          startDealGroupsStatus,
          this.settings.startDealLogic,
        ) &&
        startDealGroupsStatus.length
      ) {
        Strategy.indicatorEvents.push({
          type: IndicatorAction.startDeal,
          side:
            this.settings.strategy === StrategyEnum.long
              ? BotOrderSideEnum.buy
              : BotOrderSideEnum.sell,
          time: nextBar.time,
          price:
            this.settings.strategy === StrategyEnum.long
              ? /* lowestBar?.low ?? */ nextBar.low
              : /* lowestBar?.high ??  */ nextBar.high,
          symbol: nextBar.symbol,
        })
        const useMaxDealsPerSignal =
          this.settings.indicators
            .filter((i) => i.indicatorAction === IndicatorAction.startDeal)
            .reduce(
              (acc, v) => acc.add(v.indicatorInterval),
              new Set<ExchangeIntervals>(),
            ).size > 1
            ? typeof this.settings.useMaxDealsPerHigherTimeframe !== 'undefined'
              ? !!this.settings.useMaxDealsPerHigherTimeframe
              : true
            : false
        const maxDealsPerSignal =
          typeof this.settings.useMaxDealsPerHigherTimeframe !== 'undefined'
            ? !this.settings.useMaxDealsPerHigherTimeframe
              ? Infinity
              : +(this.settings.maxDealsPerHigherTimeframe ?? '1')
            : 1
        const cbIfNotOpened = () => {
          Strategy.indicators = Strategy.indicators.map((i) => {
            if (startDealStatus.map((ai) => ai.id).includes(i.id)) {
              const maxNumberExceed =
                i.interval === Strategy.highestInterval &&
                useMaxDealsPerSignal &&
                Math.max(0, (i.status.numberOfSignals ?? 0) - 1) >=
                  maxDealsPerSignal
              return {
                ...i,
                status: maxNumberExceed
                  ? {
                      status: false,
                      statusSince: 0,
                      statusTo: 0,
                      numberOfSignals: 0,
                    }
                  : {
                      ...i.status,
                      status: i.status.statusTo
                        ? i.status.statusTo > nextBar.time
                          ? i.status.status
                          : false
                        : false,
                      numberOfSignals:
                        i.interval === Strategy.highestInterval
                          ? Math.max(0, (i.status.numberOfSignals ?? 0) - 1)
                          : i.status.numberOfSignals,
                    },
              }
            }
            return i
          })
        }
        this.openDeal(
          /* lowestBar?.open ??  */ nextBar.open,
          nextBar.time,
          /* lowestBar?.high ??  */ nextBar.high,
          /* lowestBar?.low ?? */ nextBar.low,
          nextBar.symbol,
          false,
          cbIfNotOpened,
        )

        Strategy.indicators = Strategy.indicators.map((i) => {
          if (startDealStatus.map((ai) => ai.id).includes(i.id)) {
            const maxNumberExceed =
              i.interval === Strategy.highestInterval &&
              useMaxDealsPerSignal &&
              (i.status.numberOfSignals ?? 0) + 1 >= maxDealsPerSignal
            return {
              ...i,
              status: maxNumberExceed
                ? {
                    status: false,
                    statusSince: 0,
                    statusTo: 0,
                    numberOfSignals: 0,
                  }
                : {
                    ...i.status,
                    status: i.status.statusTo
                      ? i.status.statusTo > nextBar.time
                        ? i.status.status
                        : false
                      : false,
                    numberOfSignals:
                      i.interval === Strategy.highestInterval
                        ? (i.status?.numberOfSignals ?? 0) + 1
                        : i.status.numberOfSignals,
                  },
            }
          }
          return i
        })
      }
      if (
        startDcaStatus.length &&
        this.settings.dcaCondition === DCAConditionEnum.indicators
      ) {
        // Spec 244: a level fires when its conditions hold — its own
        // `startDca` groups, or, for a level without groups, its single
        // indicator. Mirrors the live engine (main-app-sh dcaHelper
        // checkIndicatorStatus).
        const symbol = nextBar.symbol
        const activeIds = new Set(startDcaStatus.map((i) => i.id))
        const loadedIds = new Set(startDca.map((i) => i.id))
        const fired = startDcaLevels(this.settings.indicators)
          .map((level, index) => ({ level, index }))
          .filter(({ level }) =>
            dcaLevelTriggered(
              level,
              startDcaLevelGroups(this.indicatorGroupsToUse, level.key),
              (uuid) => activeIds.has(`${uuid}@${symbol}`),
              (uuid) => loadedIds.has(`${uuid}@${symbol}`),
            ),
          )
        for (const { level, index } of fired) {
          const levelIds = new Set(
            level.indicators.map((li) => `${li.uuid}@${symbol}`),
          )
          for (const i of startDcaStatus.filter((s) => levelIds.has(s.id))) {
            Strategy.indicators = Strategy.indicators.map((is) => {
              if (i.id === is.id) {
                return {
                  ...i,
                  status: {
                    ...i.status,
                    status: i.status.statusTo
                      ? i.status.statusTo >
                        timeIntervalMap[i.interval] + nextBar.time
                        ? i.status.status
                        : false
                      : false,
                  },
                }
              }
              return is
            })
          }
          this.addDCAOrder(
            index,
            /* lowestBar?.close ?? */ nextBar.close,
            nextBar.time,
            nextBar.symbol,
          )
        }
      }
    }
  }
}

export default TIStrategy
