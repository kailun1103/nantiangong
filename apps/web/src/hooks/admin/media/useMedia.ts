import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  fetchMedia,
  fetchMediaFacets,
  fetchMediaList,
  fetchMediaUsages,
  purgeMedia,
  restoreMedia,
  retryMedia,
  trashMedia,
  updateMedia,
  type MediaDetail,
  type MediaListQuery,
  type MediaUpdateInput,
} from './api'
import { mediaKeys } from './keys'

export function useMediaList(query: MediaListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: mediaKeys.list(query),
    queryFn: ({ signal }) => fetchMediaList(query, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useMediaDetail(id: string | null) {
  return useQuery({
    queryKey: mediaKeys.detail(id ?? ''),
    queryFn: ({ signal }) => fetchMedia(id ?? '', signal),
    enabled: id !== null && id !== '',
  })
}

export function useMediaUsages(id: string) {
  return useQuery({
    queryKey: mediaKeys.usages(id),
    queryFn: ({ signal }) => fetchMediaUsages(id, signal),
  })
}

export function useMediaFacets() {
  return useQuery({
    queryKey: mediaKeys.facets,
    queryFn: ({ signal }) => fetchMediaFacets(signal),
    staleTime: 60_000,
  })
}

/** 變更後：更新詳細快取，並讓列表、篩選與選圖器重新取得 */
function useApplyMediaChange() {
  const queryClient = useQueryClient()
  return async (media: MediaDetail | null, id: string) => {
    if (media) queryClient.setQueryData(mediaKeys.detail(id), media)
    else queryClient.removeQueries({ queryKey: mediaKeys.detail(id) })
    await queryClient.invalidateQueries({ queryKey: mediaKeys.lists })
    await queryClient.invalidateQueries({ queryKey: mediaKeys.facets })
  }
}

export function useUpdateMedia(id: string) {
  const apply = useApplyMediaChange()
  return useMutation({
    mutationFn: (input: MediaUpdateInput) => updateMedia(id, input),
    onSuccess: (media) => apply(media, id),
  })
}

export function useRetryMedia() {
  const apply = useApplyMediaChange()
  return useMutation({
    mutationFn: (id: string) => retryMedia(id),
    onSuccess: (media) => apply(media, media.id),
  })
}

export function useTrashMedia() {
  const apply = useApplyMediaChange()
  return useMutation({
    mutationFn: (id: string) => trashMedia(id),
    onSuccess: (media) => apply(media, media.id),
  })
}

export function useRestoreMedia() {
  const apply = useApplyMediaChange()
  return useMutation({
    mutationFn: (id: string) => restoreMedia(id),
    onSuccess: (media) => apply(media, media.id),
  })
}

export function usePurgeMedia() {
  const apply = useApplyMediaChange()
  return useMutation({
    mutationFn: (id: string) => purgeMedia(id),
    onSuccess: (_result, id) => apply(null, id),
  })
}
