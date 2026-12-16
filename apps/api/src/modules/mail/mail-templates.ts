// 帳號相關信件（繁體中文，純文字＋HTML）。token 放在網址 fragment（#token=…），不會出現在伺服器存取紀錄
export interface RenderedMail {
  subject: string
  text: string
  html: string
}

export const ACCEPT_INVITE_PATH = '/admin/accept-invite'
export const RESET_PASSWORD_PATH = '/admin/reset-password'

const SITE_NAME = '南天宮網站後台'

export function buildTokenLink(appOrigin: string, path: string, token: string): string {
  return `${appOrigin}${path}#token=${encodeURIComponent(token)}`
}

// 後台只有一種身分「管理員」；ADMIN 是舊的一般管理員，只為相容保留
const ROLE_NAMES = { SUPERVISOR: '管理員', ADMIN: '一般管理員（不能發布）' } as const

export interface InviteMailInput {
  displayName: string
  inviterName: string
  role: keyof typeof ROLE_NAMES
  link: string
  expiresInHours: number
}

export function renderInviteMail(input: InviteMailInput): RenderedMail {
  const role = ROLE_NAMES[input.role]
  const lines = [
    `${input.displayName} 您好：`,
    '',
    `${input.inviterName} 邀請您使用${SITE_NAME}，帳號角色為「${role}」。`,
    `請在 ${input.expiresInHours} 小時內開啟以下連結，設定密碼後即可登入：`,
    '',
    input.link,
    '',
    '此連結只能使用一次；若已過期或無法使用，請聯絡邀請您的管理員重新寄送邀請。',
    '若您並未預期收到這封信，請直接忽略，帳號不會被啟用。',
  ]
  return {
    subject: `【${SITE_NAME}】帳號邀請`,
    text: lines.join('\n'),
    html: renderHtml({
      greeting: `${input.displayName} 您好：`,
      paragraphs: [
        `${input.inviterName} 邀請您使用${SITE_NAME}，帳號角色為「${role}」。`,
        `請在 ${input.expiresInHours} 小時內開啟以下連結，設定密碼後即可登入。`,
      ],
      actionLabel: '設定密碼並啟用帳號',
      link: input.link,
      notes: [
        '此連結只能使用一次；若已過期或無法使用，請聯絡邀請您的管理員重新寄送邀請。',
        '若您並未預期收到這封信，請直接忽略，帳號不會被啟用。',
      ],
    }),
  }
}

export interface ResetMailInput {
  displayName: string
  link: string
  expiresInMinutes: number
}

export function renderPasswordResetMail(input: ResetMailInput): RenderedMail {
  const lines = [
    `${input.displayName} 您好：`,
    '',
    `我們收到重設${SITE_NAME}密碼的申請。請在 ${input.expiresInMinutes} 分鐘內開啟以下連結設定新密碼：`,
    '',
    input.link,
    '',
    '此連結只能使用一次。設定新密碼後，所有已登入的裝置都需要重新登入。',
    '若不是您本人申請，請忽略這封信，您的密碼不會改變。',
  ]
  return {
    subject: `【${SITE_NAME}】重設密碼`,
    text: lines.join('\n'),
    html: renderHtml({
      greeting: `${input.displayName} 您好：`,
      paragraphs: [`我們收到重設${SITE_NAME}密碼的申請。請在 ${input.expiresInMinutes} 分鐘內開啟以下連結設定新密碼。`],
      actionLabel: '設定新密碼',
      link: input.link,
      notes: [
        '此連結只能使用一次。設定新密碼後，所有已登入的裝置都需要重新登入。',
        '若不是您本人申請，請忽略這封信，您的密碼不會改變。',
      ],
    }),
  }
}

interface HtmlParts {
  greeting: string
  paragraphs: string[]
  actionLabel: string
  link: string
  notes: string[]
}

function renderHtml(parts: HtmlParts): string {
  const link = escapeHtml(parts.link)
  const paragraph = (text: string): string => `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`
  const note = (text: string): string => `<p style="margin:0 0 8px;color:#5c5c5c;font-size:14px">${escapeHtml(text)}</p>`
  return [
    '<!doctype html>',
    '<html lang="zh-Hant-TW"><head><meta charset="utf-8"></head>',
    '<body style="margin:0;padding:24px;background:#faf8f5;color:#2b2b2b;font-family:sans-serif;line-height:1.7">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4ded5;padding:32px">',
    paragraph(parts.greeting),
    ...parts.paragraphs.map(paragraph),
    `<p style="margin:24px 0"><a href="${link}" style="display:inline-block;background:#a8322d;color:#ffffff;padding:12px 24px;text-decoration:none">${escapeHtml(parts.actionLabel)}</a></p>`,
    `<p style="margin:0 0 24px;font-size:14px;color:#5c5c5c;word-break:break-all">若按鈕無法使用，請複製此網址到瀏覽器開啟：<br>${link}</p>`,
    ...parts.notes.map(note),
    '</div></body></html>',
  ].join('')
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
