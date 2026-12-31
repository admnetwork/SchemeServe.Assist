// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAct } from "../../../test/act-stream";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { RULES_REQUEST_CONTEXT_KEYS } from "../../domain/rules/request-context";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { App } from "../App";
import { pickProposal } from "../../../test/history";

// Requests in words on the rules view. Slice 3, Task 20. A fake act route gives the ViewRequest. Code checks it, runs
// it, and gives the reply. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const TOKEN = fakeAccessToken();
const PAGE = { cookie: `ss_access=${TOKEN}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const OTHER_SCHEME_ID = 77;
const MUTUAL = 41;
const RE = 42;
const INSURER_NAMES: Record<number, string> = { [MUTUAL]: "Synthetic Mutual", [RE]: "Synthetic Re" };
const REASON = "Synthetic referral reason";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const CASE_PATH = `/cases/caserecords/${RECORD_ID}`;
const LIST_URL = `${DEV}/cases/caserecords/`;
const ANSWER_VALUE = "Synthetic answer value 5512";

function rule(ruleId: number, fields: Record<string, unknown> = {}, testValue = "Yes"): Record<string, unknown> {
  return {
    ruleId,
    schemeId: SCHEME_ID,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [
      {
        conditionId: ruleId * 10,
        conditionTypeId: 902,
        conditionTypeName: "Get Answer",
        operator: "Equal_To",
        testValue,
        parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: "ShopType" }],
      },
    ],
    actions: [
      {
        actionId: ruleId * 10,
        actionTypeId: 911,
        actionTypeName: "Refer",
        parameters: [{ parameterValueId: ruleId * 100 + 2, name: "Reason", value: REASON }],
      },
    ],
    ...fields,
  };
}

// 301 under Mutual and 401 under Re match. 302 is only under Mutual. 402 is only under Re. 403 is off under Re.
function fixture(): unknown[] {
  return [
    rule(101),
    rule(102, { caseRecordType: "Renewal" }),
    rule(301, { insurerId: MUTUAL }),
    rule(302, { insurerId: MUTUAL }, "No"),
    rule(401, { insurerId: RE }),
    rule(402, { insurerId: RE, caseRecordStatus: "On Cover", caseRecordType: "Renewal" }),
    rule(403, { insurerId: RE, enabled: false }),
  ];
}

// The rules of the other scheme: 901 matches 101. 902 has no match.
function otherFixture(): unknown[] {
  return [rule(901, { schemeId: OTHER_SCHEME_ID }), rule(902, { schemeId: OTHER_SCHEME_ID }, "Maybe")];
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [MUTUAL, RE] };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

function caseRecord() {
  return {
    lcid: 2057,
    status: "On Cover",
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [{ riskGroupId: 1721, paymentFlow: 0 }],
    tags: [],
    caseRecordId: RECORD_ID,
    clientId: 5,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremiumNet: 100,
  };
}

function matrix(insurerIds: number[] = [MUTUAL, RE]) {
  return {
    caseRecordId: RECORD_ID,
    riskGroups: insurerIds.map((insurerId, index) => ({
      riskGroupId: 1721 + index,
      insurerId,
      riskGroupName: "Main",
      isAddOn: false,
      paymentFlow: 0,
      questions: [],
      modifiers: [],
      commissions: [],
    })),
    commissions: [],
  };
}

type Reply = { request: unknown; model: string; durationMs: number; issues: unknown[] };

function reply(request: unknown): Reply {
  return { request, model: "fake-model", durationMs: 5, issues: [] };
}

// The act route gives the next reply. Each test sets it before it sends.
let next: () => Response | Promise<Response>;

function routes(extra: Record<string, FetchHandler> = {}, schemeInsurers: number[] = [MUTUAL, RE]) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [ACT_URL]: () => next(),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([{ ...scheme(), insurers: schemeInsurers }])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, { ...scheme(), insurers: schemeInsurers }),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/rules/`]: (url) =>
      new URL(url).searchParams.get("Schemes") === String(OTHER_SCHEME_ID) ? json(200, otherFixture()) : json(200, fixture()),
    [`${DEV}/insurers/${MUTUAL}`]: () => json(200, { insurerId: MUTUAL, name: INSURER_NAMES[MUTUAL] }),
    [`${DEV}/insurers/${RE}`]: () => json(200, { insurerId: RE, name: INSURER_NAMES[RE] }),
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
    [LIST_URL]: () => json(200, { skip: 0, size: 100, sortBy: "EndorsementId", sortDirection: "ASC", totalItemCount: 1, items: [{ caseRecordId: RECORD_ID, caseId: CASE_ID, schemeId: SCHEME_ID, status: "On Cover", type: "First Premium", masterAccountId: 7 }] }),
    [`${DEV}${CASE_PATH}`]: () => json(200, caseRecord()),
    [`${DEV}${CASE_PATH}/answers`]: () => json(200, [{ questionId: 1, questionName: "ShopType", value: ANSWER_VALUE, questionType: "DropDown" }]),
    [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix()),
    [`${DEV}${CASE_PATH}/endorsements`]: () => json(200, page([])),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

