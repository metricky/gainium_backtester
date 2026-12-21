import { Strategy, StrategyInterface } from './main'

import type { StrategyInput } from './main'

import {
  TradeResponse,
  FullBar,
  DCABotSettings,
  DynamicPriceFilterDirectionEnum,
} from '../../types'

class ASAPStrategy extends Strategy implements StrategyInterface {
  public settings: DCABotSettings

  constructor(input: StrategyInput) {
    super(input)
    this.settings = input.settings
    this.processBar = this.processBar.bind(this)
  }

  public async test(): Promise<void> {
    for (const b of Strategy.data[0].bar) {
      await this.processBar(false, b)
    }
  }

  public async preTest(): Promise<void> {
    void 0
  }

  /**
   * Spec 024: ids of the pair's open deals that are not in `before`, i.e. the
   * deals this call just opened at the bar's close. Every price of the bar
   * traded before their entry, so they are passed to `checkDeals` as
   * `notInBar` (spec 023) and first checked on the next bar.
   */
  private openedSince(
    before: ReadonlySet<string>,
    symbol: string,
  ): ReadonlySet<string> {
    return new Set(
      Strategy.getDeals('open', symbol)
        .map((d) => d.id)
        .filter((id) => !before.has(id)),
    )
  }

  private openIds(symbol: string): ReadonlySet<string> {
    return new Set(Strategy.getDeals('open', symbol).map((d) => d.id))
  }

  public processTrade(trade: TradeResponse): void {
    const allDeals = Strategy.getDealsCount()
    const allDealsClosed = Strategy.getDealsCount('closed')
    if (allDeals === 0) {
      if (
        Strategy.workingShift.length === 0 &&
        ((Strategy.start && trade.timestamp >= Strategy.start) ||
          !Strategy.start)
      ) {
        this.startWorkingShift(trade.timestamp)
      }
      this.openDeal(
        +trade.price,
        trade.timestamp,
        +trade.price,
        +trade.price,
        trade.symbol,
      )
    } else if (allDeals !== 0 && allDealsClosed === allDeals) {
      this.openDeal(
        +trade.price,
        trade.timestamp,
        +trade.price,
        +trade.price,
        trade.symbol,
      )
    } else {
      const checked = this.checkDeals(
        false,
        {
          open: +trade.price,
          high: +trade.price,
          low: +trade.price,
          close: +trade.price,
          time: trade.timestamp,
          symbol: trade.symbol,
        },
        (price: number) =>
          this.openDeal(
            price,
            trade.timestamp,
            +trade.price,
            +trade.price,
            trade.symbol,
          ),
      )
      if (this.singlePosition) {
        // 1.12.0: the open position takes an entry at this trade, after the
        // position was checked against it
        void checked.then(() => {
          if (Strategy.getDealsCount('open', trade.symbol) > 0) {
            this.openDeal(
              +trade.price,
              trade.timestamp,
              +trade.price,
              +trade.price,
              trade.symbol,
            )
          }
        })
      }
    }
  }

  /**
   * 1.12.0 — ASAP with single position per pair (spec 139). A pair without a
   * position opens one at the bar's close, as before. A pair that holds one
   * takes an entry at the close — AFTER the bar was checked against the
   * position, so a take profit rebuilt from a close-price fill is never
   * tested against the same bar's earlier high or low. A position that closes
   * on the bar re-opens through the close callback, as any ASAP deal does,
   * and takes no entry on that bar (one entry per bar).
   */
  private async processBarSinglePosition(
    checkPortfolio: boolean,
    bar: FullBar,
  ): Promise<void> {
    const dealsPerSymbols = Strategy.getDealsCount(undefined, bar.symbol)
    const dealsPerSymbolsOpen = Strategy.getDealsCount('open', bar.symbol)
    let newShift = false
    const openBefore = this.openIds(bar.symbol)
    if (dealsPerSymbols === 0) {
      if ((Strategy.start && bar.time >= Strategy.start) || !Strategy.start) {
        newShift = Strategy.workingShift.length === 0
        if (newShift) {
          this.startWorkingShift(bar.time)
        }
        this.openDeal(bar.close, bar.time, bar.high, bar.low, bar.symbol)
      }
    } else if (dealsPerSymbolsOpen === 0) {
      this.openDeal(bar.close, bar.time, bar.high, bar.low, bar.symbol)
    }
    if (dealsPerSymbolsOpen || newShift) {
      await this.checkDeals(
        checkPortfolio,
        bar,
        (price: number) => {
          this.openDeal(price, bar.time, bar.high, bar.low, bar.symbol)
        },
        this.openedSince(openBefore, bar.symbol),
      )
    }
    if (dealsPerSymbolsOpen && Strategy.getDealsCount('open', bar.symbol) > 0) {
      this.openDeal(bar.close, bar.time, bar.high, bar.low, bar.symbol)
    }
    if (newShift) {
      this.checkPortfolio(bar.time, bar.close, bar.symbol)
    }
  }

