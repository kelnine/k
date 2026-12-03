import { persistentSocket } from './binance'
import type { Candle, DataAdapter, SymbolInfo, Ticker, Timeframe } from './types'
import { TF_MS } from './types'

/**
 * Hyperliquid perpetuals — keyless public market data.
 *
 * Covers the main crypto perps (HYPE, PUMP, BTC, …) and the HIP-3 "xyz" dex,
 * which lists gold, silver, oil, stock indices and FX (xyz:GOLD, xyz:SP500,
 * xyz:EUR, …). Hyperliquid candles carry no taker buy/sell split, so volume
 * profiles built on this feed use an estimated split.
 */

const INFO = 'https://api.hyperliquid.xyz/info'
const WS = 'wss://api.hyperliquid.xyz/ws'
const DEXES = ['', 'xyz'] // '' = main perp dex

async function info<T>(body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(INFO, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new Error(`Hyperliquid ${res.status}`)
  return (await res.json()) as T
}

/** "BTCUSDT" / "BTC-PERP" / "btc" → "BTC"; HIP-3 names ("xyz:GOLD") pass through. */
export function hlCoin(symbol: string): string {
  if (symbol.includes(':')) return symbol
  const s = symbol.toUpperCase().replace(/-PERP$/, '')
  const stripped = s.replace(/(USDT|USDC|USD)$/, '')
  return stripped || s
}

interface RawCandle {
  t: number
  T: number
  s: string
  i: string
  o: string
  c: string
  h: string
  l: string
  v: string
}

function toCandle(r: RawCandle): Candle {
  return {
    time: r.t,
    open: parseFloat(r.o),
    high: parseFloat(r.h),
    low: parseFloat(r.l),
    close: parseFloat(r.c),
    volume: parseFloat(r.v),
  }
}

// one shared mid-price poller for all watchlist rows
const midListeners = new Set<() => void>()
let mids: Record<string, number> = {}
let prevDay: Record<string, number> = {}
let midTimer: ReturnType<typeof setInterval> | null = null

async function refreshMids(): Promise<void> {
  try {
    const all = await Promise.all(DEXES.map((dex) => info<Record<string, string>>({ type: 'allMids', dex })))
    const next: Record<string, number> = {}
    for (const m of all) for (const [k, v] of Object.entries(m)) next[k] = parseFloat(v)
    mids = next
    midListeners.forEach((fn) => fn())
  } catch {
    /* transient */
  }
}

async function loadPrevDay(): Promise<void> {
  try {
    for (const dex of DEXES) {
      const [meta, ctxs] = await info<[{ universe: { name: string }[] }, { prevDayPx: string }[]]>({
        type: 'metaAndAssetCtxs',
        dex,
      })
      meta.universe.forEach((u, i) => {
        const p = parseFloat(ctxs[i]?.prevDayPx ?? '')
        if (p > 0) prevDay[u.name] = p
      })
    }
  } catch {
    /* change % just stays at 0 */
  }
}

export class HyperliquidAdapter implements DataAdapter {
  id = 'hyperliquid'
  name = 'Hyperliquid'
  private symbolsCache: Promise<SymbolInfo[]> | null = null

  static async available(timeoutMs = 4000): Promise<boolean> {
    try {
      await info({ type: 'meta' }, AbortSignal.timeout(timeoutMs))
      return true
    } catch {
      return false
    }
  }

  private allSymbols(): Promise<SymbolInfo[]> {
    this.symbolsCache ??= Promise.all(
      DEXES.map((dex) =>
        info<{ universe: { name: string; isDelisted?: boolean }[] }>({ type: 'meta', dex }).catch(() => ({
          universe: [],
        })),
      ),
    ).then((metas) =>
      metas.flatMap((m) =>
        m.universe
          .filter((u) => !u.isDelisted)
          .map((u) => ({
            symbol: u.name,
            base: u.name.replace(/^.*:/, ''),
            quote: 'USD',
            description: u.name.includes(':') ? `${u.name.replace(/^.*:/, '')} · HIP-3 perp` : `${u.name} perp`,
          })),
      ),
    )
    return this.symbolsCache
  }

  async searchSymbols(query: string): Promise<SymbolInfo[]> {
    const all = await this.allSymbols()
    const q = query.trim().toUpperCase()
    if (!q) return all.slice(0, 30)
    return all
      .filter((s) => s.symbol.toUpperCase().includes(q))
      .sort((a, b) => {
        const rank = (s: SymbolInfo) => (s.base.toUpperCase() === q ? 0 : s.base.toUpperCase().startsWith(q) ? 1 : 2)
        return rank(a) - rank(b) || a.symbol.length - b.symbol.length
      })
      .slice(0, 30)
  }

  async fetchCandles(symbol: string, tf: Timeframe, limit: number, endTime?: number): Promise<Candle[]> {
    const end = endTime ?? Date.now()
    const start = end - limit * TF_MS[tf]
    const raw = await info<RawCandle[]>({
      type: 'candleSnapshot',
      req: { coin: hlCoin(symbol), interval: tf, startTime: start, endTime: end - 1 },
    })
    const out = raw.map(toCandle).filter((c) => (endTime === undefined ? true : c.time < endTime))
    out.sort((a, b) => a.time - b.time)
    return out.slice(-limit)
  }

  subscribeCandles(symbol: string, tf: Timeframe, onCandle: (c: Candle) => void): () => void {
    const coin = hlCoin(symbol)
    let ping: ReturnType<typeof setInterval> | null = null
    const stop = persistentSocket(
      WS,
      (msg) => {
        if (msg?.channel !== 'candle') return
        const d = msg.data as RawCandle
        if (d?.s === coin && d.i === tf) onCandle(toCandle(d))
      },
      (ws) => {
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'candle', coin, interval: tf } }))
        if (ping) clearInterval(ping)
        ping = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ method: 'ping' }))
        }, 45_000)
      },
    )
    return () => {
      if (ping) clearInterval(ping)
      stop()
    }
  }

  subscribeTicker(symbol: string, onTick: (t: Ticker) => void): () => void {
    const coin = hlCoin(symbol)
    const emit = () => {
      const last = mids[coin]
      if (!(last > 0)) return
      const prev = prevDay[coin]
      onTick({ symbol, last, changePct: prev ? ((last - prev) / prev) * 100 : 0 })
    }
    midListeners.add(emit)
    if (!midTimer) {
      void loadPrevDay().then(refreshMids)
      midTimer = setInterval(refreshMids, 4000)
    } else {
      emit()
    }
    return () => {
      midListeners.delete(emit)
      if (midListeners.size === 0 && midTimer) {
        clearInterval(midTimer)
        midTimer = null
      }
    }
  }
}
