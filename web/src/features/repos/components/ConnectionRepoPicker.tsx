import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/Button";
import { FormField } from "../../../components/ui/FormField";
import { Input } from "../../../components/ui/Input";
import { Spinner } from "../../../components/ui/Loading";
import { isApiError } from "../../../lib/api/errors";
import type {
  RepoBindingSummary,
  RepoConnectionSummary,
  RepoDiscoverItem,
} from "../api/types";
import { PROVIDER_LABELS, REPO_TEST_RESULT_LABELS } from "../api/types";
import { useCreateRepoBinding } from "../hooks/useRepoBindings";
import { useConnectionRepos } from "../hooks/useRepoConnections";
import { parseRepoUrl } from "../lib/parseRepoUrl";
import styles from "./repo.module.css";

export interface ConnectionRepoPickerProps {
  projectId: number;
  connections: RepoConnectionSummary[];
  existingBindings: RepoBindingSummary[];
  onClose: () => void;
  onSaved: (binding: RepoBindingSummary) => void;
}

function isAlreadyBound(
  item: RepoDiscoverItem,
  connection: RepoConnectionSummary,
  existingBindings: RepoBindingSummary[],
): boolean {
  const idLower = item.repoIdentifier.toLowerCase();
  const pathLower = item.pathWithNamespace.toLowerCase();
  return existingBindings.some((binding) => {
    if (binding.status === "revoked" || binding.provider !== connection.provider) {
      return false;
    }
    return (
      binding.repoId.toLowerCase() === idLower ||
      binding.repoName.toLowerCase() === pathLower ||
      binding.repoName.toLowerCase() === idLower
    );
  });
}

