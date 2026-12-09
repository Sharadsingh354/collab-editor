import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@collab/shared';
import { authApi } from './auth-api';

export const ME_KEY = ['me'] as const;

export function useCurrentUser() {
  return useQuery({ queryKey: ME_KEY, queryFn: authApi.me, staleTime: Infinity, retry: false });
}

function useStoreUser() {
  const queryClient = useQueryClient();
  return (user: PublicUser) => queryClient.setQueryData(ME_KEY, user);
}

export function useLogin() {
  const storeUser = useStoreUser();
  return useMutation({ mutationFn: authApi.login, onSuccess: storeUser });
}

export function useRegister() {
  const storeUser = useStoreUser();
  return useMutation({ mutationFn: authApi.register, onSuccess: storeUser });
}

export function useUpdateProfile() {
  const storeUser = useStoreUser();
  return useMutation({ mutationFn: authApi.updateProfile, onSuccess: storeUser });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    // Even if the request fails, the person asked to leave: drop everything cached for them.
    // onSettled: () => {
    //   queryClient.clear();
    //   queryClient.setQueryData(ME_KEY, null);
    // },
    onSettled: () => {
      queryClient.setQueryData(ME_KEY, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== ME_KEY[0],
      });
    },
  });
}
