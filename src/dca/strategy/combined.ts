import { Strategy, StrategyInterface } from './main'

import type { StrategyInput } from './main'

import type { ExchangeIntervals, FullBar, TradeResponse } from '../../types'

import { timeIntervalMap, DirName } from '../../types'
import { StrategyContextManager } from './context'
import type { IndicatorSourceSeries } from '../../helper/indicatorSource'

let getFileLinesSync: (
  file: string,
  encoding: BufferEncoding,
) => Generator<string, void, unknown> | undefined

if (typeof window === 'undefined') {
  getFileLinesSync = function* (filename: string, encoding: BufferEncoding) {
    const fs = require('fs')
    const string_decoder = require('string_decoder')
    const fd = fs.openSync(filename, 'r')
    const buf = Buffer.allocUnsafe(32768)
    let pos = 0
    const decoder = new string_decoder.StringDecoder(encoding || 'UTF8')
    let lineStart = ''

    while (true) {
      // Read buffer
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, pos)
      pos += bytesRead

      // Decode string
      let str
      if (bytesRead < buf.length)
        str = lineStart + decoder.end(buf.subarray(0, bytesRead))
      else str = lineStart + decoder.write(buf)

      // Split into lines and yield the complete ones
      const lines = str.split(/\r?\n/)
      for (let i = 0; i < lines.length - 1; i++) {
        yield lines[i]
      }

      // The last line is the start of the first line in the next chunk
      lineStart = lines[lines.length - 1]

      // quit if eof
      if (bytesRead < buf.length) break
    }

    // Final line
    yield lineStart

    fs.closeSync(fd)
  }
} else {
  getFileLinesSync = function* (_filename: string, _encoding: BufferEncoding) {
    console.warn('File operations are not supported in browser environment')
    return
  }
}

/**
 * The file loop is one long run of awaits that never leaves the microtask
 * queue, so it hands the event loop back to the host now and then: timers,
 * I/O and messages of the host are served and a `stop` set from outside is
 * seen. A pause after every bar costs a timer tick (1 ms or more) per bar,
 * which adds up to far more than the run itself; one pause per
 * `FILE_LOOP_PAUSE_EVERY` bars keeps the host responsive at no measurable
 * cost. `setImmediate` where the runtime has it, a zero timer elsewhere.
 * The pause does not take part in the calculation.
 */
const FILE_LOOP_PAUSE_EVERY = 1000

const pauseFileLoop: () => Promise<void> =
  typeof setImmediate === 'function'
    ? () => new Promise((resolve) => setImmediate(resolve))
    : () => new Promise((resolve) => setTimeout(resolve, 0))

class CombinedStrategy extends Strategy implements StrategyInterface {
  private strategies: StrategyInterface[] = []

  private i = 0

  private total = 0

  private step = 0

  private fileName

  constructor(
    input: StrategyInput,
    fileName: string,
    ...strategies: ((args: StrategyInput) => StrategyInterface)[]
  ) {
    Strategy.resetData()
    super(input)
    // 1.8.0: set after the reset; undefined (the default) keeps every hook off
    Strategy.hooks = input.hooks
    this.strategies = strategies.map((s) => s(input))
    Strategy.fullResult = input.fullResult
    Strategy.useFile = input.useFile && typeof window === 'undefined'
    this.fileName = fileName
  }

  public async test(
    _start: number,
    end: number,
    updateProgress?: (value: number, text: string) => void,
    total?: number,
  ): Promise<void> {
    const data = [...Strategy.data].sort(
      (a, b) => timeIntervalMap[a.interval] - timeIntervalMap[b.interval],
    )
    const [lowest] = data
    if (!lowest) {
      return
    }
    const start = Strategy.start || _start
    let step = start !== 0 && end !== 0 ? (end - start) / 100 : 0
    if (step < timeIntervalMap[lowest.interval]) {
      step = timeIntervalMap[lowest.interval]
    }
    const current: Map<string, number> = new Map()
    Strategy.lowestInterval = lowest.interval
    Strategy.interval = lowest.interval
    await this.preTest()
    const last: Map<string, FullBar> = new Map()
    if (Strategy.useFile) {
      const fs = require('fs')
      const path = require('path')
      const dir = path.join(__dirname, `../../${DirName}`)
      const file = `${dir}/${this.fileName}.csv`
      if (fs.existsSync(dir) && fs.existsSync(file)) {
        const size =
          total ||
          ((end - start) / timeIntervalMap[lowest.interval]) *
            this.settings.pair.length
        const _data = getFileLinesSync(file, 'utf-8')
        if (_data) {
          let processed = 0
          for (const d of _data) {
            if (this._stop) {
              return
            }
            if (d === 'o;h;l;c;v;t;s;i' || !d) {
              continue
            }
            const [open, high, low, close, volume, time, symbol, interval] =
              d.split(';')
            const bar = {
              open: +open,
              high: +high,
              low: +low,
              close: +close,
              volume: +volume,
              time: +time,
              symbol: symbol,
              interval: interval as ExchangeIntervals,
            }
            const _current = current.get(bar.symbol) || start
            const checkPortfolio =
              Strategy.lowestInterval === bar.interval &&
              (_current === start || bar.time >= _current)
            if (checkPortfolio) {
              current.set(bar.symbol, _current + step)
            }
            await this.processBar(
              checkPortfolio,
              bar,
              bar.interval as ExchangeIntervals,
              updateProgress,
              size,
            )
            if (Strategy.lowestInterval === bar.interval) {
              last.set(bar.symbol, bar)
            }
            if (++processed % FILE_LOOP_PAUSE_EVERY === 0) {
              await pauseFileLoop()
            }
          }
          for (const b of last.values()) {
            if (Strategy.portfolio.has(b.time)) {
              continue
            }
            this.checkPortfolio(b.time, b.close, b.symbol)
            await new Promise((resolve) => setTimeout(resolve, 0))
          }
          return
        }
      }
    }
    for (const b of lowest.bar) {
      if (this._stop) {
        return
      }
      const _current = current.get(b.symbol) || start
      const checkPortfolio = _current === start || b.time >= _current
      if (checkPortfolio) {
        current.set(b.symbol, _current + step)
      }
      last.set(b.symbol, b)
      await this.processBar(
        checkPortfolio,
        b,
        lowest.interval,
        updateProgress,
        lowest.bar.length,
      )
    }
    for (const b of last.values()) {
      if (Strategy.portfolio.has(b.time)) {
        continue
      }
      this.checkPortfolio(b.time, b.close, b.symbol)
    }
  }

