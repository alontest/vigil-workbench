import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { installFetchMock, jsonResponse } from "../../../test/fetch";
import { renderWithApp } from "../../../test/render";
import type { CountsByType } from "../api/types";
import { KnowledgeImportPage } from "./KnowledgeImportPage";

function mockProjects(api: ReturnType<typeof installFetchMock>) {
  api.on("GET", "/api/v1/projects", () =>
    jsonResponse({
      items: [{ projectId: 1, name: "支付台" }],
      nextCursor: null,
    }),
  );
}

interface PreflightOverrides {
  diff?: unknown;
  typeCounts?: Partial<CountsByType>;
  codePaths?: { covered: number; total: number; ratio: number };
  dangling?: boolean;
  skippedByReason?: Record<string, number>;
}

const EMPTY_DIFF = {
  added: [],
  changed: [],
  deleted: [],
  counts: { added: 0, changed: 0, deleted: 0 },
  truncated: false,
};

function mockPreflight(
  api: ReturnType<typeof installFetchMock>,
  overrides: PreflightOverrides = {},
) {
  const typeCounts: CountsByType = {
    term: 0,
    entity: 0,
    state: 0,
    rule: 0,
    process: 0,
    api: 0,
    domain_event: 0,
    other: 0,
    ...overrides.typeCounts,
  };
  api.on("POST", "/api/v1/knowledge-bases/preflight", () =>
    jsonResponse({
      projectId: 1,
      name: "支付域知识库",
      version: 2,
      existing: { kbId: "b".repeat(32), version: 1, entryCount: 180 },
      report: {
        files: [],
        counts: { files: 2, bytes: 100, entries: 184, skipped: 1 },
        skippedEntries: [],
        skippedByReason: overrides.skippedByReason ?? {},
        unmatchedFiles: [],
        duplicateBodies: [],
        typeCounts,
        codePaths: overrides.codePaths ?? {
          covered: 100,
          total: 184,
          ratio: 0.5435,
        },
        danglingNeighbors: {
          count: overrides.dangling ? 1 : 0,
          truncated: false,
          items: overrides.dangling
            ? [{ code: "ENT-001", neighborCode: "ENT-999" }]
            : [],
        },
      },
      diff: overrides.diff ?? EMPTY_DIFF,
    }),
  );
}

function renderPage() {
  return {
    user: userEvent.setup(),
    ...renderWithApp(<KnowledgeImportPage />),
  };
}

async function selectProject(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("option", { name: "支付台" });
  await user.selectOptions(screen.getByLabelText("项目"), "1");
}

async function uploadValidFiles(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText("选择知识库文件"), [
    new File(["{}"], "index.json", { type: "application/json" }),
    new File(["# a"], "a.md", { type: "text/markdown" }),
  ]);
}

