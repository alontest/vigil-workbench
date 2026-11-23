import { useState } from "react";
import { Button } from "../../../components/ui/Button";
import { FormField } from "../../../components/ui/FormField";
import { Input } from "../../../components/ui/Input";
import { isApiError } from "../../../lib/api/errors";
import type {
  RepoConnectionOrgItem,
  RepoConnectionSummary,
  RepoProvider,
  RepoTestResult,
} from "../api/types";
import {
  DEFAULT_API_BASE_URL,
  PROVIDER_LABELS,
  REPO_TEST_RESULT_LABELS,
} from "../api/types";
import {
  useCreateRepoConnection,
  useProbeConnectionOrgs,
  useTestUnsavedRepoConnection,
  useUpdateRepoConnection,
} from "../hooks/useRepoConnections";
import { ProviderSegmented } from "./ProviderSegmented";
import styles from "./repo.module.css";
import { RepoPermissionHint } from "./RepoPermissionHint";
import { TokenField } from "./TokenField";

interface Draft {
  name: string;
  provider: RepoProvider;
  apiBaseUrl: string;
  orgId: string;
  orgName: string;
  token: string;
}

type DraftErrors = Partial<Record<keyof Draft, string>>;

export interface RepoConnectionFormProps {
  initial?: RepoConnectionSummary;
  onClose: () => void;
  onSaved: (connection: RepoConnectionSummary) => void;
}

function toDraft(initial?: RepoConnectionSummary): Draft {
  const provider = initial?.provider ?? "yunxiao";
  return {
    name: initial?.name ?? "",
    provider,
    apiBaseUrl: initial?.apiBaseUrl ?? DEFAULT_API_BASE_URL[provider],
    orgId: initial?.orgId ?? "",
    orgName: initial?.orgName ?? "",
    token: "",
  };
}

