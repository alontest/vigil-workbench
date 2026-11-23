import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../../../components/ui/Button";
import { EmptyState, ErrorState } from "../../../components/ui/Feedback";
import { Spinner } from "../../../components/ui/Loading";
import { PageContainer, PageHeader } from "../../../components/ui/PageHeader";
import { isApiError } from "../../../lib/api/errors";
import type { RepoConnectionSummary } from "../api/types";
import { PROVIDER_LABELS, REPO_TEST_RESULT_LABELS } from "../api/types";
import { RepoConnectionForm } from "../components/RepoConnectionForm";
import styles from "../components/repo.module.css";
import { RepoStatusBadge } from "../components/RepoStatusBadge";
import { TokenExpiryHint } from "../components/TokenExpiryHint";
import { formatTimestamp } from "../format";
import {
  useDeleteRepoConnection,
  useRepoConnections,
  useTestSavedRepoConnection,
} from "../hooks/useRepoConnections";

export function RepoConnectionsPage() {
  const query = useRepoConnections();
  const testSaved = useTestSavedRepoConnection();
  const remove = useDeleteRepoConnection();

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RepoConnectionSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const items = query.data?.items ?? [];

  async function onDelete(conn: RepoConnectionSummary) {
    setActionError(null);
    try {
      await remove.mutateAsync(conn.connectionId);
    } catch (error) {
      setActionError(
        isApiError(error) ? error.message : "删除连接失败，请稍后重试。",
      );
    }
  }

  return (
    <PageContainer tier="xl">
      <PageHeader
        title="代码平台连接"
        description="分别配置云效 Codeup 与 GitHub 的只读访问令牌；一次配置，在项目上下文中绑定仓库时直接选择，令牌轮换一处生效。"
        actions={
          <Button
            type="button"
            onClick={() => {
              setEditing(null);
              setCreating(true);
            }}
          >
            新建连接
          </Button>
        }
      />

      {creating || editing ? (
        <RepoConnectionForm
          key={editing?.connectionId ?? "create"}
          initial={editing ?? undefined}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      ) : null}

      {actionError ? (
        <p className={styles.bannerError} role="alert" style={{ marginTop: 12 }}>
          {actionError}
        </p>
      ) : null}

      <section
        className={styles.card}
        style={{ marginTop: 16 }}
        aria-label="已保存的代码平台连接"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 className={styles.cardTitle}>已配置连接（{items.length}）</h2>
            <p className={styles.muted}>
              配置完成后，前往 <Link to="/projects">项目上下文</Link>{" "}
              即可直接勾选对应组织或账号下的仓库。
            </p>
          </div>
        </div>

        {query.isPending ? (
          <Spinner label="加载代码平台连接" />
        ) : query.isError ? (
          <ErrorState
            message="无法加载代码平台连接"
            onRetry={() => void query.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="还没有代码平台连接"
            description="点击右上角「新建连接」，配置云效 Codeup 或 GitHub 只读令牌。云效支持自动读取所属组织列表。"
          />
        ) : (
          <div className={styles.bindingList} data-testid="repo-connection-list">
            {items.map((conn) => {
              const testing =
                testSaved.isPending &&
                testSaved.variables === conn.connectionId;
              const deleting =
                remove.isPending && remove.variables === conn.connectionId;
              return (
                <article
                  key={conn.connectionId}
                  className={styles.bindingRow}
                  data-testid="repo-connection-row"
                >
                  <div className={styles.bindingMain}>
                    <div className={styles.rowMeta}>
                      <span className={styles.providerTag}>
                        {PROVIDER_LABELS[conn.provider]}
                      </span>
                      <strong>{conn.name}</strong>
                      <RepoStatusBadge status={conn.status} />
                      <TokenExpiryHint expiresAt={conn.tokenExpiresAt} />
                    </div>
                    <div className={styles.rowMeta}>
                      {conn.provider === "yunxiao" ? (
                        <span>
                          组织{" "}
                          <strong>{conn.orgName ?? conn.orgId ?? "—"}</strong>
                          {conn.orgName && conn.orgId ? (
                            <span className={styles.mono}> ({conn.orgId})</span>
                          ) : null}
                        </span>
                      ) : null}
                      <span>
                        令牌{" "}
                        <span className={styles.mono}>{conn.tokenMasked}</span>
                      </span>
                      <span>已关联 {conn.activeBindingCount} 个活跃仓库</span>
                      <span className={styles.mono}>{conn.apiBaseUrl}</span>
                    </div>
                    <div className={styles.rowMeta}>
                      <span className={styles.muted}>
                        上次测试{" "}
                        {conn.lastVerifiedAt
                          ? `${formatTimestamp(conn.lastVerifiedAt)} · ${
                              conn.lastVerifyResult
                                ? REPO_TEST_RESULT_LABELS[conn.lastVerifyResult]
                                : "未知"
                            }`
                          : "从未测试"}
                        {conn.lastVerifyMessage
                          ? `（${conn.lastVerifyMessage}）`
                          : ""}
                      </span>
                    </div>
                  </div>
                  <div className={styles.rowActions}>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={testing}
                      onClick={() => testSaved.mutate(conn.connectionId)}
                    >
                      测试连接
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setCreating(false);
                        setEditing(conn);
                      }}
                    >
                      编辑 / 轮换令牌
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      loading={deleting}
                      disabled={conn.activeBindingCount > 0}
                      title={
                        conn.activeBindingCount > 0
                          ? "仍有活跃仓库绑定使用此连接，请先解绑后再删除"
                          : "删除连接"
                      }
                      onClick={() => void onDelete(conn)}
                    >
                      删除
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </PageContainer>
  );
}
