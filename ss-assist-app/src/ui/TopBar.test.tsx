// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionIdentity } from "../client/session";
import { fakeStorage } from "../../test/fake-fetch";
import { DEBUG_KEY, DebugProvider } from "./debug";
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
    expect(history.nextElementSibling).toBe(debug);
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
});
