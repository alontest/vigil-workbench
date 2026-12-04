import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../../../components/ui/Button";
import { PageContainer, PageHeader } from "../../../components/ui/PageHeader";
import { Select } from "../../../components/ui/Select";
import { apiFetch } from "../../../lib/api/client";
import { isApiError } from "../../../lib/api/errors";
import { queryKeys } from "../../../lib/api/keys";
import type {
  KnowledgeImportResponse,
  KnowledgePreflightResponse,
} from "../api/types";
import { validateKnowledgeFiles } from "../components/KbFileValidationList";
import { KbImportPanel } from "../components/KbImportPanel";
import { KbImportReport } from "../components/KbImportReport";
import { KbPreflightReport } from "../components/KbPreflightReport";
import { useImportKnowledge } from "../hooks/useImportKnowledge";
import { usePreflightKnowledge } from "../hooks/usePreflightKnowledge";
import styles from "../components/knowledge.module.css";

interface ProjectPage {
  items: { projectId: number; name: string }[];
  nextCursor: string | null;
}

/** 项目、名称或文件任一变化都让已完成的预检失效。 */
function selectionKey(projectId: string, name: string, files: File[]): string {
  return [
    projectId,
    name.trim(),
    ...files.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
  ].join("|");
}

export function KnowledgeImportPage() {
  const navigate = useNavigate();
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<KnowledgeImportResponse | null>(null);
  const [preflight, setPreflight] = useState<{
    key: string;
    data: KnowledgePreflightResponse;
  } | null>(null);
  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: () => apiFetch<ProjectPage>("/projects"),
  });
  const mutation = useImportKnowledge();
  const preflightMutation = usePreflightKnowledge();
  const validation = validateKnowledgeFiles(files);
  const currentKey = selectionKey(projectId, name, files);
  const activePreflight =
    preflight && preflight.key === currentKey ? preflight.data : null;

  function input() {
    return {
      projectId: Number(projectId),
      name: name.trim() || undefined,
      files,
    };
  }

  function runPreflight() {
    if (!projectId) {
      setSubmitError("请选择项目。");
      return;
    }
    if (!validation.canSubmit) {
      return;
    }
    setSubmitError(null);
    const key = currentKey;
    preflightMutation.mutate(input(), {
      onSuccess: (data) => setPreflight({ key, data }),
      onError: (error) =>
        setSubmitError(
          isApiError(error)
            ? `预检失败：${error.message}（${error.code}）`
            : "预检失败，请重试。",
        ),
    });
  }

  function submit() {
    if (!projectId) {
      setSubmitError("请选择项目。");
      return;
    }
    if (!validation.canSubmit) {
      return;
    }
    if (!activePreflight) {
      setSubmitError("请先预检。");
      return;
    }
    setSubmitError(null);
    mutation.mutate(input(), {
      onSuccess: (data) => setResult(data),
      onError: (error) =>
        setSubmitError(
          isApiError(error)
            ? `${error.message}（${error.code}）`
            : "导入失败，请重试。",
        ),
    });
  }

  function reset() {
    setResult(null);
    setPreflight(null);
    setFiles([]);
    setName("");
    setSubmitError(null);
  }

  return (
    <PageContainer tier="sm" className={styles.page}>
      <PageHeader
        backLink={{ to: "/knowledge-bases", label: "知识库" }}
        title="导入知识库"
        description="同名重新导入会生成新版本，旧版本只读保留。"
      />

      {result ? (
        <div className={styles.stack}>
          <KbImportReport
            report={result.importReport}
            kbName={result.kb.name}
            version={result.kb.version}
            versionBumped={result.importReport.versionBumped ?? false}
            previousVersion={result.importReport.previousVersion ?? null}
          />
          <div className={styles.actions}>
            <Button type="button" variant="secondary" onClick={reset}>
              再导入一个
            </Button>
            <Button
              type="button"
              onClick={() => navigate(`/knowledge-bases/${result.kb.kbId}`)}
            >
              查看知识库
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.stack}>
          <section className={styles.stepCard}>
            <div className={styles.stepHead}>
              <span className={styles.stepIndex} aria-hidden="true">
                1
              </span>
              <h2 className={styles.stepTitle}>选择项目</h2>
            </div>
            <label className={styles.stack}>
              <span>项目</span>
              <Select
                aria-label="项目"
                value={projectId}
                placeholder="请选择项目"
                options={(projectsQuery.data?.items ?? []).map((project) => ({
                  value: String(project.projectId),
                  label: project.name,
                }))}
                onChange={setProjectId}
              />
            </label>
          </section>

          <section className={styles.stepCard}>
            <div className={styles.stepHead}>
              <span className={styles.stepIndex} aria-hidden="true">
                2
              </span>
              <h2 className={styles.stepTitle}>选择文件并导入</h2>
            </div>
            <KbImportPanel
              files={files}
              validation={validation}
              name={name}
              submitting={mutation.isPending}
              preflighting={preflightMutation.isPending}
              preflightReady={activePreflight !== null}
              submitError={submitError}
              onNameChange={setName}
              onFilesChange={setFiles}
              onPreflight={runPreflight}
              onSubmit={submit}
              onCancel={() => setFiles([])}
            >
              {activePreflight ? (
                <KbPreflightReport preflight={activePreflight} />
              ) : null}
            </KbImportPanel>
          </section>
        </div>
      )}
    </PageContainer>
  );
}
