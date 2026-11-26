// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";

// The code-made change that removes the insurer values of the risk group modifiers, in the UI. Plan:
// docs/specs/doing/slice-2-scheme-edit-plan.md, Task 20. When the modifier-insurer-values check fails on the open set,
// Assist puts the removal first, as change 1, and the requested change follows in order. All names, ids, and values
// are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Make the shop name optional.";
const REMOVE_TITLE = "Remove the insurer values of the risk group modifiers";
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const INSURERS_URL = `${DEV}/insurers/`;
const INSURERS = [
  { insurerId: 5, name: "Harbour Mutual" },
  { insurerId: 7, name: "Northgate Insurance" },
];
const SAVED = "SchemeServe saved change 1 of 2 (proposal 2), and the read-back matches.";
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };

type Modifier = { insurerValues: { insurerId: number; value: number }[] | null } & Record<string, unknown>;
type QuestionSetJson = { riskGroups: { name: string; modifiers: Modifier[] }[] } & Record<string, unknown>;

function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

// The valid fixture, with insurer values on the modifier of Main when values is true.
function savedSet(values: boolean): QuestionSetJson {
  const set = JSON.parse(validRaw) as QuestionSetJson;
  delete set.questionSetId;
  if (values) {
    const modifier = set.riskGroups[0]?.modifiers[0];
    if (modifier) modifier.insurerValues = [
      { insurerId: 5, value: 1.5 },
      { insurerId: 99, value: 2 },
    ];
  }
  return set;
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(...changes: OneChange[]) {
  return { changes, model: MODEL, durationMs: 1500, issues: [] };
}

// A SchemeServe double. A save replaces the saved set, and Publish gives a new template row.
function server(values: boolean, extra: Record<string, FetchHandler> = {}) {
  let saved: QuestionSetJson = savedSet(values);
  let published: QuestionSetJson = { ...savedSet(values), questionSetId: 2001 };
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
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    [INSURERS_URL]: () => json(200, page(INSURERS, 100)),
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

async function start(api: ReturnType<typeof server>) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  return api;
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

async function confirmAndWait() {
  fireEvent.click(confirmButton());
  await part("Result").findByRole("list", { name: "Results" });
}

function stepResult(n: number) {
  return within(part("Result").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
}

function saves(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.init.method === "POST" && call.url === SAVE_URL);
}

function actCalls(api: { calls: FetchCall[] }): FetchCall[] {
  return api.calls.filter((call) => call.url === ACT_URL);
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

describe("the removal of modifier insurer values", () => {
  it("does not offer the removal when the check passes on the open set", async () => {
    await start(server(false));
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REQUEST}` });
    expect(part("Action").getByText("Model")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: new RegExp(REMOVE_TITLE) })).toBeNull();
  });

  it("offers the removal as change 1 with the method code, the before values from the record, and None after", async () => {
    await start(server(true));
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REMOVE_TITLE}` });
    expect(part("Action").getByText("Code")).toBeTruthy();
    expect(part("Action").queryByText("Model")).toBeNull();
    const card = within(part("Change").getByRole("listitem", { name: "Change risk group: Main" }));
    expect(within(card.getByRole("group", { name: "Before" })).getByText("Harbour Mutual: 1.5; insurer 99: 2")).toBeTruthy();
    expect(within(card.getByRole("group", { name: "After" })).getByText("None")).toBeTruthy();
    expect(card.getByText(/Insurer 99 is not in this scheme's insurer list/)).toBeTruthy();
    // Publish is not required, so the person can leave it out.
    const include = part("Change").getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
    expect(include.disabled).toBe(false);
    expect(confirmButton().disabled).toBe(false);
  });

  it("sends one save with no insurer values on Confirm, then shows the requested change as change 2 with no new model call", async () => {
    const api = await start(server(true));
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REMOVE_TITLE}` });
    // Save only: leave out Publish.
    fireEvent.click(part("Change").getByRole("checkbox", { name: "Include step 2" }));
    await confirmAndWait();
    // The panel moves to the next proposal, so the conversation says that the save passed.
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(saves(api)).toHaveLength(1);
    const body = JSON.parse(String(saves(api)[0]?.init.body)) as QuestionSetJson;
    expect(body.riskGroups.flatMap((group) => group.modifiers.map((modifier) => modifier.insurerValues))).toEqual([null, null]);
    expect(api.calls.filter((call) => call.url === PUBLISH_URL)).toEqual([]);

    // The requested change follows in order, built from the saved set, with no new model call.
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${REQUEST} (change 2 of 2)` });
    expect(actCalls(api)).toHaveLength(1);
    expect(part("Action").getByText("Model")).toBeTruthy();
    expect(confirmButton().disabled).toBe(false);
    await confirmAndWait();
    expect(stepResult(1).getByText("done")).toBeTruthy();
    expect(saves(api)).toHaveLength(2);
  });

  it("runs the normal save, publish, and read-back steps when Publish is included", async () => {
    const api = await start(server(true));
    request();
    await proposalPanel().findByRole("heading", { name: `Proposal 2: ${REMOVE_TITLE}` });
    const before = api.calls.length;
    await confirmAndWait();
    const calls = api.calls.slice(before).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
    expect(calls).toEqual([`GET ${SAVED_URL}`, `POST ${SAVE_URL}`, `POST ${PUBLISH_URL}`, `GET ${PUBLISHED_URL}`]);
    // The next proposal shows only when step 1 is done and an included step 2 is done.
    expect(await screen.findByText(SAVED)).toBeTruthy();
    await proposalPanel().findByRole("heading", { name: `Proposal 3: ${REQUEST} (change 2 of 2)` });
  });
});
