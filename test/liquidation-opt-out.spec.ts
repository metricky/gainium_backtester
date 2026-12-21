import { describe, it } from 'mocha'
import { expect } from 'chai'
import { Strategy } from '../src/dca/strategy/main'
import { StrategyContextManager } from '../src/dca/strategy/context'
import {
  BotMarginTypeEnum,
  BotOrderSideEnum,
  CloseConditionEnum,
  ComboTpBase,
  DCAOrderTypeEnum,
  ExchangeEnum,
  ExchangeIntervals,
  OrderSizeTypeEnum,
  PositionSide,
  StartConditionEnum,
  StrategyEnum,
} from '../src/types'
import type { DCABotSettings } from '../src/types'
import {
  normalise,
  one,
  path,
  run,
  wave,
} from './helpers/singlePositionHarness'

class TestStrategy extends Strategy {
  async test() {}
  async preTest() {}
  async processBar() {}
  processTrade() {}
}

const PAIR = 'TEST_USDT'
let runNo = 0
const make = (
  name: string,
  combo = true,
  short = false,
  settings: Partial<DCABotSettings> = {},
): any => {
  StrategyContextManager.setActiveContext(`liquidation-opt-out-${++runNo}`)
  const bot: any = new TestStrategy({
    combo,
    exchange: ExchangeEnum.binance,
    interval: ExchangeIntervals.oneH,
    userFee: 0,
    prices: [{ symbol: PAIR, price: 100 }],
    balances: [],
    symbols: [
      {
        pair: PAIR,
        exchange: ExchangeEnum.binance,
        baseAsset: { name: 'TEST', minAmount: 0.001, step: 0.001 },
        quoteAsset: { name: 'USDT', minAmount: 1 },
        priceAssetPrecision: 4,
        maxOrders: 200,
      },
    ],
    settings: {
      name,
      pair: [PAIR],
      strategy: short ? StrategyEnum.short : StrategyEnum.long,
      futures: true,
      coinm: false,
      leverage: 1,
      profitCurrency: 'quote',
      orderSizeType: OrderSizeTypeEnum.quote,
      startCondition: StartConditionEnum.ti,
      useTp: true,
      tpPerc: '10',
      useSl: false,
      slPerc: '-10',
      dealCloseCondition: CloseConditionEnum.tp,
      dealCloseConditionSL: CloseConditionEnum.tp,
      indicators: [],
      indicatorGroups: [],
      ...settings,
    },
  } as never)
  bot.getTP = () => [{ price: 100 }]
  return bot
}

const checkLiquidation = (bot: any, short = false) => {
  const position = {
    qty: 1,
    entryPrice: 100,
    liquidationPrice: short ? 110 : 90,
    side: short ? PositionSide.SHORT : PositionSide.LONG,
  }
  Strategy.position.set(PAIR, position as never)
  const original = Strategy.getDeals
  const closes: unknown[][] = []
  Strategy.getDeals = () => [{ id: 'deal' }] as never
  bot.closeDeal = (...args: unknown[]) => closes.push(args)
  bot.processDealCloseFromMap = () => {}
  try {
    bot.checkPosition({
      symbol: PAIR,
      time: 1,
      open: 100,
      close: 100,
      low: 80,
      high: 120,
    })
    return { closes, position: Strategy.position.get(PAIR) }
  } finally {
    Strategy.getDeals = original
  }
}

describe('local DCA/Combo liquidation opt-out with native TTP', () => {
  for (const combo of [true, false]) {
    for (const short of [false, true]) {
      for (const flag of ['', ' | LiqOff=0', ' | LiqOff=1']) {
        it(`${combo ? 'Combo' : 'DCA'} ${short ? 'short' : 'long'} ${flag || 'default'}`, () => {
          const bot = make(`Bot${flag}`, combo, short)
          const disabled = flag.includes('=1')
          const result = checkLiquidation(bot, short)
          expect(result.closes).to.have.length(disabled ? 0 : 1)
          expect(result.position?.qty).to.equal(disabled ? 1 : 0)
          // Opting out must not suppress the ordinary price extrema statistics.
          expect(Strategy.minPrice.get(PAIR)).to.equal(80)
          expect(Strategy.maxPrice.get(PAIR)).to.equal(120)
        })
      }
    }
  }

  for (const combo of [true, false]) {
    it(`${combo ? 'Combo' : 'DCA'} only accepts exact suffix flags; last valid flag wins`, () => {
      for (const [name, disabled] of [
        ['LiqOff=1 normal bot name', false],
        ['Bot | NotLiqOff=1 LiqOff=10', false],
        ['Bot # liqoff=1', true],
        ['Bot | LiqOff=1;LiqOff=0', false],
      ] as const) {
        expect(checkLiquidation(make(name, combo)).closes, name).to.have.length(
          disabled ? 0 : 1,
        )
      }
    })

    it(`${combo ? 'Combo' : 'DCA'} updates LiqOff without changing native TTP or parsing old TTP flags`, () => {
      const bot = make('Bot | LiqOff=1 TTP=0 TTPperc=999', combo, false, {
        trailingTp: true,
        trailingTpPerc: '0.2',
      })
      expect(bot.settings.trailingTp).to.equal(true)
      expect(bot.settings.trailingTpPerc).to.equal('0.2')
      expect(checkLiquidation(bot).closes).to.have.length(0)
      bot.settingsUpdate = { ...bot.settings, name: 'Combo # LiqOff=0 TTP=0' }
      expect(checkLiquidation(bot).closes).to.have.length(1)
      expect(bot.settings.trailingTp).to.equal(true)
      expect(bot.settings.trailingTpPerc).to.equal('0.2')
    })
  }

  it('preserves actual native Combo TTP results with LiqOff and obsolete TTP name flags', async () => {
    const settings = {
      useTp: true,
      tpPerc: '0.5',
      useSl: false,
      useDca: true,
      baseStep: '20',
      baseGridLevels: '20',
      gridLevel: '5',
      trailingTp: true,
      trailingTpPerc: '0.2',
    } as Partial<DCABotSettings>
    const input = {
      name: 'native',
      symbols: [one],
      bars: wave(one.pair, 300),
      combo: true,
      settings,
    }
    const plain = await run(input)
    const flagged = await run({
      ...input,
      settings: { ...settings, name: 'native | LiqOff=1 TTP=0 TTPperc=999' },
    })
    expect(
      plain.deals.filter((d) => d.status === 'closed').length,
    ).to.be.greaterThan(2)
    // Independent runs have fresh order/deal ids; compare all deterministic
    // fields with the same normalisation as upstream's parity tests.
    expect(normalise(JSON.parse(JSON.stringify(flagged.deals)))).to.deep.equal(
      normalise(JSON.parse(JSON.stringify(plain.deals))),
    )
  })
})

