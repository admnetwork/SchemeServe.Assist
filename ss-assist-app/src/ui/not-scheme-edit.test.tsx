// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { FakeAi, choicesReply } from "../../test/fake-ai";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { secret } from "../../test/jwt";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import worker, { type Env } from "../worker/index";
import { App } from "./App";
import { INGEST_COLUMN_TEXT } from "./ingest/IngestColumn";

// Task T3b: route a typed request that is not a scheme edit. With a scheme open, the composer sends each typed request
// to the scheme-edit task. A reply with the op "not-scheme-edit" gives no proposal. The reason "submission" opens the
// submission drop, as the subject bar button does. Each other reason gives a fixed message. All values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };

const TEXT = {
  submission:
    "This is a request about a broker submission, not a change to the question set. Assist made no proposal and opened the submission drop. Drop the submission there, or paste its text.",
  quote:
    "This is a request for a quote, not a change to the question set. Assist made no proposal. Use Add a submission to start a quote from a submission or from the manual form.",
  case: "This is a request about a case, not a change to the question set. Assist made no proposal. Use Open or find to open the case, then ask for the change in the case view.",
  other:
    "This request is not a change to the question set. Assist made no proposal. Ask for one change to a page, a question, an option, or an insurer of the scheme.",
} as const;

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

// The act route of the real Worker in local dev mode, with the fake AI binding. Each value is the structured reply.
function workerAct(values: unknown[]): { handler: FetchHandler; ai: FakeAi } {
  const ai = new FakeAi(values.map((value) => ({ reply: choicesReply(typeof value === "string" ? value : JSON.stringify(value)) })));
  const env: Env = {
    ASSETS: { fetch: async () => new Response("asset") },
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: MODEL,
    AI: ai,
    JWT_SIGNING_KEY_A_STORE: secret("null"),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret("null"),
    JWT_AUDIENCE_STORE: secret("null"),
  };
  const handler: FetchHandler = (_url, init) => {
    const headers = new Headers(init.headers);
    headers.set("Origin", "http://127.0.0.1:5173");
    return worker.fetch(new Request(`http://127.0.0.1:8787${ACT_URL}`, { method: init.method, headers, body: String(init.body) }), env);
  };
  return { handler, ai };
}

async function start(api: ReturnType<typeof routes>) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function send(text: string) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function conversation() {
  return within(screen.getByRole("region", { name: "Conversation" }));
}

// The Assist message with the text. A reply from a model shows the model badge with the model id.
async function reply(text: string) {
  const message = (await conversation().findByText(text)).closest("li");
  if (!message) throw new Error("The message is not in a list item.");
  return within(message);
}

// The calls to SchemeServe that are not a GET. A write never runs without the person's Confirm.
function writes(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(DEV) && (call.init.method ?? "GET") !== "GET");
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a typed request that is not a scheme edit", () => {
  it('opens the submission drop for "Add a submission", with no proposal', async () => {
    const act = workerAct([{ changes: [{ op: "not-scheme-edit", reason: "submission" }] }]);
    const api = await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();

    send("Add a submission");
    expect(await proposalPanel().findByRole("heading", { name: INGEST_COLUMN_TEXT.title })).toBeTruthy();
    expect((await reply(TEXT.submission)).getByText(MODEL)).toBeTruthy();
    expect(act.ai.calls).toHaveLength(1);
    expect(screen.queryByText(/Proposal 2/)).toBeNull();
    expect(writes(api)).toEqual([]);
  });

  it("still gives a proposal for a scheme edit", async () => {
    const act = workerAct([{ changes: [UPDATE_REQUIRED] }]);
    await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();

    send("Make the shop name optional.");
    expect(await proposalPanel().findByRole("heading", { name: "Proposal 2: Make the shop name optional." })).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: INGEST_COLUMN_TEXT.title })).toBeNull();
  });

  // A reply that is not JSON stops at Act, as before.
  it("stops at Act with no proposal and no drop for a reply that is not JSON", async () => {
    const act = workerAct(["Assist should open the drop."]);
    const api = await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();

    send("Add a submission");
    expect(await conversation().findByText("The model gave a reply that Assist cannot read. Send the request again, or say it in other words.")).toBeTruthy();
    expect(screen.queryByText(/Proposal 2/)).toBeNull();
    expect(proposalPanel().queryByRole("heading", { name: INGEST_COLUMN_TEXT.title })).toBeNull();
    expect(writes(api)).toEqual([]);
  });

  // A JSON reply outside the schema gives the slice 2 unreadable-change issue: a blocked entry with no steps. It opens
  // no drop, and it has no change to confirm.
  it.each<[string, unknown]>([
    ["a reason outside the closed list", { changes: [{ op: "not-scheme-edit", reason: "claim" }] }],
    ["the reply kind with a change", { changes: [{ op: "not-scheme-edit", reason: "submission" }, UPDATE_REQUIRED] }],
  ])("gives no change to confirm and does not open the drop for %s", async (_name, value) => {
    const act = workerAct([value]);
    const api = await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();

    send("Add a submission");
    expect(await conversation().findByText("Proposal 2 has an issue that blocks sign-off.")).toBeTruthy();
    const action = within(proposalPanel().getByRole("region", { name: "Action" }));
    expect(action.getByText("The model did not give a change that Assist can read")).toBeTruthy();
    expect(within(proposalPanel().getByRole("region", { name: "Change" })).getByText("No changes.")).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: INGEST_COLUMN_TEXT.title })).toBeNull();
    for (const text of Object.values(TEXT)) expect(conversation().queryByText(text)).toBeNull();
    expect(writes(api)).toEqual([]);
  });

  it.each(["case", "quote", "other"] as const)("gives the fixed message and no proposal for the reason %s", async (reason) => {
    const act = workerAct([{ changes: [{ op: "not-scheme-edit", reason }] }]);
    const api = await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();

    send("Put case 4411 on cover");
    // A normal reply with the model badge. The routing is not a failure, so no stopped loop shows.
    expect((await reply(TEXT[reason])).getByText(MODEL)).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: "The loop stopped" })).toBeNull();
    expect(screen.queryByText("Not a scheme edit")).toBeNull();
    // The panel shows the view from before the request.
    expect(proposalPanel().getByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` })).toBeTruthy();
    expect(proposalPanel().queryByRole("heading", { name: INGEST_COLUMN_TEXT.title })).toBeNull();
    expect(screen.queryByText(/Proposal 2/)).toBeNull();
    expect(writes(api)).toEqual([]);
  });

  it('never confirms a proposal on a typed "yes"', async () => {
    const act = workerAct([{ changes: [UPDATE_REQUIRED] }, { changes: [{ op: "not-scheme-edit", reason: "other" }] }]);
    const api = await start(routes({ [ACT_URL]: act.handler }));
    await openScheme();
    send("Make the shop name optional.");
    await proposalPanel().findByRole("heading", { name: "Proposal 2: Make the shop name optional." });

    send("yes");
    expect(await conversation().findByText(TEXT.other)).toBeTruthy();
    expect(screen.queryByText(/Proposal 3/)).toBeNull();
    // Proposal 2 still shows, not confirmed.
    expect(proposalPanel().getByRole("heading", { name: "Proposal 2: Make the shop name optional." })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "The loop stopped" })).toBeNull();
    expect(writes(api)).toEqual([]);
  });
});
