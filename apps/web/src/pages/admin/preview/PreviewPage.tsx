import { Link, data, isRouteErrorResponse, redirect, useLocation } from 'react-router'
import { Monitor, Pencil, Smartphone } from 'lucide-react'
import type { Route } from './+types/PreviewPage'
import { readRequestCookie } from '../../../lib/api/client.server'
import { ApiError } from '../../../lib/api/errors'
import { buildLoginPath } from '../../../lib/auth'
import { PRIVATE_PAGE_HEADERS } from '../../../lib/http'
import { fetchPreview } from '../../../lib/public-content/api.server'
import { PREVIEW_KIND_LABELS, editPathOf, parsePreviewKind } from '../../../lib/public-content/preview'
import { isNotFoundError, toRouteError } from '../../../lib/routeErrors'
import { adminMeta } from '../../../lib/seo'
import PreviewContent from './PreviewContent'

/*
 * 草稿預覽 /admin/preview/:kind/:id（可帶 ?revisionId= 預覽保留版本）。
 * - 伺服器以本次請求的 Cookie 呼叫預覽 API（需要登入）；未登入導向登入頁，登入後回到本頁；
 * - 以官網元件呈現，頂端標示「草稿預覽」，可切換桌面／手機寬度（手機寬度用 iframe 讓版面依實際寬度排版）；
 * - 回應 no-store、noindex（AdminRoot 的標頭與 robots meta，此處再合併確保不遺失）。
 */

const MOBILE_WIDTH = 390

export async function loader({ request, params }: Route.LoaderArgs) {
  const url = new URL(request.url)
  const kind = parsePreviewKind(params.kind)
  if (!kind) throw data(null, { status: 404 })
  const revisionId = url.searchParams.get('revisionId') || null

  try {
    const preview = await fetchPreview(kind, params.id, revisionId, { cookie: readRequestCookie(request) })
    return {
      preview,
      kind,
      id: params.id,
      revisionId,
      view: url.searchParams.get('view') === 'mobile' ? ('mobile' as const) : ('desktop' as const),
      embed: url.searchParams.get('embed') === '1',
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const next = `${url.pathname}${url.search}`.replace(/\.data(?=\?|$)/, '')
      throw redirect(buildLoginPath(next))
    }
    if (error instanceof ApiError && error.status === 403) throw data(null, { status: 403 })
    throw toRouteError(error)
  }
}

/** 合併 AdminRoot 的標頭，確保 no-store 與 X-Robots-Tag 不會遺失 */
export function headers({ parentHeaders }: Route.HeadersArgs) {
  const merged = new Headers(parentHeaders)
  for (const [name, value] of Object.entries(PRIVATE_PAGE_HEADERS)) merged.set(name, value)
  return merged
}

export function meta({ loaderData }: Route.MetaArgs) {
  // noindex 由 AdminRoot 的 robots meta 與 X-Robots-Tag 標頭統一輸出
  return adminMeta(loaderData ? `草稿預覽：${loaderData.preview.title}` : '草稿預覽')
}

function previewHref(pathname: string, params: Record<string, string | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value)
  const query = search.toString()
  return query ? `${pathname}?${query}` : pathname
}

export default function PreviewPage({ loaderData }: Route.ComponentProps) {
  const { pathname } = useLocation()
  const { preview, kind, id, revisionId, view, embed } = loaderData

  // iframe 內只輸出官網內容（手機寬度預覽）
  if (embed) return <PreviewContent preview={preview} />

  const toggles = [
    { key: 'desktop', label: '桌面寬度', icon: <Monitor size={16} aria-hidden="true" />, href: previewHref(pathname, { revisionId }) },
    {
      key: 'mobile',
      label: '手機寬度',
      icon: <Smartphone size={16} aria-hidden="true" />,
      href: previewHref(pathname, { revisionId, view: 'mobile' }),
    },
  ] as const

  return (
    <>
      {/* 有名稱的 region（不用 header：官網頁首已是 banner） */}
      <section aria-label="預覽工具列" className="border-b border-line bg-paper-2">
        <div className="wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-muted">
              {PREVIEW_KIND_LABELS[kind]}・{revisionId ? '指定版本' : '目前草稿'}
            </p>
            <p className="truncate font-medium">{preview.title}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="預覽寬度" className="inline-flex overflow-hidden rounded-[2px] border border-line-strong">
              {toggles.map((toggle) => {
                const active = view === toggle.key
                return (
                  <Link
                    key={toggle.key}
                    to={toggle.href}
                    replace
                    preventScrollReset
                    aria-current={active ? 'true' : undefined}
                    className={`inline-flex min-h-10 items-center gap-1.5 px-3 text-sm ${
                      active ? 'bg-ink text-paper' : 'bg-paper text-ink-soft hover:text-ink'
                    }`}
                  >
                    {toggle.icon}
                    {toggle.label}
                  </Link>
                )
              })}
            </div>
            <Link to={editPathOf(kind, id)} className="btn btn-outline btn-sm">
              <Pencil size={16} aria-hidden="true" />
              回到編輯
            </Link>
          </div>
        </div>
      </section>

      {view === 'mobile' ? (
        <div className="bg-paper-3 py-8">
          <iframe
            title={`手機寬度預覽：${preview.title}`}
            src={previewHref(pathname, { revisionId, embed: '1' })}
            width={MOBILE_WIDTH}
            className="mx-auto block h-[min(844px,80dvh)] max-w-full border border-line-strong bg-paper shadow-sm"
          />
          <p className="mt-3 text-center text-sm text-ink-muted">手機寬度 {MOBILE_WIDTH}px</p>
        </div>
      ) : (
        <PreviewContent preview={preview} />
      )}
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const forbidden = isRouteErrorResponse(error) && error.status === 403
  const notFound = isNotFoundError(error)
  const title = forbidden ? '沒有權限預覽這份內容' : notFound ? '找不到這份草稿或版本' : '預覽暫時無法顯示'
  const text = forbidden
    ? '你的帳號沒有存取這份內容的權限。'
    : notFound
      ? '內容可能已被刪除，或指定的版本不存在。'
      : '系統暫時發生問題，請稍後重新整理再試。'
  return (
    <main className="wrap py-24">
      <h1 className="text-[clamp(1.75rem,4vw,2.5rem)] tracking-[0.08em]">{title}</h1>
      <p className="mt-4 max-w-[36em] text-ink-soft">{text}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        {!forbidden && !notFound && (
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary btn-sm">
            重新整理
          </button>
        )}
        <Link to="/admin" className="btn btn-outline btn-sm">
          回到工作總覽
        </Link>
      </div>
    </main>
  )
}
