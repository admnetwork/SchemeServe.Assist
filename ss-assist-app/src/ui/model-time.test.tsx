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

// Model time (plan Task 10 of slice 2a). The working line counts from the send. A model that is not available gives the same
// message after a short and after a long time, because each call streams and has no time limit (slice 11 Task 36). The real
// Worker runs with the fake model. The clock is fake: only Date is fake, so the timers of the page run as usual. All names and
// values are synthetic.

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

// A time-out of the platform, as the binding throws it.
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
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

describe("the time of a scheme-edit request", () => {
  it.each([150_000, 235_100, 400_000])("says that the model did not answer when it stops as unavailable after %i ms", async (takesMs) => {
    await startAndOpen(workerAct(new SlowAi([{ error: platformTimeout() }], takesMs)));
    send();
    expect(await proposalPanel().findByRole("heading", { name: "The loop stopped" })).toBeTruthy();
    expect(proposalPanel().getByText(MODEL_DOWN)).toBeTruthy();
    expect(screen.queryByText(/time limit|narrower/)).toBeNull();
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
