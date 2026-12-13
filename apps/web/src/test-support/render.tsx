import type { ReactElement } from 'react'
import { createRoutesStub } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, type RenderResult } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi, type Mock } from 'vitest'
import { CurrentAdminContext } from '../hooks/admin/useCurrentAdmin'
import { PublicSiteOverrideContext } from '../hooks/useSiteInfo'
import type { CurrentAdmin } from '../lib/auth'
import type { PublicSite } from '../lib/public-content/types'
import { ToastContext, type ToastApi } from '../components/admin/ui/useToast'
import { supervisorAdmin, testSite } from './fixtures'

/*
 * 元件測試共用的 render：
 * - React Router 的 data router（createRoutesStub）：useBlocker、useRouteLoaderData、<Link> 都需要；
 * - TanStack Query：每次一個新的 QueryClient，不重試（錯誤狀態立即出現，測試不必等待退避）；
 * - 後台外殼提供的目前帳號（CurrentAdminContext）與 toast（記錄呼叫，方便斷言）；
 * - 官網共用資料（PublicSiteOverrideContext），ContactFallback 等元件會讀電話與 LINE。
 * 本檔只匯出函式（不定義元件），符合 react-refresh 的 only-export-components。
 */

type StubRoutes = Parameters<typeof createRoutesStub>[0]

export type ToastSpy = { [K in keyof ToastApi]: Mock<ToastApi[K]> }

export function createToastSpy(): ToastSpy {
  return { show: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }
}

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  })
}

export interface RenderOptions {
  /** 主要畫面所在的路徑（預設 '/'） */
  path?: string
  /** 起始網址（預設為 path） */
  initialEntry?: string
  /** 主要路由的 loader（例如頁面元件的 loaderData） */
  loader?: StubRoutes[number]['loader']
  /** 其他路由（例如測試換頁攔截時要前往的頁面） */
  routes?: StubRoutes
  /** 目前登入的後台帳號；null 表示不提供（官網頁面） */
  admin?: CurrentAdmin | null
  site?: PublicSite
  queryClient?: QueryClient
  toast?: ToastSpy
}

export interface RenderWithProvidersResult extends RenderResult {
  user: ReturnType<typeof userEvent.setup>
  queryClient: QueryClient
  toast: ToastSpy
}

/**
 * 以完整的 providers 渲染元件。
 * 傳入 element 時原樣渲染；傳入元件（例如頁面）時由路由提供 loaderData 等 props。
 * 需要隨操作改變 props 時，請在測試中包一個保存 state 的元件。
 */
/** 頁面元件：與路由設定的 Component 同型別，props（loaderData 等）由路由提供 */
type PageComponent = NonNullable<StubRoutes[number]['Component']>

export function renderWithProviders(ui: ReactElement | PageComponent, options: RenderOptions = {}): RenderWithProvidersResult {
  const queryClient = options.queryClient ?? createTestQueryClient()
  const toast = options.toast ?? createToastSpy()
  const admin = options.admin === undefined ? supervisorAdmin : options.admin
  const path = options.path ?? '/'
  const Stub = createRoutesStub([
    {
      path,
      loader: options.loader,
      Component: typeof ui === 'function' ? ui : () => ui,
      HydrateFallback: () => null,
    },
    ...(options.routes ?? []),
  ])
  const user = userEvent.setup()
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastContext.Provider value={toast}>
        <CurrentAdminContext.Provider value={admin}>
          <PublicSiteOverrideContext.Provider value={options.site ?? testSite}>
            <Stub initialEntries={[options.initialEntry ?? path]} />
          </PublicSiteOverrideContext.Provider>
        </CurrentAdminContext.Provider>
      </ToastContext.Provider>
    </QueryClientProvider>,
  )
  return { ...result, user, queryClient, toast }
}
