import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { versionsApi } from './versions-api';

const listKey = (documentId: string) => ['documents', 'versions', documentId] as const;
const detailKey = (documentId: string, versionId: string) =>
  ['documents', 'versions', documentId, versionId] as const;

/** While the panel is open the list refreshes, so new automatic versions appear by themselves. */
export function useVersions(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: listKey(documentId),
    queryFn: () => versionsApi.list(documentId),
    enabled,
    refetchInterval: enabled ? 15_000 : false,
    retry: false,
  });
}

export function useVersionDetail(documentId: string, versionId: string | null) {
  return useQuery({
    queryKey: detailKey(documentId, versionId ?? ''),
    queryFn: () => versionsApi.get(documentId, versionId as string),
    enabled: versionId !== null,
    // A version never changes once created, so there is no reason to refetch it.
    staleTime: Infinity,
    retry: false,
  });
}

export function useRestoreVersion(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (versionId: string) => versionsApi.restore(documentId, versionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listKey(documentId) }),
  });
}