export function ConnectionRepoPicker({
  projectId,
  connections,
  existingBindings,
  onClose,
  onSaved,
}: ConnectionRepoPickerProps) {
  const [selectedConnectionId, setSelectedConnectionId] = useState<string>(
    () => connections[0]?.connectionId ?? "",
  );
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [manualRepo, setManualRepo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeConnection =
    connections.find((item) => item.connectionId === selectedConnectionId) ??
    connections[0] ??
    null;

  const reposQuery = useConnectionRepos(
    activeConnection?.connectionId ?? null,
    search,
  );
  const create = useCreateRepoBinding(projectId);

  function toggleRepo(repoId: string) {
    setSelectedIds((prev) =>
      prev.includes(repoId)
        ? prev.filter((item) => item !== repoId)
        : [...prev, repoId],
    );
    setErrorMessage(null);
  }

  function changeManualRepo(value: string) {
    if (activeConnection) {
      const looksLikeUrl =
        value.trimStart().startsWith("http") ||
        value.includes("codeup.aliyun.com") ||
        value.includes("github.com");
      if (looksLikeUrl) {
        const parsed = parseRepoUrl(activeConnection.provider, value);
        if (parsed) {
          setManualRepo(parsed.repoIdentifier);
          setErrorMessage(null);
          return;
        }
      }
    }
    setManualRepo(value);
    setErrorMessage(null);
  }

  async function onBindSelected() {
    if (!activeConnection) {
      return;
    }
    const targets = [...selectedIds];
    const extra = manualRepo.trim();
    if (extra && !targets.includes(extra)) {
      targets.push(extra);
    }
    if (targets.length === 0) {
      setErrorMessage("请至少勾选一个仓库，或输入仓库标识 / URL。");
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    let lastSaved: RepoBindingSummary | null = null;
    const failures: string[] = [];
    for (const repoIdentifier of targets) {
      try {
        lastSaved = await create.mutateAsync({
          connectionId: activeConnection.connectionId,
          repoIdentifier,
        });
      } catch (error) {
        failures.push(
          `${repoIdentifier}：${isApiError(error) ? error.message : "绑定失败"}`,
        );
      }
    }
    setSubmitting(false);
    if (failures.length > 0) {
      setErrorMessage(failures.join("；"));
      if (lastSaved) {
        onSaved(lastSaved);
      }
      return;
    }
    if (lastSaved) {
      onSaved(lastSaved);
      onClose();
    }
  }

  const discoverData = reposQuery.data;
  const items = discoverData?.result === "success" ? discoverData.items : [];
  const totalSelected =
    selectedIds.length +
    (manualRepo.trim() && !selectedIds.includes(manualRepo.trim()) ? 1 : 0);

  return (
    <>
      <FormField
        label="选择代码平台连接"
        required
        hint="已保存的连接会直接复用加密令牌，无需重复粘贴。"
      >
        <div className={styles.actionsInline}>
          <select
            aria-label="选择代码平台连接"
            className={styles.selectInput}
            value={activeConnection?.connectionId ?? ""}
            onChange={(event) => {
              setSelectedConnectionId(event.target.value);
              setSelectedIds([]);
              setErrorMessage(null);
            }}
          >
            {connections.map((conn) => (
              <option key={conn.connectionId} value={conn.connectionId}>
                {conn.name}（{PROVIDER_LABELS[conn.provider]}
                {conn.orgName ? ` · ${conn.orgName}` : ""} · {conn.tokenMasked}）
              </option>
            ))}
          </select>
          <Link to="/repo-connections">管理连接</Link>
        </div>
      </FormField>

      <FormField label="筛选仓库">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="输入仓库名关键词筛选"
        />
      </FormField>

      {reposQuery.isPending ? (
        <Spinner label="加载连接下的仓库列表" />
      ) : reposQuery.isError ? (
        <p className={styles.bannerError} role="alert">
          无法拉取仓库列表，请检查网络连接或令牌状态。
        </p>
      ) : discoverData && discoverData.result !== "success" ? (
        <p className={styles.bannerError} role="alert">
          {REPO_TEST_RESULT_LABELS[discoverData.result]}：{discoverData.message}
          （可前往 <Link to="/repo-connections">代码平台连接</Link> 轮换令牌）
        </p>
      ) : items.length === 0 ? (
        <p className={styles.muted}>当前筛选条件下没有可展示的仓库。</p>
      ) : (
        <div
          className={styles.browseList}
          data-testid="connection-repo-list"
          role="group"
          aria-label="可选仓库列表"
        >
          {items.map((item) => {
            const bound =
              activeConnection !== null &&
              isAlreadyBound(item, activeConnection, existingBindings);
            const checked = selectedIds.includes(item.repoIdentifier);
            return (
              <label
                key={item.repoIdentifier}
                className={[
                  styles.checkRow,
                  bound ? styles.checkRowDisabled : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className={styles.checkRowLabel}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={bound || submitting}
                    onChange={() => toggleRepo(item.repoIdentifier)}
                  />
                  <span className={styles.browseName}>
                    {item.pathWithNamespace}
                  </span>
                </span>
                <span className={styles.muted}>
                  {bound
                    ? "已绑定"
                    : item.defaultBranch
                      ? `默认分支 ${item.defaultBranch}`
                      : item.repoIdentifier}
                </span>
              </label>
            );
          })}
        </div>
      )}

      <FormField
        label="或直接输入仓库标识 / URL（可选）"
        hint="当目标仓库不在上方列表前 100 项时，可直接粘贴仓库 URL 或输入路径/ID。"
      >
        <Input
          value={manualRepo}
          onChange={(event) => changeManualRepo(event.target.value)}
          placeholder={
            activeConnection?.provider === "github"
              ? "如 owner/repo"
              : "如 group/repo 或数字仓库 ID"
          }
        />
      </FormField>

      {errorMessage ? (
        <p className={styles.bannerError} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <div className={styles.formFoot}>
        <span className={styles.muted}>
          {activeConnection
            ? `使用连接「${activeConnection.name}」`
            : "未选择连接"}
        </span>
        <div className={styles.actionsInline}>
          <Button type="button" variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            type="button"
            onClick={() => void onBindSelected()}
            loading={submitting}
            disabled={totalSelected === 0 || submitting}
          >
            {totalSelected > 0
              ? `绑定所选仓库（${totalSelected}）`
              : "绑定所选仓库"}
          </Button>
        </div>
      </div>
    </>
  );
}
