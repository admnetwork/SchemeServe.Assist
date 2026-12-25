import { describe, expect, it, vi } from "vitest";
import { callFor, dataOf, NO_VIEWS, noteOf, OPEN, portsWith, answers, fails } from "../../../../test/chat-reads";
import { NO_RULE_CONTROL_SHORT } from "../../change/can-build";
import { runCall } from "../registry";
import type { CaseData, ChatState, ChatViews, RulesShown } from "../tool";

// The tools that open a view or show a list (slice 13 Task 15). All names and values are made up.

const CHOICES = { insurers: [{ id: 0, name: "Any insurer" }, { id: 41, name: "Synthetic Mutual" }], recordTypes: ["All", "Renewal"], statuses: ["Quotation"] };
const FILTERS = { text: "roof", groupBy: "status", show: "both", insurer: 41, recordType: null, status: null } as const;
const SHOWN: RulesShown = { total: 240, read: 239, shown: 12, filters: FILTERS, choices: CHOICES };
const ROWS = [
  { group: "Differs in a value", status: "Quotation", recordType: "All", ruleIds: [101, 201], differs: ["Condition"] },
  { group: "Only under Synthetic Mutual", status: "Quotation", recordType: "All", ruleIds: [102] },
];
const COMPARED: RulesShown = { total: 240, read: 240, choices: CHOICES, comparison: { title: "Compare A and B", notes: ["Made-up note."], counts: "1 the same.", rows: ROWS } };
const ok = <T,>(data: T) => vi.fn(async () => ({ ok: true, data }) as const);

const run = (name: string, args: unknown, views: Partial<ChatViews>, state: ChatState = OPEN, reads = {}) =>
  runCall(callFor(name, args), state, { ...portsWith(reads), views: { ...NO_VIEWS, ...views } });

const CASE: CaseData = {
  openId: "case-1", caseId: 620001, records: 1, record: { caseRecordId: 620002, schemeId: 40001, riskGroupIds: [], values: { CaseId: 620001 } },
  history: null, referrals: null, answers: { ok: true, answers: [] }, client: { kind: "not-read", clientId: null }, notRead: [],
};