async function openRules(api?: Api) {
  const used = await start(api);
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
  await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
  return used;
}

// Send a request with the composer. The act route gives the request that the test set.
function send(text: string, request?: unknown) {
  if (request !== undefined) next = () => json(200, reply(request));
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

async function replyText(text: string) {
  await waitFor(() => expect(within(screen.getByRole("log", { name: "Messages" })).getByText(text)).toBeTruthy());
}

function actCalls(api: Api) {
  return api.calls.filter((call) => call.url === ACT_URL);
}

function tab(name: string) {
  return proposalPanel().getByRole("tab", { name: new RegExp(`^${name}`) });
}

function searchBox() {
  return proposalPanel().getByRole("searchbox", { name: "Search the rules" }) as HTMLInputElement;
}

function chosen(label: string): string | null {
  return (proposalPanel().getByRole("combobox", { name: label }) as HTMLSelectElement).selectedOptions[0].textContent;
}

function pressed(group: string): string[] {
  return within(proposalPanel().getByRole("group", { name: group }))
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.textContent ?? "");
}

function sendButton() {
  return screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  next = () => json(200, reply({ kind: "not-understood", reason: "No reply set." }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

// Slice 11 Task 38: the workspace gives the progress of the request to the conversation.
it("shows what the model does while it reads a request", async () => {
  await openRules();
  const held = openAct(actPhaseLine("thinking"));
  next = () => held.response;
  send("Show the referral rules");
  await replyText(`Assist is working on your request. ${PHASE_TEXT.thinking}`);
  held.end(reply(null));
  await waitFor(() => expect(screen.queryByText(/Assist is working on your request/)).toBeNull());
});

describe("the body of a request in words", () => {
  it("holds only task, request, and context, and the context holds exactly the curated fields", async () => {
    const api = await openRules();
    send("Find ShopType", { kind: "search", text: "ShopType" });
    await replyText("I searched the rules for `ShopType`. 6 rules match.");
    const calls = actCalls(api);
    expect(calls).toHaveLength(1);
    const { init } = calls[0];
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["task", "request", "context"]);
    expect(body.task).toBe("rules-request");
    expect(body.request).toBe("Find ShopType");
    const context = body.context as Record<string, unknown>;
    expect(Object.keys(context)).toEqual([...RULES_REQUEST_CONTEXT_KEYS]);
    expect(context.schemeId).toBe(SCHEME_ID);
    expect(context.insurers).toEqual([
      { id: 0, name: "Any insurer" },
      { id: MUTUAL, name: INSURER_NAMES[MUTUAL] },
      { id: RE, name: INSURER_NAMES[RE] },
    ]);
    expect(context.recordTypes).toEqual(["All", "Renewal"]);
    expect(context.statuses).toEqual(["Quotation", "On Cover"]);
    // No rule id, no rule body, no case, no answer, and no token.
    const text = String(init.body);
    for (const ruleId of ["101", "302", "402", "403"]) expect(text).not.toContain(ruleId);
    for (const value of [REASON, "Refer", "Get Answer", ANSWER_VALUE, TOKEN]) expect(text).not.toContain(value);
  });

  it("keeps the composer busy while the act route works, so a second request does not start", async () => {
    const api = await openRules();
    const held = deferred<Response>();
    next = () => held.promise;
    send("Find ShopType");
    await waitFor(() => expect(sendButton().disabled).toBe(true));
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "Find Refer" } });
    fireEvent.submit(screen.getByLabelText("Message to Assist").closest("form") as HTMLFormElement);
    expect(actCalls(api)).toHaveLength(1);
    held.resolve(json(200, reply({ kind: "search", text: "ShopType" })));
    await replyText("I searched the rules for `ShopType`. 6 rules match.");
    await waitFor(() => expect(sendButton().disabled).toBe(false));
  });
});