  public async processBar(
    checkPortfolio: boolean,
    bar: FullBar,
  ): Promise<void> {
    Strategy.lastPrice.set(bar.symbol, bar.close)
    if (this.singlePosition) {
      return this.processBarSinglePosition(checkPortfolio, bar)
    }
    const multi = this.settings.useMulti && Strategy.multi
    const useDynamic = !!(
      this.settings.useDynamicPriceFilter &&
      this.settings.dynamicPriceFilterDeviation &&
      this.settings.dynamicPriceFilterPriceType
    )
    let maxDeals =
      this.settings.maxNumberOfOpenDeals &&
      this.settings.maxNumberOfOpenDeals !== '' &&
      !isNaN(+this.settings.maxNumberOfOpenDeals)
        ? +this.settings.maxNumberOfOpenDeals
        : 1
    if (maxDeals < 0) {
      maxDeals = Infinity
    }
    let maxPerSymbol =
      multi &&
      this.settings.maxDealsPerPair &&
      +this.settings.maxDealsPerPair !== 0 &&
      !isNaN(+this.settings.maxDealsPerPair)
        ? +this.settings.maxDealsPerPair
        : 1
    if (maxPerSymbol < 0) {
      maxPerSymbol = Infinity
    }
    const useSeparateMaxDealsOverAndUnder =
      !this.settings.useMulti &&
      this.settings.useDynamicPriceFilter &&
      this.settings.dynamicPriceFilterDirection ===
        DynamicPriceFilterDirectionEnum.overAndUnder &&
      this.settings.useSeparateMaxDealsOverAndUnder
    const useSeparateMaxDealsOverAndUnderPerSymbol =
      this.settings.useMulti &&
      this.settings.useDynamicPriceFilter &&
      this.settings.dynamicPriceFilterDirection ===
        DynamicPriceFilterDirectionEnum.overAndUnder &&
      this.settings.useSeparateMaxDealsOverAndUnderPerSymbol

    const dealsPerSymbols = Strategy.getDealsCount(undefined, bar.symbol)
    const dealsPerSymbolsClosed = Strategy.getDealsCount('closed', bar.symbol)
    const dealsPerSymbolsOpen = Strategy.getDealsCount('open', bar.symbol)

    let newShift = false
    const openBefore = this.openIds(bar.symbol)
    if (dealsPerSymbols === 0) {
      if ((Strategy.start && bar.time >= Strategy.start) || !Strategy.start) {
        newShift = Strategy.workingShift.length === 0
        if (newShift) {
          this.startWorkingShift(bar.time)
        }
        for (const _ of [...Array(useDynamic ? 1 : maxPerSymbol).keys()]) {
          this.openDeal(bar.close, bar.time, bar.high, bar.low, bar.symbol)
        }
      }
    } else if (
      dealsPerSymbols !== 0 &&
      (dealsPerSymbolsClosed === dealsPerSymbols ||
        dealsPerSymbolsOpen <
          (multi ? maxPerSymbol : useDynamic && maxDeals ? maxDeals : 1) ||
        useSeparateMaxDealsOverAndUnder ||
        useSeparateMaxDealsOverAndUnderPerSymbol)
    ) {
      for (const _ of [...Array(useDynamic ? 1 : maxPerSymbol).keys()]) {
        this.openDeal(bar.close, bar.time, bar.high, bar.low, bar.symbol)
      }
    }
    if (dealsPerSymbolsOpen || newShift) {
      await this.checkDeals(
        checkPortfolio,
        bar,
        (price: number) => {
          this.openDeal(price, bar.time, bar.high, bar.low, bar.symbol)
          if (Strategy.combo) {
            this.checkDeals(false, bar)
          }
        },
        this.openedSince(openBefore, bar.symbol),
      )
    }
    if (newShift) {
      this.checkPortfolio(bar.time, bar.close, bar.symbol)
    }
  }
}

export default ASAPStrategy
