// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { lockUrls, lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { leaveWork } from "../../test/leave-work";
import { pickProposal } from "../../test/history";
import { App } from "./App";
import { startOnLive } from "../../test/live-sessions";

// Publish as step 2. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop", Apply step 4.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 10. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const { take: TAKE_URL, release: RELEASE_URL } = lockUrls(DEV);

const TEXT = {
  saved: "SchemeServe saved the set. The read-back matches the new set.",
  published:
    "SchemeServe published the set. The published set matches the saved set. 1 difference is a known change that SchemeServe makes on a publish.",
  differs: "SchemeServe published the set, but the published set does not match the saved set. Each difference is in the table below.",
  unknown: "Assist did not get a clear answer from SchemeServe. SchemeServe may have published part of the set. Read the published set to see what it holds.",
  timeout: "SchemeServe did not answer within 2 minutes. SchemeServe may have published part of the set. Read the published set to see what it holds.",
  leftOut: "You left out this step.",
  dependsOn: "Step 1 did not finish, so this step did not run.",
  reload: "Load the scheme again before a new save.",
  readPublished: "Read the published set",
} as const;

type QuestionSetJson = { questionPages: { questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

// Core's save response: a saved read just after the file write. It reads the file, so it gives the template id 0,
// which JSON leaves out (QSA/DAL/QuestionSetsData.cs:126-130, :221, QSA/Models/QuestionSets/QuestionSet.cs:16-17).
function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

// The saved set as a read of the saved file gives it: no template id (QuestionSet.cs:16-17, QuestionSetsData.cs:220).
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

function editReply(change: OneChange) {
  return { changes: [change], model: MODEL, durationMs: 1500, issues: [] };
}

// A small SchemeServe double that acts as Core does:
// - A save writes the saved file, and returns the saved set read again.
// - Publish writes a new template row with a new id, and returns the published set.
// - After a publish, the saved read gives the published template, because its row is newer than the saved file
//   (QSA/DAL/QuestionSetsData.cs:213-217).
function server(extra: Record<string, FetchHandler> = {}, base = DEV) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let nextId = 3002;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: (_url, init) => (init.method === "GET" ? json(200, saved) : json(405, {})),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: (_url, init) => (init.method === "GET" ? json(200, published) : json(405, {})),
    [`${base}/questionsets/scheme/${SCHEME_ID}/`]: (_url, init) => {
      saved = savedReply(init.body);
      return json(200, saved);
    },
    [`${base}/questionsets/scheme/${SCHEME_ID}:publish`]: (_url, init) => {
      if (init.method !== "POST") return json(405, {});
      published = { ...saved, questionSetId: nextId++ };
      saved = published;
      return json(200, published);
    },
    [`${base}/datalookups/`]: () => json(200, page([], 100)),
    ...lockRoutes(base),
    [ACT_URL]: () => json(200, editReply(UPDATE_REQUIRED)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function start(api = server(), hostname = "acme.dev.schemeserve.com") {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname }} />);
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

function request(text = REQUEST) {
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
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

function includePublish() {
  return part("Change").getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
}

// The SchemeServe calls after a given count, as method and URL.
function callsAfter(api: { calls: FetchCall[] }, count: number): string[] {
  return api.calls.slice(count).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
}

function writes(api: { calls: FetchCall[] }, url: string): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === url);
}

async function proposalReady(n = 2, text = REQUEST) {
  request(text);
  await proposalPanel().findByRole("heading", { name: `Proposal ${n}: ${text}` });
}

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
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