  public async preTest(): Promise<void> {
    for (const s of this.strategies) {
      if (this._stop) {
        return
      }
      await s.preTest()
    }
  }

  public async processBar(
    checkPortfolio: boolean,
    b: FullBar,
    interval: ExchangeIntervals,
    updateProgress?: (value: number, text: string) => void,
    _size?: number,
  ): Promise<void> {
    if (Strategy.hooks) {
      this.beforeHostBar(b, interval)
    }
    Strategy.lastPrice.set(b.symbol, b.close)
    // spec 019: a lowest-interval bar's equity counts toward the drawdown
    // (a host-driven bar comes without an interval)
    Strategy.equityBarKey =
      !interval || interval === Strategy.lowestInterval
        ? `${b.symbol}-${b.time}`
        : ''
    if (interval === Strategy.lowestInterval) {
      const size = _size || Strategy?.data?.[0]?.bar?.length || 0
      if (this.step === 0 && this.total === 0 && updateProgress) {
        updateProgress(
          0,
          `Processing candle on ${new Date(b.time).toUTCString()}`,
        )
      }
      if (size !== 0 && updateProgress) {
        if (this.step === 0) {
          this.step = Math.floor(size * 0.03)
        }
        if (this.total === 0) {
          this.total = size
        }

        if (this.math.remainder(this.i, this.step) === 0) {
          await new Promise((resolve) => setTimeout(resolve, 15))
          updateProgress(
            this.i / this.total,
            `Processing ${b.symbol} candle on ${new Date(
              b.time,
            ).toUTCString()}`,
          )
        }
        this.i++
      }
    }
    // spec 022: a stop-bot signal for this bar is known before the start
    // strategies run
    for (const s of this.strategies) {
      s.beforeBar?.(b, interval)
    }
    for (const s of this.strategies) {
      if (this._stop) {
        return
      }
      await s.processBar(checkPortfolio, b, interval)
    }
    // spec 408 §4.1: a trailing base order moves after the bar was processed,
    // on the lowest interval only (a controlled-mode bar comes without one)
    if (
      Strategy.trailEntries.size &&
      (!interval || interval === Strategy.lowestInterval)
    ) {
      this.advanceTrailEntries(b)
    }
  }

  /**
   * 1.8.0 — before the engine moves to a later bar, tell the host that every
   * bar of the lowest interval at the previous time is done (`afterBar`).
   */
  private beforeHostBar(b: FullBar, interval: ExchangeIntervals): void {
    const ctx = StrategyContextManager.getActiveContext()
    const afterBar = Strategy.hooks?.afterBar
    if (
      afterBar &&
      b.time > ctx.hookBarTime &&
      ctx.hookBarTime >= 0 &&
      ctx.hookAfterBarTime < ctx.hookBarTime
    ) {
      ctx.hookAfterBarTime = ctx.hookBarTime
      try {
        afterBar({
          time: ctx.hookBarTime,
          interval: Strategy.lowestInterval ?? interval,
        })
      } catch {
        // a failing host must not stop the backtest
      }
    }
    if (
      interval === (Strategy.lowestInterval ?? interval) &&
      b.time > ctx.hookBarTime
    ) {
      ctx.hookBarTime = b.time
    }
  }

  public passTradeCandleData(
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ) {
    this.processTrade(trade, candles)
  }

  public processTrade(
    trade: TradeResponse,
    candles: { candle: FullBar[] | null; interval: ExchangeIntervals }[],
  ): void {
    for (const s of this.strategies) {
      if (this._stop) {
        return
      }
      s.processTrade(trade, candles)
    }
    if (Strategy.trailEntries.size) {
      const price = +trade.price
      this.advanceTrailEntries({
        open: price,
        high: price,
        low: price,
        close: price,
        time: trade.timestamp,
        symbol: trade.symbol,
      })
    }
  }

  public override getOtherIntervals(): {
    interval: ExchangeIntervals
    countBack: number
  }[] {
    const map: Map<ExchangeIntervals, number> = new Map()
    for (const s of this.strategies) {
      for (const i of s.getOtherIntervals()) {
        map.set(i.interval, Math.max(map.get(i.interval) ?? 0, i.countBack))
      }
    }
    return Array.from(map).map(([k, v]) => ({ interval: k, countBack: v }))
  }

  public override getSourceSeries(): IndicatorSourceSeries[] {
    const map: Map<string, IndicatorSourceSeries> = new Map()
    for (const s of this.strategies) {
      for (const series of s.getSourceSeries()) {
        const id = `${series.interval}@${series.key}`
        const known = map.get(id)
        map.set(id, {
          ...series,
          countBack: Math.max(known?.countBack ?? 0, series.countBack),
        })
      }
    }
    return [...map.values()]
  }
}

export default CombinedStrategy
