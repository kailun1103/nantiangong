/*
 * 原網站已知事實（來源：初始提交 b372bf8 的 src/data/site.ts、services.ts、deities.ts、types.ts，
 * 以及寫在元件裡的既有公開文案 ORIGINAL_SITE_COPY）。只做格式轉換，不新增宮方內容。原資料標示「待確認」的欄位（費用、所需時間、經歷、開放時間、停車等）保持空值，
 * 官網顯示洽詢提示；deities 的 draft 是尚待宮方審閱的一般性介紹，只能進草稿。
 * 原 officialEvents 為空陣列；demoEvents 是示範資料，不在這裡（見 demo-content.ts）。
 */

export const ORIGINAL_TEMPLE = {
  name: '南天宮道士壇・禾光道室',
  shortName: '南天宮',
  subName: '道士壇・禾光道室',
  principles: ['仁', '義', '禮', '智', '信'],
  lineage: '台北正一道派',
} as const

// 原 contact；address 由三段組成（台北市文山區景福街162號2樓），phoneHref 'tel:+886965393245' 轉為 phoneTel
export const ORIGINAL_CONTACT = {
  addressLine1: '台北市文山區',
  addressLine2: '景福街162號',
  floor: '2樓',
  mapQuery: '台北市文山區景福街162號',
  phoneDisplay: '0965-393-245',
  phoneTel: '+886965393245',
  lineUrl: 'https://lin.ee/4RnJgLD',
  mrt: '捷運松山新店線（綠線）景美站3號出口，步行約10分鐘',
  // 原資料為 undefined（待確認）
  openingHours: '',
  parking: '',
} as const

// 原 DEFAULT_DESCRIPTION：網站預設描述
export const ORIGINAL_DEFAULT_DESCRIPTION =
  '南天宮道士壇・禾光道室主祀文衡聖帝，祖廟為台南漚汪文衡殿，屬台北正一道派。位於台北市文山區景福街，捷運景美站步行約 10 分鐘。'

export interface OriginalService {
  // 原 slug；同時作為內容 key、網址代稱與預約服務 code
  slug: string
  name: string
  mark: string
  tagline: string
  specialDateOnly: boolean
}

// 原 services；intro、suitableFor、preparation、duration、fee、image 原本都未填
export const ORIGINAL_SERVICES: readonly OriginalService[] = [
  { slug: 'buyun-jigai', name: '補運祭改', mark: '運', tagline: '祈求補運、化解不順。', specialDateOnly: false },
  { slug: 'tianshe-caiku', name: '天赦日補財庫', mark: '赦', tagline: '於天赦日辦理的補財庫。', specialDateOnly: true },
  { slug: 'fenghuang-guiren', name: '鳳凰日補貴人招姻緣', mark: '鳳', tagline: '於鳳凰日辦理，祈求貴人與姻緣。', specialDateOnly: true },
  { slug: 'qilin-wenchang', name: '麒麟日補文昌工作運', mark: '麟', tagline: '於麒麟日辦理，祈求文昌與工作運。', specialDateOnly: true },
  { slug: 'mingpan', name: '命盤論事', mark: '命', tagline: '以命盤為本，談所問之事。', specialDateOnly: false },
  { slug: 'jishi', name: '專項吉事', mark: '吉', tagline: '各類吉事，依需求專項辦理。', specialDateOnly: false },
]

export type OriginalDeityCategory = 'MAIN' | 'COMPANION' | 'GUARDIAN'

export interface OriginalDeity {
  // 原 id；同時作為內容 key 與網址代稱
  id: string
  name: string
  category: OriginalDeityCategory
  // 尚待宮方審閱的介紹草稿：只進草稿，不發布
  draft?: string
  // 主祀專用
  statueCount?: number
  ancestralTemple?: string
}

