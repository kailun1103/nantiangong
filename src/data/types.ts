export interface NavItem {
  to: string
  label: string
}

/** 神明（主祀、陪祀、護法共用） */
export interface Deity {
  id: string
  name: string
  /** 經宮方確認的介紹；有值時直接顯示 */
  summary?: string
  /** 一般性介紹草稿，尚待宮方審閱，畫面上會標示「待本宮審閱」 */
  draft?: string
  /** 照片路徑，例如 /images/deities/qingshui.jpg；未提供時顯示佔位圖 */
  image?: string
}

export interface MainDeity extends Deity {
  statueCount: number
  ancestralTemple: string
}

export interface Priest {
  name: string
  daoName: string
  lineage: string
  image?: string
  /** 經宮方確認的經歷，每段一個字串 */
  bio?: string[]
}

export interface Service {
  slug: string
  name: string
  /** 代表字，作為服務的視覺符號 */
  mark: string
  /** 由服務名稱整理的一句說明（待宮方確認用詞） */
  tagline: string
  /** 天赦日、鳳凰日、麒麟日等僅於特定日期辦理的服務 */
  specialDateOnly: boolean
  /* 以下欄位未確認前請保持 undefined，畫面會自動顯示「詳細資訊請洽本宮」 */
  intro?: string
  suitableFor?: string[]
  preparation?: string[]
  duration?: string
  fee?: string
  image?: string
}

export interface TempleEvent {
  slug: string
  title: string
  /** YYYY-MM-DD */
  date: string
  /** HH:mm */
  startTime?: string
  endTime?: string
  location: string
  summary: string
  description: string[]
  registration: string
  image?: string
  /** 示範資料會在畫面上標示「示範」 */
  isDemo: boolean
}
