import { screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { describe, expect, test } from "vitest";
import { installFetchMock, jsonResponse } from "../../../test/fetch";
import { renderWithApp } from "../../../test/render";
import { KnowledgeBrowsePage } from "./KnowledgeBrowsePage";

const version = {
  kbId: "kb1",
  name: "支付域知识库",
  version: 2,
  current: true,
  status: "ready",
  generatedAt: null,
  entryCount: 4,
  fileCount: 1,
  createdAt: "2026-11-18T02:30:00Z",
};

const detail = {
  kb: version,
  project: { id: 1, name: "支付台" },
  versions: [version],
  importReport: {},
  latestKbId: "kb1",
  supersededBy: null,
};

const countsByType = {
  term: 1,
  entity: 2,
  state: 0,
  rule: 1,
  process: 0,
  api: 0,
  domain_event: 0,
  other: 0,
};

const health = {
  kbId: "kb1",
  totalEntries: 4,
  typeDistribution: countsByType,
  codePathCoverage: { covered: 2, total: 4, ratio: 0.5 },
  danglingReferences: 4,
  freshnessDistribution: { fresh: 1, stale: 2, unknown: 1 },
};

function renderPage() {
  const api = installFetchMock();
  api.on("GET", "/api/v1/knowledge-bases/kb1", () => jsonResponse(detail));
  api.on("GET", "/api/v1/knowledge-bases/kb1/entries", () =>
    jsonResponse({
      items: [],
      countsByType,
      total: 4,
      nextCursor: null,
    }),
  );
  api.on("GET", "/api/v1/knowledge-bases/kb1/health", () =>
    jsonResponse(health),
  );
  return renderWithApp(<KnowledgeBrowsePage />, {
    route: "/knowledge-bases/kb1",
    routes: (
      <Routes>
        <Route path="/knowledge-bases/:kbId" element={<KnowledgeBrowsePage />} />
      </Routes>
    ),
  });
}

describe("KB-018 知识库健康度面板", () => {
  test("类型分布 / code_paths 覆盖率 / 悬空引用 / 新鲜度四项可见", async () => {
    renderPage();
    const panel = await screen.findByTestId("kb-health");
    const healthPanel = within(panel);

    expect(healthPanel.getByText("类型分布")).toBeInTheDocument();
    expect(healthPanel.getByText("code_paths 覆盖率")).toBeInTheDocument();
    expect(healthPanel.getByText("悬空引用")).toBeInTheDocument();
    expect(healthPanel.getByText("新鲜度分布")).toBeInTheDocument();

    expect(healthPanel.getByText("50%")).toBeInTheDocument();
    expect(healthPanel.getByText("2 / 4 条")).toBeInTheDocument();
    expect(healthPanel.getByText("4")).toBeInTheDocument();

    expect(healthPanel.getByText("实体").closest("li")).toHaveTextContent(
      /实体\s*2/,
    );
    expect(healthPanel.getByText("较新").closest("li")).toHaveTextContent(
      /较新\s*1/,
    );
    expect(healthPanel.getByText("可能过期").closest("li")).toHaveTextContent(
      /可能过期\s*2/,
    );
    expect(healthPanel.getByText("未知").closest("li")).toHaveTextContent(
      /未知\s*1/,
    );
  });
});