describe("show_rules", () => {
  it("sets the filters of the rules view, and gives the counts and the choices", async () => {
    const showRules = ok(SHOWN);
    const outcome = await run("show_rules", { text: "roof", insurer: "41" }, { showRules });
    expect(showRules).toHaveBeenCalledWith({ kind: "filter", text: "roof", insurer: 41 });
    expect(outcome).toMatchObject({ state: "done", line: "The rules view shows 12 of 240 rules" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, shown: 12, total: 240, filters: FILTERS, choices: CHOICES });
    expect(noteOf(outcome.text)).toContain("The view shows 12 of 240 rules.");
    expect(noteOf(outcome.text)).toContain("Assist could not read 1 rule");
  });

  it("says that a search text of the person is on, without the text", async () => {
    const { text: _text, ...filters } = FILTERS;
    const outcome = await run("show_rules", { insurer: 41 }, { showRules: ok({ ...SHOWN, filters, ownText: true }) });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, shown: 12, total: 240, filters, choices: CHOICES });
    expect(noteOf(outcome.text)).toContain("The search box has a text that this call did not set");
  });

  it.each<[string, Partial<RulesShown["filters"]>, string]>([
    ["no filter", {}, "No filter is set, so the view shows the rules of each insurer. The view shows the switched-on rules only."],
    ["an insurer", { insurer: 42 }, "The filters that are set: insurer 42. No other filter is set. The view shows the switched-on rules only."],
    ["the rules for any insurer", { insurer: 0, show: "off" }, "The filters that are set: insurer 0 (any insurer). No other filter is set. The view shows the switched-off rules only."],
    ["each one", { insurer: 41, recordType: "Renewal", status: "Quotation", text: "roof", show: "both" }, "The filters that are set: insurer 41, record type, status, search text. No other filter is set. The view shows the switched-on and the switched-off rules."],
  ])("names the filters that are set: %s", async (_name, set, words) => {
    const filters = { groupBy: "status", show: "on", insurer: null, recordType: null, status: null, ...set } as const;
    const note = noteOf((await run("show_rules", {}, { showRules: ok({ ...SHOWN, filters }) })).text);
    expect(note).toContain(words);
    expect(note.includes('A rule for "Any insurer" also runs for each named insurer')).toBe((set?.insurer ?? 0) > 0);
    // A record type, a status, and a text are data, so the note does not hold them.
    expect(note).not.toMatch(/Renewal|Quotation|roof/);
  });

  it("does not say that no filter is set while the search box has a text of the person", async () => {
    const filters = { groupBy: "status", show: "on", insurer: null, recordType: null, status: null } as const;
    const note = noteOf((await run("show_rules", {}, { showRules: ok({ ...SHOWN, filters, ownText: true }) })).text);
    expect(note).toContain("No filter is set, except the text of the search box.");
    expect(note).not.toContain("the rules of each insurer");
  });

  it("opens the view with no argument, and clears a filter with null", async () => {
    const showRules = ok(SHOWN);
    await run("show_rules", {}, { showRules });
    await run("show_rules", { insurer: null, status: null }, { showRules });
    expect(showRules.mock.calls).toEqual([[{ kind: "filter" }], [{ kind: "filter", insurer: null, status: null }]]);
  });

  it.each([
    ["an unknown field", { colour: "red" }],
    ["a wrong insurer", { insurer: "Mutual" }],
    ["a wrong show", { show: "all" }],
    ["a blank status", { status: " " }],
    ["a list", []],
  ])("refuses %s, with no text of the model", async (_label, args) => {
    const showRules = ok(SHOWN);
    const outcome = await run("show_rules", args, { showRules });
    expect(outcome).toMatchObject({ state: "refused", line: "Refused the arguments of show_rules" });
    expect(outcome.text).not.toMatch(/colour|Mutual/);
    expect(showRules).not.toHaveBeenCalled();
  });
});

describe("show_rule and show_warnings", () => {
  it("opens one rule", async () => {
    const showRules = ok(SHOWN);
    expect(await run("show_rule", { ruleId: 5010 }, { showRules })).toMatchObject({ state: "done", line: "Opened rule 5010 in the rules view" });
    expect(showRules).toHaveBeenCalledWith({ kind: "open-rule", ruleId: 5010 });
    expect((await run("show_rule", {}, { showRules })).state).toBe("refused");
  });

  it("says that the view does not change a rule", async () => {
    const showRules = ok(SHOWN);
    for (const [name, args] of [["show_rule", { ruleId: 5010 }], ["show_rules", {}]] as const) expect(noteOf((await run(name, args, { showRules })).text), name).toMatch(new RegExp(`${NO_RULE_CONTROL_SHORT}(?! Two other)`));
    const shown = noteOf((await run("show_rules", {}, { showRules })).text);
    expect(shown).toContain("The person can change what the view shows, and not the rules.");
    expect(shown).not.toContain("can change each control");
  });

  it("opens the warnings, at one check when the call names it", async () => {
    const showRules = ok(SHOWN);
    expect(await run("show_warnings", {}, { showRules })).toMatchObject({ state: "done", line: "Opened the warnings of the rules" });
    expect(noteOf((await run("show_warnings", {}, { showRules })).text)).toContain("No check is chosen, so the page shows the warnings of each check.");
    expect(noteOf((await run("show_warnings", { checkId: "missing-reference" }, { showRules })).text)).toContain("the findings of the check missing-reference");
    expect(showRules.mock.calls).toEqual([[{ kind: "open-warnings" }], [{ kind: "open-warnings" }], [{ kind: "open-warnings", checkId: "missing-reference" }]]);
    expect((await run("show_warnings", { checkId: "made-up" }, { showRules })).state).toBe("refused");
  });
});

