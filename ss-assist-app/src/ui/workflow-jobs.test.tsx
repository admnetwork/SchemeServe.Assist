// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listCases } from "../../test/find";
import { leaveWork } from "../../test/leave-work";
import answersRaw from "../../test/fixtures/case/answers.json?raw";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { lockRoutes, lockUrls } from "../../test/edit-lock-double";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchCall, type FetchHandler } from "../../test/fake-fetch";
import { jobIdOf, jobIdsOf, summariesOf } from "../../test/usage-jobs";
import type { OneChange } from "../domain/change/one-change";
import type { Proposal, Source } from "../domain/proposal";
import { App } from "./App";
import { STATUS_CHANGE_TEXT } from "../jobs/case/useStatusChange";
import { USAGE_ROUTE } from "../jobs/usage/job";

// Slice 14 Task 13: the usage jobs of the scheme edit, the rules requests, and the case requests, in the
// whole app. One request in words is one job. All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const OTHER_SCHEME_ID = 77;
const SCHEME_NAME = "Synthetic cargo";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const PUBLISH_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}:publish`;
const STATUS_URL = `${DEV}/quote/${RECORD_ID}:setstatus`;
const LONG = { timeout: 4000 };
// A test with three proposals and a held call.
const LONG_TEST = 15_000;

const NOT_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const ADD_PAGE: OneChange = {
  op: "add-page",
  page: { questionPageId: "PageClaims", pageTitle: "Claims", stubTitle: "Claims", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
  after: "Page1",
};

type Json = Record<string, unknown>;

const page = (items: unknown[], size = 100) => ({ skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const scheme = () => ({ schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [] });
const editReply = (...changes: OneChange[]) => () => json(200, { changes, model: MODEL, durationMs: 1500, issues: [] });
const requestReply = (request: unknown) => () => json(200, { request, model: MODEL, durationMs: 5, issues: [] });
const failedReply = () => json(502, { error: "unavailable", message: "Synthetic error." });

function rule(ruleId: number, schemeId: number): Json {
  return { ruleId, schemeId, insurerId: 0, enabled: true, priority: 10, caseRecordType: "All", caseRecordStatus: "Quotation", masterAccountId: 7, conditions: [], actions: [] };
}

function caseRecord(status: string): Json {
  return {
    lcid: 2057,
    status,
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: 5,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremium: 120,
  };
}

// A small SchemeServe double with one scheme and one case. acts holds the replies of the act route, in order.
function server(extra: Record<string, FetchHandler> = {}) {
  let saved = JSON.parse(validRaw) as Json;
  let published = saved;
  let status = "Quotation";
  const acts: FetchHandler[] = [];
  const row = () => ({ caseRecordId: RECORD_ID, caseId: CASE_ID, schemeId: SCHEME_ID, clientId: 5, status, type: "First Premium", masterAccountId: 7 });
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [USAGE_ROUTE]: () => new Response(null, { status: 204 }),
    [ACT_URL]: (url, init) => (acts.shift() ?? (() => json(500, { error: "no_reply", message: "No reply." })))(url, init),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, saved),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, published),
    [SAVE_URL]: (_url, init) => {
      saved = JSON.parse(String(init.body)) as Json;
      delete saved.questionSetId;
      return json(200, saved);
    },
    [PUBLISH_URL]: () => {
      saved = published = { ...saved, questionSetId: 3002 };
      return json(200, published);
    },
    ...lockRoutes(DEV),
    [`${DEV}/datalookups/`]: () => json(200, page([])),
    [`${DEV}/insurers/`]: () => json(200, page([])),
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
    [`${DEV}/rules/`]: (url) => {
      const id = Number(new URL(url).searchParams.get("Schemes"));
      return json(200, [rule(id === SCHEME_ID ? 101 : 901, id)]);
    },
    [`${DEV}/cases/caserecords/`]: () => json(200, { ...page([row()]), sortDirection: "DESC" }),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord(status)),
    [`${DEV}/cases/${CASE_ID}/history`]: () => json(200, { ...page([{ ...caseRecord(status), createdDate: "2026-01-01T00:00:00" }]), sortBy: "CaseRecordId", sortDirection: "DESC" }),
    [`${DEV}${CASE_PATH}/referrals`]: () => json(200, []),
    [`${DEV}${CASE_PATH}/answers`]: () => json(200, JSON.parse(answersRaw)),
    [`${DEV}${CASE_PATH}/matrix`]: () => json(200, { caseRecordId: RECORD_ID, riskGroups: [], commissions: [] }),
    [`${DEV}${CASE_PATH}/endorsements`]: () => json(200, page([])),
    [`${DEV}/clients/`]: () => json(200, { ...page([{ clientId: 5, agentId: 6, masterAccountId: 7, clientRef: "SYN-5", name: "Synthetic Lettings Ltd", badClient: false }]), sortDirection: "DESC" }),
    [`${DEV}/clients/5`]: () => json(200, { clientId: 5, clientRef: "SYN-5", name: "Synthetic Lettings Ltd", badClient: false }),
    [STATUS_URL]: (_url, init) => {
      ({ status } = JSON.parse(String(init.body)) as { status: string });
      return json(200, {
        ...{ siteId: 1, agentId: 6, clientId: 5, schemeId: SCHEME_ID, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: status },
        ...{ inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", totalPremium: 120, policyFee: 0, commissionToAgent: 0, tax: 0, currency: "GBP", referred: false },
      });
    },
    ...extra,
  };
  const api = fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const handler = table[url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
  return { ...api, acts };
}

type Server = ReturnType<typeof server>;

const proposalPanel = () => within(screen.getByRole("region", { name: "Proposal" }));
const heading = (name: string | RegExp) => proposalPanel().findByRole("heading", { name }, LONG);
const press = (name: string | RegExp) => fireEvent.click(proposalPanel().getByRole("button", { name }));
const confirm = () => press(/^Confirm/);
const callsTo = (api: Server, url: string) => api.calls.filter((call) => call.url.split("?")[0] === url && call.init.method !== "GET");
const ended = (api: Server, count: number) => waitFor(() => expect(summariesOf(api)).toHaveLength(count), LONG);
const outcomes = (api: Server) => summariesOf(api).map(({ workflow, outcome }) => `${workflow} ${outcome}`);
// The job ids of the act calls, one for each request in words.
const actJobs = (api: Server) => api.calls.filter((call) => call.url === ACT_URL).map(jobIdOf);

async function start(api: Server) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await heading(`Proposal 1: Open ${SCHEME_NAME}`);
}

async function send(text: string) {
  await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>("Message to Assist").disabled).toBe(false));
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

// The outcome of the job of each act call, in the order of the requests.
const outcomeOfEach = (api: Server) => actJobs(api).map((id) => summariesOf(api).filter(({ jobId }) => jobId === id).map(({ outcome }) => outcome));

// A release of the edit lock that waits for the test.
function heldRelease() {
  const held = deferred<void>();
  const release: FetchHandler = async () => {
    await held.promise;
    return new Response(null, { status: 202 });
  };
  return { routes: { [lockUrls(DEV).release]: release }, resolve: () => held.resolve() };
}

// The calls after the first call of the act route for a request, and before it.
function around(calls: readonly FetchCall[]) {
  const at = calls.findIndex((call) => call.url === ACT_URL);
  return { before: calls.slice(0, at), after: calls.slice(at) };
}

// Each call from the act call on has the id of the one summary. No call before it has an id.
function expectOneJob(api: Server, outcome: string) {
  const [summary] = summariesOf(api);
  expect(outcomes(api)).toEqual([outcome]);
  const { before, after } = around(api.calls);
  expect(new Set(jobIdsOf(before))).toEqual(new Set([undefined]));
  expect(new Set(jobIdsOf(after))).toEqual(new Set([summary!.jobId]));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the job of a scheme edit", () => {
  it("has one id on the act call, the write, and its read-back, and ends as confirmed", async () => {
    const api = server();
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED));
    await send("Make the shop name optional");
    await heading(/^Proposal 2: (?!Open )/);
    expect(summariesOf(api)).toEqual([]);
    confirm();
    await ended(api, 1);
    // The release of the edit lock goes out after the last step.
    await waitFor(() => expect(callsTo(api, lockUrls(DEV).release)).toHaveLength(1));
    expectOneJob(api, "scheme-edit confirmed");
    expect(callsTo(api, SAVE_URL)).toHaveLength(1);
    expect(callsTo(api, PUBLISH_URL)).toHaveLength(1);
    // The read of the Saved set after the write is in the job.
    expect(api.calls.filter((call) => call.url.endsWith("/saved")).map(jobIdOf).filter((id) => id !== undefined)).toHaveLength(2);
  });

  it("ends as failed when the save fails, and as confirmed when only the read-back differs", async () => {
    let differs = false;
    const api = server({
      [SAVE_URL]: (_url, init) => (differs ? json(200, { ...(JSON.parse(String(init.body)) as Json), questionPages: [] }) : json(400, { title: "Synthetic refusal" })),
    });
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), editReply(NOT_REQUIRED));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await ended(api, 1);
    differs = true;
    await send("Second");
    await heading(/^Proposal 3: (?!Open )/);
    confirm();
    await ended(api, 2);
    expect(outcomes(api)).toEqual(["scheme-edit failed", "scheme-edit confirmed"]);
    expect(callsTo(api, SAVE_URL).map(jobIdOf)).toEqual(actJobs(api));
  });

  it("ends as failed after a failed request, and as not confirmed after a reply that is not a scheme edit", async () => {
    const api = server();
    await start(api);
    await openScheme();
    api.acts.push(failedReply, editReply({ op: "not-scheme-edit", reason: "other" }), editReply());
    await send("First");
    await ended(api, 1);
    await send("Second");
    await ended(api, 2);
    expect(outcomes(api)[0]).toBe("scheme-edit failed");
    await send("Third");
    await ended(api, 3);
    expect(outcomes(api)[2]).toBe("scheme-edit not-confirmed");
    expect(new Set(actJobs(api)).size).toBe(3);
  });

  it("ends as not confirmed when a follow-up request gives the next proposal, and when the person opens the scheme again", async () => {
    const api = server();
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), editReply(ADD_PAGE));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    await send("Second");
    await heading(/^Proposal 3: (?!Open )/);
    await ended(api, 1);
    expect(summariesOf(api)).toMatchObject([{ jobId: actJobs(api)[0], outcome: "not-confirmed" }]);
    fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
    leaveWork();
    await ended(api, 2);
    expect(summariesOf(api)[1]).toMatchObject({ jobId: actJobs(api)[1], outcome: "not-confirmed" });
  });

  it("keeps the id of its own job on a write that ends after a follow-up request", async () => {
    const held = deferred<void>();
    const api = server({
      [SAVE_URL]: async (_url, init) => {
        await held.promise;
        const set = JSON.parse(String(init.body)) as Json;
        delete set.questionSetId;
        return json(200, set);
      },
      [PUBLISH_URL]: () => json(500, { error: "synthetic" }),
    });
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), failedReply);
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await waitFor(() => expect(callsTo(api, SAVE_URL)).toHaveLength(1));
    await send("Second");
    await ended(api, 1);
    held.resolve();
    await ended(api, 2);
    const [first, second] = actJobs(api);
    expect(first).not.toBe(second);
    expect(summariesOf(api).map(({ jobId, outcome }) => [jobId, outcome])).toEqual([[second, "failed"], [first, "confirmed"]]);
    await waitFor(() => expect(callsTo(api, lockUrls(DEV).release)).toHaveLength(1));
    for (const url of [SAVE_URL, PUBLISH_URL, lockUrls(DEV).take, lockUrls(DEV).release]) expect(callsTo(api, url).map(jobIdOf)).toEqual([first]);
  });

  it("keeps the job of a save in progress when a follow-up request gives a proposal", async () => {
    const held = deferred<void>();
    const api = server({
      [SAVE_URL]: async (_url, init) => {
        await held.promise;
        return json(200, JSON.parse(String(init.body)));
      },
    });
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), editReply(ADD_PAGE));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await waitFor(() => expect(callsTo(api, SAVE_URL)).toHaveLength(1));
    await send("Second");
    await heading(/^Proposal 3: (?!Open )/);
    expect(summariesOf(api)).toEqual([]);
    held.resolve();
    await ended(api, 2);
    expect(outcomeOfEach(api)).toEqual([["confirmed"], ["not-confirmed"]]);
  }, LONG_TEST);

  // Confirm waits for the release of the edit lock of the run before it. A follow-up request can come in that wait.
  it("keeps the job of a confirmed proposal that waits for the run before it", async () => {
    const lock = heldRelease();
    const api = server(lock.routes);
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), editReply(ADD_PAGE), editReply({ ...NOT_REQUIRED, value: true } as OneChange));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await ended(api, 1);
    await send("Second");
    await heading(/^Proposal 3: (?!Open )/);
    confirm();
    await send("Third");
    await heading(/^Proposal 4: (?!Open )/);
    expect(callsTo(api, SAVE_URL)).toHaveLength(1);
    expect(summariesOf(api)).toHaveLength(1);
    lock.resolve();
    await ended(api, 3);
    expect(callsTo(api, SAVE_URL).map(jobIdOf)).toEqual(actJobs(api).slice(0, 2));
    expect(outcomeOfEach(api)).toEqual([["confirmed"], ["confirmed"], ["not-confirmed"]]);
  }, LONG_TEST);

  it("goes out as confirmed when the page closes after the save, before the run ends", async () => {
    const held = deferred<Response>();
    const api = server({ [PUBLISH_URL]: () => held.promise });
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await waitFor(() => expect(callsTo(api, PUBLISH_URL)).toHaveLength(1));
    window.dispatchEvent(new Event("pagehide"));
    expectOneJob(api, "scheme-edit confirmed");
    held.resolve(json(500, { error: "synthetic" }));
    await waitFor(() => expect(callsTo(api, lockUrls(DEV).release)).toHaveLength(1));
    expect(summariesOf(api)).toHaveLength(1);
  });

  it("is one job for all the changes of a request", async () => {
    const api = server();
    await start(api);
    await openScheme();
    api.acts.push(editReply(ADD_PAGE, NOT_REQUIRED));
    await send("Two changes");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await heading(/^Proposal 3: .* \(change 2 of 2\)$/);
    expect(summariesOf(api)).toEqual([]);
    confirm();
    await ended(api, 1);
    expectOneJob(api, "scheme-edit confirmed");
    expect(callsTo(api, SAVE_URL)).toHaveLength(2);
  });

  it("goes out as abandoned when the page closes, and only once", async () => {
    const api = server();
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    expectOneJob(api, "scheme-edit abandoned");
  });

  it("shows nothing when the summary fails", async () => {
    const api = server({ [USAGE_ROUTE]: () => Promise.reject(new Error("synthetic")) });
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED));
    await send("First");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await ended(api, 1);
    await proposalPanel().findByRole("list", { name: "Results" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(callsTo(api, SAVE_URL)).toHaveLength(1);
  });
});

describe("the job of a rules request", () => {
  async function openRules(api: Server) {
    await start(api);
    await openScheme();
    fireEvent.click(within(screen.getByRole("region", { name: "Context" })).getByRole("button", { name: "Rules" }));
    await heading(`Rules of ${SCHEME_NAME}: no proposal open`);
  }

  it("has one id on the act call and the read of the other scheme, and ends as not confirmed", async () => {
    const api = server();
    await openRules(api);
    api.acts.push(requestReply({ kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID }));
    await send(`Compare with scheme ${OTHER_SCHEME_ID}`);
    await ended(api, 1);
    expectOneJob(api, "rules not-confirmed");
    expect(around(api.calls).after.map((call) => call.url).filter((url) => url.includes(`Schemes=${OTHER_SCHEME_ID}`))).toHaveLength(1);
  });

  it("ends as failed when the act call or the read fails", async () => {
    const api = server({
      [`${DEV}/rules/`]: (url) => (url.includes(`Schemes=${OTHER_SCHEME_ID}`) ? json(403, {}) : json(200, [rule(101, SCHEME_ID)])),
    });
    await openRules(api);
    api.acts.push(failedReply, requestReply({ kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID }));
    await send("First");
    await ended(api, 1);
    await send(`Compare with scheme ${OTHER_SCHEME_ID}`);
    await ended(api, 2);
    expect(outcomes(api)).toEqual(["rules failed", "rules failed"]);
  });

  it("has its id on each read of the case of a test request, and ends after the last read", async () => {
    const held = deferred<Response>();
    const api = server({ [`${DEV}${CASE_PATH}/matrix`]: () => held.promise });
    await openRules(api);
    api.acts.push(requestReply({ kind: "test", caseId: CASE_ID, status: "Quotation" }));
    await send("Test the case");
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith("/matrix"))).toBe(true), LONG);
    expect(summariesOf(api)).toEqual([]);
    held.resolve(json(200, { caseRecordId: RECORD_ID, riskGroups: [], commissions: [] }));
    await ended(api, 1);
    expectOneJob(api, "rules not-confirmed");
  });

  it("ends as failed when Assist cannot read the case of a test request", async () => {
    const api = server({ [`${DEV}${CASE_PATH}`]: () => json(403, {}) });
    await openRules(api);
    api.acts.push(requestReply({ kind: "test", caseId: CASE_ID }));
    await send("Test the case");
    await ended(api, 1);
    expectOneJob(api, "rules failed");
  });
});

describe("the job of a case request", () => {
  async function findCase(api: Server) {
    await start(api);
    await openScheme();
    listCases();
    await heading(`Find a case on ${SCHEME_NAME}: no proposal open`);
    await waitFor(() => expect(api.calls.filter((call) => call.url.includes("/cases/caserecords/?"))).toHaveLength(1));
  }

  const propose = (status = "User Saved") => requestReply({ kind: "propose-status", caseId: CASE_ID, status });

  it("has its id on the list, the search, and the open that it starts, and ends each as not confirmed", async () => {
    const api = server();
    await findCase(api);
    const before = api.calls.length;
    api.acts.push(requestReply({ kind: "list-scheme-cases", statuses: ["Quotation"] }), requestReply({ kind: "search-clients", text: "Synthetic" }), requestReply({ kind: "open-case", caseId: CASE_ID }));
    await send("List");
    await ended(api, 1);
    await send("Search");
    await ended(api, 2);
    await send("Open");
    await ended(api, 3);
    expect(outcomes(api)).toEqual(["case not-confirmed", "case not-confirmed", "case not-confirmed"]);
    const [list, search, open] = actJobs(api);
    expect(summariesOf(api).map(({ jobId }) => jobId)).toEqual([list, search, open]);
    const ids = (part: string) => api.calls.slice(before).filter((call) => call.url.includes(part)).map(jobIdOf);
    // One read of the list with the new filter, not one for the request and one for the view.
    expect(ids("Statuses=Quotation").length + ids("Status=Quotation").length).toBe(1);
    expect(ids("/clients/?")).toEqual([search]);
    expect(new Set(jobIdsOf(api.calls.slice(before)))).toEqual(new Set([list, search, open]));
    expect(new Set(ids(CASE_PATH))).toEqual(new Set([open]));
  });

  it("ends as failed when the read of the list or of the case fails", async () => {
    const api = server({ [`${DEV}${CASE_PATH}`]: () => json(403, {}), [`${DEV}/clients/`]: () => json(403, {}) });
    await findCase(api);
    api.acts.push(requestReply({ kind: "search-clients", text: "Synthetic" }), requestReply({ kind: "open-case", caseId: CASE_ID }), failedReply);
    await send("Search");
    await ended(api, 1);
    await send("Open");
    await ended(api, 2);
    await send("Again");
    await ended(api, 3);
    expect(outcomes(api)).toEqual(["case failed", "case failed", "case failed"]);
  });

  it("stays open with the status proposal, has its id on the write and the read after it, and ends as confirmed", async () => {
    const api = server();
    await findCase(api);
    api.acts.push(propose());
    await send("Put it on User Saved");
    await heading(`Proposal 2: Set case ${CASE_ID} to User Saved`);
    await waitFor(() => expect(api.calls.some((call) => call.url.endsWith("/matrix"))).toBe(true), LONG);
    await send("yes");
    expect(summariesOf(api)).toEqual([]);
    await waitFor(() => expect(proposalPanel().getByRole<HTMLButtonElement>("button", { name: /^Confirm/ }).disabled).toBe(false));
    confirm();
    await ended(api, 1);
    expectOneJob(api, "case confirmed");
    expect(callsTo(api, STATUS_URL)).toHaveLength(1);
    expect(actJobs(api)).toHaveLength(1);
  });

  it("ends as failed when SchemeServe refuses the change", async () => {
    const api = server({ [STATUS_URL]: () => json(400, { title: "Synthetic refusal" }) });
    await findCase(api);
    api.acts.push(propose());
    await send("Put it on User Saved");
    await heading(`Proposal 2: Set case ${CASE_ID} to User Saved`);
    confirm();
    await ended(api, 1);
    expectOneJob(api, "case failed");
  });

  it("ends as not confirmed when a later request replaces the proposal, and when the case closes", async () => {
    const api = server();
    await findCase(api);
    api.acts.push(propose(), propose("Lapsed"));
    await send("First");
    await heading(`Proposal 2: Set case ${CASE_ID} to User Saved`);
    await send("Second");
    await heading(`Proposal 3: Set case ${CASE_ID} to Lapsed`);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await within(screen.getByRole("log")).findByText(STATUS_CHANGE_TEXT.replaces(2))).toBeTruthy();
    await ended(api, 1);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await ended(api, 2);
    expect(summariesOf(api).map(({ jobId, outcome }) => [jobId, outcome])).toEqual(actJobs(api).map((id) => [id, "not-confirmed"]));
  });

  it("keeps the proposal and its job when the person asks for the same status again", async () => {
    const api = server();
    await findCase(api);
    api.acts.push(propose(), propose());
    await send("First");
    await heading(`Proposal 2: Set case ${CASE_ID} to User Saved`);
    await send("Second");
    await within(screen.getByRole("log")).findByText(`Proposal 2 sets case ${CASE_ID} to User Saved already. It waits for your Confirm. Nothing changed.`);
    await ended(api, 1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // The job of the open proposal is the first one, and it did not end.
    expect(summariesOf(api).map(({ jobId }) => jobId)).toEqual(actJobs(api).slice(1));
  });

  it("says that the person stayed when a request needs a case on another scheme", async () => {
    const api = server({ [`${DEV}${CASE_PATH}`]: () => json(200, { ...caseRecord("Quotation"), schemeId: OTHER_SCHEME_ID }) });
    await start(api);
    await openScheme();
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    press("Add a submission");
    press("Paste text");
    fireEvent.change(within(screen.getByRole("region", { name: "Proposal" })).getByRole("textbox"), { target: { value: "Synthetic words" } });
    press("Use this text");
    await screen.findByRole("button", { name: "Remove the submission" });
    listCases();
    api.acts.push(propose());
    await send("First");
    fireEvent.click(await screen.findByRole("button", { name: "Stay here" }));
    expect(await within(screen.getByRole("log")).findByText(`You stayed, so I did not open case ${CASE_ID}. I built no proposal. Nothing changed.`)).toBeTruthy();
    expect(within(screen.getByRole("log")).queryByText(/Send the request again/)).toBeNull();
  });

  it("keeps the job of a status write in progress when a later request gives a proposal", async () => {
    const held = deferred<Response>();
    const api = server({ [STATUS_URL]: () => held.promise });
    await findCase(api);
    api.acts.push(propose(), propose("Lapsed"));
    await send("First");
    await heading(`Proposal 2: Set case ${CASE_ID} to User Saved`);
    confirm();
    await waitFor(() => expect(callsTo(api, STATUS_URL)).toHaveLength(1));
    await send("Second");
    await heading(`Proposal 3: Set case ${CASE_ID} to Lapsed`);
    expect(summariesOf(api)).toEqual([]);
    held.resolve(json(400, { title: "Synthetic refusal" }));
    await ended(api, 2);
    // The read of the case after the write replaces the open case, so the later proposal ends too.
    expect(outcomeOfEach(api)).toEqual([["failed"], ["not-confirmed"]]);
  }, LONG_TEST);

  // The Confirm of a status change waits for the release of the edit lock of a scheme edit.
  it("keeps the job of a confirmed status change that waits for the run before it", async () => {
    const lock = heldRelease();
    const api = server(lock.routes);
    await start(api);
    await openScheme();
    api.acts.push(editReply(NOT_REQUIRED), propose(), propose("Lapsed"));
    await send("Make the shop name optional");
    await heading(/^Proposal 2: (?!Open )/);
    confirm();
    await ended(api, 1);
    listCases();
    await heading(`Find a case on ${SCHEME_NAME}: no proposal open`);
    await send("First");
    await heading(`Proposal 3: Set case ${CASE_ID} to User Saved`);
    confirm();
    await send("Second");
    await heading(`Proposal 4: Set case ${CASE_ID} to Lapsed`);
    expect(callsTo(api, STATUS_URL)).toEqual([]);
    expect(summariesOf(api)).toHaveLength(1);
    lock.resolve();
    await ended(api, 3);
    expect(callsTo(api, STATUS_URL).map(jobIdOf)).toEqual([actJobs(api)[1]]);
    expect(outcomeOfEach(api)).toEqual([["confirmed"], ["confirmed"], ["not-confirmed"]]);
  }, LONG_TEST);

  it("gives no id and no summary to a case that the person opens by hand", async () => {
    const api = server();
    await findCase(api);
    press("Case id");
    fireEvent.change(proposalPanel().getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
    press("Open case");
    await heading(`Case ${CASE_ID}: no proposal open`);
    expect(new Set(jobIdsOf(api.calls))).toEqual(new Set([undefined]));
    window.dispatchEvent(new Event("pagehide"));
    expect(summariesOf(api)).toEqual([]);
  });
});
