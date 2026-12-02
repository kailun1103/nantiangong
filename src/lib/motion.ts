import type { CSSProperties } from 'react'

/** 進場延遲，配合 .hero-rise / .hero-ink 使用 */
export const delay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties
