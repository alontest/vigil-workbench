import { apiFetch, queryString } from "../../../lib/api/client";
import type {
  BranchSummary,
  BrowsePage,
  CommitSummary,
  Page,
  RepoBaselineDocument,
  RepoBindingCreateInput,
  RepoBindingSummary,
  RepoConnectionCreateInput,
  RepoConnectionProbeOrgsResponse,
  RepoConnectionSummary,
  RepoConnectionTestInput,
  RepoConnectionTestProbeResponse,
  RepoConnectionTestResponse,
  RepoConnectionUpdateInput,
  RepoDiscoverInput,
  RepoDiscoverResponse,
  RepoFileContent,
  RepositorySummary,
  RepoSyncRecord,
  RepoSyncResponse,
  TreePage,
} from "./types";

export function listRepoConnections(
  provider?: string,
): Promise<{ items: RepoConnectionSummary[] }> {
  return apiFetch<{ items: RepoConnectionSummary[] }>(
    `/repo-connections${queryString({ provider })}`,
  );
}

export function probeRepoConnectionOrgs(input: {
  provider: "yunxiao";
  apiBaseUrl?: string | null;
  token: string;
}): Promise<RepoConnectionProbeOrgsResponse> {
  return apiFetch<RepoConnectionProbeOrgsResponse>(
    "/repo-connections/probe-orgs",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function testUnsavedRepoConnection(input: {
  provider: string;
  apiBaseUrl?: string | null;
  orgId?: string | null;
  token: string;
}): Promise<RepoConnectionTestProbeResponse> {
  return apiFetch<RepoConnectionTestProbeResponse>("/repo-connections/test", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createRepoConnection(
  input: RepoConnectionCreateInput,
): Promise<RepoConnectionSummary> {
  return apiFetch<RepoConnectionSummary>("/repo-connections", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateRepoConnection(
  connectionId: string,
  input: RepoConnectionUpdateInput,
): Promise<RepoConnectionSummary> {
  return apiFetch<RepoConnectionSummary>(`/repo-connections/${connectionId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function testSavedRepoConnection(
  connectionId: string,
): Promise<RepoConnectionTestProbeResponse> {
  return apiFetch<RepoConnectionTestProbeResponse>(
    `/repo-connections/${connectionId}/test`,
    { method: "POST" },
  );
}

export function listConnectionRepos(
  connectionId: string,
  filters: { search?: string; limit?: number } = {},
): Promise<RepoDiscoverResponse> {
  return apiFetch<RepoDiscoverResponse>(
    `/repo-connections/${connectionId}/repositories${queryString({
      search: filters.search,
      limit: filters.limit,
    })}`,
  );
}

export function deleteRepoConnection(connectionId: string): Promise<void> {
  return apiFetch<void>(`/repo-connections/${connectionId}`, {
    method: "DELETE",
  });
}

export function listRepoBindings(
  projectId: number,
  filters: { limit?: number; cursor?: string | null } = {},
): Promise<Page<RepoBindingSummary>> {
  return apiFetch<Page<RepoBindingSummary>>(
    `/projects/${projectId}/repo-bindings${queryString({
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function createRepoBinding(
  projectId: number,
  input: RepoBindingCreateInput,
): Promise<RepoBindingSummary> {
  return apiFetch<RepoBindingSummary>(
    `/projects/${projectId}/repo-bindings`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function getRepoBinding(bindingId: string): Promise<RepoBindingSummary> {
  return apiFetch<RepoBindingSummary>(`/repo-bindings/${bindingId}`);
}

export function updateRepoToken(
  bindingId: string,
  token: string,
): Promise<RepoBindingSummary> {
  return apiFetch<RepoBindingSummary>(`/repo-bindings/${bindingId}/token`, {
    method: "PATCH",
    body: JSON.stringify({ token }),
  });
}

export function testSavedConnection(
  bindingId: string,
): Promise<RepoConnectionTestResponse> {
  return apiFetch<RepoConnectionTestResponse>(
    `/repo-bindings/${bindingId}/test-connection`,
    { method: "POST" },
  );
}

export function testUnsavedConnection(
  input: RepoConnectionTestInput,
): Promise<RepoConnectionTestResponse> {
  return apiFetch<RepoConnectionTestResponse>("/repo-bindings/test-connection", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function discoverRepos(
  input: RepoDiscoverInput,
): Promise<RepoDiscoverResponse> {
  return apiFetch<RepoDiscoverResponse>("/repo-bindings/discover", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function syncRepo(bindingId: string): Promise<RepoSyncResponse> {
  return apiFetch<RepoSyncResponse>(`/repo-bindings/${bindingId}/sync`, {
    method: "POST",
  });
}

export function listSyncRecords(
  bindingId: string,
  filters: { limit?: number; cursor?: string | null } = {},
): Promise<Page<RepoSyncRecord>> {
  return apiFetch<Page<RepoSyncRecord>>(
    `/repo-bindings/${bindingId}/sync-records${queryString({
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function unbindRepo(bindingId: string): Promise<RepoBindingSummary> {
  return apiFetch<RepoBindingSummary>(`/repo-bindings/${bindingId}/unbind`, {
    method: "POST",
  });
}

interface BrowseFilters {
  repoId?: string | null;
  search?: string;
  limit?: number;
  cursor?: string | null;
}

export function listRepositories(
  bindingId: string,
  filters: BrowseFilters = {},
): Promise<BrowsePage<RepositorySummary>> {
  return apiFetch<BrowsePage<RepositorySummary>>(
    `/repo-bindings/${bindingId}/repositories${queryString({
      search: filters.search,
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function listBranches(
  bindingId: string,
  filters: BrowseFilters = {},
): Promise<BrowsePage<BranchSummary>> {
  return apiFetch<BrowsePage<BranchSummary>>(
    `/repo-bindings/${bindingId}/branches${queryString({
      repoId: filters.repoId,
      search: filters.search,
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function listCommits(
  bindingId: string,
  filters: BrowseFilters & { ref: string },
): Promise<BrowsePage<CommitSummary>> {
  return apiFetch<BrowsePage<CommitSummary>>(
    `/repo-bindings/${bindingId}/commits${queryString({
      repoId: filters.repoId,
      ref: filters.ref,
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function listTree(
  bindingId: string,
  filters: BrowseFilters & { ref: string; path?: string },
): Promise<TreePage> {
  return apiFetch<TreePage>(
    `/repo-bindings/${bindingId}/tree${queryString({
      repoId: filters.repoId,
      ref: filters.ref,
      path: filters.path,
      limit: filters.limit,
      cursor: filters.cursor,
    })}`,
  );
}

export function readRepoFile(
  bindingId: string,
  filters: { repoId?: string | null; ref: string; path: string },
): Promise<RepoFileContent> {
  return apiFetch<RepoFileContent>(
    `/repo-bindings/${bindingId}/file${queryString({
      repoId: filters.repoId,
      ref: filters.ref,
      path: filters.path,
    })}`,
  );
}

export function getRepoBaseline(
  bindingId: string,
): Promise<RepoBaselineDocument> {
  return apiFetch<RepoBaselineDocument>(`/repo-bindings/${bindingId}/baseline`);
}