// 主祀＋九位陪祀＋四位護法，依原陣列順序
export const ORIGINAL_DEITIES: readonly OriginalDeity[] = [
  {
    id: 'wenheng',
    name: '文衡聖帝',
    category: 'MAIN',
    statueCount: 5,
    ancestralTemple: '台南漚汪文衡殿',
    draft: '文衡聖帝為關聖帝君的尊號之一。關聖帝君即三國時代蜀漢名將關羽，以忠義著稱，是台灣民間廣泛奉祀的神明。',
  },
  { id: 'qingshui', name: '清水祖師', category: 'COMPANION', draft: '相傳為宋代福建高僧，因祈雨濟世、造福鄉里而受人敬奉，是閩南與台灣常見的信仰。' },
  { id: 'dongyue', name: '東嶽大帝', category: 'COMPANION', draft: '泰山之神，民間信仰中掌理人間生死與幽冥之事，是歷史悠久的山岳信仰。' },
  { id: 'dizang', name: '地藏王菩薩', category: 'COMPANION', draft: '佛教大乘菩薩，以「地獄不空，誓不成佛」的大願為人熟知，民間常在超度亡者時祈求護佑。' },
  { id: 'sannai', name: '三奶夫人', category: 'COMPANION', draft: '以臨水夫人陳靖姑為首的三位女神，民間信仰中護佑婦女安產與孩童平安。' },
  { id: 'baogong', name: '包府千歲', category: 'COMPANION', draft: '即北宋名臣包拯，以清廉公正聞名，民間尊稱包公。' },
  { id: 'jigong', name: '濟公禪師', category: 'COMPANION', draft: '南宋僧人道濟，民間稱濟公活佛，以不拘形跡、濟助貧苦的形象深植人心。' },
  { id: 'kuixing', name: '魁星老爺', category: 'COMPANION', draft: '主掌文運的星君，學子在考試前常前來祈求。' },
  { id: 'zhuxi', name: '朱熹夫子', category: 'COMPANION', draft: '南宋理學家，集宋代理學之大成，所著《四書章句集注》對後世教育影響深遠。' },
  { id: 'confucius', name: '至聖先師', category: 'COMPANION', draft: '即孔子，儒家學說的創始者，被尊為萬世師表。' },
  { id: 'yinjiao', name: '陰郊元帥', category: 'GUARDIAN' },
  { id: 'heihu', name: '黑虎將軍', category: 'GUARDIAN' },
  { id: 'guanping', name: '關平將軍', category: 'GUARDIAN', draft: '相傳為關聖帝君之子，常侍立於關聖帝君身旁。' },
  { id: 'zhoucang', name: '周倉將軍', category: 'GUARDIAN', draft: '相傳為關聖帝君麾下部將，常侍立於關聖帝君身旁。' },
]

// 主祀神明的原 id（宮廟資料的 mainDeityId 指向它）
export const ORIGINAL_MAIN_DEITY_ID = 'wenheng'

// 原官網寫在元件裡（不在 src/data）的既有公開文案，逐字搬入，讓前台不再硬編碼：
// - 首頁標語、說明：src/components/home/Hero.tsx
// - 首頁簡介：src/components/home/Intro.tsx
// - 沿革前兩段：src/pages/AboutPage.tsx（第三段「更完整的沿革…請洽本宮」是洽詢提示，由官網顯示，不搬入）
export const ORIGINAL_SITE_COPY = {
  homeTagline: '守仁義禮智信，\n在日常裡安頓身心。',
  homeLead: '主祀文衡聖帝。補運祭改、命盤論事等服務，歡迎先透過 LINE 洽詢。',
  homeIntro: ['南天宮道士壇・禾光道室主祀文衡聖帝，共奉祀五尊，祖廟為台南漚汪文衡殿。本宮以仁、義、禮、智、信為宗旨，道長陳聖禾屬台北正一道派。'],
  templeHistory: ['本宮主祀文衡聖帝，共奉祀五尊，祖廟為台南漚汪文衡殿。', '本宮以仁、義、禮、智、信為宗旨；道長陳聖禾，法號羅迺，屬台北正一道派。'],
} as const

export interface OriginalPriest {
  // 原資料沒有 id／slug；以姓名拼音作為穩定 key 與網址代稱
  key: string
  name: string
  daoName: string
  lineage: string
}

// 原 priest；bio、image 原本未填
export const ORIGINAL_PRIESTS: readonly OriginalPriest[] = [{ key: 'chen-shenghe', name: '陳聖禾', daoName: '羅迺', lineage: '台北正一道派' }]