// A stop beyond the isolated liquidation threshold remains executable with
// LiqOff=1. The order must close the position and book the actual loss.
describe('leveraged Combo stop loss with liquidation disabled', () => {
  for (const strategy of [StrategyEnum.long, StrategyEnum.short]) {
    const long = strategy === StrategyEnum.long
    const closes = long
      ? [100, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30]
      : [
          100, 100, 105, 110, 115, 120, 125, 130, 135, 140, 145, 150, 155, 160,
          165, 170,
        ]
    for (const slPerc of [-99, -99.9, -100, -150, -200]) {
      for (const userFee of [0, 0.001]) {
        it(`${strategy} closes at ${slPerc}% with fee ${userFee}`, async () => {
          const result = await run({
            name: 'combo-stop-loss',
            symbols: [one],
            bars: path(one.pair, closes),
            combo: true,
            userFee,
            settings: {
              name: 'Combo | LiqOff=1',
              strategy,
              futures: true,
              coinm: false,
              leverage: 5,
              marginType: BotMarginTypeEnum.cross,
              useTp: false,
              useSl: true,
              slPerc: String(slPerc),
              useDca: true,
              baseStep: '20',
              baseGridLevels: '20',
              gridLevel: '5',
            },
          })
          const deal = result.deals[0]
          expect(deal.status).to.equal('closed')
          expect(deal.liquidationPrice).to.be.undefined
          expect(deal.closePrice).to.be.greaterThan(0)
          const closeOrder = deal.filledOrders[deal.filledOrders.length - 1]
          expect(closeOrder.type).to.equal(DCAOrderTypeEnum.tp)
          expect(closeOrder.side).to.equal(
            long ? BotOrderSideEnum.sell : BotOrderSideEnum.buy,
          )
          expect(closeOrder.qty).to.be.greaterThan(0)
          expect(deal.profit.perc).to.be.closeTo(slPerc, 0.1)
          expect(deal.profit.totalUsd).to.be.lessThan(0)
        })
      }
    }
  }
})

// A reduce-only futures exit can be smaller than the opening notional minimum.
describe('Combo futures stop loss below the opening notional minimum', () => {
  for (const exchange of [
    ExchangeEnum.binanceUsdm,
    ExchangeEnum.paperBinanceUsdm,
    ExchangeEnum.bybitUsdm,
    ExchangeEnum.paperBybitUsdm,
  ]) {
    for (const slPerc of [-99, -100, -160]) {
      it(`${exchange} closes the entire small long position at ${slPerc}%`, async () => {
        const minNotional = 5
        const symbol = {
          ...one,
          exchange,
          quoteAsset: { ...one.quoteAsset, minAmount: minNotional },
        }
        const result = await run({
          name: 'small-combo-stop-loss',
          symbols: [symbol],
          bars: path(symbol.pair, [100, 100, 99, 98, 97, 96, 95, 94]),
          combo: true,
          userFee: 0,
          settings: {
            name: 'Combo | LiqOff=1',
            strategy: StrategyEnum.long,
            futures: true,
            coinm: false,
            leverage: 50,
            marginType: BotMarginTypeEnum.cross,
            useTp: false,
            useSl: true,
            slPerc: String(slPerc),
            useDca: false,
            baseOrderSize: '5',
            orderSize: '5',
            baseStep: '1',
            baseGridLevels: '1',
            gridLevel: '1',
            comboTpBase: ComboTpBase.filled,
          },
        })
        const deal = result.deals[0]
        expect(deal.status).to.equal('closed')
        expect(deal.liquidationPrice).to.be.undefined
        const entryOrder = deal.filledOrders[0]
        const closeOrder = deal.filledOrders[deal.filledOrders.length - 1]
        expect(closeOrder.type).to.equal(DCAOrderTypeEnum.tp)
        expect(closeOrder.side).to.equal(BotOrderSideEnum.sell)
        if (
          typeof entryOrder.qty !== 'number' ||
          typeof closeOrder.qty !== 'number'
        ) {
          throw new Error('Expected quantities on both the entry and closing fill')
        }
        expect(closeOrder.qty).to.be.closeTo(entryOrder.qty, 1e-10)
        expect(closeOrder.qty).to.be.greaterThan(0)
        expect(closeOrder.qty * closeOrder.price).to.be.lessThan(minNotional)
        expect(deal.profit.perc).to.be.closeTo(slPerc, 0.1)
        expect(deal.profit.totalUsd).to.be.lessThan(0)
      })
    }
  }
})
