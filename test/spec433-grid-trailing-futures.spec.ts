import { describe, it } from 'mocha'
import { expect } from 'chai'

import GRIDBacktesting from '../src/grid'
import {
  GRID_TRAILING_RETRY_MS,
  applyGridTrailingPlan,
  gridTrailingDownMaxExtra,
  gridTrailingIneligible,
  gridTrailingStopLossAfter,
  initGridTrailingState,
  planGridTrailing,
  type GridTrailingSettings,
} from '../src/helper/gridTrailing'
import { ExchangeEnum, ExchangeIntervals } from '../src/types'
import type { FullBar, Settings, Symbols } from '../src/types'

/** main-app spec 433 — grid trailing on futures grids: shift, never extend. */

const fut: GridTrailingSettings = {
  lowPrice: 100,
  topPrice: 110,
  levels: 10,
  budget: 1000,
  gridType: 'arithmetic',
  orderFixedIn: 'quote',
  futures: true,
  futuresStrategy: 'LONG',
  trailingUp: true,
  trailingUpLimit: 130,
  trailingDown: true,
  trailingDownLimit: 90,
}
const T = 1_800_000_000_000

describe('spec 433 — planner', () => {
  it('shifts down one step once price is a full step below the low', () => {
    const st = initGridTrailingState(fut, 100)
    expect(
      planGridTrailing({ settings: fut, state: st, price: 99.5, now: T }).kind,
    ).to.equal('none')
    const p = planGridTrailing({ settings: fut, state: st, price: 99, now: T })
    expect(p).to.deep.equal({
      kind: 'downShift',
      newLow: 99,
      newTop: 109,
      placePrice: 99,
    })
    const a = applyGridTrailingPlan(fut, st, p, T)
    expect(a.settings).to.deep.equal({ lowPrice: 99, topPrice: 109 })
    expect(a.state.movesDown).to.equal(1)
    expect(a.state.levelsAddedDown).to.equal(0)
    expect(a.state.extraQuote).to.equal(0)
  })

  it('moves up the same way as spot, for every strategy', () => {
    for (const futuresStrategy of ['LONG', 'SHORT', 'NEUTRAL']) {
      const s = { ...fut, futuresStrategy }
      expect(
        planGridTrailing({ settings: s, state: null, price: 111, now: T }),
      ).to.deep.equal({ kind: 'up', newLow: 101, newTop: 111, placePrice: 110 })
    }
  })

  it('needs a down limit and stops there', () => {
    expect(
      planGridTrailing({
        settings: { ...fut, trailingDownLimit: null },
        state: null,
        price: 90,
        now: T,
      }),
    ).to.include({ kind: 'stop', dir: 'down', reason: 'limit' })
    expect(
      planGridTrailing({
        settings: { ...fut, lowPrice: 90.5, topPrice: 100.5 },
        state: null,
        price: 80,
        now: T,
      }),
    ).to.include({ kind: 'stop', dir: 'down', reason: 'limit' })
  })

  it('allows base-sized linear futures grids, never COIN-M', () => {
    expect(
      gridTrailingIneligible({ futures: true, orderFixedIn: 'base' }),
    ).to.equal(null)
    expect(gridTrailingIneligible({ futures: true, coinm: true })).to.be.a(
      'string',
    )
  })

  it('never offers extra funds on futures', () => {
    expect(gridTrailingDownMaxExtra(fut, 100)).to.deep.equal({
      levels: 0,
      quote: 0,
    })
  })

  it('waits 15 min after a leverage pause, in that direction only', () => {
    const st = {
      ...initGridTrailingState(fut, 100),
      stopped: { dir: 'up' as const, reason: 'leverage' as const, at: T },
    }
    expect(
      planGridTrailing({ settings: fut, state: st, price: 112, now: T + 1 })
        .kind,
    ).to.equal('none')
    expect(
      planGridTrailing({
        settings: fut,
        state: st,
        price: 112,
        now: T + GRID_TRAILING_RETRY_MS,
      }).kind,
    ).to.equal('up')
    expect(
      planGridTrailing({ settings: fut, state: st, price: 98, now: T + 1 })
        .kind,
    ).to.equal('downShift')
  })

  it('moves the price stop loss only when one direction is on', () => {
    const sl = { sl: true, slCondition: 'priceReached', slLowPrice: 95 }
    const up = {
      kind: 'up',
      newLow: 101,
      newTop: 111,
      placePrice: 110,
    } as const
    const down = {
      kind: 'downShift',
      newLow: 99,
      newTop: 109,
      placePrice: 99,
    } as const
    // both on: never
    expect(gridTrailingStopLossAfter({ ...fut, ...sl }, up)).to.equal(null)
    const upOnly = { ...fut, ...sl, trailingDown: false }
    expect(gridTrailingStopLossAfter(upOnly, up)).to.equal(96)
    // LONG: the stop below never follows a down move
    const downOnly = { ...fut, ...sl, trailingUp: false }
    expect(gridTrailingStopLossAfter(downOnly, down)).to.equal(null)
    // SHORT: the stop above follows a down move, not an up move
    const short = {
      ...fut,
      futuresStrategy: 'SHORT',
      sl: true,
      slCondition: 'priceReached',
      slLowPrice: 120,
    }
    expect(
      gridTrailingStopLossAfter({ ...short, trailingUp: false }, down),
    ).to.equal(119)
    expect(
      gridTrailingStopLossAfter({ ...short, trailingDown: false }, up),
    ).to.equal(null)
    // value-changed stops and spot grids never move
    expect(
      gridTrailingStopLossAfter({ ...upOnly, slCondition: 'valueChanged' }, up),
    ).to.equal(null)
    expect(
      gridTrailingStopLossAfter({ ...upOnly, futures: false }, up),
    ).to.equal(null)
  })
})

