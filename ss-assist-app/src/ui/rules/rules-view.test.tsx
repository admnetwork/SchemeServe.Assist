// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";
import { pickProposal } from "../../../test/history";

const SESSION_URL = "/apps/assist/api/session";
const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const MUTUAL = 41;
const RE = 42;
const INSURER_NAMES: Record<number, string> = { [MUTUAL]: "Synthetic Mutual", [RE]: "Synthetic Re" };
const RULES_PATH = `/rules/?Schemes=${SCHEME_ID}`;

// A synthetic rule in the camelCase shape of Core's rule list item. No value comes from inputs/.
function rule(ruleId: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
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
        testValue: "Yes",
        parameters: [
          { parameterValueId: ruleId * 100, name: "QuestionName", value: "ShopType" },
          { parameterValueId: ruleId * 100 + 1, name: "ColumnName", value: "" },
        ],
      },
    ],
    actions: [
      {
        actionId: ruleId * 10,
        actionTypeId: 911,
        actionTypeName: "Refer",
        parameters: [
          { parameterValueId: ruleId * 100 + 2, name: "Reason", value: "Synthetic referral reason" },
          { parameterValueId: ruleId * 100 + 3, name: "AuthLevel", value: "" },
        ],
      },
    ],
    ...fields,
  };
}

// The fixture of the rules view, with the features of artboard R01:
// - Quotation, scope group 1: seven rules on and one off. 102 and 104 tie at priority 20. 103 is off at priority 20.
// - Quotation, scope groups 2, 3 and 4: one rule each. 401 is off.
// - Pending: one rule. One rule with a null status. One rule that does not parse.
// Words: 101 has a Set Answer action with no parameters, so it has no words. 105 has two conditions.
// 106 has a Formula condition that the parser refuses, so it has no words.
// 107 has a Get Answer condition with words and a Formula condition with no words.
// 108 has a Formula condition that the parser reads, so it has words.
function fixture(): unknown[] {
  return [
    rule(108, { priority: 60, conditions: [formula(1081, READABLE_FORMULA)] }),
    rule(101, { priority: 10, actions: [{ actionId: 1, actionTypeId: 912, actionTypeName: "Set Answer", parameters: [] }] }),
    rule(104, { priority: 20 }),
    rule(103, { priority: 20, enabled: false }),
    rule(102, { priority: 20 }),
    rule(105, { priority: 30, conditions: [getAnswer(1051), rowCount(1052)] }),
    rule(106, { priority: 40, conditions: [formula(1061)] }),
    rule(107, { priority: 50, conditions: [getAnswer(1071), formula(1072)] }),
    rule(201, { caseRecordType: "Renewal" }),
    rule(301, { insurerId: MUTUAL, priority: 5 }),
    rule(401, { insurerId: RE, caseRecordType: "First Premium", enabled: false }),
    rule(501, { caseRecordStatus: "Pending" }),
    rule(601, { caseRecordStatus: null }),
    rule(701, { priority: "high" }),
  ];
}

// The Get Answer condition of rule(), with another id.
function getAnswer(conditionId: number) {
  return { ...(rule(0).conditions as Record<string, unknown>[])[0], conditionId };
}

function rowCount(conditionId: number) {
  return {
    conditionId,
    conditionTypeId: 927,
    conditionTypeName: "Table Row Count",
    operator: "Greater_Than",
    testValue: "3",
    parameters: [{ parameterValueId: conditionId * 10, name: "QuestionName", value: "StockItems" }],
  };
}

// A method that is not in the formula subset, so the parser refuses the formula.
const FORMULA = "[ShopType_DateValue].ToString(\"yyyy\")='2026'";
const READABLE_FORMULA = "[Record.Type]='First Premium' OR [ShopType_Value]='Bakery'";

function formula(conditionId: number, text = FORMULA) {
  return {
    conditionId,
    conditionTypeId: 952,
    conditionTypeName: "Formula",
    operator: "Equal_To",
    testValue: "true",
    parameters: [
      { parameterValueId: conditionId * 10, name: "FormulaOne", value: text },
      { parameterValueId: conditionId * 10 + 1, name: "QuestionName", value: "" },
    ],
  };
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [MUTUAL, RE] };
}

function page(items: unknown[]) {
  return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// The table key is the route without the query.
function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, JSON.parse(validRaw)),
    [`${DEV}/rules/`]: () => json(200, fixture()),
    [`${DEV}/insurers/${MUTUAL}`]: () => json(200, { insurerId: MUTUAL, name: INSURER_NAMES[MUTUAL], prefix: "SM" }),
    [`${DEV}/insurers/${RE}`]: () => json(200, { insurerId: RE, name: INSURER_NAMES[RE], prefix: "SR" }),
    // The scheme has an empty endorsement library and no document template.
    [`${DEV}/endorsements/`]: () => json(200, page([])),
    [`${DEV}/documenttemplates/`]: () => json(200, page([])),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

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