export function RepoConnectionForm({
  initial,
  onClose,
  onSaved,
}: RepoConnectionFormProps) {
  const isEdit = Boolean(initial);
  const lockedScope = Boolean(initial && initial.activeBindingCount > 0);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<RepoConnectionOrgItem[]>([]);
  const [orgError, setOrgError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<{
    result: RepoTestResult;
    message: string;
    repoCountHint: number | null;
  } | null>(null);

  const probeOrgs = useProbeConnectionOrgs();
  const testUnsaved = useTestUnsavedRepoConnection();
  const create = useCreateRepoConnection();
  const update = useUpdateRepoConnection();

  const busy = create.isPending || update.isPending;
  const github = draft.provider === "github";

  function patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setGeneralError(null);
    setProbeResult(null);
  }

  function changeProvider(provider: RepoProvider) {
    setDraft((current) => ({
      ...current,
      provider,
      apiBaseUrl: DEFAULT_API_BASE_URL[provider],
      orgId: provider === "github" ? "" : current.orgId,
      orgName: provider === "github" ? "" : current.orgName,
      name:
        !current.name.trim() && provider === "github" ? "GitHub" : current.name,
    }));
    setOrgs([]);
    setOrgError(null);
    setGeneralError(null);
    setProbeResult(null);
  }

  function validate(): DraftErrors {
    const next: DraftErrors = {};
    if (!draft.name.trim()) {
      next.name = "请填写连接名称。";
    }
    if (!github && !draft.orgId.trim()) {
      next.orgId = "云效需要组织 ID，请先读取组织列表或手动填写。";
    }
    if (!isEdit && !draft.token.trim()) {
      next.token = "请填写访问令牌。";
    }
    return next;
  }

  async function onProbeOrgs() {
    setOrgError(null);
    if (!draft.token.trim()) {
      setErrors((prev) => ({
        ...prev,
        token: "请先填写云效访问令牌，再读取组织列表。",
      }));
      return;
    }
    setErrors((prev) => ({ ...prev, token: undefined }));
    try {
      const result = await probeOrgs.mutateAsync({
        provider: "yunxiao",
        apiBaseUrl: draft.apiBaseUrl.trim() || null,
        token: draft.token,
      });
      if (result.result === "success") {
        setOrgs(result.organizations);
        if (result.organizations.length === 1) {
          const only = result.organizations[0];
          setDraft((current) => ({
            ...current,
            orgId: only.orgId,
            orgName: only.name,
            name: current.name.trim() ? current.name : `云效 · ${only.name}`,
          }));
        } else if (result.organizations.length === 0) {
          setOrgError("当前令牌下未查询到可用云效组织。");
        }
      } else {
        setOrgError(
          `${REPO_TEST_RESULT_LABELS[result.result]}：${result.message}`,
        );
      }
    } catch (error) {
      setOrgError(
        isApiError(error) ? error.message : "读取组织列表失败，请重试。",
      );
    }
  }

  async function onTest() {
    setGeneralError(null);
    const next: DraftErrors = {};
    if (!github && !draft.orgId.trim()) {
      next.orgId = "请先选择或填写组织 ID。";
    }
    if (!draft.token.trim()) {
      next.token = "请填写访问令牌后再测试。";
    }
    if (Object.keys(next).length > 0) {
      setErrors((prev) => ({ ...prev, ...next }));
      return;
    }
    setErrors({});
    try {
      const res = await testUnsaved.mutateAsync({
        provider: draft.provider,
        apiBaseUrl: draft.apiBaseUrl.trim() || null,
        orgId: github ? null : draft.orgId.trim(),
        token: draft.token,
      });
      setProbeResult({
        result: res.result,
        message: res.message,
        repoCountHint: res.repoCountHint,
      });
    } catch (error) {
      setGeneralError(
        isApiError(error) ? error.message : "连接测试失败，请稍后重试。",
      );
    }
  }

  async function onSave() {
    const next = validate();
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setErrors({});
    setGeneralError(null);
    try {
      const saved = isEdit && initial
        ? await update.mutateAsync({
            connectionId: initial.connectionId,
            input: {
              name: draft.name.trim(),
              ...(lockedScope
                ? {}
                : {
                    apiBaseUrl: draft.apiBaseUrl.trim() || null,
                    orgId: github ? null : draft.orgId.trim(),
                    orgName: github ? null : draft.orgName.trim() || null,
                  }),
              ...(draft.token.trim() ? { token: draft.token } : {}),
            },
          })
        : await create.mutateAsync({
            name: draft.name.trim(),
            provider: draft.provider,
            apiBaseUrl: draft.apiBaseUrl.trim() || null,
            orgId: github ? null : draft.orgId.trim(),
            orgName: github ? null : draft.orgName.trim() || null,
            token: draft.token,
          });
      onSaved(saved);
    } catch (error) {
      setGeneralError(
        isApiError(error) ? error.message : "保存连接失败，请稍后重试。",
      );
    }
  }

  return (
    <div className={styles.formCard} data-testid="repo-connection-form">
      <div className={styles.sectionHead}>
        <div>
          <h3 className={styles.formTitle}>
            {isEdit ? "编辑代码平台连接" : "新建代码平台连接"}
          </h3>
          <p className={styles.muted}>
            {isEdit
              ? "留空令牌保持原值；填写新令牌后，关联的所有仓库绑定会自动生效。"
              : "配置一次平台只读令牌，后续在项目里添加仓库直接勾选即可。"}
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onClose}>
          关闭
        </Button>
      </div>

      <FormField label="平台类型" required>
        <ProviderSegmented
          value={draft.provider}
          onChange={changeProvider}
          disabled={isEdit || busy}
        />
      </FormField>

      <TokenField
        value={draft.token}
        onChange={(value) => patch("token", value)}
        mode={isEdit ? "update" : "create"}
        error={errors.token}
      />

      {github ? null : (
        <>
          <div className={styles.actionsInline}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void onProbeOrgs()}
              loading={probeOrgs.isPending}
              disabled={busy || lockedScope}
            >
              读取组织列表
            </Button>
            <span className={styles.muted}>
              用上方云效令牌自动查询可访问组织，无需手动翻找组织 ID。
            </span>
          </div>

          {orgError ? (
            <p className={styles.bannerError} role="alert">
              {orgError}
            </p>
          ) : null}

          {orgs.length > 0 ? (
            <div
              className={styles.browseList}
              role="listbox"
              aria-label="云效组织列表"
              data-testid="yunxiao-org-list"
            >
              {orgs.map((org) => {
                const selected = draft.orgId === org.orgId;
                return (
                  <button
                    key={org.orgId}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={[
                      styles.browseItem,
                      selected ? styles.browseItemActive : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => {
                      setDraft((current) => ({
                        ...current,
                        orgId: org.orgId,
                        orgName: org.name,
                        name: current.name.trim()
                          ? current.name
                          : `云效 · ${org.name}`,
                      }));
                      setErrors((prev) => ({ ...prev, orgId: undefined }));
                      setProbeResult(null);
                    }}
                  >
                    <span className={styles.browseName}>{org.name}</span>
                    <span className={styles.muted}>
                      ID: <span className={styles.mono}>{org.orgId}</span>
                      {org.description ? ` · ${org.description}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <FormField
            label="组织 ID"
            required
            error={errors.orgId}
            hint={
              lockedScope
                ? "已有活跃仓库绑定使用此连接，不可修改组织 ID。"
                : draft.orgName
                  ? `已选择组织：${draft.orgName}`
                  : "点上方「读取组织列表」自动填充，或手动填写组织 ID。"
            }
          >
            <Input
              value={draft.orgId}
              onChange={(event) => patch("orgId", event.target.value)}
              disabled={lockedScope}
              placeholder="如 691bd13de6c3e0425dbdc7ee"
            />
          </FormField>
        </>
      )}

      <FormField
        label="连接名称"
        required
        error={errors.name}
        hint="用于在添加仓库时快速区分不同组织或账号，例如「云效 · 家乐在线商城」或「GitHub 个人」。"
      >
        <Input
          value={draft.name}
          onChange={(event) => patch("name", event.target.value)}
          placeholder={github ? "如 GitHub 个人" : "如 云效 · 研发组织"}
        />
      </FormField>

      <FormField
        label="API 域名"
        hint={
          github
            ? "GitHub 固定 https://api.github.com（只读）"
            : lockedScope
              ? "已有活跃仓库绑定使用此连接，不可修改 API 域名。"
              : "云效默认 https://openapi-rdc.aliyuncs.com，必须是 https://"
        }
      >
        <Input
          value={draft.apiBaseUrl}
          onChange={(event) => patch("apiBaseUrl", event.target.value)}
          readOnly={github || lockedScope}
          disabled={github || lockedScope}
        />
      </FormField>

      <RepoPermissionHint />

      {!isEdit || draft.token.trim() ? (
        <div className={styles.testStrip}>
          <div className={styles.actionsInline}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void onTest()}
              loading={testUnsaved.isPending}
              disabled={busy}
            >
              测试连接
            </Button>
            {probeResult ? (
              <span className={styles.testDetail}>
                {REPO_TEST_RESULT_LABELS[probeResult.result]} ·{" "}
                {probeResult.message}
                {probeResult.result === "success" &&
                probeResult.repoCountHint !== null
                  ? `（可访问约 ${probeResult.repoCountHint} 个仓库）`
                  : ""}
              </span>
            ) : (
              <span className={styles.muted}>
                使用当前表单值只读探测，不落库。
              </span>
            )}
          </div>
        </div>
      ) : null}

      {generalError ? (
        <p className={styles.bannerError} role="alert">
          {generalError}
        </p>
      ) : null}

      <div className={styles.formFoot}>
        <span className={styles.muted}>
          {PROVIDER_LABELS[draft.provider]} · 密钥加密存储，回显只显示掩码
        </span>
        <div className={styles.actionsInline}>
          <Button type="button" variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button type="button" onClick={() => void onSave()} loading={busy}>
            保存连接
          </Button>
        </div>
      </div>
    </div>
  );
}
