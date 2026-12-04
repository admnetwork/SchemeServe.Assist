// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { FakeAi, type FakeAiStep } from "../../test/fake-ai";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { secret } from "../../test/jwt";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import worker, { type Env } from "../worker/index";
import { App } from "./App";
import { isTimeLimit, TIME_LIMIT_MS, TIME_LIMIT_TEXT } from "./model-time";

// Plan Task 10 of slice 2a: model time. The working line counts from the send. An "unavailable" stop of the model after
// 200 s or more shows the time-limit message. The real Worker runs with the fake model. The clock is fake: only Date is
// fake, so the timers of the page run as usual. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const MODEL_DOWN = "The model service did not answer. Send the request again later.";
const START = new Date("2026-12-04T10:00:00Z");

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function routes(act: FetchHandler) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw) as unknown),
    [`${DEV}/datalookups/`]: () => json(200, page([{ dataLookupId: 41, displayName: "Vehicle Makes" }], 100)),
    [ACT_URL]: act,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

// A fake model that takes the given time, on the fake clock, before it gives its scripted step.
class SlowAi extends FakeAi {
  constructor(
    steps: FakeAiStep[],
    private readonly takesMs: number,
  ) {
    super(steps);
  }

  override async run(model: string, inputs: Record<string, unknown>): Promise<unknown> {
    vi.setSystemTime(Date.now() + this.takesMs);
    return super.run(model, inputs);
  }
}

// The act route of the real Worker with the given fake model.
function workerAct(ai: FakeAi): FetchHandler {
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
  return (_url, init) => {
    const headers = new Headers(init.headers);
    headers.set("Origin", "http://127.0.0.1:5173");
    return worker.fetch(new Request(`http://127.0.0.1:8787${ACT_URL}`, { method: init.method, headers, body: String(init.body) }), env);
  };
}

// The platform stop at its time limit, as the binding throws it.
function platformTimeout(): Error {
  return Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function startAndOpen(act: FetchHandler) {
  render(<App fetch={routes(act).fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function send() {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("isTimeLimit", () => {
  it("is true only for an unavailable stop at 200 s or more", () => {
    expect(TIME_LIMIT_MS).toBe(200_000);
    expect(isTimeLimit("unavailable", 200_000)).toBe(true);
    expect(isTimeLimit("unavailable", 235_100)).toBe(true);
    expect(isTimeLimit("unavailable", 199_999)).toBe(false);
    expect(isTimeLimit("rate-limited", 235_100)).toBe(false);
    expect(isTimeLimit(undefined, 235_100)).toBe(false);
  });

  it("says that the model service stopped the request at its time limit, and that a narrower request can help", () => {
    expect(TIME_LIMIT_TEXT).toBe(
      "The model service stopped the request at its time limit. A narrower request can help, for example a change to one page.",
    );
    expect(TIME_LIMIT_TEXT).toMatch(/time limit/);
    expect(TIME_LIMIT_TEXT).toMatch(/narrower request/);
    expect(TIME_LIMIT_TEXT).toMatch(/one page/);
  });
});

describe("the time of a scheme-edit request", () => {
  it("shows the time-limit message when the model stops as unavailable after 200 s or more", async () => {
    await startAndOpen(workerAct(new SlowAi([{ error: platformTimeout() }], 235_100)));
    send();
    expect(await proposalPanel().findByRole("heading", { name: "The loop stopped" })).toBeTruthy();
    expect(proposalPanel().getByText(TIME_LIMIT_TEXT)).toBeTruthy();
    expect(screen.getAllByText(TIME_LIMIT_TEXT)).toHaveLength(2);
    expect(screen.queryByText(MODEL_DOWN)).toBeNull();
  });

  it("shows the current message when the model stops as unavailable before 200 s", async () => {
    await startAndOpen(workerAct(new SlowAi([{ error: platformTimeout() }], 150_000)));
    send();
    expect(await proposalPanel().findByRole("heading", { name: "The loop stopped" })).toBeTruthy();
    expect(proposalPanel().getByText(MODEL_DOWN)).toBeTruthy();
    expect(screen.queryByText(TIME_LIMIT_TEXT)).toBeNull();
  });

  it("shows the current reason for another error after 200 s", async () => {
    await startAndOpen(
      workerAct(new SlowAi([{ error: Object.assign(new Error("Too many requests"), { status: 429 }) }], 210_000)),
    );
    send();
    expect(await proposalPanel().findByText("The model service is busy. Wait a minute, then send the request again.")).toBeTruthy();
    expect(screen.queryByText(TIME_LIMIT_TEXT)).toBeNull();
  });

  // This test guards the time on the page from the send. The LoopProgress test in working-line-places.test.tsx guards
  // the remount.
  it("shows the working time counted from the send (not a remount test)", async () => {
    const reply = deferred<Response>();
    await startAndOpen(() => reply.promise);
    send();
    const heading = await proposalPanel().findByRole("heading", { name: "Working on your request" });
    vi.setSystemTime(START.getTime() + 42_000);
    await waitFor(() => expect(heading.querySelector(".working-line__time")?.textContent).toBe("42 s"), { timeout: 2000 });
    reply.resolve(json(200, { changes: [UPDATE_REQUIRED], model: MODEL, durationMs: 42_000, issues: [] }));
    expect(await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` })).toBeTruthy();
  });
});