async function openScheme(number = 1) {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  // With a scheme open, Open or find shows the find panel. Its Change scheme opens the scheme search.
  const changeScheme = screen.queryByRole("button", { name: "Change scheme" });
  if (changeScheme) fireEvent.click(changeScheme);
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal ${number}: Open ${SCHEME_NAME}` });
}

// Resolve a held response, wait until the page reads its body, then let React finish its updates.
async function release(held: { resolve: (value: Response) => void }, response: Response) {
  held.resolve(response);
  await waitFor(() => expect(response.bodyUsed).toBe(true));
  await act(async () => {});
}

async function openRules() {
  fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
  await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
}

function reads(api: ReturnType<typeof routes>, path: string) {
  return api.calls.filter((call) => call.url === `${DEV}${path}`);
}

// The reads of one insurer by id, which the rules view sends. The open of the Saved set also reads the list route
// GET /insurers/?schemes=<id> for a scheme edit. That read is not a read of the rules view.
function insurerReads(api: ReturnType<typeof routes>) {
  return api.calls.filter((call) => call.url.startsWith(`${DEV}/insurers/`) && new URL(call.url).pathname !== "/insurers/");
}

function status(name: string) {
  return within(proposalPanel().getByRole("region", { name: `Status ${name}` }));
}

function row(ruleId: number) {
  return within(proposalPanel().getByRole("listitem", { name: `Rule ${ruleId}` }));
}

function shownRuleIds(name: string): number[] {
  return status(name)
    .queryAllByRole("listitem")
    .map((item) => item.getAttribute("aria-label") ?? "")
    .filter((label) => label.startsWith("Rule "))
    .map((label) => Number(label.slice(5)));
}

function storedValues(): string[] {
  return [localStorage, sessionStorage].flatMap((store) =>
    Array.from({ length: store.length }, (_, index) => `${store.key(index) ?? ""}=${store.getItem(store.key(index) ?? "") ?? ""}`),
  );
}

let setItem: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setItem = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the rules view", () => {
  it("reads the rules once with GET /rules/?Schemes=<id>, and each insurer of the scheme once", async () => {
    const api = await start();
    await openScheme();
    await openRules();
    expect(reads(api, RULES_PATH)).toHaveLength(1);
    expect(reads(api, `/insurers/${MUTUAL}`)).toHaveLength(1);
    expect(reads(api, `/insurers/${RE}`)).toHaveLength(1);
    const schemeServe = api.calls.filter((call) => call.url.startsWith(`${DEV}/`));
    expect(schemeServe.every((call) => call.init.method === "GET")).toBe(true);
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/rules`))).toHaveLength(1);
    expect(insurerReads(api)).toHaveLength(2);
    // The open of the Saved set reads the scheme's insurer list once, for a scheme edit.
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/insurers/?schemes=${SCHEME_ID}&`))).toHaveLength(1);
  });

  it("shows the three tabs, the loop, and the summary line", async () => {
    await start();
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    expect(panel.getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
    // Insurer RE has no switched-on rule, and insurer MUTUAL has one. So insurer-few-rules gives one warning.
    expect(panel.getByRole("tab", { name: "Warnings, 1 warning" }).getAttribute("aria-selected")).toBe("false");
    expect(panel.getByRole("tab", { name: "Test on a case" }).getAttribute("aria-selected")).toBe("false");
    const loop = within(panel.getByRole("list", { name: "The loop" }));
    expect(loop.getByText("5 sources read")).toBeTruthy();
    expect(loop.getByText("no change asked for")).toBeTruthy();
    expect(loop.getByText("nothing to apply")).toBeTruthy();
    // The summary counts the 14 rules that the reply names. It says that Assist did not read 1 of them.
    expect(
      panel.getByText("14 rules on the scheme, 1 not read. Of the 13 rules read: 11 switched on, 2 switched off."),
    ).toBeTruthy();
    expect(panel.getByText("The checks read the 11 switched-on rules.")).toBeTruthy();
    expect(panel.queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.getByText(/^I read 14 rules of Synthetic cargo\. The rules view is open, grouped by status in run order\./)).toBeTruthy();
  });

  it("shows the checks on the Warnings tab, and the case id on the Test on a case tab", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Warnings, 1 warning" }));
    expect(proposalPanel().getByRole("tab", { name: "Warnings, 1 warning" }).getAttribute("aria-selected")).toBe("true");
    expect(proposalPanel().queryByLabelText("Case id")).toBeNull();
    expect(proposalPanel().getByText(/^1 warning\./)).toBeTruthy();
    // The view read the insurer names, so the finding names the insurer.
    expect(proposalPanel().getByText(`${INSURER_NAMES[RE]} has 0 switched-on rules. The other named insurers on the scheme have a median of 1 switched-on rule. 0 is below a quarter of that median.`)).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
    expect(proposalPanel().getByLabelText("Case id")).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Rules" }));
    expect(proposalPanel().queryByLabelText("Case id")).toBeNull();
  });

  it("groups by status, then the four scope groups, in run order, with 5 rows and a count of the rest", async () => {
    await start();
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    const statuses = panel.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(statuses).toEqual(["Status Quotation", "Status Pending"]);

    const quotation = status("Quotation");
    expect(quotation.getByText("9 rules on, 2 off hidden")).toBeTruthy();
    expect(quotation.getByRole("button", { name: "Close group Quotation" }).getAttribute("aria-expanded")).toBe("true");
    expect(status("Pending").getByRole("button", { name: "Open group Pending" }).getAttribute("aria-expanded")).toBe("false");

    const groups = quotation.getAllByRole("button", { name: /^(1st|2nd|3rd|4th): / });
    expect(groups.map((group) => group.textContent)).toEqual([
      "1st: any insurer, record type All7 rules",
      "2nd: any insurer, a named record type1 rule",
      "3rd: a named insurer, record type All1 rule",
      "4th: a named insurer, a named record type0 rules",
    ]);
    expect(groups.map((group) => group.getAttribute("aria-expanded"))).toEqual(["true", "false", "false", "false"]);

    // The first 5 rows of group 1, in run order. The switched-off rule 103 is hidden.
    expect(shownRuleIds("Quotation")).toEqual([101, 102, 104, 105, 106]);
    expect(row(101).getByTitle("Run position").textContent).toBe("1");
    expect(row(104).getByTitle("Run position").textContent).toBe("3");
    fireEvent.click(quotation.getByRole("button", { name: "2 more rules in this group" }));
    expect(shownRuleIds("Quotation")).toEqual([101, 102, 104, 105, 106, 107, 108]);
    expect(quotation.queryByRole("button", { name: /more rules? in this group/ })).toBeNull();

    fireEvent.click(groups[2]);
    expect(shownRuleIds("Quotation")).toContain(301);
  });

  // Task 6 of slice 4, reading RULE_ONLY_STATUS_GROUPS. The admin status list of a rule also has Referral and On Save Questions.
  it("shows a rule at Referral and a rule at On Save Questions, each in its own status group, and offers both in the status filter", async () => {
    const withRuleOnly = () =>
      json(200, [...fixture(), rule(801, { caseRecordStatus: "Referral" }), rule(802, { caseRecordStatus: "On Save Questions" })]);
    await start(routes({ [`${DEV}/rules/`]: withRuleOnly }));
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    const statuses = panel.getAllByRole("region").map((region) => region.getAttribute("aria-label"));
    expect(statuses).toEqual(["Status Quotation", "Status Pending", "Status On Save Questions", "Status Referral"]);
    fireEvent.click(status("Referral").getByRole("button", { name: "Open group Referral" }));
    expect(shownRuleIds("Referral")).toEqual([801]);
    fireEvent.click(status("On Save Questions").getByRole("button", { name: "Open group On Save Questions" }));
    expect(shownRuleIds("On Save Questions")).toEqual([802]);
    const filter = panel.getByLabelText("Status") as HTMLSelectElement;
    expect(Array.from(filter.options).map((option) => option.value)).toEqual(expect.arrayContaining(["=On Save Questions", "=Referral"]));
  });

  it("shows each selector, on or off, the action kinds, and no tie note on a row", async () => {
    await start();
    await openScheme();
    await openRules();
    const first = row(101);
    expect(first.getByText("101").tagName).toBe("CODE");
    expect(first.getByText("10").tagName).toBe("CODE");
    expect(first.getByText("Any insurer")).toBeTruthy();
    expect(first.getByText("All").tagName).toBe("CODE");
    expect(first.getByText("Quotation").tagName).toBe("CODE");
    expect(first.getByText("On")).toBeTruthy();
    expect(first.getByLabelText("Action kinds").textContent).toBe("Set Answer");
    expect(row(102).getByLabelText("Action kinds").textContent).toBe("Refer");
    expect(first.queryByText(/The order between them is not confirmed/)).toBeNull();

    // 102 and 104 have the same priority. Rules run in the order that the admin screen shows, so the row has no tie note.
    expect(row(102).queryByText(/Same priority|not confirmed/)).toBeNull();
    expect(row(104).queryByText(/Same priority|not confirmed/)).toBeNull();

    fireEvent.click(status("Quotation").getByRole("button", { name: /^3rd: / }));
    expect(row(301).getByText(INSURER_NAMES[MUTUAL])).toBeTruthy();
  });

  it("hides the switched-off rules by default, and shows them with no run position and no tie", async () => {
    await start();
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    expect(panel.getByText("2 switched-off rules hidden.")).toBeTruthy();
    expect(panel.queryByRole("listitem", { name: "Rule 103" })).toBeNull();
    expect(panel.getByText("Showing 10 rules that are switched on, grouped by status. Inside a status the rules are listed in the order they run.")).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: "Show them" }));
    expect(status("Quotation").getByText("9 rules on, 2 off")).toBeTruthy();
    expect(shownRuleIds("Quotation")).toEqual([101, 102, 103, 104, 105]);
    const off = row(103);
    expect(off.getByText("Off")).toBeTruthy();
    expect(off.getByText("Switched off: does not run.")).toBeTruthy();
    expect(off.getByTitle("Run position").textContent).toBe("-");
    expect(off.getByLabelText("No run position")).toBeTruthy();
    expect(off.queryByText(/Same priority/)).toBeNull();
    expect(row(102).queryByText(/Same priority|not confirmed/)).toBeNull();

    fireEvent.click(panel.getByRole("button", { name: "Hide them" }));
    expect(panel.queryByRole("listitem", { name: "Rule 103" })).toBeNull();
  });

  it("counts a rule with no status and lists a rule that Assist could not read", async () => {
    await start();
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    expect(panel.getByText("1 rule has no status, so it is in no status group.")).toBeTruthy();
    const notRead = within(panel.getByRole("list", { name: "Rules not read" }));
    expect(notRead.getByText("Rule 701: $[13].priority: expected a whole number")).toBeTruthy();
    expect(contextPanel().getByText("1 rule not read: its fields do not match the rule list that Assist expects.")).toBeTruthy();
  });

  it("lists the rules and the insurers as sources in Context, with times and counts", async () => {
    await start();
    await openScheme();
    await openRules();
    const sources = within(contextPanel().getByRole("list", { name: "Sources" }));
    const items = sources.getAllByRole("listitem");
    expect(within(items[0]).getByText("Rules")).toBeTruthy();
    // The API path shows only with Debug on (decision D4 of 2026-11-26).
    expect(within(items[0]).queryByText(RULES_PATH)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));
    expect(within(contextPanel().getAllByRole("listitem")[0]).getByText(RULES_PATH)).toBeTruthy();
    expect(within(items[0]).getByText("14 rules")).toBeTruthy();
    expect(within(items[0]).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(items[1]).getByText("Insurers on the scheme")).toBeTruthy();
    expect(within(items[1]).getByText("2 insurers")).toBeTruthy();
    expect(within(items[1]).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(items[2]).getByText("Question set, published")).toBeTruthy();
    expect(within(items[2]).getByText(`/questionsets/scheme/${SCHEME_ID}/published`)).toBeTruthy();
    expect(within(items[2]).getByText("3 pages, 5 questions, 2 columns")).toBeTruthy();
    expect(within(items[2]).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
  });

  it("shows the insurer id and a not-read row when an insurer name cannot be read", async () => {
    await start(routes({ [`${DEV}/insurers/${RE}`]: () => json(404, {}) }));
    await openScheme();
    await openRules();
    expect(contextPanel().getByText(`Name of insurer ${RE} not read. SchemeServe returned status 404.`)).toBeTruthy();
    // Row RU10 of slice 19: what the rules view never reads.
    expect(contextPanel().getByText(/^Lookups not read\./)).toBeTruthy();
    expect(contextPanel().getByText(/^Rating file not read\./)).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Show them" }));
    fireEvent.click(status("Quotation").getByRole("button", { name: /^4th: / }));
    expect(row(401).getByText(`Insurer ${RE}`)).toBeTruthy();
  });

  it("shows Core's reason for a 403 in a Load failure, and does not try again", async () => {
    const api = await start(routes({ [`${DEV}/rules/`]: () => new Response("", { status: 403 }) }));
    await openScheme();
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: "The loop stopped" });
    const reason =
      "Assist could not read the rules from SchemeServe. SchemeServe returned status 403. SchemeServe refuses the whole list when you may not read rules, or may not read one rule of the scheme.";
    expect(proposalPanel().getByText(reason)).toBeTruthy();
    await waitFor(() => expect(reads(api, RULES_PATH)).toHaveLength(1));
    expect(insurerReads(api)).toHaveLength(0);
  });

  it("shows the proposal when the person selects it, and the Rules control brings the view back without a new read", async () => {
    const api = await start();
    await openScheme();
    await openRules();
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await openRules();
    expect(reads(api, RULES_PATH)).toHaveLength(1);
    expect(reads(api, `/insurers/${MUTUAL}`)).toHaveLength(1);
  });

  it("reads the rules again after a new open of the same scheme", async () => {
    const api = await start();
    await openScheme();
    await openRules();
    await openScheme(2);
    await openRules();
    expect(reads(api, RULES_PATH)).toHaveLength(2);
  });

  it("gives no view and no reply for a rules read that ends after the person selects a proposal", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}/rules/`]: () => held.promise }));
    await openScheme();
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Reading the rules of ${SCHEME_NAME}` });
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await release(held, json(200, fixture()));
    expect(proposalPanel().getByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` })).toBeTruthy();
    expect(screen.queryByText(/^I read \d+ rules/)).toBeNull();
  });

  it("gives no failure view and no reply for a failed rules read that ends after the person selects a proposal", async () => {
    const held = deferred<Response>();
    await start(routes({ [`${DEV}/rules/`]: () => held.promise }));
    await openScheme();
    fireEvent.click(contextPanel().getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Reading the rules of ${SCHEME_NAME}` });
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    const forbidden = new Response("", { status: 403 });
    held.resolve(forbidden);
    await act(async () => {});
    await act(async () => {});
    expect(proposalPanel().queryByRole("heading", { name: "The loop stopped" })).toBeNull();
    expect(screen.queryByText(/Assist could not read the rules/)).toBeNull();
  });

  it("reads the name of a rule insurer that is not on the scheme", async () => {
    const api = await start(
      routes({
        [`${DEV}/rules/`]: () => json(200, [...fixture(), rule(801, { insurerId: 43 })]),
        [`${DEV}/insurers/43`]: () => json(200, { insurerId: 43, name: "Synthetic Other", prefix: "SO" }),
      }),
    );
    await openScheme();
    await openRules();
    expect(reads(api, "/insurers/43")).toHaveLength(1);
    fireEvent.click(status("Quotation").getByRole("button", { name: /^3rd: / }));
    expect(row(801).getByText("Synthetic Other")).toBeTruthy();
  });

  it("lists a rule insurer that is not on the scheme as not read when its name cannot be read", async () => {
    await start(routes({ [`${DEV}/rules/`]: () => json(200, [...fixture(), rule(801, { insurerId: 43 })]) }));
    await openScheme();
    await openRules();
    expect(contextPanel().getByText("Name of insurer 43 not read. SchemeServe returned status 404.")).toBeTruthy();
  });

  it("stores no rule, insurer name, or parse result in browser storage", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Show them" }));
    for (const [key] of setItem.mock.calls) expect(key).toBe(PANEL_SIZES_KEY);
    const stored = storedValues().join("\n");
    fireEvent.click(row(102).getByRole("button", { name: "Open rule 102" }));
    for (const value of [
      ...Object.values(INSURER_NAMES),
      "Get Answer",
      "Refer",
      "Set Answer",
      "Quotation",
      "ruleId",
      "expected a whole number",
      "Shop type",
      "ShopType",
      "Refers the case",
    ]) {
      expect(stored).not.toContain(value);
    }
  });
});

describe("the words and the rule open in place", () => {
  function openRule(ruleId: number) {
    fireEvent.click(row(ruleId).getByRole("button", { name: `Open rule ${ruleId}` }));
    return within(proposalPanel().getByRole("region", { name: `Rule ${ruleId} in words` }));
  }

  it("reads the Published question set once for the words", async () => {
    const api = await start();
    await openScheme();
    await openRules();
    expect(reads(api, `/questionsets/scheme/${SCHEME_ID}/published`)).toHaveLength(1);
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/`)).every((call) => call.init.method === "GET")).toBe(true);
  });

  it("shows the summary in words on the row, with the question text", async () => {
    await start();
    await openScheme();
    await openRules();
    expect(row(102).getByText("Refers when the answer to “Shop type” is Yes")).toBeTruthy();
    expect(row(105).getByText("Refers when the answer to “Shop type” is Yes and the number of rows in “Stock items” is over 3")).toBeTruthy();
  });

  it("shows the raw form and No wording from code on a row whose words are null", async () => {
    await start();
    await openScheme();
    await openRules();
    // Each condition and action shows: words when code has them, the raw form when it has none.
    const parts = (ruleId: number) =>
      within(row(ruleId).getByRole("list", { name: "Each part of the rule" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    const first = row(101);
    expect(first.getByText("No wording from code for 1 part of this rule.")).toBeTruthy();
    expect(first.getByLabelText("Raw form").textContent).toBe("Set Answer");
    expect(parts(101)).toEqual(["C1The answer to “Shop type” is Yes", "A1Set Answer"]);
    const formulaRow = row(106);
    expect(formulaRow.getByText("No wording from code for 1 part of this rule.")).toBeTruthy();
    expect(formulaRow.getByLabelText("Raw form").textContent).toBe(`Formula   ${FORMULA}   Equal_To   true`);
    expect(parts(106)).toEqual([`C1Formula   ${FORMULA}   Equal_To   true`, "A1Refers the case to an underwriter"]);
  });

  it("shows every condition and action of a row with one worded and one unworded condition", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(status("Quotation").getByRole("button", { name: "2 more rules in this group" }));
    const mixed = row(107);
    expect(mixed.getByText("No wording from code for 1 part of this rule.")).toBeTruthy();
    const items = within(mixed.getByRole("list", { name: "Each part of the rule" })).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "C1The answer to “Shop type” is Yes",
      `C2Formula   ${FORMULA}   Equal_To   true`,
      "A1Refers the case to an underwriter",
    ]);
    expect(mixed.getAllByLabelText("Raw form").map((element) => element.textContent)).toEqual([`Formula   ${FORMULA}   Equal_To   true`]);

    // With Raw form on, each worded part also shows its raw form under its words.
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Raw form" }));
    expect(row(107).getAllByLabelText("Raw form").map((element) => element.textContent)).toEqual([
      "Get Answer   ShopType   Equal_To   Yes",
      `Formula   ${FORMULA}   Equal_To   true`,
      "Refer   Synthetic referral reason",
    ]);
  });

  it("opens a rule in place with each condition and action in words, the raw form under each, the assumption, and where it runs", async () => {
    await start();
    await openScheme();
    await openRules();
    const toggle = row(102).getByRole("button", { name: "Open rule 102" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const open = openRule(102);
    expect(row(102).getByRole("button", { name: "Close rule 102" }).getAttribute("aria-expanded")).toBe("true");

    expect(open.getByRole("heading", { name: /^Fires when the condition is true/ })).toBeTruthy();
    expect(open.getByText("Assumption").getAttribute("title")).toMatch(/every condition is true/);

    const c1 = within(open.getByRole("listitem", { name: "Condition C1" }));
    expect(c1.getByText("Get Answer")).toBeTruthy();
    expect(c1.getByText("The answer to “Shop type” is Yes")).toBeTruthy();
    expect(c1.getByLabelText("Raw form").textContent).toBe("Get Answer   ShopType   Equal_To   Yes");

    expect(open.getByRole("heading", { name: /^Then does this/ })).toBeTruthy();
    const a1 = within(open.getByRole("listitem", { name: "Action A1" }));
    expect(a1.getByText("Refers the case to an underwriter")).toBeTruthy();
    expect(a1.getByLabelText("Raw form").textContent).toBe("Reason: Synthetic referral reason");

    expect(open.getByText("position 2 of 9 at Quotation, in the group any insurer, All")).toBeTruthy();
    const near = within(open.getByRole("list", { name: "The rules just before and after it at this status" }));
    const items = near.getAllByRole("listitem");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual(["Rule 101, position 1", "Rule 102, position 2", "Rule 104, position 3"]);
    expect(within(items[0]).getByText("No wording from code")).toBeTruthy();
    expect(within(items[1]).getByText("this rule")).toBeTruthy();
    expect(within(items[2]).getByText("Refers when the answer to “Shop type” is Yes")).toBeTruthy();

    expect(open.queryByText(/Same priority|not confirmed/)).toBeNull();

    fireEvent.click(row(102).getByRole("button", { name: "Close rule 102" }));
    expect(proposalPanel().queryByRole("region", { name: "Rule 102 in words" })).toBeNull();
  });

  it("shows the words of a formula that the parser reads", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(status("Quotation").getByRole("button", { name: "2 more rules in this group" }));
    expect(row(108).getByText("Refers when the record's type is First Premium or the answer to “Shop type” is Bakery")).toBeTruthy();
    const c1 = within(openRule(108).getByRole("listitem", { name: "Condition C1" }));
    expect(c1.getByText("The record's type is First Premium or the answer to “Shop type” is Bakery")).toBeTruthy();
    expect(c1.getByLabelText("Raw form").textContent).toBe(`Formula   ${READABLE_FORMULA}   Equal_To   true`);
  });

  it("counts the formulas that the parser reads", async () => {
    await start();
    await openScheme();
    await openRules();
    expect(proposalPanel().getByText("Formula wording: 1 of 3 formulas read")).toBeTruthy();
  });

  it("says Fires when all conditions are true for a rule with two conditions", async () => {
    await start();
    await openScheme();
    await openRules();
    const open = openRule(105);
    expect(open.getByRole("heading", { name: /^Fires when all conditions are true/ })).toBeTruthy();
    expect(within(open.getByRole("listitem", { name: "Condition C2" })).getByText("The number of rows in “Stock items” is over 3")).toBeTruthy();
  });

  it("shows the raw form only for a condition or an action with no words", async () => {
    await start();
    await openScheme();
    await openRules();
    const formulaRule = openRule(106);
    const c1 = within(formulaRule.getByRole("listitem", { name: "Condition C1" }));
    expect(c1.getByText("Code has no wording for this condition. Raw form only. Assist does not guess.")).toBeTruthy();
    expect(c1.getByLabelText("Raw form").textContent).toBe(`Formula   ${FORMULA}   Equal_To   true`);

    const setAnswer = openRule(101);
    const a1 = within(setAnswer.getByRole("listitem", { name: "Action A1" }));
    expect(a1.getByText("Code has no wording for this action. Raw form only. Assist does not guess.")).toBeTruthy();
    expect(a1.getByLabelText("Raw form").textContent).toBe("Set Answer");
  });

  it("gives a switched-off rule no run position and no neighbours", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Show them" }));
    const open = openRule(103);
    expect(open.getByText("Switched off: does not run, so it has no run position.")).toBeTruthy();
    expect(open.queryByRole("list", { name: "The rules just before and after it at this status" })).toBeNull();
  });

  it("shows the question text as plain text when the Published set holds HTML", async () => {
    const set = JSON.parse(validRaw);
    set.questionPages[0].questions[1].text = "<b>Shop</b> <img src=x onerror=alert(1)>type";
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, set) }));
    await openScheme();
    await openRules();
    expect(row(102).getByText("Refers when the answer to “Shop type” is Yes")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Proposal" }).querySelector("b, img")).toBeNull();
  });

  it("shows the Published set as Not read when the read fails, and words the rules with form names", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(404, {}) }));
    await openScheme();
    await openRules();
    expect(
      contextPanel().getByText("Published question set not read. SchemeServe returned status 404. The rules show form names, not question text."),
    ).toBeTruthy();
    expect(within(proposalPanel().getByRole("list", { name: "The loop" })).getByText("4 sources read")).toBeTruthy();
    const summary = row(102).getByText((_, element) => element?.textContent === "Refers when the answer to ShopType is Yes" && element.tagName === "P");
    expect(within(summary).getByText("ShopType").tagName).toBe("CODE");
  });

  it("shows the Published set as Not read when it does not parse", async () => {
    await start(routes({ [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, { questionPages: "no" }) }));
    await openScheme();
    await openRules();
    expect(
      contextPanel().getByText(
        "Published question set not read. SchemeServe sent the question set in a form that Assist does not expect. The rules show form names, not question text.",
      ),
    ).toBeTruthy();
  });
});

