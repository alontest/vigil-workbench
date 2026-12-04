import { expect, test, type Locator, type Page, type Response } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const ADMIN_PASSWORD = process.env.VIGIL_E2E_PASSWORD;
const EVIDENCE_DIR = process.env.VIGIL_E2E_EVIDENCE_DIR;

if (!ADMIN_PASSWORD) {
  throw new Error(
    "VIGIL_E2E_PASSWORD is required. Run `npm run test:e2e:live` instead of calling Playwright directly.",
  );
}
if (!EVIDENCE_DIR) {
  throw new Error(
    "VIGIL_E2E_EVIDENCE_DIR is required. Run `npm run test:e2e:live` instead of calling Playwright directly.",
  );
}

const PROJECT_NAME = "live-lane 项目";

interface PreflightBody {
  projectId: number;
  name: string;
  version: number;
  existing: unknown;
  diff: unknown;
  report: {
    counts: { files: number; bytes: number; entries: number; skipped: number };
    typeCounts: Record<string, number>;
    codePaths: { covered: number; total: number; ratio: number };
    danglingNeighbors: {
      count: number;
      truncated: boolean;
      items: { code: string; neighborCode: string }[];
    };
  };
}

interface ImportBody {
  kb: {
    kbId: string;
    name: string;
    version: number;
    entryCount: number;
    fileCount: number;
  };
  importReport: {
    counts: { files: number; bytes: number; entries: number; skipped: number };
  };
}

interface HealthBody {
  kbId: string;
  totalEntries: number;
  typeDistribution: Record<string, number>;
  codePathCoverage: { covered: number; total: number; ratio: number };
  danglingReferences: number;
  freshnessDistribution: { fresh: number; stale: number; unknown: number };
}

const EXPECTED_TYPE_COUNTS = {
  term: 1,
  entity: 1,
  state: 0,
  rule: 1,
  process: 0,
  api: 1,
  domain_event: 0,
  other: 0,
};

let kbId: string | null = null;
let preflightBody: PreflightBody | null = null;
let importBody: ImportBody | null = null;
let healthBody: HealthBody | null = null;

function writeEvidence(name: string, data: unknown): void {
  mkdirSync(EVIDENCE_DIR as string, { recursive: true });
  writeFileSync(
    path.join(EVIDENCE_DIR as string, name),
    `${JSON.stringify(data, null, 2)}\n`,
    "utf8",
  );
}

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel(/管理员口令/).fill(ADMIN_PASSWORD as string);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

function postTo(pathname: string) {
  return (response: Response): boolean =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === pathname;
}

async function expectHealthRow(
  panel: Locator,
  label: string,
  count: string,
): Promise<void> {
  const row = panel
    .locator("li")
    .filter({ has: panel.page().getByText(label, { exact: true }) })
    .first();
  await expect(row).toBeVisible();
  await expect(row.locator("span").last()).toHaveText(count);
}

test.describe.configure({ mode: "serial" });

