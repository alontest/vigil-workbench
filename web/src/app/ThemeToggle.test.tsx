import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ThemeToggle } from "./ThemeToggle";
import { THEME_STORAGE_KEY } from "./theme";

function resetTheme() {
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
}

beforeEach(resetTheme);
afterEach(resetTheme);

describe("ThemeToggle", () => {
  test("无存储值时点击切换写入 html[data-theme] 并持久化", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(screen.getByRole("button", { name: "切换到日间主题" }));

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  test("存储 light 时初始渲染应用 data-theme 并提供切换到夜间主题", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    render(<ThemeToggle />);

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(
      screen.getByRole("button", { name: "切换到夜间主题" }),
    ).toBeInTheDocument();
  });

  test("第二次点击翻回夜间主题并持久化", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(screen.getByRole("button", { name: "切换到日间主题" }));
    await user.click(screen.getByRole("button", { name: "切换到夜间主题" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(
      screen.getByRole("button", { name: "切换到日间主题" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
