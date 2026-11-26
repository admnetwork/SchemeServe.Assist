// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { lockUrls, lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";

// The add of an account insurer to the scheme in the UI. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 25,
// part A. Part A shows the proposal, but Confirm stays blocked until Nic checks the PATCH on labs, so no write goes out.
// The valid fixture has the risk groups Main (defaultInsurer 0) and Contents (defaultInsurer 5). All names and ids are
// synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Add Fernhill Casualty to this scheme.";
const ADD: OneChange = { op: "scheme.add-insurer", insurerName: "fernhill casualty" };
const SET_MAIN: OneChange = { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Northgate Insurance" };
const SAVED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/saved`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const PUBLISHED_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/published`;
const { take: TAKE_URL, release: RELEASE_URL } = lockUrls(DEV);
const INSURERS_URL = `${DEV}/insurers/`;
const RISK_GROUPS_URL = `${DEV}/riskgroups/scheme/${SCHEME_ID}`;
const INSURERS = [
  { insurerId: 5, name: "Harbour Mutual" },
  { insurerId: 7, name: "Northgate Insurance" },
];
// Every insurer of the account: the scheme's insurers and one more.
const ACCOUNT_INSURERS = [...INSURERS, { insurerId: 12, name: "Fernhill Casualty" }];

type QuestionSetJson = { riskGroups: { name: string; defaultInsurer: number }[] } & Record<string, unknown>;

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

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function editReply(...changes: OneChange[]) {
  return { changes, model: MODEL, durationMs: 1500, issues: [] };
}

// A SchemeServe double that acts as Core does. Publish patches each risk group record by its name with the
// defaultInsurer of the set (QSA/DAL/QuestionSetsData.cs:478-485).
function server(extra: Record<string, FetchHandler> = {}) {
  let saved: QuestionSetJson = savedSet();
  let published: QuestionSetJson = { ...savedSet(), questionSetId: 2001 };
  let records = published.riskGroups.map((group, index) => ({ riskGroupId: 11 + index, schemeId: SCHEME_ID, name: group.name, defaultInsurer: group.defaultInsurer }));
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
      records = records.map((record) => ({ ...record, defaultInsurer: published.riskGroups.find((group) => group.name === record.name)?.defaultInsurer ?? record.defaultInsurer }));
      return json(200, published);
    },
    [`${DEV}/datalookups/`]: () => json(200, page([], 100)),
    ...lockRoutes(DEV),
    // With the schemes key, Core gives the scheme's insurers. With no key, every insurer of the account.
    [INSURERS_URL]: (url) => json(200, page(new URL(url).searchParams.has("schemes") ? INSURERS : ACCOUNT_INSURERS, 100)),
    [RISK_GROUPS_URL]: (_url, init) => (init.method === "GET" ? json(200, records) : json(405, {})),
    [ACT_URL]: () => json(200, editReply(ADD)),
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

function callsAfter(api: { calls: FetchCall[] }, count: number): string[] {
  return api.calls.slice(count).filter((call) => call.url.startsWith(DEV)).map((call) => `${call.init.method ?? "GET"} ${call.url}`);
}

async function proposalReady(n = 2, text = REQUEST) {
  request(text);
  await proposalPanel().findByRole("heading", { name: new RegExp(`^Proposal ${n}: `) });
}

function conversation() {
  return within(screen.getByRole("log", { name: "Messages" }));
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

describe("the add of an insurer to the scheme, part A", () => {
  it("reads the account insurers with GET and no schemes key when the Saved set opens", async () => {
    const api = await start();
    await openScheme();
    await waitFor(() => expect(api.calls.filter((call) => call.url.startsWith(INSURERS_URL))).toHaveLength(2));
    const reads = api.calls.filter((call) => call.url.startsWith(INSURERS_URL));
    expect(reads.map((call) => call.init.method ?? "GET")).toEqual(["GET", "GET"]);
    expect(reads.filter((call) => !new URL(call.url).searchParams.has("schemes"))).toHaveLength(1);
  });

  it("sends the account insurer names to the act route, and no insurer id", async () => {
    const api = await start();
    await openScheme();
    await waitFor(() => expect(api.calls.filter((call) => call.url.startsWith(INSURERS_URL))).toHaveLength(2));
    await proposalReady();
    const body = JSON.parse(String(api.calls.find((call) => call.url === ACT_URL)?.init.body)) as { context: Record<string, unknown> };
    expect(body.context.accountInsurers).toEqual({ read: true, names: ["Harbour Mutual", "Northgate Insurance", "Fernhill Casualty"] });
    expect(JSON.stringify(body.context)).not.toContain("insurerId");
  });

  it("shows the scheme insurer names before and after, blocks Confirm with the plain reason, and writes nothing", async () => {
    const api = await start();
    await openScheme();
    await proposalReady();

    // Part 3 in plain words: the names come from the Core lists, with the account insurer's own case.
    const card = within(part("Change").getByRole("listitem", { name: "Add insurer: Fernhill Casualty" }));
    expect(within(card.getByRole("group", { name: "Before" })).getByText("Harbour Mutual, Northgate Insurance")).toBeTruthy();
    expect(within(card.getByRole("group", { name: "After" })).getByText("Harbour Mutual, Northgate Insurance, Fernhill Casualty")).toBeTruthy();
    expect(part("Change").getByText("Scheme insurers")).toBeTruthy();

    // Confirm is blocked with the reason of part A. Nothing writes.
    expect(confirmButton().disabled).toBe(true);
    expect(part("Change").getByText("Assist cannot add an insurer yet")).toBeTruthy();
    expect(part("Action").getByText(/Its route is not checked on labs\./)).toBeTruthy();
    fireEvent.click(confirmButton());
    expect(api.calls.filter((call) => call.url.startsWith(DEV) && (call.init.method ?? "GET") !== "GET")).toEqual([]);
  });

  it("does not make a proposal for a set that follows the add, and says why", async () => {
    const setMain: OneChange = { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Fernhill Casualty" };
    const api = await start(server({ [ACT_URL]: () => json(200, editReply(ADD, setMain)) }));
    await openScheme();
    await proposalReady(2, "Add Fernhill Casualty to this scheme and make it the insurer of the Main risk group.");
    expect(confirmButton().disabled).toBe(true);
    expect(await conversation().findByText("Change 1 of 2 has an issue that blocks sign-off. Assist did not make a proposal for change 2 of 2.")).toBeTruthy();
    expect(api.calls.filter((call) => call.url.startsWith(DEV) && (call.init.method ?? "GET") !== "GET")).toEqual([]);
  });

  it("blocks a request that names no insurer with the plain reason, not the unreadable reply", async () => {
    await start(server({ [ACT_URL]: () => json(200, editReply({ op: "scheme.add-insurer", insurerName: "" })) }));
    await openScheme();
    await proposalReady(2, "Add an insurer to this scheme.");
    expect(part("Action").getByText("The request names no insurer. Name one insurer.")).toBeTruthy();
    expect(part("Action").queryByText("The model did not give a change that Assist can read")).toBeNull();
  });
});
