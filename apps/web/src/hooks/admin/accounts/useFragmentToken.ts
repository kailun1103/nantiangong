import { useSyncExternalStore } from 'react'

/*
 * 讀取網址 fragment 內的一次性 token（#token=…）。
 * fragment 不會送到伺服器，SSR 時拿不到：伺服器與 hydration 期間回傳 undefined（代表「尚未讀取」），
 * 瀏覽器端回傳 token 字串，沒有時回傳 null。
 */

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function readClientHash(): string {
  return window.location.hash
}

function readServerHash(): undefined {
  return undefined
}

export function parseFragmentToken(hash: string): string | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const token = params.get('token')?.trim()
  return token ? token : null
}

export function useFragmentToken(): string | null | undefined {
  const hash = useSyncExternalStore<string | undefined>(subscribe, readClientHash, readServerHash)
  return hash === undefined ? undefined : parseFragmentToken(hash)
}