describe("KB-016 导入页即时校验", () => {
  test("拒绝不支持的扩展名并禁用提交", async () => {
    const api = installFetchMock();
    mockProjects(api);
    const user = userEvent.setup({ applyAccept: false });
    renderWithApp(<KnowledgeImportPage />);
    await selectProject(user);
    await user.upload(
      screen.getByLabelText("选择知识库文件"),
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );
    expect(await screen.findByText(/不支持 \.txt/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeDisabled();
  });

  test("缺少 index.json 时禁用提交", async () => {
    const api = installFetchMock();
    mockProjects(api);
    const { user } = renderPage();
    await selectProject(user);
    await user.upload(
      screen.getByLabelText("选择知识库文件"),
      new File(["# a"], "a.md", { type: "text/markdown" }),
    );
    expect(await screen.findByText("必须包含 index.json")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeDisabled();
  });

  test("超过 50 个文件时禁用提交", async () => {
    const api = installFetchMock();
    mockProjects(api);
    const { user } = renderPage();
    await selectProject(user);
    const files = [
      new File(["{}"], "index.json", { type: "application/json" }),
      ...Array.from(
        { length: 50 },
        (_item, index) => new File(["x"], `f${index}.md`, { type: "text/markdown" }),
      ),
    ];
    await user.upload(screen.getByLabelText("选择知识库文件"), files);
    expect(await screen.findByText(/单次最多 50 个文件/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeDisabled();
  });

  test("未预检时不能提交，预检后展示三态差异", async () => {
    const api = installFetchMock();
    mockProjects(api);
    mockPreflight(api, {
      typeCounts: { entity: 1, term: 1, rule: 1 },
      codePaths: { covered: 2, total: 3, ratio: 0.6667 },
      dangling: true,
      skippedByReason: { invalid_id: 1 },
      diff: {
        added: [{ code: "ENT-004", type: "entity", title: "对账" }],
        changed: [
          {
            code: "ENT-002",
            type: "entity",
            title: "退款",
            previousType: "term",
            typeChanged: true,
          },
        ],
        deleted: [{ code: "ENT-003", type: "rule", title: "关单" }],
        counts: { added: 1, changed: 1, deleted: 1 },
        truncated: false,
      },
    });
    const { user } = renderPage();
    await selectProject(user);
    await uploadValidFiles(user);

    const submit = screen.getByRole("button", { name: "提交导入" });
    expect(submit).toBeDisabled();
    expect(
      screen.getByText("请先预检，确认预检报告后再提交导入。"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "预检" }));

    expect(
      await screen.findByRole("region", { name: "导入预检" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2/3（66.7%）")).toBeInTheDocument();
    expect(screen.getByText("invalid_id")).toBeInTheDocument();
    expect(screen.getByText("ENT-999")).toBeInTheDocument();
    expect(screen.getByText(/新增 1 · 变更 1 · 删除 1/)).toBeInTheDocument();
    expect(screen.getByText("ENT-004")).toBeInTheDocument();
    expect(screen.getByText(/术语 → 实体/)).toBeInTheDocument();
    expect(screen.getByText("ENT-003")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeEnabled();
  });

  test("修改文件后预检失效且重新禁用提交", async () => {
    const api = installFetchMock();
    mockProjects(api);
    mockPreflight(api);
    const { user } = renderPage();
    await selectProject(user);
    await uploadValidFiles(user);
    await user.click(screen.getByRole("button", { name: "预检" }));
    expect(
      await screen.findByRole("region", { name: "导入预检" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeEnabled();

    await user.upload(
      screen.getByLabelText("选择知识库文件"),
      new File(["# b"], "b.md", { type: "text/markdown" }),
    );

    expect(
      screen.queryByRole("region", { name: "导入预检" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeDisabled();
  });

  test("预检失败展示错误且不能提交", async () => {
    const api = installFetchMock();
    mockProjects(api);
    api.on("POST", "/api/v1/knowledge-bases/preflight", () =>
      jsonResponse(
        {
          code: "index_json_invalid",
          message: "index.json 不合法。",
          details: [],
          requestId: "test",
        },
        400,
      ),
    );
    const { user } = renderPage();
    await selectProject(user);
    await uploadValidFiles(user);

    await user.click(screen.getByRole("button", { name: "预检" }));

    expect(
      await screen.findByText(/预检失败：index\.json 不合法。/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交导入" })).toBeDisabled();
  });

  test("提交成功后展示导入报告与版本提示", async () => {
    const api = installFetchMock();
    mockProjects(api);
    mockPreflight(api, { typeCounts: { entity: 184 } });
    api.on("POST", "/api/v1/knowledge-bases", () =>
      jsonResponse(
        {
          kb: {
            kbId: "a".repeat(32),
            projectId: 1,
            name: "支付域知识库",
            version: 2,
            current: true,
            status: "ready",
            generatedAt: null,
            entryCount: 184,
            fileCount: 2,
            totalByteSize: 100,
            supersededCount: 1,
            latestKbId: "a".repeat(32),
            createdAt: "2026-11-18T02:30:00Z",
          },
          importReport: {
            files: [],
            skippedEntries: [
              { index: 17, line: 214, code: "ENT-bad", reason: "invalid_id" },
            ],
            unmatchedFiles: ["notes.md"],
            duplicateBodies: [],
            counts: { files: 2, bytes: 100, entries: 184, skipped: 1 },
            versionBumped: true,
            previousVersion: 1,
          },
        },
        201,
      ),
    );
    const { user } = renderPage();
    await selectProject(user);
    await uploadValidFiles(user);
    await user.click(screen.getByRole("button", { name: "预检" }));
    await screen.findByRole("region", { name: "导入预检" });
    await user.click(await screen.findByRole("button", { name: "提交导入" }));
    expect(await screen.findByText(/已导入 184 条/)).toBeInTheDocument();
    expect(screen.getByText(/第 214 行/)).toBeInTheDocument();
    expect(screen.getByText(/invalid_id/)).toBeInTheDocument();
    expect(screen.getByText(/同名重新导入，已生成新版本/)).toBeInTheDocument();
    expect(screen.queryByText(/SENTINEL/)).not.toBeInTheDocument();
  });
});
