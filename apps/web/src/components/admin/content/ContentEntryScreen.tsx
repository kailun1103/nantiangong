import QueryState from '../ui/QueryState'
import { useContentEntry, useContentEntryApi } from '../../../hooks/admin/content/useContent'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'
import ContentEditor from './ContentEditor'
import { KIND_DEFINITIONS } from './forms/definitions'
import type { ContentEntryView } from './model/entry'
import type { PayloadByApiKind } from './model/payloads'

interface Props<K extends ApiContentKind> {
  apiKind: K
  /** 內容 id；單筆種類用 'singleton' */
  id: string
  back?: { to: string; label: string }
  notFound: { backTo: string; backLabel: string }
}

/** 載入單筆內容後顯示編輯頁 */
export default function ContentEntryScreen<K extends ApiContentKind>({ apiKind, id, back, notFound }: Props<K>) {
  const query = useContentEntry(apiKind, id)
  return (
    <QueryState query={query} loadingLabel="正在載入內容…" notFound={{ title: '找不到這筆內容', ...notFound }}>
      {(entry) => <LoadedEditor key={entry.id} apiKind={apiKind} queryId={id} entry={entry} back={back} />}
    </QueryState>
  )
}

function LoadedEditor<K extends ApiContentKind>({
  apiKind,
  queryId,
  entry,
  back,
}: {
  apiKind: K
  queryId: string
  entry: ContentEntryView<PayloadByApiKind[K]>
  back?: { to: string; label: string }
}) {
  const definition = KIND_DEFINITIONS[apiKind]
  const api = useContentEntryApi(apiKind, queryId, entry, definition.fieldLabels)
  return <ContentEditor definition={definition} entry={entry} api={api} back={back} />
}
