// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";

// The edit lock of the question set editor in the Confirm run. Spec: docs/specs/done/slice-2-scheme-edit.md, row
// "Edit lock". Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 21. Contract: docs/core-contract-questions.md,
// question 47. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const UPDATE_TEXT: OneChange = { op: "update-question", formName: "ShopName", field: "text", value: "Trading name" };
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const TAKE_URL = `${DEV}/interfaceaccess/access`;
// Base64 of "question-set-editor_55_42", as Core makes it (InterfaceAccessService.cs:157-158).
const ACCESS_ID = "cXVlc3Rpb24tc2V0LWVkaXRvcl81NV80Mg==";
const RELEASE_URL = `${DEV}/interfaceaccess/access/${ACCESS_ID}:release`;
const FULL_RUN = [`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `POST ${RELEASE_URL}`];
// After the last save of a request, Assist reads the saved set again (plan Task 8 of slice 2a).
const RUN_AND_READ = [...FULL_RUN, `GET ${SAVED_URL}`];

const TEXT = {
  held: "Another user has this scheme open in the SchemeServe question set editor, or had it open recently. Try again later.",
  failed: "Assist could not take the edit lock of the scheme in SchemeServe. Nothing was saved.",
  mayStay: "SchemeServe may have given you the edit lock. If so, the lock stays until it ends by itself.",
  forbidden:
    "You do not have permission to use the edit lock of the question set editor in SchemeServe. Nothing was saved. An administrator can give you this permission.",
  timeout: "SchemeServe did not answer the request for the edit lock within 2 minutes. Nothing was saved.",
  notReleased: "Assist could not release the edit lock. It ends by itself after the time that SchemeServe sets.",
  dependsOn: "Step 1 did not finish, so this step did not run.",
} as const;

type QuestionSetJson = { questionPages: { questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function savedSet(): QuestionSetJson {
  const set = JSON.parse(validRaw) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function questionIn(set: QuestionSetJson, formName: string): Record<string, unknown> {
  for (const page of set.questionPages) {
    const found = page.questions.find((question) => question.formName === formName);
    if (found) return found;
  }
  throw new Error(`No question ${formName}`);
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The lock that Core gives. No expiry, so a failed release gives the note with no minutes.
function lockBody() {
  return { accessId: ACCESS_ID, interfaceName: "question-set-editor", objectId: SCHEME_ID, ownerId: 42, interfaceAccessExpiry: null };
}

// The saved read: the open gets the set, and each later read gets the set with another question text.
function changedOnSecondRead(): FetchHandler {
  let reads = 0;
  return () => {
    reads += 1;
    const set = savedSet();
    if (reads > 1) questionIn(set, "ShopName").text = "Another text";
    return json(200, set);
  };
}

// A small SchemeServe double that acts as Core does, with the lock routes.
function server(extra: Record<string, FetchHandler> = {}, changes: OneChange[] = [UPDATE_REQUIRED]) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let nextId = 3002;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [SAVED_URL]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [PUBLISHED_URL]: (_url, init) => (init.method === "GET" ? json(200, published) : json(405, {})),
    [SAVE_URL]: (_url, init) => {
      saved = savedReply(init.body);
      return json(200, saved);
    },
    [PUBLISH_URL]: (_url, init) => {
      if (init.method !== "POST") return json(405, {});
      published = { ...saved, questionSetId: nextId++ };
      saved = published;
      return json(200, published);
    },
    [TAKE_URL]: (_url, init) => (init.method === "POST" ? json(200, lockBody()) : json(405, {})),
    [RELEASE_URL]: (_url, init) => (init.method === "POST" ? new Response(null, { status: 202 }) : json(405, {})),
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    [ACT_URL]: () => json(200, { changes, model: MODEL, durationMs: 1500, issues: [] }),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = server()) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

function confirmButton() {
  return part("Change").getByRole("button", { name: /^Confirm/ }) as HTMLButtonElement;
}

async function proposalReady(n = 2, text = REQUEST) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await proposalPanel().findByRole("heading", { name: `Proposal ${n}: ${text}` });
}

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
}

// The SchemeServe calls after a given count, as method and URL.
function callsAfter(api: { calls: FetchCall[] }, count: number): string[] {
  return api.calls.slice(count).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
}

function sent(api: { calls: FetchCall[] }, url: string): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === url);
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

describe("the edit lock in the Confirm run", () => {
  it("takes the lock first, then reads, saves, publishes, and releases the lock last", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();
    // Nothing writes to the lock store before Confirm.
    expect(sent(api, TAKE_URL)).toEqual([]);
    const before = api.calls.length;

    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual(RUN_AND_READ));
    expect(JSON.parse(String(sent(api, TAKE_URL)[0].init.body))).toEqual({ interfaceName: "question-set-editor", objectId: SCHEME_ID });
    expect(sent(api, RELEASE_URL)[0].init.body).toBeUndefined();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(part("Result").queryByText(/edit lock/)).toBeNull();
  });

  it("sends no save and no publish on 423, and says that another user is editing the scheme", async () => {
    const api = await start(server({ [TAKE_URL]: () => json(423, { ...lockBody(), ownerId: 77 }) }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    await confirmAndWait();

    expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`]);
    expect(stepResult(1).getByText("not run")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.held)).toBeTruthy();
    expect(stepResult(2).getByText("not run")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.dependsOn)).toBeTruthy();
    // With Debug off, no status and no user id shows.
    expect(part("Result").queryByText(/423/)).toBeNull();
    expect(part("Result").queryByText(/77/)).toBeNull();
  });

  it.each<[string, FetchHandler, string]>([
    ["a 500", () => json(500, {}), `${TEXT.failed} ${TEXT.mayStay}`],
    ["a 403", () => json(403, {}), TEXT.forbidden],
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
      `${TEXT.timeout} ${TEXT.mayStay}`,
    ],
  ])("sends no save after %s of the take", async (_name, take, message) => {
    const api = await start(server({ [TAKE_URL]: take }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    await confirmAndWait();

    expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`]);
    expect(stepResult(1).getByText("not run")).toBeTruthy();
    expect(stepResult(1).getByText(message)).toBeTruthy();
    expect(stepResult(2).getByText("not run")).toBeTruthy();
  });

  it("goes on with no release when no lock is set up, and says so behind Debug", async () => {
    const api = await start(server({ [TAKE_URL]: () => new Response(null, { status: 200 }) }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `GET ${SAVED_URL}`]));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(part("Result").queryByText(/no lock applied/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(await part("Result").findByText(/no lock applied/)).toBeTruthy();
  });

  it.each<[string, Record<string, FetchHandler>, string]>([
    ["a 400 of the save", { [SAVE_URL]: () => json(400, { errors: { ShopName: ["Not valid."] } }) }, "failed"],
    ["a 500 of the save", { [SAVE_URL]: () => json(500, {}) }, "outcome unknown"],
    [
      "a timeout of the save",
      {
        [SAVE_URL]: () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        },
      },
      "outcome unknown",
    ],
    [
      "a read-back that does not match",
      {
        [SAVE_URL]: (_url, init) => {
          const back = savedReply(init.body);
          questionIn(back, "ShopName").text = "Another text";
          return json(200, back);
        },
      },
      "failed",
    ],
    ["a changed saved set", { [SAVED_URL]: changedOnSecondRead() }, "not run"],
  ])("releases the lock after %s", async (_name, extra, state) => {
    const api = await start(server(extra));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    await confirmAndWait();

    expect(stepResult(1).getByText(state)).toBeTruthy();
    await waitFor(() => expect(callsAfter(api, before).at(-1)).toBe(`POST ${RELEASE_URL}`));
    expect(callsAfter(api, before)[0]).toBe(`POST ${TAKE_URL}`);
    expect(sent(api, PUBLISH_URL)).toEqual([]);
    expect(sent(api, RELEASE_URL)).toHaveLength(1);
  });

  it("releases the lock after a failed publish", async () => {
    const api = await start(server({ [PUBLISH_URL]: () => json(500, {}) }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    await confirmAndWait();

    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("outcome unknown")).toBeTruthy();
    await waitFor(() =>
      expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]),
    );
  });

  it("shows a plain note when the release fails, and keeps the step results", async () => {
    const api = await start(server({ [RELEASE_URL]: () => json(500, {}) }));
    await openScheme();
    await proposalReady();

    await confirmAndWait();

    expect(await part("Result").findByText(TEXT.notReleased)).toBeTruthy();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(sent(api, RELEASE_URL)).toHaveLength(1);
  });

  it("releases the lock when the workspace unmounts during the run", async () => {
    const save = deferred<Response>();
    const api = await start(server({ [SAVE_URL]: () => save.promise }));
    await openScheme();
    await proposalReady();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(sent(api, SAVE_URL)).toHaveLength(1));
    expect(sent(api, RELEASE_URL)).toEqual([]);

    cleanup();
    save.resolve(json(500, {}));

    await waitFor(() => expect(sent(api, RELEASE_URL)).toHaveLength(1));
  });

  it("takes and releases a lock of its own for each proposal of a request with two changes", async () => {
    const api = await start(server({}, [UPDATE_REQUIRED, UPDATE_TEXT]));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;

    fireEvent.click(confirmButton());
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${REQUEST} (change 2 of 2)` });
    await waitFor(() => expect(sent(api, RELEASE_URL)).toHaveLength(1));
    expect(callsAfter(api, before)).toEqual(FULL_RUN);

    const second = api.calls.length;
    await confirmAndWait();
    await waitFor(() => expect(callsAfter(api, second)).toEqual(RUN_AND_READ));
    expect(sent(api, TAKE_URL)).toHaveLength(2);
    expect(sent(api, RELEASE_URL)).toHaveLength(2);
  });
});