describe("the comparisons of rules", () => {
  it.each([
    ["compare_insurers", { left: 41, right: "42" }, { kind: "compare-insurers", left: 41, right: 42 }],
    ["show_insurer_change", { mode: "run-off", insurer: 41 }, { kind: "insurer-change", mode: "run-off", from: 41 }],
    ["show_insurer_change", { mode: "add", insurer: 41, newInsurer: 42 }, { kind: "insurer-change", mode: "add", from: 41, to: 42 }],
  ])("%s gives the ids and the counts, and shows the comparison", async (name, args, request) => {
    const showRules = ok(COMPARED);
    const outcome = await run(name, args, { showRules });
    expect(showRules).toHaveBeenCalledWith(request);
    expect(outcome).toMatchObject({ state: "done", line: "Compared the rules. Read 2 rows" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, title: "Compare A and B", notes: ["Made-up note."], counts: "1 the same.", rows: ROWS });
    expect(noteOf(outcome.text)).toContain("Read a rule by its id");
    expect(noteOf(outcome.text)).toContain('The rows do not have the rules for "Any insurer". A rule for "Any insurer" also runs for each named insurer');
  });

  it.each([
    ["compare_insurers", { left: 41 }],
    ["show_insurer_change", { mode: "add", insurer: 41 }],
    ["show_insurer_change", { mode: "run-off", insurer: 41, newInsurer: 42 }],
    ["compare_schemes", {}],
  ])("%s refuses %j", async (name, args) => {
    expect((await run(name, args, { showRules: ok(COMPARED) })).state).toBe("refused");
  });

  const PAIRS = { conditionOnly: 700, actionOnly: 50, conditionAndAction: 150, other: 0 };
  const COMPARE_TWO = [["compare_insurers", { left: 41, right: 42 }], ["compare_schemes", { schemeId: 40066 }]] as const;
  const compared = (name: string, args: unknown, comparison: RulesShown["comparison"]) => run(name, args, { showRules: ok({ ...COMPARED, comparison }) }, OPEN, { getScheme: answers({ schemeId: 40066, name: "Synthetic marine" }) });
  it.each(COMPARE_TWO)("%s counts all the pairs by what differs, and says that a pair is not the same rule", async (name, args) => {
    const rows = Array.from({ length: 900 }, (_, n) => ({ ...ROWS[0]!, ruleIds: [n + 1, n + 2_001] }));
    const { text } = await compared(name, args, { title: "T", notes: [], counts: "C", pairsThatDifferIn: PAIRS, rows });
    expect(dataOf<{ rows: unknown[] }>(text).rows.length).toBeLessThan(900);
    expect(dataOf(text)).toMatchObject({ pairsThatDifferIn: PAIRS });
    expect(noteOf(text)).toContain("The comparison has 900 pairs, also those that are not on this page: 700 differ in the condition only, 50 in the action only, and 150 in both.");
    expect(noteOf(text)).not.toContain("two rules that match");
  });

  // Insurer 41 includes one endorsement for an answer, and insurer 42 includes another one for the same answer.
  it.each([
    ["the condition", { conditionOnly: 1, actionOnly: 0, conditionAndAction: 0, other: 0 }],
    ["the action", { conditionOnly: 0, actionOnly: 1, conditionAndAction: 0, other: 0 }],
    ["both", { conditionOnly: 0, actionOnly: 0, conditionAndAction: 1, other: 0 }],
    ["another part", { conditionOnly: 0, actionOnly: 0, conditionAndAction: 0, other: 1 }],
  ])("tells the model to give the pairs that differ in %s, and not to say that there are none", async (_name, pairsThatDifferIn) => {
    for (const [name, args] of COMPARE_TWO) {
      const note = noteOf((await compared(name, args, { ...COMPARED.comparison!, pairsThatDifferIn })).text);
      expect(note).toContain("The comparison has 1 pair");
      expect(note).toContain("each side has a rule that the other side does not have");
      expect(note).toContain("do not say that there are none");
      expect(note.includes("1 in another part")).toBe(pairsThatDifferIn.other === 1);
    }
  });

  it("says nothing of pairs when there is none, and names read_rules only for two insurers", async () => {
    for (const [name, args] of [...COMPARE_TWO, ["show_insurer_change", { mode: "run-off", insurer: 41 }]] as const) expect(noteOf((await compared(name, args, COMPARED.comparison)).text)).not.toMatch(/pairsThatDifferIn|The comparison has|there are none|read_rules counts/);
    const [insurers, schemes] = await Promise.all(COMPARE_TWO.map(([name, args]) => compared(name, args, { ...COMPARED.comparison!, pairsThatDifferIn: PAIRS })));
    expect(noteOf(insurers!.text)).toContain("read_rules counts what the rules of each insurer test.");
    expect(noteOf(schemes!.text)).not.toContain("read_rules counts");
  });

  it("gives a long comparison in pages, and says how many rows it holds", async () => {
    const rows = Array.from({ length: 900 }, (_, n) => ({ ...ROWS[1], ruleIds: [n + 1] }));
    const showRules = ok({ ...COMPARED, comparison: { title: "T", notes: [], counts: "C", rows } });
    const first = await run("compare_insurers", { left: 41, right: 42 }, { showRules });
    expect(noteOf(first.text)).toMatch(/This list is not complete\. It has rows 1 to \d+ of 900/);
    expect((await run("compare_insurers", { left: 41, right: 42, from: 901 }, { showRules })).state).toBe("refused");
  });

  it("compares with another scheme only when SchemeServe gives that scheme", async () => {
    const showRules = ok(COMPARED);
    const good = await run("compare_schemes", { schemeId: 40066 }, { showRules }, OPEN, { getScheme: answers({ schemeId: 40066, name: "Synthetic marine" }) });
    expect(good.state).toBe("done");
    expect(noteOf(good.text)).toContain("another master account");
    expect(showRules).toHaveBeenCalledTimes(1);
    expect(showRules).toHaveBeenCalledWith({ kind: "compare-schemes", otherSchemeId: 40066 });
    for (const status of [403, 404]) {
      expect(await run("compare_schemes", { schemeId: 40066 }, { showRules }, OPEN, { getScheme: fails("http", status) })).toMatchObject({ state: "refused", line: "Found no scheme 40066 on dev" });
    }
    expect((await run("compare_schemes", { schemeId: 40066 }, { showRules }, OPEN, { getScheme: fails("http", 500) })).state).toBe("failed");
    expect(showRules).toHaveBeenCalledTimes(1);
  });
});