describe("the Raw form control", () => {
  function rawForms(ruleId: number): string[] {
    return row(ruleId)
      .queryAllByLabelText("Raw form")
      .filter((element) => !element.closest(`[aria-label="Rule ${ruleId} in words"]`))
      .map((element) => element.textContent ?? "");
  }

  it("is off by default, so a row shows the summary in words only", async () => {
    await start();
    await openScheme();
    await openRules();
    const control = proposalPanel().getByRole("checkbox", { name: "Raw form" });
    expect((control as HTMLInputElement).checked).toBe(false);
    expect(rawForms(102)).toEqual([]);
  });

  it("shows the raw form of each condition and action under the words on each row when on", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Raw form" }));
    expect(row(102).getByText("Refers when the answer to “Shop type” is Yes")).toBeTruthy();
    expect(rawForms(102)).toEqual(["Get Answer   ShopType   Equal_To   Yes", "Refer   Synthetic referral reason"]);
    expect(rawForms(105)).toEqual([
      "Get Answer   ShopType   Equal_To   Yes",
      "Table Row Count   StockItems   Greater_Than   3",
      "Refer   Synthetic referral reason",
    ]);
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Raw form" }));
    expect(rawForms(102)).toEqual([]);
  });

  it("shows the raw form in the open rule in both states", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(row(102).getByRole("button", { name: "Open rule 102" }));
    const open = () => within(proposalPanel().getByRole("region", { name: "Rule 102 in words" }));
    const raw = () => open().getAllByLabelText("Raw form").map((element) => element.textContent);
    expect(raw()).toEqual(["Get Answer   ShopType   Equal_To   Yes", "Reason: Synthetic referral reason"]);
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Raw form" }));
    expect(raw()).toEqual(["Get Answer   ShopType   Equal_To   Yes", "Reason: Synthetic referral reason"]);
  });

  it("keeps its state out of browser storage", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Raw form" }));
    expect(setItem.mock.calls.map((call: unknown[]) => call[0]).filter((key: unknown) => key !== PANEL_SIZES_KEY)).toEqual([]);
  });
});

