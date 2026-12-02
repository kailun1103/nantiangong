import type { Service } from './types'

/*
 * 服務資料。新增服務只需在陣列加入一筆，列表與詳細頁會自動產生。
 * intro、suitableFor、preparation、duration、fee 未經宮方確認前請保持未填，
 * 畫面會顯示「詳細資訊請洽本宮」或「費用請洽詢」。
 */
export const services: Service[] = [
  { slug: 'buyun-jigai', name: '補運祭改', mark: '運', tagline: '祈求補運、化解不順。', specialDateOnly: false },
  { slug: 'tianshe-caiku', name: '天赦日補財庫', mark: '赦', tagline: '於天赦日辦理的補財庫。', specialDateOnly: true },
  { slug: 'fenghuang-guiren', name: '鳳凰日補貴人招姻緣', mark: '鳳', tagline: '於鳳凰日辦理，祈求貴人與姻緣。', specialDateOnly: true },
  { slug: 'qilin-wenchang', name: '麒麟日補文昌工作運', mark: '麟', tagline: '於麒麟日辦理，祈求文昌與工作運。', specialDateOnly: true },
  { slug: 'mingpan', name: '命盤論事', mark: '命', tagline: '以命盤為本，談所問之事。', specialDateOnly: false },
  { slug: 'jishi', name: '專項吉事', mark: '吉', tagline: '各類吉事，依需求專項辦理。', specialDateOnly: false },
]

export function getServiceBySlug(slug: string | undefined): Service | undefined {
  return services.find((s) => s.slug === slug)
}
