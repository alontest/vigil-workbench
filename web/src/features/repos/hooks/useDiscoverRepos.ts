import { useMutation } from "@tanstack/react-query";
import { discoverRepos } from "../api/client";
import type { RepoDiscoverInput, RepoDiscoverResponse } from "../api/types";

/**
 * 浏览组织仓库：按表单当前值调用 discover，只读，不落库。
 * 结果只存在于调用方组件 state 中。
 */
export function useDiscoverRepos() {
  return useMutation<RepoDiscoverResponse, Error, RepoDiscoverInput>({
    mutationFn: (input) => discoverRepos(input),
  });
}
