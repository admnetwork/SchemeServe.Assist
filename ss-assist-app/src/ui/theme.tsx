import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";

// The key holds "system", "light", or "dark" only. It is a per-browser preference, not case or client data.
export const THEME_KEY = "ss-assist.theme";

export const THEMES = ["system", "light", "dark"] as const;

export type Theme = (typeof THEMES)[number];

export type ThemeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

// The page gives document.documentElement. Tests give a double.
export type ThemeRoot = {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

export type ThemeState = {
  theme: Theme;
  setTheme(value: Theme): void;
};

// Outside the provider, the theme is System and cannot change.
const SYSTEM: ThemeState = { theme: "system", setTheme: () => {} };

const ThemeContext = createContext<ThemeState>(SYSTEM);

function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

function browserStorage(): ThemeStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function browserRoot(): ThemeRoot | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

// An unknown value, no value, or storage that throws gives System.
function readTheme(storage: ThemeStorage | null): Theme {
  try {
    const stored = storage?.getItem(THEME_KEY);
    return isTheme(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function writeTheme(storage: ThemeStorage | null, value: Theme) {
  try {
    storage?.setItem(THEME_KEY, value);
  } catch {
    // The choice still applies to this page. It does not survive a reload.
  }
}

// System removes the attribute, so prefers-color-scheme in tokens.css applies.
function applyTheme(root: ThemeRoot | null, theme: Theme) {
  if (!root) return;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

// main.tsx calls this before React renders, so the page does not show the wrong theme first.
export function applyStoredTheme(
  storage: ThemeStorage | null = browserStorage(),
  root: ThemeRoot | null = browserRoot(),
) {
  applyTheme(root, readTheme(storage));
}

type ThemeProviderProps = {
  // Tests give doubles. The page uses localStorage and document.documentElement.
  storage?: ThemeStorage | null;
  root?: ThemeRoot | null;
  children: ReactNode;
};

export function ThemeProvider({ storage: givenStorage, root: givenRoot, children }: ThemeProviderProps) {
  const [storage] = useState(() => (givenStorage === undefined ? browserStorage() : givenStorage));
  const [root] = useState(() => (givenRoot === undefined ? browserRoot() : givenRoot));
  const [theme, setStored] = useState(() => readTheme(storage));

  useLayoutEffect(() => applyTheme(root, theme), [root, theme]);

  const setTheme = useCallback(
    (value: Theme) => {
      setStored(value);
      writeTheme(storage, value);
    },
    [storage],
  );

  const state = useMemo<ThemeState>(() => ({ theme, setTheme }), [theme, setTheme]);

  return <ThemeContext.Provider value={state}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  return useContext(ThemeContext);
}
