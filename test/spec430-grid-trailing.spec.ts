import { describe, it } from 'mocha'
import { expect } from 'chai'

import GRIDBacktesting from '../src/grid'
import {
  GRID_TRAILING_COOLDOWN_MS,
  applyGridTrailingPlan,
  gridTrailingDownMaxExtra,
  gridTrailingIneligible,
  initGridTrailingState,
  planGridTrailing,
  type GridTrailingSettings,
} from '../src/helper/gridTrailing'
import { ExchangeEnum, ExchangeIntervals } from '../src/types'
import type { FullBar, Settings, Symbols } from '../src/types'

/** main-app spec 430 — grid trailing up / trailing down. */

const base: GridTrailingSettings = {
  lowPrice: 100,
  topPrice: 110,
  levels: 10,
  budget: 1000,
  gridType: 'arithmetic',
  orderFixedIn: 'quote',
  strategy: 'LONG',
  trailingUp: true,
  trailingDown: true,
  trailingDownLimit: 95,
}
const T = 1_800_000_000_000

describe('spec 430 — planner', () => {
  it('moves up one step when price is a full step above the top', () => {
    const st = initGridTrailingState(base, 100)
    expect(
      planGridTrailing({ settings: base, state: st, price: 110.5, now: T })
        .kind,
    ).to.equal('none')
    const p = planGridTrailing({
      settings: base,
      state: st,
      price: 111,
      now: T,
    })
    expect(p).to.deep.equal({
      kind: 'up',
      newLow: 101,
      newTop: 111,
      placePrice: 110,
    })
  })

  it('keeps the geometric step on a move up and on an extension down', () => {
    const g: GridTrailingSettings = {
      ...base,
      gridType: 'geometric',
      lowPrice: 100,
      topPrice: 200,
      levels: 4,
    }
    const r = 2 ** (1 / 4)
    const st = initGridTrailingState(g, 100)
    const up = planGridTrailing({
      settings: g,
      state: st,
      price: 200 * r + 1,
      now: T,
    })
    expect(up.kind).to.equal('up')
    if (up.kind !== 'up') return
    expect(up.newTop).to.be.closeTo(200 * r, 1e-9)
    expect(up.newLow).to.be.closeTo(100 * r, 1e-9)
    const g2 = { ...g, trailingDownLimit: 50 }
    const down = planGridTrailing({
      settings: g2,
      state: st,
      price: 99,
      now: T,
    })
    expect(down.kind).to.equal('down')
    if (down.kind !== 'down') return
    const after = applyGridTrailingPlan(g2, st, down, T).settings
    const ratio =
      (200 / (after.lowPrice as number)) ** (1 / (after.levels as number))
    expect(ratio).to.be.closeTo(r, 1e-12)
  })

  it('waits for the cooldown between moves', () => {
    const st = { ...initGridTrailingState(base, 100), lastMoveAt: T }
    expect(
      planGridTrailing({
        settings: base,
        state: st,
        price: 120,
        now: T + GRID_TRAILING_COOLDOWN_MS - 1,
      }).kind,
    ).to.equal('none')
    expect(
      planGridTrailing({
        settings: base,
        state: st,
        price: 120,
        now: T + GRID_TRAILING_COOLDOWN_MS,
      }).kind,
    ).to.equal('up')
  })

  it('stops at the trailing up limit, once', () => {
    const s = { ...base, trailingUpLimit: 110.5 }
    const st = initGridTrailingState(s, 100)
    const p = planGridTrailing({ settings: s, state: st, price: 115, now: T })
    expect(p).to.deep.equal({ kind: 'stop', dir: 'up', reason: 'limit' })
    const after = applyGridTrailingPlan(s, st, p, T).state
    expect(
      planGridTrailing({
        settings: s,
        state: after,
        price: 115,
        now: T + 120_000,
      }).kind,
    ).to.equal('none')
  })

  it('extends down with one level of extra quote, never below the floor', () => {
    const st = initGridTrailingState(base, 100)
    const p = planGridTrailing({
      settings: base,
      state: st,
      price: 99.5,
      now: T,
    })
    expect(p).to.deep.equal({
      kind: 'down',
      newLow: 99,
      newLevels: 11,
      addedQuote: 100,
      placePrice: 99,
    })
    const a = applyGridTrailingPlan(base, st, p, T)
    expect(a.settings).to.deep.equal({ lowPrice: 99, levels: 11, budget: 1100 })
    expect(a.state.extraQuote).to.equal(100)
    const atFloor = { ...base, lowPrice: 95 }
    expect(
      planGridTrailing({ settings: atFloor, state: st, price: 94, now: T })
        .kind,
    ).to.equal('stop')
  })

  it('estimates the most extra quote trailing down can use', () => {
    expect(gridTrailingDownMaxExtra(base, 100)).to.deep.equal({
      levels: 5,
      quote: 500,
    })
  })

  it('refuses spot short, COIN-M and base-fixed grids', () => {
    expect(gridTrailingIneligible({ futures: true })).to.equal(null)
    expect(gridTrailingIneligible({ futures: true, coinm: true })).to.be.a(
      'string',
    )
    expect(gridTrailingIneligible({ strategy: 'SHORT' })).to.be.a('string')
    expect(gridTrailingIneligible({ orderFixedIn: 'base' })).to.be.a('string')
    expect(
      gridTrailingIneligible({ strategy: 'LONG', orderFixedIn: 'quote' }),
    ).to.equal(null)
    expect(
      planGridTrailing({
        settings: { ...base, orderFixedIn: 'base' },
        state: null,
        price: 200,
        now: T,
      }).kind,
    ).to.equal('none')
  })
})

