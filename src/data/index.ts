import { BinanceAdapter } from './binance'
import { DemoAdapter } from './demo'
import { HyperliquidAdapter } from './hyperliquid'
import type { DataAdapter } from './types'

export * from './types'

/**
 * Adapter registry. `?source=binance|hyperliquid|demo` in the URL forces a
 * feed; otherwise live Binance data when reachable, then Hyperliquid, then the
 * synthetic demo feed so the app always works (offline, geo-blocked, etc.).
 */
export async function resolveAdapter(): Promise<DataAdapter> {
  const forced = new URLSearchParams(location.search).get('source')
  if (forced === 'hyperliquid') return new HyperliquidAdapter()
  if (forced === 'binance') return new BinanceAdapter()
  if (forced === 'demo') return new DemoAdapter()
  if (await BinanceAdapter.available()) return new BinanceAdapter()
  if (await HyperliquidAdapter.available()) return new HyperliquidAdapter()
  return new DemoAdapter()
}