test.describe("knowledge base live lane", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test("import preflight shows fixture numbers and imports through the UI", async ({
    page,
  }) => {
    // rootDir resolves to this config's testDir (web/e2e/live), so sibling fixtures are one level up.
    const fixtureDir = path.resolve(
      test.info().config.rootDir,
      "..",
      "fixtures",
      "ontology",
    );
    const indexFile = path.join(fixtureDir, "index.json");
    const bodyFile = path.join(fixtureDir, "ENT-001.md");

    await page.goto("/projects");
    await page.getByRole("button", { name: "新建项目", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("项目名称").fill(PROJECT_NAME);
    await dialog.getByRole("button", { name: "创建", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(PROJECT_NAME, { exact: true })).toBeVisible();

    await page.goto("/knowledge-bases/import");
    const projectSelect = page.getByLabel("项目");
    await expect(
      projectSelect.locator("option").filter({ hasText: PROJECT_NAME }),
    ).toHaveCount(1);
    await projectSelect.selectOption({ label: PROJECT_NAME });
    await page
      .getByLabel("选择知识库文件")
      .setInputFiles([indexFile, bodyFile]);

    const submitButton = page.getByRole("button", {
      name: "提交导入",
      exact: true,
    });
    await expect(submitButton).toBeDisabled();

    const [preflightResponse] = await Promise.all([
      page.waitForResponse(
        postTo("/api/v1/knowledge-bases/preflight"),
      ),
      page.getByRole("button", { name: "预检", exact: true }).click(),
    ]);
    expect(preflightResponse.status()).toBe(200);

    const preflight = (await preflightResponse.json()) as PreflightBody;
    preflightBody = preflight;
    writeEvidence("preflight.json", preflight);

    expect(preflight.existing).toBeNull();
    expect(preflight.diff).toBeNull();
    expect(preflight.version).toBe(1);
    expect(preflight.report.counts).toMatchObject({
      entries: 4,
      skipped: 0,
      files: 2,
    });
    expect(preflight.report.typeCounts).toEqual(EXPECTED_TYPE_COUNTS);
    expect(preflight.report.codePaths).toEqual({
      covered: 2,
      total: 4,
      ratio: 0.5,
    });
    expect(preflight.report.danglingNeighbors.count).toBe(1);
    expect(preflight.report.danglingNeighbors.items).toEqual([
      { code: "ENT-001", neighborCode: "ENT-999" },
    ]);

    const preflightSection = page.locator("section[aria-label='导入预检']");
    await expect(preflightSection).toBeVisible();
    await expect(
      preflightSection.getByText("将导入 4 条 · 跳过 0 条 · 文件 2 个", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      preflightSection.getByText("术语 1 · 实体 1 · 业务规则 1 · 接口 1", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      preflightSection.getByText("2/4（50.0%）", { exact: true }),
    ).toBeVisible();

    const danglingLabel = preflightSection.getByText("悬空 neighbors", {
      exact: true,
    });
    await expect(danglingLabel).toBeVisible();
    await expect(
      danglingLabel.locator("xpath=preceding-sibling::span[1]"),
    ).toHaveText("1");
    await expect(
      preflightSection.getByText("ENT-999", { exact: true }),
    ).toBeVisible();

    await expect(submitButton).toBeEnabled();

    const [importResponse] = await Promise.all([
      page.waitForResponse(postTo("/api/v1/knowledge-bases")),
      submitButton.click(),
    ]);
    expect(importResponse.status()).toBe(201);

    const imported = (await importResponse.json()) as ImportBody;
    importBody = imported;
    writeEvidence("import.json", imported);

    expect(imported.kb.entryCount).toBe(4);
    expect(imported.kb.fileCount).toBe(2);
    expect(imported.importReport.counts).toMatchObject({
      entries: 4,
      skipped: 0,
      files: 2,
    });
    expect(imported.kb.kbId).toMatch(/^[0-9a-f]{32}$/);
    kbId = imported.kb.kbId;

    const reportSection = page.locator("section[aria-label='导入报告']");
    await expect(reportSection).toBeVisible();
    await expect(reportSection).toContainText("已导入 4 条");
  });

  test("health panel reports fixture numbers", async ({ page }) => {
    test.skip(kbId === null, "kbId was not captured by the import test");
    const currentKbId = kbId as string;

    const [healthResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `/api/v1/knowledge-bases/${currentKbId}/health`,
      ),
      page.goto(`/knowledge-bases/${currentKbId}`),
    ]);
    expect(healthResponse.status()).toBe(200);

    const health = (await healthResponse.json()) as HealthBody;
    healthBody = health;
    writeEvidence("health.json", health);

    expect(health.totalEntries).toBe(4);
    expect(health.typeDistribution).toEqual(EXPECTED_TYPE_COUNTS);
    expect(health.codePathCoverage).toEqual({
      covered: 2,
      total: 4,
      ratio: 0.5,
    });
    expect(health.danglingReferences).toBe(1);
    expect(health.freshnessDistribution).toEqual({
      fresh: 1,
      stale: 1,
      unknown: 2,
    });

    const panel = page.getByTestId("kb-health");
    await expect(panel).toBeVisible();
    await expect(panel.getByText("共 4 条", { exact: true })).toBeVisible();

    await expectHealthRow(panel, "术语", "1");
    await expectHealthRow(panel, "实体", "1");
    await expectHealthRow(panel, "业务规则", "1");
    await expectHealthRow(panel, "接口", "1");

    await expect(panel.getByText("50%", { exact: true })).toBeVisible();
    await expect(panel.getByText("2 / 4 条", { exact: true })).toBeVisible();

    const danglingNote = panel.getByText("指向本库不存在的编号", {
      exact: true,
    });
    await expect(danglingNote).toBeVisible();
    await expect(
      danglingNote.locator("xpath=..").locator("p").first(),
    ).toHaveText("1");

    await expectHealthRow(panel, "较新", "1");
    await expectHealthRow(panel, "可能过期", "1");
    await expectHealthRow(panel, "未知", "2");

    for (const code of ["ENT-001", "TERM-001", "BR-001", "API-001"]) {
      await expect(page.getByText(code, { exact: true }).first()).toBeVisible();
    }

    const toolbar = page
      .getByRole("searchbox", { name: "检索条目" })
      .locator("xpath=..");
    await expect(toolbar.getByText("共 4 条", { exact: true })).toBeVisible();

    writeEvidence("summary.json", {
      runId: process.env.VIGIL_E2E_RUN_ID ?? null,
      kbId: currentKbId,
      projectName: PROJECT_NAME,
      fixture: {
        entries: 4,
        skipped: 0,
        files: 2,
        typeCounts: EXPECTED_TYPE_COUNTS,
        codePaths: { covered: 2, total: 4, ratio: 0.5 },
        danglingNeighbors: 1,
        health: {
          totalEntries: 4,
          codePathCoverage: { covered: 2, total: 4, ratio: 0.5 },
          danglingReferences: 1,
          freshnessDistribution: { fresh: 1, stale: 1, unknown: 2 },
        },
      },
      api: {
        preflight: preflightBody
          ? {
              counts: preflightBody.report.counts,
              typeCounts: preflightBody.report.typeCounts,
              codePaths: preflightBody.report.codePaths,
              danglingNeighbors: preflightBody.report.danglingNeighbors,
            }
          : null,
        import: importBody
          ? {
              kb: {
                kbId: importBody.kb.kbId,
                entryCount: importBody.kb.entryCount,
                fileCount: importBody.kb.fileCount,
              },
              counts: importBody.importReport.counts,
            }
          : null,
        health: healthBody
          ? {
              totalEntries: healthBody.totalEntries,
              typeDistribution: healthBody.typeDistribution,
              codePathCoverage: healthBody.codePathCoverage,
              danglingReferences: healthBody.danglingReferences,
              freshnessDistribution: healthBody.freshnessDistribution,
            }
          : null,
      },
    });
  });
});
