import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { installFetchMock, jsonResponse } from "../../../test/fetch";
import { renderWithApp } from "../../../test/render";
import type { RepoConnectionSummary } from "../api/types";
import { RepoBindingForm } from "../components/RepoBindingForm";
import { bindingFixture } from "../test-fixtures";
import { RepoConnectionsPage } from "./RepoConnectionsPage";

function connectionFixture(
  overrides: Partial<RepoConnectionSummary> = {},
): RepoConnectionSummary {
  return {
    connectionId: "conn-yx-1",
    name: "云效 · 家乐在线商城",
    provider: "yunxiao",
    apiBaseUrl: "https://openapi-rdc.aliyuncs.com",
    orgId: "691bd13de6c3e0425dbdc7ee",
    orgName: "家乐在线商城",
    tokenMasked: "pt-****1234",
    tokenExpiresAt: null,
    status: "connected",
    activeBindingCount: 0,
    lastVerifiedAt: "2026-11-23T11:00:00Z",
    lastVerifyResult: "success",
    lastVerifyMessage: null,
    createdAt: "2026-11-23T10:00:00Z",
    updatedAt: "2026-11-23T11:00:00Z",
    ...overrides,
  };
}

describe("TC-258/259 代码平台连接页与云效自动读取组织", () => {
  test("新建云效连接时自动读取组织列表并点选自动填充名称与组织 ID", async () => {
    const user = userEvent.setup();
    const api = installFetchMock();
    const saved: unknown[] = [];

    api.on("GET", "/api/v1/repo-connections", () =>
      jsonResponse({ items: [] }),
    );
    api.on("POST", "/api/v1/repo-connections/probe-orgs", () =>
      jsonResponse({
        result: "success",
        organizations: [
          { orgId: "org-1", name: "家乐在线", description: null },
          { orgId: "org-2", name: "家乐在线商城", description: "电商" },
        ],
        testedAt: "2026-11-23T11:30:00Z",
      }),
    );
    api.on("POST", "/api/v1/repo-connections", async (req) => {
      saved.push(await req.json());
      return jsonResponse(
        connectionFixture({
          connectionId: "conn-created",
          name: "云效 · 家乐在线商城",
          orgId: "org-2",
          orgName: "家乐在线商城",
        }),
        201,
      );
    });

    renderWithApp(<RepoConnectionsPage />);

    await user.click(await screen.findByRole("button", { name: "新建连接" }));
    await user.type(screen.getByLabelText(/访问令牌/), "pt_live_secret_token");
    await user.click(screen.getByRole("button", { name: "读取组织列表" }));

    const orgOption = await screen.findByRole("option", {
      name: /家乐在线商城/,
    });
    await user.click(orgOption);

    expect(screen.getByLabelText(/组织 ID/)).toHaveValue("org-2");
    expect(screen.getByLabelText(/连接名称/)).toHaveValue("云效 · 家乐在线商城");

    await user.click(screen.getByRole("button", { name: "保存连接" }));

    await waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(saved[0]).toMatchObject({
      name: "云效 · 家乐在线商城",
      provider: "yunxiao",
      orgId: "org-2",
      orgName: "家乐在线商城",
      token: "pt_live_secret_token",
    });
  });

  test("存在活跃绑定时禁用删除按钮", async () => {
    const api = installFetchMock();
    api.on("GET", "/api/v1/repo-connections", () =>
      jsonResponse({
        items: [connectionFixture({ activeBindingCount: 2 })],
      }),
    );

    renderWithApp(<RepoConnectionsPage />);

    const deleteBtn = await screen.findByRole("button", { name: "删除" });
    expect(deleteBtn).toBeDisabled();
    expect(screen.getByText(/已关联 2 个活跃仓库/)).toBeInTheDocument();
  });
});

describe("TC-260/261 按已保存连接勾选绑定仓库（免重贴令牌）", () => {
  test("存在已保存连接时默认进入选连接模式并支持勾选绑定", async () => {
    const user = userEvent.setup();
    const api = installFetchMock();
    const createdPayloads: unknown[] = [];

    api.on("GET", "/api/v1/repo-connections", () =>
      jsonResponse({
        items: [connectionFixture()],
      }),
    );
    api.on("GET", "/api/v1/repo-connections/conn-yx-1/repositories", () =>
      jsonResponse({
        result: "success",
        items: [
          {
            repoIdentifier: "7001",
            pathWithNamespace: "QA/already-bound",
            displayName: "already-bound",
            defaultBranch: "master",
            webUrl: null,
          },
          {
            repoIdentifier: "7002",
            pathWithNamespace: "QA/mall-api",
            displayName: "mall-api",
            defaultBranch: "main",
            webUrl: null,
          },
        ],
        total: 2,
        truncated: false,
        testedAt: "2026-11-23T11:35:00Z",
      }),
    );
    api.on("POST", "/api/v1/projects/1/repo-bindings", async (req) => {
      createdPayloads.push(await req.json());
      return jsonResponse(
        bindingFixture({
          bindingId: "b-new",
          connectionId: "conn-yx-1",
          connectionName: "云效 · 家乐在线商城",
          repoId: "7002",
          repoName: "QA/mall-api",
        }),
        201,
      );
    });

    const existing = bindingFixture({
      provider: "yunxiao",
      repoId: "7001",
      repoName: "QA/already-bound",
      status: "connected",
    });

    let closed = false;
    renderWithApp(
      <RepoBindingForm
        projectId={1}
        open
        existingBindings={[existing]}
        onClose={() => {
          closed = true;
        }}
        onSaved={() => undefined}
      />,
    );

    const checkboxes = await screen.findAllByRole("checkbox");
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0]).toBeDisabled();
    expect(screen.getByText("已绑定")).toBeInTheDocument();

    await user.click(checkboxes[1]);
    await user.click(
      screen.getByRole("button", { name: "绑定所选仓库（1）" }),
    );

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
    });
    expect(createdPayloads[0]).toEqual({
      connectionId: "conn-yx-1",
      repoIdentifier: "7002",
    });
    expect(closed).toBe(true);
  });
});
