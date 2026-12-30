// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import type { Proposal } from "../domain/proposal";
import { App } from "./App";
import { LoopWorkspace } from "./LoopWorkspace";
import { useLoop } from "./useLoop";
import { PANEL_SIZES_KEY } from "./Workspace";

// The session state of the page, and the page with no scheme and no chat. The echo loop of slice 0 is gone (slice 13 Task 17).
const DEV = "https://api.dev.schemeserve.com";
const USER = { firstname: "Zephyrine", surname: "Quillfeather", username: "zq.unique-9431", email: "zephyrine@example.invalid", accessGroup: "AdmSuperUsers" };
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, USER),
    ...extra,
  };
  return fakeFetch((url, init) => table[url]?.(url, init) ?? json(404, { error: "not_found" }));
}

const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const sendButton = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
const type = (text: string) => fireEvent.change(composer(), { target: { value: text } });

function sessionOf() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Zephyrine Quillfeather");
  return api;
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the composer with no scheme and no chat", () => {
  it("sends nothing, and says what to open", async () => {
    const api = await start();
    const before = api.calls.length;
    for (const text of ["Hello", "yes"]) {
      type(text);
      expect(sendButton().disabled).toBe(true);
      fireEvent.keyDown(composer(), { key: "Enter" });
    }
    expect(screen.getByText("Open a scheme or a case first.")).toBeTruthy();
    expect(composer().value).toBe("yes");
    expect(api.calls).toHaveLength(before);
  });

  it("keeps the draft when the width crosses 1100", () => {
    const props = { session: sessionOf(), fetch: routes().fetch, onSessionEnded: () => {} };
    const view = render(<LoopWorkspace {...props} width={1440} />);
    type("A draft that must stay");
    view.rerender(<LoopWorkspace {...props} width={1000} />);
    expect(screen.getByRole("region", { name: "Conversation" }).className).toContain("dock");
    expect(composer().value).toBe("A draft that must stay");
    view.rerender(<LoopWorkspace {...props} width={1440} />);
    expect(composer().value).toBe("A draft that must stay");
  });

  it("marks the message list as a polite log, and writes nothing to storage except the panel sizes", async () => {
    await start();
    expect(screen.getByRole("log").getAttribute("aria-live")).toBe("polite");
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    expect(sessionStorage.length).toBe(0);
  });
});

describe("the proposals of the session", () => {
  const proposal = (id: string, issues: Proposal["action"]["issues"] = [], environment: Proposal["environment"] = "dev"): Proposal => ({
    id,
    title: `Synthetic ${id}`,
    environment,
    accountId: "7",
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues },
    change: { steps: [] },
    result: null,
  });
  const open = () => renderHook(({ session }) => useLoop({ session }), { initialProps: { session: sessionOf() } });

  it("get a number in order, and the last one shows", () => {
    const { result } = open();
    const numbers: unknown[] = [];
    act(() => void numbers.push(result.current.add({ proposal: proposal("a"), sources: [] }), result.current.add({ proposal: proposal("b"), sources: [] })));
    expect(numbers).toEqual([1, 2]);
    expect(result.current.proposals.map(({ number, proposal: { id } }) => [number, id])).toEqual([[1, "a"], [2, "b"]]);
    expect(result.current.view).toEqual({ kind: "proposal", id: "b" });
    act(() => result.current.select("a"));
    expect(result.current.view).toEqual({ kind: "proposal", id: "a" });
  });

  it("take no second proposal with the id of an earlier one", () => {
    const { result } = open();
    act(() => void result.current.add({ proposal: proposal("a"), sources: [] }));
    let second: number | undefined = 0;
    act(() => void (second = result.current.add({ proposal: proposal("a"), sources: [] })));
    expect(second).toBeUndefined();
    expect(result.current.proposals).toHaveLength(1);
  });

  it("say that a proposal with a blocking issue is not ready", () => {
    const { result } = open();
    const block = { id: "x:block", title: "Synthetic block", reason: "A test issue.", blocking: true };
    act(() => void result.current.add({ proposal: proposal("a", [block]), sources: [] }));
    expect(result.current.messages.map(({ text }) => text)).toEqual(["Proposal 1 has an issue that blocks sign-off."]);
  });

  it("change nothing after the page closes", () => {
    const errors = vi.spyOn(console, "error");
    const { result, unmount } = open();
    const { add, stop } = result.current;
    unmount();
    expect(add({ proposal: proposal("a"), sources: [] })).toBeUndefined();
    stop("Act", { id: "x", title: "Synthetic", reason: "Synthetic", blocking: true }, []);
    expect(errors).not.toHaveBeenCalled();
  });
});