describe("list_cases", () => {
  it("sets the filters, and gives the counts only", async () => {
    const listCases = ok({ shown: 100, total: 240, notReadable: 2 });
    const outcome = await run("list_cases", { statuses: ["Quotation"], from: "2026-01-01" }, { listCases });
    expect(listCases).toHaveBeenCalledWith({ kind: "list-scheme-cases", statuses: ["Quotation"], from: "2026-01-01" });
    expect(outcome).toMatchObject({ state: "done", line: "Listed the cases of the scheme, created from 1 January 2026: the page shows 100 of 240" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, shown: 100, total: 240, dates: { from: "2026-01-01" } });
    const note = noteOf(outcome.text);
    expect(note).toContain("The page shows 100 of 240 case records.");
    expect(note).toContain("Assist could not read 2 more.");
    expect(note).toContain("The person can see the rows, and you cannot.");
    expect(note).toContain("Do not say that you cannot find a case.");
  });

  it.each([
    [{ from: "2026-12-14", to: "2026-12-20" }, "created from 14 December 2026 to 20 December 2026"],
    [{ dateType: "RenewalDate", from: "2026-12-01" }, "renewal due from 1 December 2026"],
    [{ dateType: "ModifiedLastDate", to: "2026-12-20" }, "last modified up to 20 December 2026"],
    [{ dateType: "InceptionDate", from: "2026-12-01", to: "2026-12-31" }, "inception from 1 December 2026 to 31 December 2026"],
  ])("shows the dates of %j to the person, and gives them to the model", async (dates, words) => {
    const outcome = await run("list_cases", dates, { listCases: ok({ shown: 1, total: 1, notReadable: 0 }) });
    expect(outcome.line).toBe(`Listed the cases of the scheme, ${words}: the page shows 1 of 1`);
    expect(dataOf(outcome.text)).toMatchObject({ dates });
    expect(noteOf(outcome.text)).toContain("Tell the person these dates.");
  });

  it("names the statuses and the types that are set, or says that no filter is set", async () => {
    const note = async (args: unknown) => noteOf((await run("list_cases", args, { listCases: ok({ shown: 1, total: 1, notReadable: 0 }) })).text);
    expect(await note({})).toContain("No filter is set, so the list has the cases of each status, type, and date.");
    expect(await note({ statuses: ["Quotation", "On Cover"] })).toContain("The filters that are set: status Quotation or On Cover. No other filter is set.");
    expect(await note({ types: ["Renewal"], from: "2026-12-14" })).toContain("The filters that are set: type Renewal, created from 14 December 2026. No other filter is set.");
  });

  it("clears the filters with no argument, and refuses a wrong one", async () => {
    const listCases = ok({ shown: 0, total: 0, notReadable: 0 });
    await run("list_cases", {}, { listCases });
    expect(listCases).toHaveBeenCalledWith({ kind: "list-scheme-cases" });
    for (const args of [{ statuses: [] }, { statuses: ["Lost"] }, { from: "1 May" }, { client: "Priya" }]) expect((await run("list_cases", args, { listCases })).state).toBe("refused");
    expect(listCases).toHaveBeenCalledTimes(1);
  });
});

