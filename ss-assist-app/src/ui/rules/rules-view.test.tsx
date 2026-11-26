// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { App } from "../App";
import { PANEL_SIZES_KEY } from "../Workspace";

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
      { conditionId: ruleId * 10, conditionTypeId: 902, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "Yes", parameters: [] },
    ],
    actions: [{ actionId: ruleId * 10, actionTypeId: 911, actionTypeName: "Refer", parameters: [] }],
    ...fields,
  };
}

// The fixture of the rules view, with the features of artboard R01:
// - Quotation, scope group 1: seven rules on and one off. 102 and 104 tie at priority 20. 103 is off at priority 20.
// - Quotation, scope groups 2, 3 and 4: one rule each. 401 is off.
// - Pending: one rule. One rule with a null status. One rule that does not parse.
function fixture(): unknown[] {
  return [
    rule(108, { priority: 60 }),
    rule(101, { priority: 10, actions: [{ actionId: 1, actionTypeId: 912, actionTypeName: "Set Answer", parameters: [] }] }),
    rule(104, { priority: 20 }),
    rule(103, { priority: 20, enabled: false }),
    rule(102, { priority: 20 }),
    rule(105, { priority: 30 }),
    rule(106, { priority: 40 }),
    rule(107, { priority: 50 }),
    rule(201, { caseRecordType: "Renewal" }),
    rule(301, { insurerId: MUTUAL, priority: 5 }),
    rule(401, { insurerId: RE, caseRecordType: "First Premium", enabled: false }),
    rule(501, { caseRecordStatus: "Pending" }),
    rule(601, { caseRecordStatus: null }),
    rule(701, { priority: "high" }),
  ];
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
    [`${DEV}/rules/`]: () => json(200, fixture()),
    [`${DEV}/insurers/${MUTUAL}`]: () => json(200, { insurerId: MUTUAL, name: INSURER_NAMES[MUTUAL], prefix: "SM" }),
    [`${DEV}/insurers/${RE}`]: () => json(200, { insurerId: RE, name: INSURER_NAMES[RE], prefix: "SR" }),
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
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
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
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/insurers`))).toHaveLength(2);
  });

  it("shows the three tabs, the loop, and the summary line", async () => {
    await start();
    await openScheme();
    await openRules();
    const panel = proposalPanel();
    expect(panel.getByRole("tab", { name: "Rules" }).getAttribute("aria-selected")).toBe("true");
    expect(panel.getByRole("tab", { name: "Warnings" }).getAttribute("aria-selected")).toBe("false");
    expect(panel.getByRole("tab", { name: "Test on a case" }).getAttribute("aria-selected")).toBe("false");
    const loop = within(panel.getByRole("list", { name: "The loop" }));
    expect(loop.getByText("2 sources read")).toBeTruthy();
    expect(loop.getByText("no change asked for")).toBeTruthy();
    expect(loop.getByText("nothing to apply")).toBeTruthy();
    expect(panel.getByText("13 rules: 3 insurer scopes, 3 record types, 3 statuses. 2 switched off. 1 rule not read.")).toBeTruthy();
    expect(panel.queryByRole("button", { name: /^Confirm/ })).toBeNull();
    expect(screen.getByText(/^I read 14 rules of Synthetic cargo\. The rules view is open, grouped by status in run order\./)).toBeTruthy();
  });

  it("shows Not built yet on the Warnings and Test on a case tabs", async () => {
    await start();
    await openScheme();
    await openRules();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Warnings" }));
    expect(proposalPanel().getByRole("tab", { name: "Warnings" }).getAttribute("aria-selected")).toBe("true");
    expect(proposalPanel().getByText("Not built yet")).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Test on a case" }));
    expect(proposalPanel().getByText("Not built yet")).toBeTruthy();
    fireEvent.click(proposalPanel().getByRole("tab", { name: "Rules" }));
    expect(proposalPanel().queryByText("Not built yet")).toBeNull();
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

  it("shows each selector, on or off, the raw condition and action types, and the tie note on a row", async () => {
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
    expect(first.getByText("Get Answer")).toBeTruthy();
    expect(first.getByText("Set Answer")).toBeTruthy();
    expect(first.queryByText(/The order between them is not confirmed/)).toBeNull();

    expect(row(102).getByText("Same priority as rule 104. The order between them is not confirmed.")).toBeTruthy();
    expect(row(104).getByText("Same priority as rule 102. The order between them is not confirmed.")).toBeTruthy();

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
    expect(off.getByTitle("Run position").textContent).toBe("-");
    expect(off.getByLabelText("No run position")).toBeTruthy();
    expect(off.queryByText(/Same priority/)).toBeNull();
    // 102 and 104 still tie only with each other. The switched-off rule is not part of the tie.
    expect(row(102).getByText("Same priority as rule 104. The order between them is not confirmed.")).toBeTruthy();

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
    expect(within(items[0]).getByText(RULES_PATH)).toBeTruthy();
    expect(within(items[0]).getByText("14 rules")).toBeTruthy();
    expect(within(items[0]).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(items[1]).getByText("Insurers on the scheme")).toBeTruthy();
    expect(within(items[1]).getByText("2 insurers")).toBeTruthy();
    expect(within(items[1]).getByText(/^read \d\d:\d\d:\d\d$/)).toBeTruthy();
  });

  it("shows the insurer id and a not-read row when an insurer name cannot be read", async () => {
    await start(routes({ [`${DEV}/insurers/${RE}`]: () => json(404, {}) }));
    await openScheme();
    await openRules();
    expect(contextPanel().getByText(`Name of insurer ${RE} not read. SchemeServe returned status 404.`)).toBeTruthy();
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
    expect(api.calls.filter((call) => call.url.startsWith(`${DEV}/insurers`))).toHaveLength(0);
  });

  it("shows the proposal when the person selects it, and the Rules control brings the view back without a new read", async () => {
    const api = await start();
    await openScheme();
    await openRules();
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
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
    for (const value of [...Object.values(INSURER_NAMES), "Get Answer", "Refer", "Set Answer", "Quotation", "ruleId", "expected a whole number"]) {
      expect(stored).not.toContain(value);
    }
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

  it("is the only active starting point", async () => {
    await start();
    const all = cards();
    expect(all).toHaveLength(6);
    expect(all.filter((button) => !button.hasAttribute("disabled")).map((button) => button.textContent?.slice(0, 12))).toEqual([
      "Update rules",
    ]);
    expect(card("Update rules").textContent).not.toContain("Comes in a later slice");
  });

  it("asks for a scheme, opens it, and shows its rules view with one rules read", async () => {
    const api = await start();
    fireEvent.click(card("Update rules"));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: String(SCHEME_ID) } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    expect(reads(api, `/schemes/${SCHEME_ID}`).length).toBeGreaterThan(0);
    expect(reads(api, RULES_PATH)).toHaveLength(1);
    expect(reads(api, `/insurers/${MUTUAL}`)).toHaveLength(1);

    // The open-scheme proposal is still in the conversation, and the person can select it.
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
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
    const api = await start(routes({ [`${DEV}/schemes/`]: () => json(500, {}) }));
    fireEvent.click(card("Update rules"));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("SchemeServe returned an error (status 500).");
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
    fireEvent.click(screen.getByRole("button", { name: "Open context panel: 2 sources, 1 not read" }));
    expect(contextPanel().getByText(RULES_PATH)).toBeTruthy();
    expect(contextPanel().getByText("Insurers on the scheme")).toBeTruthy();

    // Below 1100 the reply links are in the dock.
    fireEvent.click(screen.getByRole("button", { name: /^Conversation, \d+ messages$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Proposal 1: 0 changes" }));
    await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    expect(screen.getByRole("separator", { name: "Resize context panel" })).toBeTruthy();
  });
});
