// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeStorage } from "../../test/fake-fetch";
import {
  THEME_KEY,
  ThemeProvider,
  applyStoredTheme,
  useTheme,
  type ThemeRoot,
  type ThemeStorage,
} from "./theme";

afterEach(cleanup);

let latest: ReturnType<typeof useTheme> | undefined;

function Probe() {
  latest = useTheme();
  return <span>{`theme ${latest.theme}`}</span>;
}

// A root element double. It keeps the attributes in a map.
function fakeRoot(): ThemeRoot & { attributes: Map<string, string> } {
  const attributes = new Map<string, string>();
  return {
    attributes,
    setAttribute: (name, value) => {
      attributes.set(name, value);
    },
    removeAttribute: (name) => {
      attributes.delete(name);
    },
  };
}

function throwingStorage(): ThemeStorage {
  return {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
}

describe("useTheme", () => {
  it("gives System outside the provider", () => {
    render(<Probe />);
    expect(screen.getByText("theme system")).toBeTruthy();
    act(() => latest?.setTheme("dark"));
    expect(screen.getByText("theme system")).toBeTruthy();
  });

  it("starts at System and sets no attribute when storage holds no value", () => {
    const root = fakeRoot();
    render(
      <ThemeProvider storage={fakeStorage()} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText("theme system")).toBeTruthy();
    expect(root.attributes.has("data-theme")).toBe(false);
  });

  it("sets data-theme to light for Light", () => {
    const root = fakeRoot();
    render(
      <ThemeProvider storage={fakeStorage()} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    act(() => latest?.setTheme("light"));
    expect(screen.getByText("theme light")).toBeTruthy();
    expect(root.attributes.get("data-theme")).toBe("light");
  });

  it("sets data-theme to dark for Dark", () => {
    const root = fakeRoot();
    render(
      <ThemeProvider storage={fakeStorage()} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    act(() => latest?.setTheme("dark"));
    expect(screen.getByText("theme dark")).toBeTruthy();
    expect(root.attributes.get("data-theme")).toBe("dark");
  });

  it("removes data-theme for System", () => {
    const root = fakeRoot();
    render(
      <ThemeProvider storage={fakeStorage()} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    act(() => latest?.setTheme("dark"));
    expect(root.attributes.get("data-theme")).toBe("dark");
    act(() => latest?.setTheme("system"));
    expect(screen.getByText("theme system")).toBeTruthy();
    expect(root.attributes.has("data-theme")).toBe(false);
  });

  it("keeps the choice across a reload", () => {
    const storage = fakeStorage();
    const first = render(
      <ThemeProvider storage={storage} root={fakeRoot()}>
        <Probe />
      </ThemeProvider>,
    );
    act(() => latest?.setTheme("dark"));
    expect(storage.getItem(THEME_KEY)).toBe("dark");
    first.unmount();

    const root = fakeRoot();
    render(
      <ThemeProvider storage={storage} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText("theme dark")).toBeTruthy();
    expect(root.attributes.get("data-theme")).toBe("dark");
  });

  it("writes system to storage for System", () => {
    const storage = fakeStorage();
    render(
      <ThemeProvider storage={storage} root={fakeRoot()}>
        <Probe />
      </ThemeProvider>,
    );
    act(() => latest?.setTheme("light"));
    act(() => latest?.setTheme("system"));
    expect(storage.getItem(THEME_KEY)).toBe("system");
  });

  it("treats an unknown stored value as System", () => {
    const storage = fakeStorage();
    storage.setItem(THEME_KEY, "purple");
    const root = fakeRoot();
    root.setAttribute("data-theme", "dark");
    render(
      <ThemeProvider storage={storage} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText("theme system")).toBeTruthy();
    expect(root.attributes.has("data-theme")).toBe(false);
  });

  it("works and starts at System when storage throws", () => {
    const root = fakeRoot();
    render(
      <ThemeProvider storage={throwingStorage()} root={root}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText("theme system")).toBeTruthy();
    act(() => latest?.setTheme("light"));
    expect(screen.getByText("theme light")).toBeTruthy();
    expect(root.attributes.get("data-theme")).toBe("light");
  });

  it("works and starts at System when no storage exists", () => {
    render(
      <ThemeProvider storage={null} root={fakeRoot()}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText("theme system")).toBeTruthy();
  });
});

describe("applyStoredTheme", () => {
  it.each([
    ["light", "light"],
    ["dark", "dark"],
  ])("sets data-theme for a stored %s before React renders", (stored, expected) => {
    const storage = fakeStorage();
    storage.setItem(THEME_KEY, stored);
    const root = fakeRoot();
    applyStoredTheme(storage, root);
    expect(root.attributes.get("data-theme")).toBe(expected);
  });

  it.each([["system"], ["purple"], [null]])("sets no data-theme for a stored %s", (stored) => {
    const storage = fakeStorage();
    if (stored !== null) storage.setItem(THEME_KEY, stored);
    const root = fakeRoot();
    root.setAttribute("data-theme", "dark");
    applyStoredTheme(storage, root);
    expect(root.attributes.has("data-theme")).toBe(false);
  });

  it("sets no data-theme and does not throw when storage throws", () => {
    const root = fakeRoot();
    expect(() => applyStoredTheme(throwingStorage(), root)).not.toThrow();
    expect(root.attributes.has("data-theme")).toBe(false);
  });
});