describe("each kind sets the view, and each control stays editable", () => {
  it("search: sets the search box on the Rules tab", async () => {
    await openRules();
    fireEvent.click(tab("Warnings"));
    send("Find ShopType", { kind: "search", text: "ShopType" });
    await replyText("I searched the rules for `ShopType`. 6 rules match.");
    expect(tab("Rules").getAttribute("aria-selected")).toBe("true");
    expect(searchBox().value).toBe("ShopType");
    fireEvent.change(searchBox(), { target: { value: "Renewal" } });
    expect(searchBox().value).toBe("Renewal");
  });

  it("filter: sets the controls together", async () => {
    await openRules();
    send("Rules of Mutual, on and off, by insurer", { kind: "filter", insurer: MUTUAL, show: "both", groupBy: "insurer" });
    await replyText("I set the rules view: insurer Synthetic Mutual, show on and off, group by insurer. The view shows 2 rules.");
    expect(chosen("Insurer")).toBe(INSURER_NAMES[MUTUAL]);
    expect(pressed("Show")).toEqual(["Both"]);
    expect(pressed("Group by")).toEqual(["Insurer"]);
    fireEvent.change(proposalPanel().getByRole("combobox", { name: "Insurer" }), { target: { value: `=${RE}` } });
    expect(chosen("Insurer")).toBe(INSURER_NAMES[RE]);
    fireEvent.click(within(proposalPanel().getByRole("group", { name: "Show" })).getByRole("button", { name: "On only" }));
    expect(pressed("Show")).toEqual(["On only"]);
  });

  it("open-rule: opens the rule in place", async () => {
    await openRules();
    send("Open rule 402", { kind: "open-rule", ruleId: 402 });
    await replyText("I opened rule 402 on the Rules tab.");
    expect(await proposalPanel().findByRole("region", { name: "Rule 402 in words" })).toBeTruthy();
    expect(proposalPanel().getByRole("listitem", { name: "Rule 402" }).getAttribute("aria-current")).toBe("true");
    fireEvent.change(searchBox(), { target: { value: "Refer" } });
    expect(searchBox().value).toBe("Refer");
  });

  it("compare-insurers: shows a group with counts per insurer, each rule in words in closed status groups, and a Close", async () => {
    await openRules();
    send("Compare Mutual and Re", { kind: "compare-insurers", left: MUTUAL, right: RE });
    await replyText(
      "I compared the switched-on rules of Synthetic Mutual and Synthetic Re: 1 the same, 0 pairs that differ in a value, 1 rule only under Synthetic Mutual, and 1 rule only under Synthetic Re.",
    );
    const group = within(proposalPanel().getByRole("region", { name: "Compare Synthetic Mutual and Synthetic Re" }));
    expect(group.getByText("Synthetic Mutual: 1 the same, 0 that differ in a value, 1 only under Synthetic Mutual.")).toBeTruthy();
    const left = within(group.getByRole("region", { name: "Only under Synthetic Mutual, 1 rule" }));
    fireEvent.click(left.getByRole("button", { name: "Quotation, 1 rule" }));
    expect(left.getByRole("button", { name: "Open rule 302" })).toBeTruthy();
    expect(left.getByText(/^Refers when the answer to .+ is No$/)).toBeTruthy();
    const right = within(group.getByRole("region", { name: "Only under Synthetic Re, 1 rule" }));
    // The view controls stay editable while the group shows.
    fireEvent.change(searchBox(), { target: { value: "Renewal" } });
    expect(searchBox().value).toBe("Renewal");
    fireEvent.click(right.getByRole("button", { name: "On Cover, 1 rule" }));
    fireEvent.click(right.getByRole("button", { name: "Open rule 402" }));
    expect(await proposalPanel().findByRole("region", { name: "Rule 402 in words" })).toBeTruthy();
    // The group stays after an open-rule, until Close.
    const again = within(proposalPanel().getByRole("region", { name: "Compare Synthetic Mutual and Synthetic Re" }));
    fireEvent.click(again.getByRole("button", { name: "Close" }));
    expect(proposalPanel().queryByRole("region", { name: "Compare Synthetic Mutual and Synthetic Re" })).toBeNull();
  });

  it("compare-schemes: reads the other scheme's rules with GET, then shows the group with no open control for the other scheme", async () => {
    const api = await openRules();
    send(`Compare with scheme ${OTHER_SCHEME_ID}`, { kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID });
    await replyText(
      `I compared the rules of ${SCHEME_NAME} with the rules of scheme ${OTHER_SCHEME_ID}: 4 the same, 1 pair that differs in a value, 2 rules only in ${SCHEME_NAME}, and 0 rules only in scheme ${OTHER_SCHEME_ID}.`,
    );
    const read = api.calls.filter((call) => call.url.includes(`Schemes=${OTHER_SCHEME_ID}`));
    expect(read).toHaveLength(1);
    expect(read[0].init.method).toBe("GET");
    const group = within(proposalPanel().getByRole("region", { name: `Compare ${SCHEME_NAME} and scheme ${OTHER_SCHEME_ID}` }));
    const pair = within(group.getByRole("listitem", { name: "Rule 302 and rule 902" }));
    expect(pair.getByRole("button", { name: "Open rule 302" })).toBeTruthy();
    expect(pair.queryByRole("button", { name: "Open rule 902" })).toBeNull();
    const own = within(group.getByRole("region", { name: `Only in ${SCHEME_NAME}, 2 rules` }));
    fireEvent.click(own.getByRole("button", { name: "Quotation, 1 rule" }));
    fireEvent.click(own.getByRole("button", { name: "On Cover, 1 rule" }));
    expect(own.getAllByRole("button", { name: /^Open rule / })).toHaveLength(2);
    expect(group.getByRole("region", { name: `Only in scheme ${OTHER_SCHEME_ID}, 0 rules` })).toBeTruthy();
  });

  it("compare-schemes: a failed read of the other scheme gives a fixed text and shows nothing", async () => {
    await openRules(
      routes({
        [`${DEV}/rules/`]: (url) =>
          new URL(url).searchParams.get("Schemes") === String(OTHER_SCHEME_ID) ? json(500, { error: "x" }) : json(200, fixture()),
      }),
    );
    send(`Compare with scheme ${OTHER_SCHEME_ID}`, { kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID });
    await replyText(`Assist could not read the rules of scheme ${OTHER_SCHEME_ID}, so it shows no comparison. SchemeServe returned status 500.`);
    expect(proposalPanel().queryByRole("region", { name: /^Compare / })).toBeNull();
  });

  it("insurer-change: shows the run-off list from code, each rule in words, with the reason once", async () => {
    await openRules();
    send("Run off Re", { kind: "insurer-change", mode: "run-off", from: RE });
    await replyText("I listed the rules that a run-off of Synthetic Re touches: 2 switched-on rules. Nothing changes on the scheme.");
    const group = within(proposalPanel().getByRole("region", { name: "Run-off of Synthetic Re" }));
    const side = within(group.getByRole("region", { name: "Rules that the run-off touches, 2 rules" }));
    expect(side.getByText("A run-off of Synthetic Re touches each switched-on rule under it.")).toBeTruthy();
    fireEvent.click(side.getByRole("button", { name: "Quotation, 1 rule" }));
    fireEvent.click(side.getByRole("button", { name: "On Cover, 1 rule" }));
    expect(side.getByRole("button", { name: "Open rule 401" })).toBeTruthy();
    expect(side.getByRole("button", { name: "Open rule 402" })).toBeTruthy();
    expect(side.getAllByText(/^Refers when the answer to .+ is Yes$/)).toHaveLength(2);
    expect(group.getByText("The list leaves out 1 switched-off rule under Synthetic Re.")).toBeTruthy();
  });

  it("test: fills the inputs on the Test tab, reads the case, runs the test, and keeps each input editable", async () => {
    await openRules();
    send(`Test case ${CASE_ID} at Quotation for Mutual with the off rules`, {
      kind: "test",
      caseId: CASE_ID,
      status: "Quotation",
      insurer: MUTUAL,
      includeOff: true,
    });
    await replyText(`I set the test inputs on the Test on a case tab and started the read of case ${CASE_ID}.`);
    expect(tab("Test on a case").getAttribute("aria-selected")).toBe("true");
    await proposalPanel().findByText(/^What the rules would do on case/);
    // The case box folds after the read (row RT2 of slice 19).
    fireEvent.click(proposalPanel().getByRole("button", { name: "Test another case" }));
    expect((proposalPanel().getByLabelText("Case id") as HTMLInputElement).value).toBe(String(CASE_ID));
    const status = proposalPanel().getByRole("combobox", { name: "Status to test" }) as HTMLSelectElement;
    expect(status.value).toBe("Quotation");
    const insurer = proposalPanel().getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement;
    expect(insurer.value).toBe(String(MUTUAL));
    const off = proposalPanel().getByRole("switch", { name: "Switched-off rules at this status" });
    expect(off.getAttribute("aria-checked")).toBe("true");
    // The run adds the line of the test to the conversation.
    await waitFor(() =>
      expect(within(screen.getByRole("log", { name: "Messages" })).getByText(/^This is my reading of the rules, not a platform run\./)).toBeTruthy(),
    );
    fireEvent.change(status, { target: { value: "On Cover" } });
    expect(status.value).toBe("On Cover");
    fireEvent.change(insurer, { target: { value: String(RE) } });
    expect(insurer.value).toBe(String(RE));
    fireEvent.click(off);
    expect(off.getAttribute("aria-checked")).toBe("false");
  });

  it("open-warnings: opens the Warnings tab, scrolls to the check, and expands it", async () => {
    await openRules();
    send("Show me two document rules at one status", { kind: "open-warnings", checkId: "two-document-rules" });
    await replyText("I opened the Warnings tab at the check “Two document rules that can both fire at one status”.");
    expect(tab("Warnings").getAttribute("aria-selected")).toBe("true");
    const row = document.querySelector('[data-check-id="two-document-rules"]') as HTMLElement;
    expect(row).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(row));
    for (let at = row.parentElement; at; at = at.parentElement) {
      if (at instanceof HTMLDetailsElement) expect(at.open).toBe(true);
    }
    fireEvent.click(tab("Rules"));
    expect(tab("Rules").getAttribute("aria-selected")).toBe("true");
  });

  it("open-warnings with no check: opens the Warnings tab", async () => {
    await openRules();
    send("Show me the warnings", { kind: "open-warnings" });
    await replyText("I opened the Warnings tab.");
    expect(tab("Warnings").getAttribute("aria-selected")).toBe("true");
  });

  it("not-understood: shows the reason as the model's text, and sets nothing", async () => {
    await openRules();
    send("Delete rule 402", { kind: "not-understood", reason: "The request asks to delete a rule." });
    await replyText(
      "I did not run the request. The model gave this reason, in its own words: “The request asks to delete a rule.” Assist only reads rules now. A change to a rule comes in a later slice.",
    );
    expect(tab("Rules").getAttribute("aria-selected")).toBe("true");
    expect(searchBox().value).toBe("");
  });
});

