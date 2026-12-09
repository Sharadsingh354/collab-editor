import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShareableRole } from '@collab/shared';
import { sharingApi } from './sharing-api';

const permissionsKey = (documentId: string) => ['documents', 'permissions', documentId] as const;

export function usePermissions(documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: permissionsKey(documentId),
    queryFn: () => sharingApi.list(documentId),
    enabled,
    retry: false,
  });
}

/** Every sharing change re-reads the list, so the dialog always shows what the server has. */
function useSharingMutation<TVariables, TResult>(
  documentId: string,
  mutationFn: (variables: TVariables) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: permissionsKey(documentId) }),
  });
}

export function useShareDocument(documentId: string) {
  return useSharingMutation(documentId, (input: { email: string; role: ShareableRole }) =>
    sharingApi.share(documentId, input.email, input.role),
  );
}

export function useChangeRole(documentId: string) {
  return useSharingMutation(documentId, (input: { userId: string; role: ShareableRole }) =>
    sharingApi.changeRole(documentId, input.userId, input.role),
  );
}

export function useRemovePerson(documentId: string) {
  return useSharingMutation(documentId, (userId: string) => sharingApi.remove(documentId, userId));
}

export function useSetLink(documentId: string) {
  return useSharingMutation(documentId, (role: ShareableRole) =>
    sharingApi.setLink(documentId, role),
  );
}

export function useDisableLink(documentId: string) {
  return useSharingMutation(documentId, () => sharingApi.disableLink(documentId));
}

export function useAcceptLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => sharingApi.acceptLink(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['documents', 'list'] }),
  });
}