describe("Publish as step 2", () => {
  it("runs the whole loop: request, proposal, Confirm, save, read-back, publish, read-back, and nothing else", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();
    expect(api.calls.filter((call) => call.url === ACT_URL)).toHaveLength(1);
    expect(includePublish().checked).toBe(true);
    const before = api.calls.length;

    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]));
    const [publish] = writes(api, PUBLISH_URL);
    expect(publish.init.body).toBeUndefined();
    expect(new Headers(publish.init.headers).get("authorization")).toMatch(/^Bearer /);
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(1).getByText(TEXT.saved)).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.published)).toBeTruthy();
    expect(stepResult(2).getByText("Read-back: matches")).toBeTruthy();
    expect(part("Result").queryByRole("button", { name: TEXT.readPublished })).toBeNull();
    expect(part("Result").queryByRole("button", { name: "Load again" })).toBeNull();
  });

  it("sends no publish call when the person leaves out step 2", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();
    fireEvent.click(includePublish());
    const before = api.calls.length;

    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]));
    expect(stepResult(2).getByText("not run")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.leftOut)).toBeTruthy();
  });

  it.each<[string, FetchHandler]>([
    ["a 400", () => json(400, { title: "One or more validation errors occurred.", errors: { ShopName: ["Bad."] } })],
    ["a 500", () => json(500, {})],
    [
      "a read-back that does not match",
      (_url, init) => {
        const back = savedReply(init.body);
        questionIn(back, "ShopName").text = "Business name";
        return json(200, back);
      },
    ],
  ])("gives step 2 not run and sends no publish when step 1 ends with %s", async (_name, handler) => {
    const api = await start(server({ [SAVE_URL]: handler }));
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    await act(async () => {});

    expect(stepResult(1).queryByText("done")).toBeNull();
    expect(stepResult(2).getByText("not run")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.dependsOn)).toBeTruthy();
    expect(writes(api, PUBLISH_URL)).toEqual([]);
    expect(api.calls.filter((call) => call.url === PUBLISHED_URL)).toEqual([]);
  });

  it.each<[string, FetchHandler, string]>([
    ["a 500", () => json(500, {}), TEXT.unknown],
    ["a 503", () => json(503, {}), TEXT.unknown],
    [
      "a network failure",
      () => {
        throw new TypeError("Failed to fetch");
      },
      TEXT.unknown,
    ],
    [
      "a timeout",
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
      TEXT.timeout,
    ],
  ])("after %s, says that Publish may be partial, offers to read the Published set, and never publishes again", async (_name, handler, text) => {
    const api = await start(server({ [PUBLISH_URL]: handler }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;
    await confirmAndWait();
    await act(async () => {});

    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("outcome unknown")).toBeTruthy();
    expect(stepResult(2).getByText(text)).toBeTruthy();
    expect(text).toContain("SchemeServe may have published part of the set.");
    // The saved set is what step 1 saved, so the base is not retired, and Load again does not show.
    expect(part("Result").queryByRole("button", { name: "Load again" })).toBeNull();
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();

    // The offer reads the Published set. It writes nothing.
    const afterRun = api.calls.length;
    fireEvent.click(part("Result").getByRole("button", { name: TEXT.readPublished }));
    await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` });
    expect(callsAfter(api, afterRun)).toContain(`GET ${PUBLISHED_URL}`);
    expect(api.calls.slice(afterRun).filter((call) => call.init.method === "POST" && call.url.startsWith(DEV))).toEqual([]);
    expect(writes(api, PUBLISH_URL)).toHaveLength(1);
  });

  it("keeps the base after a publish error, so a new request can save without a new load", async () => {
    const makeRequired: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: true };
    let acts = 0;
    const api = await start(
      server({
        [PUBLISH_URL]: () => json(500, {}),
        [ACT_URL]: () => {
          acts += 1;
          return json(200, editReply(acts === 1 ? UPDATE_REQUIRED : makeRequired));
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    await act(async () => {});
    expect(stepResult(2).getByText("outcome unknown")).toBeTruthy();

    expect(screen.queryByText(TEXT.reload, { selector: "[role=status]" })).toBeNull();
    await proposalReady(3, "Make the shop name required.");
    expect(confirmButton().disabled).toBe(false);
    expect(writes(api, SAVE_URL)).toHaveLength(1);
  });

  it("marks step 2 failed with each read-back row when the published set does not match the saved set", async () => {
    await start(
      server({
        [PUBLISHED_URL]: () => {
          const back = savedSet();
          questionIn(back, "ShopName").required = false;
          questionIn(back, "ShopName").text = "Business name";
          return json(200, { ...back, questionSetId: 3002 });
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    await act(async () => {});

    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("failed")).toBeTruthy();
    expect(stepResult(2).getByText(TEXT.differs)).toBeTruthy();
    expect(stepResult(2).getByText("Read-back: differs")).toBeTruthy();
    const table = within(part("Result").getByRole("table", { name: "Read-back differences" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Shop details / Shop name (ShopName) / Question text", "Shop name", "Business name"],
    ]);
    // Review finding O5: a failed publish also offers to read the Published set.
    expect(part("Result").getByRole("button", { name: TEXT.readPublished })).toBeTruthy();
  });

  it("sends one save and one publish for a double click", async () => {
    const held = deferred<Response>();
    const api = await start(server({ [PUBLISH_URL]: () => held.promise }));
    await openScheme();
    await proposalReady();
    const before = api.calls.length;
    const button = confirmButton();

    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(writes(api, PUBLISH_URL)).toHaveLength(1));
    act(() => {
      button.click();
    });
    await act(async () => {
      held.resolve(json(200, { ...savedSet(), questionSetId: 3002 }));
    });
    await part("Result").findByRole("list", { name: "Results" });
    await act(async () => {});

    expect(writes(api, SAVE_URL)).toHaveLength(1);
    expect(writes(api, PUBLISH_URL)).toHaveLength(1);
    expect(callsAfter(api, before).filter((call) => call.startsWith("POST"))).toEqual([`POST ${TAKE_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `POST ${RELEASE_URL}`]);
  });

  it("starts the next request from the published set, so the next save passes the check of the saved set", async () => {
    const makeRequired: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: true };
    let acts = 0;
    const api = await start(
      server({
        [ACT_URL]: () => {
          acts += 1;
          return json(200, editReply(acts === 1 ? UPDATE_REQUIRED : makeRequired));
        },
      }),
    );
    await openScheme();
    await proposalReady();
    await confirmAndWait();
    expect(stepResult(2).getByText("done")).toBeTruthy();

    const next = "Make the shop name required.";
    await proposalReady(3, next);
    const before = api.calls.length;
    await confirmAndWait();

    await waitFor(() => expect(callsAfter(api, before)).toEqual([`POST ${TAKE_URL}`, `GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`, `POST ${RELEASE_URL}`, `GET ${SAVED_URL}`]));
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(stepResult(2).getByText("done")).toBeTruthy();
  });

  it("with an own session on live, gives no Confirm and sends no publish", async () => {
    const api = server();
    await startOnLive("own", api);
    await openScheme();
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(part("Change").queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(part("Change").queryByRole("checkbox", { name: "Include step 2" })).toBeNull();
    expect(api.calls.filter((call) => call.url.includes(":publish"))).toEqual([]);
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/`)).every((call) => call.init.method === "GET")).toBe(true);
  });
});

// Slice 19 Task 24: the answer sets go when the scheme opens again.
async function makeAnswerSet() {
  fireEvent.click(screen.getByRole("button", { name: "Make answer sets" }));
  await proposalPanel().findByLabelText("Outcome");
  fireEvent.click(screen.getByRole("button", { name: "Make" }));
  await proposalPanel().findByRole("article", { name: /^Answer set 1/ }, { timeout: 15_000 });
  await waitFor(() => expect(proposalPanel().queryByRole("button", { name: "Stop" })).toBeNull());
  pickProposal(2);
  await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
}
const LISTS: Record<string, FetchHandler> = {
  [`${DEV}/rules/`]: () => json(200, []),
  [`${DEV}/insurers/`]: () => json(200, page([], 100)),
  [`${DEV}/endorsements/`]: () => json(200, page([], 100)),
  [`${DEV}/documenttemplates/`]: () => json(200, page([], 100)),
};

it("asks before Read the published set drops the answer sets", async () => {
  await start(server({ ...LISTS, [PUBLISH_URL]: () => json(500, {}) }));
  await openScheme();
  await proposalReady();
  await confirmAndWait();
  await makeAnswerSet();
  const again = () => fireEvent.click(part("Result").getByRole("button", { name: TEXT.readPublished }));
  again();
  expect(screen.getByRole("alertdialog", { name: "You have 1 answer set. Leave it?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
  expect(proposalPanel().getByRole("heading", { name: `Proposal 2: ${REQUEST}` })).toBeTruthy();
  again();
  leaveWork();
  expect(await proposalPanel().findByRole("heading", { name: `Proposal 3: Open ${SCHEME_NAME}` })).toBeTruthy();
}, 30_000);
