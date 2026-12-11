import type { SocialAccount } from './public-content/types'

export type SocialPlatform = 'instagram' | 'facebook'

export const SOCIAL_PLATFORM_NAME: Record<SocialPlatform, string> = { instagram: 'Instagram', facebook: 'Facebook' }

/** 官網的一個社群按鈕 */
export interface SocialLink {
  platform: SocialPlatform
  url: string
  /** 平台名稱，例如「Instagram」 */
  name: string
  /** 區分同平台帳號的文字（說明或帳號名稱）；同平台只有一個帳號又沒填說明時為 null */
  detail: string | null
}

function linksOf(platform: SocialPlatform, accounts: SocialAccount[]): SocialLink[] {
  const labelCount = new Map<string, number>()
  for (const { label } of accounts) if (label) labelCount.set(label, (labelCount.get(label) ?? 0) + 1)
  return accounts.map(({ label, url, handle }) => {
    let detail: string | null = null
    // 同平台兩個帳號說明相同時，加上帳號名稱，避免兩個按鈕文字一樣
    if (label) detail = (labelCount.get(label) ?? 0) > 1 ? `${label}（${handle}）` : label
    else if (accounts.length > 1) detail = handle
    return { platform, url, name: SOCIAL_PLATFORM_NAME[platform], detail }
  })
}

/**
 * 官網顯示的社群按鈕：Instagram 在前、Facebook 在後，各依後台網站設定的順序。
 * 有說明就用說明區分；沒說明時，同平台有多個帳號才用帳號名稱區分。
 */
export function socialLinks(instagram: SocialAccount[], facebook: SocialAccount[]): SocialLink[] {
  return [...linksOf('instagram', instagram), ...linksOf('facebook', facebook)]
}
