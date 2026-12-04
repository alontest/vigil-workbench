import { useQuery } from "@tanstack/react-query";
import { getKnowledgeHealth } from "../api/client";
import { kbKeys } from "../api/keys";

export function useKnowledgeHealth(kbId: string | undefined) {
  return useQuery({
    queryKey: kbKeys.health(kbId ?? ""),
    queryFn: () => getKnowledgeHealth(kbId as string),
    enabled: Boolean(kbId),
  });
}
