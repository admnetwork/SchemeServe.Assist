// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession, SESSION_ENDED_MESSAGE } from "../client/cookie-session";
import type { Proposal, Source } from "../domain/proposal";
import { App } from "./App";
import { LoopWorkspace } from "./LoopWorkspace";
import { PANEL_SIZES_KEY } from "./Workspace";

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SOURCE_KEYS = ["environment", "fields", "name", "path", "readAt", "size"];

// Distinctive values. None of them may leave the browser in the act request.
const USER = {
  firstname: "Zephyrine",
  surname: "Quillfeather",
  username: "zq.unique-9431",
  email: "zephyrine@example.invalid",
  accessGroup: "AdmSuperUsers",
};
const USER_VALUES = ["Zephyrine", "Quillfeather", "zq.unique-9431", "zephyrine@example.invalid", "AdmSuperUsers"];

const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };

// The fake act route. It returns a proposal in the shape that the Worker returns.
function echo(_url: string, init: RequestInit): Response {
  const body = JSON.parse(String(init.body)) as { message: string; environment: Proposal["environment"]; sources: Omit<Source, "id">[] };
  const proposal: Proposal = {
    id: `p-${body.message}`,
    title: body.message,
    environment: body.environment ?? "dev",
    accountId: "7",
    context: { sources: body.sources.map((source, index) => ({ id: `source-${index + 1}`, ...source })), notRead: [] },
    action: {
      method: { kind: "model", model: MODEL, task: "echo", durationMs: 1234 },
      coverage: [],
      evidence: [{ kind: "model-reply", quote: `Echo: ${body.message}` }],
      questions: [],
      issues: [],
    },
    change: { steps: [] },
    result: null,
  };
  return json(200, proposal);
}

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, USER),
    [ACT_URL]: echo,
    ...extra,
  };
  return fakeFetch((url, init) => {
    const handler = table[url];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

function composer(): HTMLTextAreaElement {
  return screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
}

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Zephyrine Quillfeather");
  return api;
}

function type(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
}

async function sendMessage(text: string) {
  type(text);
  fireEvent.click(sendButton());
}

function historyName(): string {
  return screen.getByRole("button", { name: /^History/ }).textContent!.trim();
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function actCalls(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url === ACT_URL);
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

describe("echo loop request", () => {
  it("posts the message and a source summary with no user record values", async () => {
    const api = await start();
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });

    const calls = actCalls(api);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.init.method).toBe("POST");
    expect(call.init.credentials).toBe("same-origin");
    expect(header(call.init, "content-type")).toBe("application/json");
    expect(header(call.init, "authorization")).toBeUndefined();

    const raw = String(call.init.body);
    for (const value of USER_VALUES) expect(raw).not.toContain(value);
    const body = JSON.parse(raw) as { message: string; sources: Record<string, unknown>[] };
    expect(Object.keys(body).sort()).toEqual(["environment", "message", "sources"]);
    expect(body.message).toBe("Echo this");
    expect((body as unknown as { environment: string }).environment).toBe("dev");
    expect(body.sources).toHaveLength(1);
    const source = body.sources[0];
    expect(Object.keys(source).sort()).toEqual(SOURCE_KEYS);
    expect(source.name).toBe("Signed-in user");
    expect(source.environment).toBe("dev");
    expect(source.path).toBe("/users/self");
    expect(Number.isFinite(Date.parse(String(source.readAt)))).toBe(true);
    expect(source.size).toEqual({ fields: 5 });
    expect(source.fields).toEqual(Object.keys(USER));
  });

  it("reads /users/self again for each message", async () => {
    const api = await start();
    const before = api.calls.filter((call) => call.url === `${DEV}/users/self`).length;
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    const after = api.calls.filter((call) => call.url === `${DEV}/users/self`).length;
    expect(after).toBe(before + 1);
  });
});