describe("search_clients", () => {
  const args = { text: "Priya Exampleton" };

  it("gives the counts only, and tells the person what was searched", async () => {
    const searchClients = ok({ shown: 3, total: 3, notReadable: 0 });
    const outcome = await run("search_clients", args, { searchClients }, { environment: "dev" });
    expect(searchClients).toHaveBeenCalledWith("Priya Exampleton");
    expect(outcome).toMatchObject({ state: "done", line: "Searched the clients for “Priya Exampleton”: the page shows 3 of 3" });
    expect(dataOf(outcome.text)).toEqual({ shown: 3, total: 3 });
    expect(noteOf(outcome.text)).toContain("must open the case");
    expect(outcome.text).not.toContain("Priya");
  });

  it("is always refused with hidden personal data, also for a text that code does not know", async () => {
    const searchClients = ok({ shown: 3, total: 3, notReadable: 0 });
    const outcome = await run("search_clients", { text: "Unknown Person" }, { searchClients }, { environment: "dev", hide: true });
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toContain('"Hide personal data" is on');
    expect(outcome.text).not.toContain("Unknown Person");
    expect(searchClients).not.toHaveBeenCalled();
  });

  it("offers the search of the page first when the scheme is off, because the search needs no scheme", async () => {
    const outcome = await run("search_clients", args, {}, { ...OPEN, shares: { scheme: 0, case: 0, submission: 0 } });
    expect(outcome.state).toBe("refused");
    const [tab, control] = [outcome.text.indexOf('the tab "Client name" of "Open or find"'), outcome.text.indexOf('"Open scheme"')];
    expect(tab).toBeGreaterThan(-1);
    expect(control).toBeGreaterThan(tab);
  });
});