describe("a request that the check refuses", () => {
  it("shows the fixed reason for an insurer that is not on the scheme, and changes nothing", async () => {
    await openRules();
    fireEvent.change(searchBox(), { target: { value: "Refer" } });
    send("Compare Mutual and insurer 99", { kind: "compare-insurers", left: MUTUAL, right: 99 });
    await replyText(
      "I did not run the request. The request names an insurer that is not on this scheme. Nothing changed.",
    );
    expect(searchBox().value).toBe("Refer");
    expect(proposalPanel().queryByRole("region", { name: /^Compare / })).toBeNull();
  });

  it("refuses a scheme id that is not in the request text, and reads no rules of it", async () => {
    const api = await openRules();
    send("Compare with the other scheme", { kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID });
    await replyText(
      "I did not run the request. The request names a scheme that Assist cannot open. Nothing changed.",
    );
    expect(api.calls.some((call) => call.url.includes(`Schemes=${OTHER_SCHEME_ID}`))).toBe(false);
    expect(proposalPanel().queryByRole("region", { name: /^Compare / })).toBeNull();
  });

  it("gives a fixed text for a reply with no request", async () => {
    await openRules();
    next = () => json(200, { request: null, model: "fake-model", durationMs: 5, issues: [{ id: "act:unreadable-request", title: "x", reason: "x", blocking: true }] });
    send("Find ShopType");
    await replyText("The model gave a reply that Assist cannot read. Nothing changed. Send the request again, or say it in other words.");
    expect(searchBox().value).toBe("");
  });

  it("gives a fixed text for a reply that does not parse again in the browser", async () => {
    await openRules();
    send("Find ShopType", { kind: "search", text: "ShopType", extra: 1 });
    await replyText("The Assist server sent a reply that Assist cannot read.");
    expect(searchBox().value).toBe("");
  });

  it("drops a reply when the rules view of the request is no longer open", async () => {
    await openRules();
    const held = deferred<Response>();
    next = () => held.promise;
    send("Find ShopType");
    await waitFor(() => expect(sendButton().disabled).toBe(true));
    // A new open of the scheme gives a new open id.
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
    const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
    if (changeScheme) fireEvent.click(changeScheme);
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    await act(async () => {
      held.resolve(json(200, reply({ kind: "search", text: "ShopType" })));
    });
    await replyText("You opened another scheme or left the rules view. Send the request again.");
  });
});

