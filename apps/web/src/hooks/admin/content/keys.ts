/* 內容領域的 Query key；第一段固定為 'content' */
export const contentKeys = {
  all: ['content'] as const,
  lists: (kind: string) => ['content', kind, 'list'] as const,
  list: (kind: string, query: object) => ['content', kind, 'list', query] as const,
  options: (kind: string, category: string) => ['content', kind, 'options', category] as const,
  detail: (kind: string, id: string) => ['content', kind, 'detail', id] as const,
  singleton: (kind: string) => ['content', kind, 'singleton'] as const,
  revisions: (kind: string, id: string) => ['content', kind, 'revisions', id] as const,
  revision: (kind: string, id: string, revisionId: string) => ['content', kind, 'revision', id, revisionId] as const,
  review: ['content', 'review'] as const,
}
