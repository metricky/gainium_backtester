import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import { StrategyContextManager } from '../src/dca/strategy/context'
import {
  BotMarginTypeEnum,
  ExchangeEnum,
  ExchangeIntervals,
  StrategyEnum,
} from '../src/types'
import type {
  DCABacktestingResult,
  DCABotSettings,
  Symbols,
} from '../src/types'
import {
  FROM,
  HOUR,
  base,
  normalise,
  wave,
} from './helpers/singlePositionHarness'

/**
 * Aster USDⓈ-M perps are Binance-futures shaped. The engine has no exchange
 * branch, so an `asterUsdm` futures DCA run must give exactly the result of
 * the same run on `binanceUsdm` when fees, symbols and bars are equal.
 */

const symbol = (exchange: ExchangeEnum): Symbols => ({
  pair: 'BTCUSDT',
  exchange,
  baseAsset: { name: 'BTC', minAmount: 0.001, maxAmount: 1e6, step: 0.001 },
  quoteAsset: { name: 'USDT', minAmount: 5 },
  maxOrders: 200,
  priceAssetPrecision: 2,
})

const bars = wave('BTCUSDT', 600, 0, 100)

let runNo = 0
const runOn = async (
  exchange: ExchangeEnum,
  strategy: StrategyEnum,
): Promise<DCABacktestingResult> => {
  StrategyContextManager.setActiveContext(`aster-parity-${++runNo}`)
  const s = symbol(exchange)
  const bt = new DCABacktesting({
    exchange,
    symbols: [s],
    interval: ExchangeIntervals.oneH,
    userFee: 0.0004,
    prices: [{ symbol: s.pair, price: 100 }],
    balances: [{ asset: 'USDT', free: '1000000', locked: '0' }] as never,
    from: FROM,
    to: FROM + bars.length * HOUR,
    combo: false,
    settings: {
      ...base,
      pair: [s.pair],
      strategy,
      futures: true,
      coinm: false,
      marginType: BotMarginTypeEnum.cross,
      leverage: 5,
      maxNumberOfOpenDeals: '1',
    } as unknown as DCABotSettings,
    fullResult: true,
  } as never)
  const r = (await bt.test([
    { bar: bars, interval: ExchangeIntervals.oneH },
  ])) as DCABacktestingResult
  r.deals.sort((a, b) => a.startTime - b.startTime)
  return r
}

/** Normalised result with the exchange id itself blanked out. */
const comparable = (r: DCABacktestingResult) =>
  JSON.parse(
    JSON.stringify(normalise(JSON.parse(JSON.stringify(r)))).replace(
      /"(asterUsdm|binanceUsdm)"/g,
      '"<exchange>"',
    ),
  )

describe('asterUsdm futures DCA (spec 431)', () => {
  it('lists asterUsdm and paperAsterUsdm in the exchange enum', () => {
    expect(ExchangeEnum.asterUsdm).to.equal('asterUsdm')
    expect(ExchangeEnum.paperAsterUsdm).to.equal('paperAsterUsdm')
  })

  for (const strategy of [StrategyEnum.long, StrategyEnum.short]) {
    it(`a ${strategy} run equals the binanceUsdm run at equal fees`, async () => {
      const aster = await runOn(ExchangeEnum.asterUsdm, strategy)
      const binance = await runOn(ExchangeEnum.binanceUsdm, strategy)
      // the run must actually trade, or the comparison proves nothing
      expect(aster.deals.length).to.be.greaterThan(1)
      expect(
        aster.deals.filter((d) => d.status === 'closed').length,
      ).to.be.greaterThan(0)
      expect(comparable(aster)).to.deep.equal(comparable(binance))
    })
  }

  it('a paperAsterUsdm run equals the asterUsdm run', async () => {
    const live = await runOn(ExchangeEnum.asterUsdm, StrategyEnum.long)
    const paper = await runOn(ExchangeEnum.paperAsterUsdm, StrategyEnum.long)
    const blank = (r: DCABacktestingResult) =>
      JSON.parse(
        JSON.stringify(normalise(JSON.parse(JSON.stringify(r)))).replace(
          /"(paperAsterUsdm|asterUsdm)"/g,
          '"<exchange>"',
        ),
      )
    expect(blank(paper)).to.deep.equal(blank(live))
  })
})