describe("review fixes", () => {
  // Leave the rules view: History selects proposal 1, the open.
  function leaveRulesView() {
    pickProposal(1);
  }

  function log() {
    return within(screen.getByRole("log", { name: "Messages" }));
  }

  it("shows an insurer of a test request that is not on the scheme record or the matrix as the chosen option", async () => {
    // The scheme record names Re only, and the matrix names Re only. Mutual is on rules 301 and 302.
    await openRules(routes({ [`${DEV}${CASE_PATH}/matrix`]: () => json(200, matrix([RE])) }, [RE]));
    send(`Test case ${CASE_ID} at Quotation for Mutual`, { kind: "test", caseId: CASE_ID, status: "Quotation", insurer: MUTUAL });
    await proposalPanel().findByText(/^What the rules would do on case/);
    const insurer = proposalPanel().getByRole("combobox", { name: "Insurer" }) as HTMLSelectElement;
    expect(insurer.value).toBe(String(MUTUAL));
    expect(insurer.selectedOptions[0].textContent).toBe(INSURER_NAMES[MUTUAL]);
  });

  it("says that the rules view is no longer open when the person leaves it during the read of the other scheme", async () => {
    const held = deferred<Response>();
    await openRules(
      routes({
        [`${DEV}/rules/`]: (url) => (new URL(url).searchParams.get("Schemes") === String(OTHER_SCHEME_ID) ? held.promise : json(200, fixture())),
      }),
    );
    send(`Compare with scheme ${OTHER_SCHEME_ID}`, { kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID });
    await waitFor(() => expect(sendButton().disabled).toBe(true));
    await waitFor(() => expect(screen.queryByText("Rules of Synthetic cargo: no proposal open")).toBeTruthy());
    leaveRulesView();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await act(async () => {
      held.resolve(json(200, otherFixture()));
    });
    await replyText("You opened another scheme or left the rules view. Send the request again.");
  });

  it("does not run a test request after the person left the rules view", async () => {
    const held = deferred<Response>();
    const api = await openRules(routes({ [LIST_URL]: () => held.promise }));
    send(`Test case ${CASE_ID} at Quotation`, { kind: "test", caseId: CASE_ID, status: "Quotation", insurer: MUTUAL });
    await replyText(`I set the test inputs on the Test on a case tab and started the read of case ${CASE_ID}.`);
    leaveRulesView();
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await act(async () => {
      held.resolve(
        json(200, { skip: 0, size: 100, sortBy: "EndorsementId", sortDirection: "ASC", totalItemCount: 1, items: [{ caseRecordId: RECORD_ID, caseId: CASE_ID, schemeId: SCHEME_ID, status: "On Cover", type: "First Premium", masterAccountId: 7 }] }),
      );
    });
    await waitFor(() => expect(api.calls.some((call) => call.url.includes(`${CASE_PATH}/endorsements`))).toBe(true));
    await act(async () => {});
    expect(log().queryByText(/^This is my reading of the rules/)).toBeNull();
    // Back on the rules view, the case shows with no result.
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    fireEvent.click(tab("Test on a case"));
    expect(proposalPanel().getByText("Run the test to see the trace and the combined result.")).toBeTruthy();
    expect(log().queryByText(/^This is my reading of the rules/)).toBeNull();
  });

  it("claims no read and no run when the read of the case fails", async () => {
    await openRules(routes({ [LIST_URL]: () => json(500, { error: "x" }) }));
    send(`Test case ${CASE_ID}`, { kind: "test", caseId: CASE_ID });
    await replyText(`I set the test inputs on the Test on a case tab and started the read of case ${CASE_ID}.`);
    await proposalPanel().findByText(/^Assist could not read the case records of case/);
    expect(log().queryByText(/read case/)).toBeNull();
    expect(log().queryByText(/^This is my reading of the rules/)).toBeNull();
  });

  it("says that Assist read 0 rules of the other scheme, in the reply and in the group", async () => {
    await openRules(
      routes({
        [`${DEV}/rules/`]: (url) => (new URL(url).searchParams.get("Schemes") === String(OTHER_SCHEME_ID) ? json(200, []) : json(200, fixture())),
      }),
    );
    send(`Compare with scheme ${OTHER_SCHEME_ID}`, { kind: "compare-schemes", otherSchemeId: OTHER_SCHEME_ID });
    const note = `Assist read 0 rules of scheme ${OTHER_SCHEME_ID}, so each rule of ${SCHEME_NAME} shows as no match.`;
    await waitFor(() => expect(log().getByText(new RegExp(`${note.replace(/[.,]/g, "\\$&")}$`))).toBeTruthy());
    const group = within(proposalPanel().getByRole("region", { name: `Compare ${SCHEME_NAME} and scheme ${OTHER_SCHEME_ID}` }));
    expect(group.getByText(note)).toBeTruthy();
  });

  it("opens the check again when a second request asks for it", async () => {
    await openRules();
    send("Show me two document rules at one status", { kind: "open-warnings", checkId: "two-document-rules" });
    await replyText("I opened the Warnings tab at the check “Two document rules that can both fire at one status”.");
    const closedLists = () => {
      const row = document.querySelector('[data-check-id="two-document-rules"]') as HTMLElement;
      const lists: HTMLDetailsElement[] = [];
      for (let at = row.parentElement; at; at = at.parentElement) if (at instanceof HTMLDetailsElement) lists.push(at);
      return lists;
    };
    const lists = closedLists();
    expect(lists.length).toBeGreaterThan(0);
    // The person closes the list.
    for (const list of lists) list.open = false;
    send("Show me two document rules at one status again", { kind: "open-warnings", checkId: "two-document-rules" });
    await waitFor(() => expect(log().getAllByText("I opened the Warnings tab at the check “Two document rules that can both fire at one status”.")).toHaveLength(2));
    await waitFor(() => expect(closedLists().every((list) => list.open)).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-check-id="two-document-rules"]')));
  });
});