// ---------------------------------------------------------------------------

const PAIR = 'TSTUSDT'
const symbol: Symbols = {
  pair: PAIR,
  exchange: ExchangeEnum.binanceUsdm,
  baseAsset: { minAmount: 0.0001, maxAmount: 1e9, step: 0.0001, name: 'TST' },
  quoteAsset: { minAmount: 1, name: 'USDT' },
  maxOrders: 200,
  priceAssetPrecision: 2,
} as never

const gridSettings = {
  pair: PAIR,
  name: 'trail-futures',
  topPrice: 110,
  lowPrice: 100,
  levels: 10,
  gridStep: 1,
  budget: 1000,
  useOrderInAdvance: false,
  prioritize: 'level',
  profitCurrency: 'quote',
  orderFixedIn: 'base',
  sellDisplacement: 0,
  gridType: 'arithmetic',
  strategy: 'LONG',
  newProfit: true,
  futures: true,
  futuresStrategy: 'LONG',
  leverage: 3,
  marginType: 'cross',
}

const MIN = 60_000
const series = (path: number[]): FullBar[] =>
  path.map((p, i) => {
    const prev = i === 0 ? p : path[i - 1]
    return {
      open: prev,
      high: Math.max(p, prev),
      low: Math.min(p, prev),
      close: p,
      volume: 1000,
      time: T + i * MIN,
      symbol: PAIR,
    } as FullBar
  })

type Res = {
  trailing?: {
    movesUp: number
    movesDown: number
    levelsAddedDown: number
    extraQuote: number
    moves: { dir: string; low: number; top: number; levels: number }[]
    stopped: null | { dir: string; reason: string }
  }
  orders: { price: number; side: string; qty?: number; origQty?: number }[]
  financial: Record<string, string | number>
}

async function run(path: number[], over: Record<string, unknown> = {}) {
  const settings = { ...gridSettings, ...over }
  const bt = new GRIDBacktesting({
    exchange: ExchangeEnum.binanceUsdm,
    symbols: [symbol],
    interval: ExchangeIntervals.oneM,
    userFee: 0.0004,
    prices: [{ symbol: PAIR, price: path[path.length - 1] }],
    settings: settings as unknown as Settings,
    fullResult: true,
  } as never)
  return (await bt.test(series(path))) as never as Res
}

const ramp = (from: number, to: number, step: number) => {
  const out: number[] = []
  for (let p = from; step > 0 ? p <= to : p >= to; p += step)
    out.push(+p.toFixed(2))
  return out
}

describe('spec 433 — futures grid backtest', () => {
  for (const futuresStrategy of ['LONG', 'SHORT', 'NEUTRAL']) {
    it(`${futuresStrategy}: shifts down a falling market with a constant size, to the limit`, async () => {
      const path = [...ramp(105, 90, -0.5), ...Array(10).fill(90)]
      const off = await run(path, { futuresStrategy })
      const on = await run(path, {
        futuresStrategy,
        trailingDown: true,
        trailingDownLimit: 96,
      })
      const t = on.trailing!
      expect(t.movesDown).to.equal(4)
      expect(t.levelsAddedDown).to.equal(0)
      expect(t.extraQuote).to.equal(0)
      expect(t.moves.every((m) => m.levels === 10)).to.equal(true)
      expect(
        t.moves.every((m) => Math.abs(m.top - m.low - 10) < 1e-6),
      ).to.equal(true)
      expect(t.stopped).to.include({ dir: 'down', reason: 'limit' })
      // a shift adds no capital: same investment as without trailing
      expect(+on.financial.initialBalances).to.be.closeTo(
        +off.financial.initialBalances,
        1e-6,
      )
      expect(on.orders.length).to.equal(off.orders.length)
      // every level keeps the base quantity it started with
      const qtys = new Set(on.orders.map((o) => +(o.qty ?? o.origQty ?? 0)))
      expect(qtys.size).to.equal(1)
    })

    it(`${futuresStrategy}: shifts up a rally with a constant size`, async () => {
      const path = [...ramp(105, 120, 0.5), ...Array(10).fill(120)]
      const on = await run(path, {
        futuresStrategy,
        trailingUp: true,
        trailingUpLimit: 200,
      })
      const t = on.trailing!
      expect(t.movesUp).to.be.greaterThan(5)
      expect(t.moves.every((m) => m.levels === 10)).to.equal(true)
    })
  }
})
