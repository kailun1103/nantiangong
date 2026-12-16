import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../support/fixtures.ts'
import { credentialsOf, findAdminByEmail } from '../support/admins.ts'
import { expectLoginPage, expectForbidden, adminNav, confirmDialog, loginThroughForm, logoutThroughUi, openDialog } from '../support/admin-ui.ts'
import { apiLogin } from '../support/auth.ts'
import { createPublicAppointment, createSlot, enableOnlineBooking, openAppointmentFromList, randomMobile } from '../support/booking.ts'
import { getE2EEnvironment } from '../support/env.ts'
import { findLink, fragmentToken, listEmails, waitForEmail } from '../support/mailpit.ts'

/*
 * 必跑流程：邀請、重設密碼、權限阻擋、停用後舊登入失效（handoff §6、verification §4）。
 * 後台只有一種身分「管理員」（內部值 SUPERVISOR）：邀請不選角色，新帳號一律是管理員。
 * 舊的「一般管理員」（ADMIN）帳號仍存在：列表標示「一般管理員（不能發布）」，可用「改為管理員」升級。
 * 對應驗收：
 *   A01：管理員邀請 → Mailpit 收信 → 設定密碼 → 新帳號以管理員登入。
 *   A03：邀請與重設連結只能用一次；新 token 可完成流程。
 *   A04：停用、改為管理員、重設密碼後，舊登入的下一個請求 401 並導回登入頁，私人資料不殘留。
 *   A06（E2E 部分）：忘記密碼對存在與不存在的 Email 回覆相同，不存在者不寄信。
 *   C07（E2E 部分）：登出後不能靠快取看到私人資料。
 * 名稱依 accounts agent 回覆：Email／密碼／登入、新密碼／確認新密碼、設定密碼／重設密碼、
 * 寄送重設連結、邀請管理員／送出邀請、列內按鈕帶 Email（停用 a@b.c、改為管理員 a@b.c）。
 * 信件主旨：【南天宮網站後台】帳號邀請、【南天宮網站後台】重設密碼。
 */

const NEW_PASSWORD = 'E2E-new-password-2026!'

