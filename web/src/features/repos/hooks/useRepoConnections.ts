import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRepoConnection,
  deleteRepoConnection,
  listConnectionRepos,
  listRepoConnections,
  probeRepoConnectionOrgs,
  testSavedRepoConnection,
  testUnsavedRepoConnection,
  updateRepoConnection,
} from "../api/client";
import { repoKeys } from "../api/keys";
import type {
  RepoConnectionCreateInput,
  RepoConnectionUpdateInput,
} from "../api/types";

export function useRepoConnections(provider?: string) {
  return useQuery({
    queryKey: repoKeys.connections(provider),
    queryFn: () => listRepoConnections(provider),
  });
}

export function useConnectionRepos(
  connectionId: string | null,
  search: string,
) {
  return useQuery({
    queryKey: repoKeys.connectionRepos(connectionId ?? "", search),
    queryFn: () =>
      listConnectionRepos(connectionId as string, {
        search: search.trim() || undefined,
        limit: 100,
      }),
    enabled: Boolean(connectionId),
  });
}

export function useProbeConnectionOrgs() {
  return useMutation({
    mutationFn: (input: {
      provider: "yunxiao";
      apiBaseUrl?: string | null;
      token: string;
    }) => probeRepoConnectionOrgs(input),
  });
}

export function useTestUnsavedRepoConnection() {
  return useMutation({
    mutationFn: (input: {
      provider: string;
      apiBaseUrl?: string | null;
      orgId?: string | null;
      token: string;
    }) => testUnsavedRepoConnection(input),
  });
}

export function useCreateRepoConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RepoConnectionCreateInput) =>
      createRepoConnection(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: repoKeys.all });
    },
  });
}

export function useUpdateRepoConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      connectionId,
      input,
    }: {
      connectionId: string;
      input: RepoConnectionUpdateInput;
    }) => updateRepoConnection(connectionId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: repoKeys.all });
    },
  });
}

export function useTestSavedRepoConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (connectionId: string) => testSavedRepoConnection(connectionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: repoKeys.all });
    },
  });
}

export function useDeleteRepoConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (connectionId: string) => deleteRepoConnection(connectionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: repoKeys.all });
    },
  });
}
