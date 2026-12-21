import { describe, it } from 'mocha'
import { expect } from 'chai'

import DCABacktesting from '../src/dca'
import { StrategyContextManager } from '../src/dca/strategy/context'
import { ExchangeEnum, ExchangeIntervals, StrategyEnum } from '../src/types'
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
 * Aster spot is Binance-spot shaped. The engine has no exchange branch, so an
 * `aster` spot DCA run must give exactly the result of the same run on
 * `binance` when fees, symbols and bars are equal.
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
  StrategyContextManager.setActiveContext(`aster-spot-parity-${++runNo}`)
  const s = symbol(exchange)
  const bt = new DCABacktesting({
    exchange,
    symbols: [s],
    interval: ExchangeIntervals.oneH,
    userFee: 0.001,
    prices: [{ symbol: s.pair, price: 100 }],
    balances: [{ asset: 'USDT', free: '1000000', locked: '0' }] as never,
    from: FROM,
    to: FROM + bars.length * HOUR,
    combo: false,
    settings: {
      ...base,
      pair: [s.pair],
      strategy,
      futures: false,
      coinm: false,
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
      /"(aster|binance)"/g,
      '"<exchange>"',
    ),
  )

describe('aster spot DCA', () => {
  it('lists aster and paperAster in the exchange enum', () => {
    expect(ExchangeEnum.aster).to.equal('aster')
    expect(ExchangeEnum.paperAster).to.equal('paperAster')
  })

  for (const strategy of [StrategyEnum.long]) {
    it(`a ${strategy} run equals the binance run at equal fees`, async () => {
      const aster = await runOn(ExchangeEnum.aster, strategy)
      const binance = await runOn(ExchangeEnum.binance, strategy)
      // the run must actually trade, or the comparison proves nothing
      expect(aster.deals.length).to.be.greaterThan(1)
      expect(
        aster.deals.filter((d) => d.status === 'closed').length,
      ).to.be.greaterThan(0)
      expect(comparable(aster)).to.deep.equal(comparable(binance))
    })
  }

  it('a paperAster run equals the aster run', async () => {
    const live = await runOn(ExchangeEnum.aster, StrategyEnum.long)
    const paper = await runOn(ExchangeEnum.paperAster, StrategyEnum.long)
    const blank = (r: DCABacktestingResult) =>
      JSON.parse(
        JSON.stringify(normalise(JSON.parse(JSON.stringify(r)))).replace(
          /"(paperAster|aster)"/g,
          '"<exchange>"',
        ),
      )
    expect(blank(paper)).to.deep.equal(blank(live))
  })
})