describe("the Update rules starting point", () => {
  function cards() {
    return proposalPanel()
      .getAllByRole("button")
      .filter((button) => button.classList.contains("starting-point"));
  }

  function card(title: string) {
    const found = cards().find((button) => button.textContent?.startsWith(title));
    if (!found) throw new Error(`No card ${title}`);
    return found;
  }

  // Slice 7 Task 6 adds "Import a scheme bundle", and slice 11 Task 7 adds "Build from a source", in a session
  // that can write, with no scheme open.
  it("is active with the submission card, the import and the build on dev", async () => {
    await start();
    const all = cards();
    expect(all).toHaveLength(7);
    expect(all.filter((button) => !button.hasAttribute("disabled")).map((button) => button.textContent?.slice(0, 12))).toEqual([
      "Build from a",
      "Update rules",
      "Quote a case",
      "Import a sch",
    ]);
    expect(card("Update rules").textContent).not.toContain("Comes in a later slice");
  });

  it("says what the rules view does and what it reads", async () => {
    await start();
    const text = card("Update rules").textContent;
    expect(text).toContain("See every rule of a scheme in run order, its warnings, and test the rules on a case.");
    expect(text).toContain("Reads the rules, the insurers, the Published set, the endorsement library, and the document templates");
  });

  it("asks for a scheme, opens it, and shows its rules view with one rules read", async () => {
    const api = await start();
    fireEvent.click(card("Update rules"));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: String(SCHEME_ID) } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    expect(reads(api, `/schemes/${SCHEME_ID}`).length).toBeGreaterThan(0);
    expect(reads(api, RULES_PATH)).toHaveLength(1);
    expect(reads(api, `/insurers/${MUTUAL}`)).toHaveLength(1);

    // The open-scheme proposal is still in the conversation, and the person can select it.
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  });

  it("leaves the empty workspace and reads no rules when the person closes the search", async () => {
    const api = await start();
    fireEvent.click(card("Update rules"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Scheme name or id")).toBeNull();
    expect(proposalPanel().getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/rules`))).toHaveLength(0);
  });

  it("leaves the empty workspace and reads no rules when the search fails", async () => {
    const api = await start(routes({ [`${DEV}/schemes/`]: () => json(400, {}) }));
    fireEvent.click(card("Update rules"));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("Assist could not read the schemes. SchemeServe returned status 400.");
    expect(proposalPanel().getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/rules`))).toHaveLength(0);
  });

  it("keeps Open or find in the subject bar as an open with no rules view", async () => {
    const api = await start();
    fireEvent.click(card("Update rules"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await openScheme();
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/rules`))).toHaveLength(0);
  });
});

describe("the rules view at a narrow width", () => {
  // jsdom measures no width. The fake observer gives the workspace its width.
  function narrowTo(width: number) {
    let report: ((value: number) => void) | undefined;
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        report = (value) => callback([{ contentRect: { width: value } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    return () => act(() => report!(width));
  }

  afterEach(() => vi.unstubAllGlobals());

  it("collapses Context to its rail at 990, with the source count, and the proposal brings the panel back", async () => {
    const resize = narrowTo(990);
    await start();
    resize();
    await openScheme();
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    await openRules();
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open context panel: 5 sources, 3 not read" }));
    expect(contextPanel().getByText("Rules")).toBeTruthy();
    expect(contextPanel().getByText("Insurers on the scheme")).toBeTruthy();

    // Below 1100, History still selects a proposal.
    pickProposal(1);
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    expect(screen.getByRole("separator", { name: "Resize context panel" })).toBeTruthy();
  });
});