test.describe('帳號：邀請與重設', () => {
  test('管理員邀請新管理員（不選角色）：收信、設定密碼、新帳號以管理員登入；同一邀請連結不能再用', async ({ page, db, unique, loginAs, openSession }) => {
    await loginAs('SUPERVISOR')
    const email = unique.email('invitee')
    const displayName = unique.name('新進管理員')

    await page.goto('/admin/users')
    await page.getByRole('button', { name: '邀請管理員' }).click()
    const dialog = openDialog(page)
    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('顯示名稱').fill(displayName)
    // 只有一種身分：沒有角色欄位
    await expect(dialog.getByLabel('角色')).toHaveCount(0)
    await expect(dialog.getByRole('combobox')).toHaveCount(0)
    await dialog.getByRole('button', { name: '送出邀請' }).click()
    await expect(dialog).toBeHidden()
    expect(await findAdminByEmail(db, email)).toMatchObject({ status: 'INVITED', role: 'SUPERVISOR', hasPassword: false })

    const mail = await waitForEmail(email, { subject: '帳號邀請' })
    const link = findLink(mail, '/admin/accept-invite')
    expect(link.origin).toBe(getE2EEnvironment().appOrigin)
    expect(fragmentToken(link)).not.toBe('')
    // token 放在 fragment，不會出現在 query string（不進伺服器 log）
    expect(link.search).toBe('')

    const invitee = await openSession()
    await invitee.goto(link.href)
    await invitee.getByLabel(/^新密碼/).fill(NEW_PASSWORD)
    await invitee.getByLabel(/^確認新密碼/).fill(NEW_PASSWORD)
    await invitee.getByRole('button', { name: '設定密碼' }).click()
    await expect(invitee).toHaveURL(/\/admin\/login\?.*reason=invite-accepted/)

    await loginThroughForm(invitee, { email, password: NEW_PASSWORD })
    await expect(invitee).toHaveURL(/\/admin\/?(?:[?#]|$)/)
    expect(await findAdminByEmail(db, email)).toMatchObject({ status: 'ACTIVE', role: 'SUPERVISOR', hasPassword: true })
    // 新帳號是管理員：可以進管理員帳號頁
    await invitee.goto('/admin/users')
    await expect(invitee.getByRole('heading', { name: '管理員帳號', level: 1 })).toBeVisible()

    // A03：同一連結第二次使用失敗
    const reuse = await openSession()
    await reuse.goto(link.href)
    await reuse.getByLabel(/^新密碼/).fill('E2E-another-password-2026!')
    await reuse.getByLabel(/^確認新密碼/).fill('E2E-another-password-2026!')
    await reuse.getByRole('button', { name: '設定密碼' }).click()
    await expect(reuse.getByRole('alert').filter({ hasText: '連結已失效' })).toBeVisible()
    expect((await apiLogin(reuse.context().request, { email, password: 'E2E-another-password-2026!' })).status()).toBe(401)
  })

  test('重設密碼：中性回覆、收信重設後新密碼可登入，舊登入失效，同一連結第二次失敗', async ({ db, request, unique, createAdmin, openSession }) => {
    const target = await createAdmin({ role: 'ADMIN' })
    const oldSession = await openSession(credentialsOf(target))
    const unknownEmail = unique.email('nobody')

    // A06：存在與不存在的 Email 得到相同回覆
    const neutralReplies: string[] = []
    for (const email of [unknownEmail, target.email]) {
      const visitor = await openSession()
      await visitor.goto('/admin/forgot-password')
      await visitor.getByLabel('Email').fill(email)
      await visitor.getByRole('button', { name: '寄送重設連結' }).click()
      const status = visitor.getByRole('status').filter({ hasText: /\S/ })
      await expect(status.first()).toBeVisible()
      neutralReplies.push((await status.first().innerText()).trim())
    }
    expect(neutralReplies[0]).toBe(neutralReplies[1])

    const mail = await waitForEmail(target.email, { subject: '重設密碼' })
    // 後送出的申請已寄達，先送出的不存在帳號不應有信
    expect(await listEmails(unknownEmail)).toHaveLength(0)
    const link = findLink(mail, '/admin/reset-password')

    const visitor = await openSession()
    await visitor.goto(link.href)
    await visitor.getByLabel(/^新密碼/).fill(NEW_PASSWORD)
    await visitor.getByLabel(/^確認新密碼/).fill(NEW_PASSWORD)
    await visitor.getByRole('button', { name: '重設密碼' }).click()
    await expect(visitor).toHaveURL(/\/admin\/login\?.*reason=password-reset/)
    await loginThroughForm(visitor, { email: target.email, password: NEW_PASSWORD })

    // 舊密碼不能再用；重設前的舊登入立即失效（A04）
    expect((await apiLogin(request, credentialsOf(target))).status()).toBe(401)
    expect((await oldSession.context().request.get('/api/v1/auth/me')).status()).toBe(401)
    expect((await findAdminByEmail(db, target.email))?.authVersion).toBeGreaterThan(target.authVersion)

    // A03：同一重設連結第二次使用失敗
    const reuse = await openSession()
    await reuse.goto(link.href)
    await reuse.getByLabel(/^新密碼/).fill('E2E-reuse-password-2026!')
    await reuse.getByLabel(/^確認新密碼/).fill('E2E-reuse-password-2026!')
    await reuse.getByRole('button', { name: '重設密碼' }).click()
    await expect(reuse.getByRole('alert').filter({ hasText: '連結已失效' })).toBeVisible()
  })
})

test.describe('帳號：權限與登入失效', () => {
  test('舊的一般管理員（ADMIN）開 /admin/users 被阻擋，選單沒有帳號管理，API 回 403', async ({ page, loginAs }) => {
    await loginAs('ADMIN')
    await page.goto('/admin/users')
    await expectForbidden(page)
    await expect((await adminNav(page)).getByRole('link', { name: '管理員帳號' })).toHaveCount(0)
    expect((await page.context().request.get('/api/v1/admin/users')).status()).toBe(403)
  })

  test('管理員停用帳號後，該帳號舊登入的下一個請求 401 並導回登入頁', async ({ page, db, createAdmin, loginAs, openSession }) => {
    const target = await createAdmin({ role: 'ADMIN' })
    const targetPage = await openSession(credentialsOf(target))
    await targetPage.goto('/admin/appointments')
    await expect(targetPage.getByRole('heading', { name: '預約管理' })).toBeVisible()

    await loginAs('SUPERVISOR')
    await page.goto('/admin/users')
    await page.getByRole('button', { name: `停用 ${target.email}` }).click()
    await confirmDialog(page, '停用')
    await expect.poll(async () => (await findAdminByEmail(db, target.email))?.status).toBe('DISABLED')

    await expectNextRequestExpired(targetPage)
    expect((await apiLogin(targetPage.context().request, credentialsOf(target))).status()).toBe(401)
  })

  test('把舊的一般管理員改為管理員：列表標示、確認後角色變更，被變更者舊登入的下一個請求 401；重新登入後可管理帳號', async ({
    page,
    db,
    createAdmin,
    loginAs,
    openSession,
  }) => {
    const target = await createAdmin({ role: 'ADMIN' })
    const other = await createAdmin({ role: 'SUPERVISOR' })
    const targetPage = await openSession(credentialsOf(target))
    await targetPage.goto('/admin/appointments')
    await expect(targetPage.getByRole('heading', { name: '預約管理' })).toBeVisible()

    await loginAs('SUPERVISOR')
    // 管理員帳號：沒有角色篩選、角色欄與「變更角色」，也沒有「改為管理員」
    await page.goto(`/admin/users?q=${encodeURIComponent(other.email)}`)
    const otherRow = userRow(page, other.email)
    await expect(otherRow.getByRole('button', { name: `停用 ${other.email}` })).toBeVisible()
    await expect(otherRow.getByRole('button', { name: /改為管理員/ })).toHaveCount(0)
    await expect(otherRow).not.toContainText('一般管理員')
    await expect(page.getByRole('main').getByLabel('角色')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /變更角色/ })).toHaveCount(0)

    // 舊的一般管理員：標示身分並提供「改為管理員」
    await page.goto(`/admin/users?q=${encodeURIComponent(target.email)}`)
    const targetRow = userRow(page, target.email)
    await expect(targetRow).toContainText('一般管理員（不能發布）')
    await targetRow.getByRole('button', { name: `改為管理員 ${target.email}` }).click()
    const dialog = openDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('combobox')).toHaveCount(0)
    await dialog.getByRole('button', { name: '改為管理員', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(async () => (await findAdminByEmail(db, target.email))?.role).toBe('SUPERVISOR')
    await expect(targetRow.getByRole('button', { name: /改為管理員/ })).toHaveCount(0)
    await expect(targetRow).not.toContainText('一般管理員')

    await expectNextRequestExpired(targetPage)
    // 重新登入後以管理員身分運作：可以進管理員帳號頁
    await loginThroughForm(targetPage, credentialsOf(target))
    await targetPage.goto('/admin/users')
    await expect(targetPage.getByRole('heading', { name: '管理員帳號', level: 1 })).toBeVisible()
    expect((await targetPage.context().request.get('/api/v1/admin/users')).status()).toBe(200)
  })

  test('登出後回上一頁不會顯示快取的私人資料（C07）', async ({ page, db, request, unique, loginAs }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const participant = unique.name('私人資料')
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: participant, phone: randomMobile() },
    })

    await loginAs('ADMIN')
    await openAppointmentFromList(page, reference)
    await expect(page.getByText(participant).first()).toBeVisible()

    await logoutThroughUi(page)
    expect((await page.context().request.get('/api/v1/auth/me')).status()).toBe(401)
    await page.goBack()
    await expectLoginPage(page)
    await expect(page.getByText(participant)).toHaveCount(0)
  })
})

/** 帳號列表中含指定 Email 的那一列（桌面表格列或手機卡片，隱藏的一份不在無障礙樹中） */
function userRow(page: Page, email: string): Locator {
  return page.getByRole('row').filter({ hasText: email }).or(page.getByRole('listitem').filter({ hasText: email }))
}

/** 舊登入在畫面上觸發下一個私人請求（換搜尋條件），應被導回登入頁並提示登入已過期 */
async function expectNextRequestExpired(page: Page): Promise<void> {
  const search = page.getByRole('search', { name: '篩選預約' })
  await search.getByLabel('搜尋').fill(`expired-${Date.now()}`)
  await search.getByRole('button', { name: '搜尋' }).click()
  await expectLoginPage(page, { expired: true })
  await expect(page.getByRole('heading', { name: '預約管理' })).toHaveCount(0)
  expect((await page.context().request.get('/api/v1/auth/me')).status()).toBe(401)
}
