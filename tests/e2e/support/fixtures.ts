import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { Client } from 'pg'
import { createAdminUser, type AdminRole, type CreateAdminOptions, type E2EAdmin } from './admins.ts'
import { apiLogin, loginViaApi, type Credentials } from './auth.ts'
import { E2EDatabase } from './db.ts'
import { getE2EEnvironment } from './env.ts'
import { createUniqueFactory, type UniqueFactory } from './unique.ts'

/*
 * E2E 共用 fixtures。spec 一律從這裡 import：
 *   import { expect, test } from '../support/fixtures.ts'
 */

export type CreateAdminInput = Partial<CreateAdminOptions>

export interface E2EFixtures {
  /** 本測試專用的唯一 Email／姓名／slug 產生器 */
  unique: UniqueFactory
  /** 直接在 DB 建立管理員；未給 email／displayName 時自動產生唯一值 */
  createAdmin: (input?: CreateAdminInput) => Promise<E2EAdmin>
  /** 建立 ACTIVE 管理員並讓目前的 context（page）登入，回傳該帳號 */
  loginAs: (role: AdminRole, input?: Omit<CreateAdminInput, 'role' | 'status'>) => Promise<E2EAdmin>
  /**
   * 另開獨立的 browser context（沿用目前 project 的裝置設定），給 credentials 時先以 API 登入。
   * 用於同一測試中的多個角色或匿名訪客；測試結束自動關閉。
   */
  openSession: (credentials?: Credentials) => Promise<Page>
  /** 已登入的管理員（SUPERVISOR）API context（自動建立帳號），只用來準備前置資料；測試結束自動釋放 */
  supervisorRequest: APIRequestContext
  /**
   * 取得「全站設定」鎖（PostgreSQL advisory lock，跨 worker／project 生效）。
   * 會修改首頁、網站設定等單筆內容的測試在修改前呼叫，結束時自動釋放，避免兩個 project 同時改同一份設定。
   */
  lockSiteSettings: () => Promise<void>
  /**
   * 取得「官網神明」鎖（同上，另一把鎖）。會修改既有神明公開內容（照片、介紹）的測試在修改前呼叫，
   * 避免兩個 project 同時改同幾位神明；與全站設定鎖互不阻擋。
   */
  lockDeities: () => Promise<void>
}

// pg_advisory_lock(int, int) 的第一個鍵；與 API 使用的單一 bigint 鍵（例：72002001）屬於不同鍵空間
const E2E_LOCK_CLASS = 20052
const SITE_SETTINGS_LOCK_ID = 1
const DEITIES_LOCK_ID = 2

/**
 * session 層級的 advisory lock fixture：測試內呼叫才取得（重複呼叫不會重複取鎖），測試結束自動釋放。
 * 每把鎖用自己的連線；連線結束時 PostgreSQL 也會釋放 session 層級的 advisory lock。
 */
function advisoryLock(lockId: number) {
  // eslint-disable-next-line no-empty-pattern -- Playwright 要求第一個參數為物件解構
  return async ({}, use: (acquire: () => Promise<void>) => Promise<void>): Promise<void> => {
    let client: Client | undefined
    await use(async () => {
      if (client) return
      const connection = new Client({ connectionString: getE2EEnvironment().databaseUrl })
      await connection.connect()
      client = connection
      await connection.query('select pg_advisory_lock($1, $2)', [E2E_LOCK_CLASS, lockId])
    })
    if (client) {
      await client.query('select pg_advisory_unlock($1, $2)', [E2E_LOCK_CLASS, lockId]).catch(() => undefined)
      await client.end()
    }
  }
}

export interface E2EWorkerFixtures {
  /** E2E 資料庫（每個 worker 一個連線池） */
  db: E2EDatabase
}

export const test = base.extend<E2EFixtures, E2EWorkerFixtures>({
  db: [
    // eslint-disable-next-line no-empty-pattern -- Playwright 要求第一個參數為物件解構
    async ({}, use) => {
      const db = new E2EDatabase()
      await use(db)
      await db.close()
    },
    { scope: 'worker' },
  ],

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求第一個參數為物件解構
  unique: async ({}, use, testInfo) => {
    await use(createUniqueFactory(testInfo.workerIndex))
  },

  createAdmin: async ({ db, unique }, use) => {
    await use((input = {}) => {
      const label = input.role === 'SUPERVISOR' ? 'supervisor' : 'admin'
      return createAdminUser(db, {
        ...input,
        email: input.email ?? unique.email(label),
        displayName: input.displayName ?? unique.name(input.role === 'SUPERVISOR' ? '測試主管' : '測試管理員'),
      })
    })
  },

  loginAs: async ({ context, createAdmin }, use) => {
    await use(async (role, input = {}) => {
      const admin = await createAdmin({ ...input, role, status: 'ACTIVE' })
      if (admin.password === null) throw new Error('loginAs 需要有密碼的帳號')
      await loginViaApi(context, { email: admin.email, password: admin.password })
      return admin
    })
  },

  openSession: async ({ browser }, use) => {
    const contexts: BrowserContext[] = []
    await use(async (credentials) => {
      // Playwright Test 的 browser.newContext() 會套用目前 project 的 use 設定（viewport、baseURL、locale…）
      const context = await browser.newContext()
      contexts.push(context)
      if (credentials) await loginViaApi(context, credentials)
      return context.newPage()
    })
    await Promise.all(contexts.map((context) => context.close()))
  },

  supervisorRequest: async ({ playwright, createAdmin }, use) => {
    const admin = await createAdmin({ role: 'SUPERVISOR' })
    if (admin.password === null) throw new Error('supervisorRequest 需要有密碼的帳號')
    const request = await playwright.request.newContext({ baseURL: getE2EEnvironment().appOrigin })
    const response = await apiLogin(request, { email: admin.email, password: admin.password })
    if (!response.ok()) throw new Error(`主管 API 登入失敗：${response.status()} ${await response.text()}`)
    await use(request)
    await request.dispose()
  },

  lockSiteSettings: advisoryLock(SITE_SETTINGS_LOCK_ID),

  lockDeities: advisoryLock(DEITIES_LOCK_ID),
})

export { expect }