// ---------------------------------------------------------------------------

const PAIR = 'TSTUSDT'
const symbol: Symbols = {
  pair: PAIR,
  exchange: ExchangeEnum.binance,
  baseAsset: { minAmount: 0.0001, maxAmount: 1e9, step: 0.0001, name: 'TST' },
  quoteAsset: { minAmount: 1, name: 'USDT' },
  maxOrders: 200,
  priceAssetPrecision: 2,
} as never

const gridSettings = {
  pair: PAIR,
  name: 'trail',
  topPrice: 110,
  lowPrice: 100,
  levels: 10,
  gridStep: 1,
  budget: 1000,
  useOrderInAdvance: false,
  prioritize: 'level',
  profitCurrency: 'quote',
  orderFixedIn: 'quote',
  sellDisplacement: 0,
  gridType: 'arithmetic',
  strategy: 'LONG',
  newProfit: true,
  futures: false,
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
    levelsAddedDown: number
    extraQuote: number
    moves: { dir: string; low: number; top: number; levels: number }[]
    stopped: null | { dir: string; reason: string }
  }
  orders: { price: number; side: string }[]
  financial: Record<string, string | number>
}

async function run(path: number[], over: Record<string, unknown> = {}) {
  const bars = series(path)
  const settings = { ...gridSettings, ...over }
  const bt = new GRIDBacktesting({
    exchange: ExchangeEnum.binance,
    symbols: [symbol],
    interval: ExchangeIntervals.oneM,
    userFee: 0.001,
    prices: [{ symbol: PAIR, price: path[path.length - 1] }],
    settings: settings as unknown as Settings,
    fullResult: true,
  } as never)
  const result = (await bt.test(bars)) as never as Res
  return { result, settings }
}

const ramp = (from: number, to: number, step: number) => {
  const out: number[] = []
  for (let p = from; step > 0 ? p <= to : p >= to; p += step)
    out.push(+p.toFixed(2))
  return out
}

describe('spec 430 — grid backtest', () => {
  it('trails up a steady rally one step at a time with a constant level count', async () => {
    const path = [...ramp(105, 120, 0.5), ...Array(20).fill(120)]
    const { result, settings } = await run(path, { trailingUp: true })
    const t = result.trailing!
    expect(t.movesUp).to.be.greaterThan(5)
    expect(t.moves.every((m) => m.levels === 10)).to.equal(true)
    const last = t.moves[t.moves.length - 1]
    expect(last.top - last.low).to.be.closeTo(10, 1e-6)
    // the input settings object is never written to
    expect(settings.topPrice).to.equal(110)
    // only buys rest when price is above the grid
    expect(result.orders.filter((o) => o.side === 'SELL')).to.have.lengthOf(0)
    expect(result.orders.filter((o) => o.side === 'BUY').length).to.equal(10)
  })

  it('does nothing when trailing is off', async () => {
    const path = [...ramp(105, 120, 0.5)]
    const { result } = await run(path)
    expect(result.trailing).to.equal(undefined)
  })

  it('extends down to the floor and counts the extra funds as investment, not P&L', async () => {
    const path = [...ramp(105, 90, -0.5), ...Array(10).fill(90)]
    const off = (await run(path)).result
    const on = (await run(path, { trailingDown: true, trailingDownLimit: 96 }))
      .result
    const t = on.trailing!
    expect(t.levelsAddedDown).to.equal(4)
    expect(t.stopped).to.include({ dir: 'down', reason: 'limit' })
    expect(t.extraQuote).to.be.greaterThan(0)
    const init = (r: Res) => +r.financial.initialBalances
    expect(init(on) - init(off)).to.be.closeTo(
      t.extraQuote,
      t.extraQuote * 0.05,
    )
  })
})