describe("echo loop", () => {
  it("runs from send to a proposal with a blocked Confirm", async () => {
    await start();
    await sendMessage("Echo this");

    const panel = proposalPanel();
    expect(await panel.findByRole("heading", { name: "Proposal 1: Echo this" })).toBeTruthy();
    expect(panel.getByText(MODEL)).toBeTruthy();
    expect(panel.getByText("replied in 1.234 s")).toBeTruthy();
    expect(panel.getByText("Echo: Echo this")).toBeTruthy();
    expect(panel.getByText("Nothing to confirm")).toBeTruthy();
    expect(panel.getByRole("button", { name: /^Confirm/ }).hasAttribute("disabled")).toBe(true);
    expect(panel.getByText("Not run")).toBeTruthy();

    const context = within(screen.getByRole("region", { name: "Context" }));
    expect(context.getByText("Signed-in user")).toBeTruthy();
    // The API path shows only with Debug on.
    expect(context.queryByText("/users/self")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(context.getByText("/users/self")).toBeTruthy();
    expect(context.getByText("5 fields")).toBeTruthy();

    const conversation = within(screen.getByRole("region", { name: "Conversation" }));
    expect(conversation.getByText("Echo this")).toBeTruthy();
    expect(conversation.getByText("Proposal 1 is ready.")).toBeTruthy();
    expect(conversation.getByRole("button", { name: "Proposal 1: 0 changes" })).toBeTruthy();
    expect(composer().value).toBe("");
  });

  it("counts the session proposals in the top bar", async () => {
    await start();
    expect(historyName()).toBe("History, 0 proposals");
    await sendMessage("First");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: First" });
    expect(historyName()).toBe("History, 1 proposal");
    await sendMessage("Second");
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Second" });
    expect(historyName()).toBe("History, 2 proposals");
  });

  it("selects a proposal from the link in its reply", async () => {
    await start();
    await sendMessage("First");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: First" });
    await sendMessage("Second");
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Second" });

    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
    expect(proposalPanel().getByRole("heading", { name: "Proposal 1: First" })).toBeTruthy();
    const strip = proposalPanel().getByRole("group", { name: "This session" });
    expect(within(strip).getAllByText(/^Proposal \d$/)).toHaveLength(2);
  });

  it("disables Send while a loop runs and shows the stage", async () => {
    const held = deferred<Response>();
    const api = routes({ [ACT_URL]: () => held.promise });
    await start(api);
    await sendMessage("Wait");

    await waitFor(() => expect(actCalls(api)).toHaveLength(1));
    expect(sendButton().hasAttribute("disabled")).toBe(true);
    const strip = proposalPanel().getByRole("list", { name: "The loop" });
    const current = within(strip).getAllByRole("listitem").find((item) => item.getAttribute("aria-current") === "step");
    expect(current?.textContent).toContain("Act");

    // A second Enter does not send while the loop runs.
    type("Again");
    fireEvent.keyDown(composer(), { key: "Enter" });
    expect(actCalls(api)).toHaveLength(1);

    held.resolve(echo(ACT_URL, actCalls(api)[0].init));
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Wait" });
    expect(sendButton().hasAttribute("disabled")).toBe(false);
  });

  it("sends on Enter and adds a line on Shift+Enter", async () => {
    const api = await start();
    type("Line one");
    fireEvent.keyDown(composer(), { key: "Enter", shiftKey: true });
    expect(actCalls(api)).toHaveLength(0);
    fireEvent.keyDown(composer(), { key: "Enter" });
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Line one" });
    expect(actCalls(api)).toHaveLength(1);
  });

  it("treats a typed yes as a message and confirms nothing", async () => {
    const api = await start();
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    await sendMessage("yes");
    await proposalPanel().findByRole("heading", { name: "Proposal 2: yes" });

    expect(JSON.parse(String(actCalls(api)[1].init.body)).message).toBe("yes");
    const schemeServe = api.calls.filter((call) => call.url.startsWith(DEV));
    expect(schemeServe.every((call) => call.init.method === "GET" && call.url === `${DEV}/users/self`)).toBe(true);
    expect(proposalPanel().getByRole("button", { name: /^Confirm/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText("Confirmed")).toBeNull();
  });
});

describe("echo loop errors", () => {
  it.each([
    ["unavailable", 502, "The model is not available now. Try again later."],
    ["no-binding", 502, "The model is not available here. Local dev needs a Cloudflare token in the keychain."],
    ["rate-limited", 429, "The model has too many requests now. Try again in a minute."],
  ])("shows a %s error as a blocking issue, not a ready proposal", async (code, status, message) => {
    await start(routes({ [ACT_URL]: () => json(status, { error: code, message }) }));
    await sendMessage("Echo this");

    const panel = proposalPanel();
    expect(await panel.findByText(message)).toBeTruthy();
    expect(actionPart().getByText("Blocks sign-off")).toBeTruthy();
    expect(panel.queryByRole("heading", { name: /^Proposal 1/ })).toBeNull();
    expect(panel.queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.queryByText(/is ready/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Proposal 1:/ })).toBeNull();
    // The loop ended, so the next message can go.
    type("Try again");
    expect(sendButton().hasAttribute("disabled")).toBe(false);
  });

  it("shows a network error as a blocking issue", async () => {
    await start(routes({ [ACT_URL]: () => Promise.reject(new TypeError("offline")) }));
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("Blocks sign-off")).toBeTruthy();
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("shows a /users/self failure as a blocking issue and sends no act request", async () => {
    let reads = 0;
    const api = routes({ [`${DEV}/users/self`]: () => (++reads === 1 ? json(200, USER) : json(500, {})) });
    await start(api);
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("Blocks sign-off")).toBeTruthy();
    expect(proposalPanel().getByText("Load failed")).toBeTruthy();
    expect(actCalls(api)).toHaveLength(0);
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("follows the session-ended handling when /users/self answers 401", async () => {
    let reads = 0;
    const api = routes({ [`${DEV}/users/self`]: () => (++reads === 1 ? json(200, USER) : json(401, {})) });
    await start(api);
    await sendMessage("Echo this");
    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
    expect(actCalls(api)).toHaveLength(0);
  });

  it("shows the malformed state for a reply that is not JSON", async () => {
    await start(routes({ [ACT_URL]: () => new Response("not json", { status: 200 }) }));
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("The proposal is malformed")).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("shows the malformed state for a proposal outside the contract", async () => {
    await start(routes({ [ACT_URL]: () => json(200, { id: "x", title: "Broken" }) }));
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("The proposal is malformed")).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.queryByText(/is ready/)).toBeNull();
  });
});

describe("echo loop state", () => {
  it("keeps the draft when the width crosses 1100", () => {
    const opened = openCookieSession(PAGE);
    if (!opened.ok) throw new Error("no session");
    const api = routes();
    const props = { session: opened.session, fetch: api.fetch, onSessionEnded: () => {} };
    const view = render(<LoopWorkspace {...props} width={1440} />);
    type("A draft that must stay");
    view.rerender(<LoopWorkspace {...props} width={1000} />);
    expect(screen.getByRole("region", { name: "Conversation" }).className).toContain("dock");
    expect(composer().value).toBe("A draft that must stay");
    view.rerender(<LoopWorkspace {...props} width={1440} />);
    expect(composer().value).toBe("A draft that must stay");
  });

  it("writes nothing to storage except the panel sizes", async () => {
    await start();
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    for (let i = 0; i < localStorage.length; i++) expect(localStorage.key(i)).toBe(PANEL_SIZES_KEY);
    expect(sessionStorage.length).toBe(0);
  });
});

// A fake act route that changes the echo proposal before it answers.
function respond(change: (proposal: Proposal) => Proposal): FetchHandler {
  return async (url, init) => json(200, change((await echo(url, init).json()) as Proposal));
}

function actionPart() {
  return within(proposalPanel().getByRole("region", { name: "Action" }));
}

describe("echo loop review fixes", () => {
  it("shows a proposal with a blocking action issue as not ready", async () => {
    const blocked = respond((proposal) => ({
      ...proposal,
      action: { ...proposal.action, issues: [{ id: "x:block", title: "Synthetic block", reason: "A test issue.", blocking: true }] },
    }));
    await start(routes({ [ACT_URL]: blocked }));
    await sendMessage("Echo this");
    expect(await screen.findByText("Proposal 1 has an issue that blocks sign-off.")).toBeTruthy();
    expect(actionPart().getByText("Blocks sign-off")).toBeTruthy();
    expect(screen.queryByText(/is ready/)).toBeNull();
  });

  it("refuses a second proposal with the id of an earlier one", async () => {
    await start(routes({ [ACT_URL]: respond((proposal) => ({ ...proposal, id: "same-id" })) }));
    await sendMessage("First");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: First" });
    await sendMessage("Second");
    expect(await proposalPanel().findByText("Act failed")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Proposal \d: / })).toHaveLength(1);
  });

  it("refuses a proposal for another environment", async () => {
    await start(routes({ [ACT_URL]: respond((proposal) => ({ ...proposal, environment: "labs" })) }));
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("Act failed")).toBeTruthy();
    expect(screen.queryByText(/is ready/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Proposal 1: / })).toBeNull();
  });

  it("shows in part 1 the sources that the browser read, not the sources in the reply", async () => {
    const changed = respond((proposal) => ({
      ...proposal,
      context: {
        sources: [{ ...proposal.context.sources[0], name: "Server source", size: { fields: 99 } }],
        notRead: [],
      },
    }));
    await start(routes({ [ACT_URL]: changed }));
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    const context = within(screen.getByRole("region", { name: "Context" }));
    expect(context.getByText("Signed-in user")).toBeTruthy();
    expect(context.getByText("5 fields")).toBeTruthy();
    expect(context.queryByText("Server source")).toBeNull();
  });

  it("shows an unexpected error as Act failed and does not stay running", async () => {
    const broken = () => ({ get status(): number { throw new Error("synthetic failure"); } }) as unknown as Response;
    await start(routes({ [ACT_URL]: broken }));
    await sendMessage("Echo this");
    expect(await proposalPanel().findByText("Act failed")).toBeTruthy();
    expect(screen.queryByText("Working on your message")).toBeNull();
  });

  it("makes no ended call and no state update after unmount", async () => {
    const opened = openCookieSession(PAGE);
    if (!opened.ok) throw new Error("no session");
    const held = deferred<Response>();
    const api = routes({ [`${DEV}/users/self`]: () => held.promise });
    const ended = vi.fn();
    const errors = vi.spyOn(console, "error");
    const view = render(<LoopWorkspace session={opened.session} fetch={api.fetch} onSessionEnded={ended} width={1440} />);
    await sendMessage("Echo this");
    await waitFor(() => expect(api.calls).toHaveLength(1));
    view.unmount();
    held.resolve(json(401, {}));
    await new Promise((done) => setTimeout(done, 20));
    expect(ended).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it("marks the message list as a polite log", async () => {
    await start();
    const log = screen.getByRole("log");
    expect(log.getAttribute("aria-live")).toBe("polite");
  });

  it("ignores Enter while an input method composes text", async () => {
    const api = await start();
    type("Echo this");
    fireEvent.keyDown(composer(), { key: "Enter", keyCode: 229 });
    await new Promise((done) => setTimeout(done, 20));
    expect(actCalls(api)).toHaveLength(0);
  });

  it("sends once for two Enter events in a row", async () => {
    const api = await start();
    type("Echo this");
    fireEvent.keyDown(composer(), { key: "Enter" });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    expect(actCalls(api)).toHaveLength(1);
  });

  it("moves focus to the proposal heading when a reply link is selected", async () => {
    await start();
    await sendMessage("First");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: First" });
    await sendMessage("Second");
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Second" });
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
    const heading = proposalPanel().getByRole("heading", { name: "Proposal 1: First" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.getAttribute("tabindex")).toBe("-1");
  });

  it("logs no user record value to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
    await start();
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    const logged = spies.flatMap((spy) => spy.mock.calls.flat()).map((arg) => String(arg)).join("\n");
    for (const value of USER_VALUES) expect(logged).not.toContain(value);
  });

  it("shows no user record value outside the top bar", async () => {
    await start();
    await sendMessage("Echo this");
    await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" });
    // Debug shows the Field names control. The field names hold no user record value either.
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    fireEvent.click(within(screen.getByRole("region", { name: "Context" })).getByRole("button", { name: "Field names" }));
    const copy = document.body.cloneNode(true) as HTMLElement;
    copy.querySelector(".top-bar")?.remove();
    for (const value of USER_VALUES) expect(copy.textContent).not.toContain(value);
  });
});

describe("echo loop on labs", () => {
  it("sends the session environment and completes the loop", async () => {
    const opened = openCookieSession({ cookie: PAGE.cookie, hostname: "acme.labs.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const LABS = "https://api.labs.schemeserve.com";
    const api = fakeFetch((url, init) => {
      if (url === `${LABS}/users/self`) return json(200, USER);
      if (url === ACT_URL) return echo(url, init);
      return json(404, { error: "not_found" });
    });
    render(<LoopWorkspace session={opened.session} fetch={api.fetch} onSessionEnded={() => {}} width={1440} />);
    await sendMessage("Echo this");
    expect(await proposalPanel().findByRole("heading", { name: "Proposal 1: Echo this" })).toBeTruthy();
    const act = api.calls.find((call) => call.url === ACT_URL)!;
    expect(JSON.parse(String(act.init.body)).environment).toBe("labs");
    expect(screen.getByText("Proposal 1 is ready.")).toBeTruthy();
  });
});
