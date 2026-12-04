import { useMutation } from "@tanstack/react-query";
import { preflightKnowledgeBase, type ImportKnowledgeInput } from "../api/client";

export function usePreflightKnowledge() {
  return useMutation({
    mutationFn: (input: ImportKnowledgeInput) => preflightKnowledgeBase(input),
  });
}
