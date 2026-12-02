import { useEffect } from 'react'
import { DEFAULT_DESCRIPTION, temple } from '../data/site'

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = content
}

/** 設定每頁標題與描述（含 Open Graph） */
export function usePageMeta(title?: string, description: string = DEFAULT_DESCRIPTION) {
  useEffect(() => {
    const full = title ? `${title}｜${temple.name}` : `${temple.name}｜主祀文衡聖帝`
    document.title = full
    setMeta('name', 'description', description)
    setMeta('property', 'og:title', full)
    setMeta('property', 'og:description', description)
  }, [title, description])
}
