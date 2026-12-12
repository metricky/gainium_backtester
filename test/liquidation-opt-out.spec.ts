import { describe, it } from 'mocha'
import { expect } from 'chai'
import { Strategy } from '../src/dca/strategy/main'
import { StrategyContextManager } from '../src/dca/strategy/context'
import {
  CloseConditionEnum,
  ExchangeEnum,
  ExchangeIntervals,
  OrderSizeTypeEnum,
  PositionSide,
  StartConditionEnum,
  StrategyEnum,
} from '../src/types'
import type { DCABotSettings } from '../src/types'
import { normalise, one, run, wave } from './helpers/singlePositionHarness'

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
