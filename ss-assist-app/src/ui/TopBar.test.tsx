// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionIdentity } from "../client/session";
import { fakeStorage } from "../../test/fake-fetch";
import { DEBUG_KEY, DebugProvider } from "./debug";
import { THEME_KEY, ThemeProvider, type ThemeRoot } from "./theme";
import { TopBar } from "./TopBar";

const IDENTITY = { environment: "dev", accountId: 7, mode: "own" } as unknown as SessionIdentity;

afterEach(cleanup);

// jsdom does not measure layout. These tests check the structure that layout.css and shell.css rely on.
describe("TopBar", () => {
  it("keeps the product and the tag in a start group, and the rest in an end group", () => {
    const { container } = render(<TopBar identity={IDENTITY} userName="Ada Lovelace" onSignOut={() => {}} />);
    const bar = container.querySelector(".top-bar")!;
    const start = bar.querySelector(":scope > .top-bar__start")!;
    const end = bar.querySelector(":scope > .top-bar__end")!;
    expect(start).toBeTruthy();
    expect(end).toBeTruthy();
    expect(within(start as HTMLElement).getByText("SchemeServe Assist")).toBeTruthy();
    expect(within(start as HTMLElement).getByText("DEV")).toBeTruthy();
    const endGroup = within(end as HTMLElement);
    expect(endGroup.getByRole("button", { name: "History, 0 proposals" })).toBeTruthy();
    expect(endGroup.getByText("acct 7")).toBeTruthy();
    expect(endGroup.getByText("Ada Lovelace")).toBeTruthy();
    expect(endGroup.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(bar.children).toHaveLength(2);
  });

  it("shows the account name in place of the account id", () => {
    render(<TopBar identity={IDENTITY} accountName="Synthetic Underwriting" />);
    expect(screen.getByText("Synthetic Underwriting").getAttribute("data-clarity-mask")).toBe("true");
    expect(screen.queryByText("acct 7")).toBeNull();
  });

  it("shows the account id beside the account name when Debug is on", () => {
    const storage = fakeStorage();
    storage.setItem(DEBUG_KEY, "true");
    render(
      <DebugProvider available storage={storage}>
        <TopBar identity={IDENTITY} accountName="Synthetic Underwriting" />
      </DebugProvider>,
    );
    expect(screen.getByText("Synthetic Underwriting")).toBeTruthy();
    expect(screen.getByText("acct 7")).toBeTruthy();
  });

  it.each([
    [0, "History, 0 proposals"],
    [1, "History, 1 proposal"],
    [2, "History, 2 proposals"],
  ])("names %i session proposals in the History button", (count, name) => {
    render(<TopBar identity={IDENTITY} proposalCount={count} />);
    const button = screen.getByRole("button", { name: /^History/ }) as HTMLButtonElement;
    expect(button.textContent!.trim()).toBe(name);
    expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
  });

  it("lists the session proposals in History, marks the shown one, and selects a pick", () => {
    const picked: string[] = [];
    const items = [
      { id: "p1", number: 1, title: "Open Synthetic cargo" },
      { id: "p2", number: 2, title: "Add a question" },
    ];
    render(<TopBar identity={IDENTITY} proposalCount={2} proposals={items} currentProposal="p2" onSelectProposal={(id) => picked.push(id)} />);
    const history = screen.getByRole("button", { name: "History, 2 proposals" });
    expect(history.hasAttribute("disabled")).toBe(false);
    expect(history.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(history);
    expect(history.getAttribute("aria-expanded")).toBe("true");
    const list = within(screen.getByRole("list", { name: "Proposals of this session" }));
    const buttons = list.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Proposal 1Open Synthetic cargo", "Proposal 2Add a question"]);
    expect(buttons[1].getAttribute("aria-current")).toBe("true");
    expect(buttons[0].getAttribute("aria-current")).toBeNull();
    fireEvent.click(buttons[0]);
    expect(picked).toEqual(["p1"]);
    expect(screen.queryByRole("list", { name: "Proposals of this session" })).toBeNull();
  });

  it("closes the History list on Escape and on a click outside, and selects nothing", () => {
    const picked: string[] = [];
    const items = [{ id: "p1", number: 1, title: "Echo" }];
    render(<TopBar identity={IDENTITY} proposalCount={1} proposals={items} onSelectProposal={(id) => picked.push(id)} />);
    const history = screen.getByRole("button", { name: "History, 1 proposal" });
    fireEvent.click(history);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("list", { name: "Proposals of this session" })).toBeNull();
    expect(document.activeElement).toBe(history);
    fireEvent.click(history);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("list", { name: "Proposals of this session" })).toBeNull();
    expect(picked).toEqual([]);
  });

  it("keeps the end group when nobody is signed in", () => {
    const { container } = render(<TopBar />);
    const end = container.querySelector(".top-bar > .top-bar__end") as HTMLElement;
    expect(within(end).getByText("Not signed in")).toBeTruthy();
    expect(screen.getByText("SchemeServe Assist").closest(".top-bar__start")).toBeTruthy();
  });

  it("shows no Debug switch when the switch is not available", () => {
    render(
      <DebugProvider available={false} storage={fakeStorage()}>
        <TopBar identity={IDENTITY} />
      </DebugProvider>,
    );
    expect(screen.queryByRole("button", { name: "Debug" })).toBeNull();
  });

  it("shows the Debug switch beside the History button and toggles it", () => {
    const storage = fakeStorage();
    render(
      <DebugProvider available storage={storage}>
        <TopBar identity={IDENTITY} />
      </DebugProvider>,
    );
    const debug = screen.getByRole("button", { name: "Debug" });
    expect(debug.getAttribute("aria-pressed")).toBe("false");
    expect(debug.className).toMatch(/\bbar-button\b/);
    const history = screen.getByRole("button", { name: /^History/ });
    expect(history.parentElement!.nextElementSibling).toBe(debug);
    fireEvent.click(debug);
    expect(debug.getAttribute("aria-pressed")).toBe("true");
    expect(storage.getItem(DEBUG_KEY)).toBe("true");
    fireEvent.click(debug);
    expect(debug.getAttribute("aria-pressed")).toBe("false");
    expect(storage.getItem(DEBUG_KEY)).toBe("false");
  });

  it("shows no Debug switch when nobody is signed in", () => {
    render(
      <DebugProvider available storage={fakeStorage()}>
        <TopBar />
      </DebugProvider>,
    );
    expect(screen.queryByRole("button", { name: "Debug" })).toBeNull();
  });

  it.each([
    ["signed in", IDENTITY],
    ["not signed in", undefined],
  ])("shows the Theme control to every user when %s", (_state, identity) => {
    render(
      <DebugProvider available={false} storage={fakeStorage()}>
        <ThemeProvider storage={fakeStorage()} root={fakeRoot()}>
          <TopBar identity={identity} />
        </ThemeProvider>
      </DebugProvider>,
    );
    const group = screen.getByRole("group", { name: "Theme" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual([
      "System",
      "Light",
      "Dark",
    ]);
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    for (const button of buttons) expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("puts the Theme control beside the Debug switch", () => {
    render(
      <DebugProvider available storage={fakeStorage()}>
        <ThemeProvider storage={fakeStorage()} root={fakeRoot()}>
          <TopBar identity={IDENTITY} />
        </ThemeProvider>
      </DebugProvider>,
    );
    const debug = screen.getByRole("button", { name: "Debug" });
    expect(debug.nextElementSibling).toBe(screen.getByRole("group", { name: "Theme" }));
  });

  it("sets the theme from the Theme control and keeps it in storage", () => {
    const storage = fakeStorage();
    const root = fakeRoot();
    render(
      <ThemeProvider storage={storage} root={root}>
        <TopBar identity={IDENTITY} />
      </ThemeProvider>,
    );
    const dark = screen.getByRole("button", { name: "Dark" });
    fireEvent.click(dark);
    expect(dark.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("false");
    expect(root.attributes.get("data-theme")).toBe("dark");
    expect(storage.getItem(THEME_KEY)).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(root.attributes.get("data-theme")).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "System" }));
    expect(root.attributes.has("data-theme")).toBe(false);
    expect(storage.getItem(THEME_KEY)).toBe("system");
  });
});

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
