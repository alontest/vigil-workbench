import { expect, test } from "@playwright/test";

const SESSION_BODY = {
  authenticated: true,
  lastSeenAt: "2026-01-01T00:00:00Z",
  idleExpiresAt: "2026-01-01T01:00:00Z",
};

test("主题切换在刷新后保持", async ({ page }) => {
  const sessionRequests: string[] = [];
  await page.route("**/api/v1/auth/session", async (route) => {
    sessionRequests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(SESSION_BODY),
    });
  });

  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");

  await page.getByRole("button", { name: "切换到日间主题" }).click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => localStorage.getItem("vigil.theme"))).toBe(
    "light",
  );
  await expect(
    page.getByRole("button", { name: "切换到夜间主题" }),
  ).toBeVisible();

  await page.reload();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    page.getByRole("button", { name: "切换到夜间主题" }),
  ).toBeVisible();
  expect(sessionRequests.length).toBeGreaterThanOrEqual(2);
  expect(
    sessionRequests.every((url) => url.endsWith("/api/v1/auth/session")),
  ).toBe(true);
});
