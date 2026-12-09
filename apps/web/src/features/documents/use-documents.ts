import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { documentsApi } from './documents-api';

const LISTS = ['documents', 'list'] as const;
export const detailKey = (id: string) => ['documents', 'detail', id] as const;

export function useDocuments(query: string) {
  return useInfiniteQuery({
    queryKey: [...LISTS, query],
    queryFn: ({ pageParam }) => documentsApi.list({ query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    // While a new search is loading, keep showing the previous results instead of a blank list.
    placeholderData: keepPreviousData,
  });
}

export function useDocument(id: string) {
  return useQuery({ queryKey: detailKey(id), queryFn: () => documentsApi.get(id), retry: false });
}

export function useCreateDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => documentsApi.create(),
    onSuccess: (document) => {
      queryClient.setQueryData(detailKey(document.id), document);
      return queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}

export function useRenameDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => documentsApi.rename(id, title),
    onSuccess: (document) => {
      queryClient.setQueryData(detailKey(document.id), document);
      return queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => documentsApi.remove(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: detailKey(id) });
      return queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}
