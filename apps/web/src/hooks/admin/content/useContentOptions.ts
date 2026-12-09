import { useQuery } from '@tanstack/react-query'
import type { DeityCategory } from '../../../components/admin/content/model/payloads'
import { fetchAllContent } from './api'
import { contentKeys } from './keys'

/** 引用選單的選項（首頁精選服務／道長、宮廟主祀） */
export interface ContentOption {
  id: string
  title: string
  /** 目前有公開版本（只有已發布的對象可以被公開內容引用） */
  published: boolean
  category: DeityCategory | null
}

type OptionKind = 'SERVICE' | 'PRIEST' | 'DEITY'

/**
 * 可引用的內容清單（不含封存），依公開順序；以 contracts 型別的列表 API 取得全部頁面。
 * 用法：const { options } = useContentOptions('DEITY', { category: 'MAIN' })
 */
export function useContentOptions(kind: OptionKind, filter: { category?: DeityCategory } = {}) {
  const query = useQuery({
    queryKey: contentKeys.options(kind, filter.category ?? ''),
    queryFn: async ({ signal }): Promise<ContentOption[]> => {
      const items = await fetchAllContent(kind, { sort: 'order', order: 'asc', category: filter.category }, signal)
      return items.map((item) => ({ id: item.id, title: item.title, published: item.status.published, category: item.category }))
    },
  })
  return { options: query.data ?? [], query }
}
