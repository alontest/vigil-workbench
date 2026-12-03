import { useLayoutEffect, useState } from "react";
import { Button } from "../components/ui/Button";
import {
  applyTheme,
  preferredTheme,
  readStoredTheme,
  storeTheme,
  type Theme,
} from "./theme";

function SunIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(readStoredTheme);
  const current = theme ?? preferredTheme();
  const target: Theme = current === "dark" ? "light" : "dark";

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggle = () => {
    storeTheme(target);
    setTheme(target);
  };

  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={current === "dark"}
      aria-label={target === "light" ? "切换到日间主题" : "切换到夜间主题"}
      onClick={toggle}
    >
      {target === "light" ? <SunIcon /> : <MoonIcon />}
    </Button>
  );
}