describe("open_case", () => {
  it("opens the case, and says that the person must share it", async () => {
    const openCase = ok({ schemeId: 40001 });
    const outcome = await run("open_case", { caseId: "620001" }, { openCase }, { environment: "dev" });
    expect(openCase).toHaveBeenCalledWith(620001);
    expect(outcome).toMatchObject({ state: "done", line: "Opened case 620001" });
    expect(outcome.text).toContain('turn on "Open case"');
    expect(outcome.text).not.toContain("40001");
  });

  // An answer of "done" for one id only would say which case is open.
  it("says the same for each id while a case is open and off, and only that the person can turn it on", async () => {
    const openCase = ok({ schemeId: 40001 });
    const state = { ...OPEN, openCase: CASE, openBlocked: "A case is open.", shares: { scheme: 1, case: 0, submission: 0 } };
    const [same, other] = [await run("open_case", { caseId: CASE.caseId }, { openCase }, state), await run("open_case", { caseId: 620777 }, { openCase }, state)];
    expect(same).toMatchObject({ state: "refused" });
    expect(same).toEqual(other);
    expect(same.text).toContain('The person can turn on "Open case"');
    expect(await run("open_case", { caseId: CASE.caseId }, { openCase }, { ...state, shares: { scheme: 1, case: 2, submission: 0 } })).toMatchObject({ state: "done" });
    expect(openCase).not.toHaveBeenCalled();
  });

  it("does not open a case over work that the open drops", async () => {
    const openCase = ok({ schemeId: 40001 });
    expect(await run("open_case", { caseId: 620001 }, { openCase }, { ...OPEN, openBlocked: "Made-up reason." })).toMatchObject({ state: "refused", line: "Made-up reason." });
    expect(openCase).not.toHaveBeenCalled();
  });
});

describe("open_panel", () => {
  it("opens a panel, and says that the person presses its buttons", async () => {
    const openPanel = ok({ panel: "export" as const });
    const outcome = await run("open_panel", { panel: "export" }, { openPanel });
    expect(outcome).toMatchObject({ state: "done", line: "Opened the export" });
    expect(outcome.text).toContain("You cannot press a button of it.");
    expect((await run("open_panel", { panel: "usage" }, { openPanel })).state).toBe("refused");
  });

  it("says that the validation check runs by itself after the person adds a submission", async () => {
    const outcome = await run("open_panel", { panel: "submission" }, { openPanel: ok({ panel: "submission" as const }) });
    // The drop of the panel starts the load (onSubmission in ui/ingest/IngestColumn.tsx), so the check does not wait.
    expect(outcome.text).toContain("When the person adds a file or a text there, the first validation check runs by itself after the load, also with open decisions. After that, a check runs by itself after a change, when no decision is open. Each check stores a copy of the request in SchemeServe.");
    // The panel can show a load that the chat started, and opening it starts no load.
    expect(outcome.text).not.toMatch(/chat started|Check now|starts this load/);
  });
});

describe("a view that does not open", () => {
  const CALLS: [string, unknown, keyof ChatViews][] = [
    ["show_rules", {}, "showRules"],
    ["show_rule", { ruleId: 1 }, "showRules"],
    ["compare_insurers", { left: 41, right: 42 }, "showRules"],
    ["list_cases", {}, "listCases"],
    ["search_clients", { text: "made-up" }, "searchClients"],
    ["open_panel", { panel: "export" }, "openPanel"],
  ];

  it.each(CALLS)("%s gives the reason of the page, and the kind of a failed read", async (name, args, port) => {
    expect(await run(name, args, { [port]: async () => ({ ok: false, refused: "Made-up reason." }) })).toMatchObject({ state: "refused", line: "Made-up reason." });
    expect(await run(name, args, { [port]: async () => ({ ok: false, what: "Made-up failure.", failure: { kind: "http", status: 500 } }) })).toMatchObject({ state: "failed", line: "Made-up failure.", failure: { kind: "http", status: 500 } });
  });

  it.each(CALLS)("%s does not run while the view must stay", async (name, args, port) => {
    const view = vi.fn();
    expect(await run(name, args, { [port]: view }, { ...OPEN, viewBlocked: "A made-up build is open." })).toMatchObject({ state: "refused", line: "A made-up build is open." });
    expect(view).not.toHaveBeenCalled();
  });
});
