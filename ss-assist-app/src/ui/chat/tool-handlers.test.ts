import { describe, expect, it, vi } from "vitest";
import { NO_VIEWS, rawRule } from "../../../test/chat-reads";
import type { ApiClient } from "../../client/api";
import { parseRules } from "../../domain/rules/parse";
import type { FindResults } from "../../jobs/find/useFind";
import { insurerChangeComparison, insurerComparison, schemeComparison, type RulesComparison } from "../../jobs/rules/request-text";
import type { RulesData } from "../../jobs/rules/useRules";
import { chatViews, comparedRules, guardViews, VIEW_TEXT, type ChatPage } from "./tool-handlers";

// The parts of the view actions that the test of the whole app does not reach (chat-views.test.tsx). All names are made up.

const CLIENT = {} as ApiClient;

const line = (ruleId: number) => ({ ruleId, canOpen: true, words: [], raw: ["Made-up raw text"], recordType: "All", reason: null });
const COMPARISON: RulesComparison = {
  kind: "compare",
  equalCounts: [1, 1],
  title: "Compare A and B",
  notes: ["Made-up note."],
  reply: "Made-up reply.",
  summary: ["A: 1 the same."],
  sideNames: ["A", "B"],
  pairs: [
    {
      words: [],
      status: "Quotation",
      recordType: "All",
      left: { ruleId: 1, canOpen: true },
      right: { ruleId: 2, canOpen: true },
      differences: ["Condition", "Condition"].map((label) => ({ label, left: { lines: [], raw: "Password: Made-up-1", literal: false }, right: { lines: [], raw: "", literal: false } })),
    },
  ],
  lists: [
    { heading: "Only under A", note: "Made-up reason.", count: 1, statuses: [{ status: "Quotation", lines: [line(3)] }] },
    { heading: "Only under B", note: null, count: 0, statuses: [] },
  ],
  same: { heading: "The same under both", lines: [line(4)] },
};

// The model read "Only under Synthetic Mutual: 0" as "none", while each rule had another condition or action (E7, 2026-12-25).
const PAGE_WORDS = /\bonly (?:under|in)\b|no match|in a value|with another value/i;

describe("a comparison for the model", () => {
  it("has ids and names of parts, and no value of a rule", () => {
    const compared = comparedRules(COMPARISON);
    expect(compared).toEqual({
      title: "Compare A and B",
      counts: {
        sides: [
          { side: "A", rulesThatTheOtherSideDoesNotHave: 2, ofThese: { similarRuleDiffers: { rules: 1, conditionOnly: 1, actionOnly: 0, conditionAndAction: 0 }, notPaired: 1 }, equalRules: 1 },
          { side: "B", rulesThatTheOtherSideDoesNotHave: 1, ofThese: { similarRuleDiffers: { rules: 1, conditionOnly: 1, actionOnly: 0, conditionAndAction: 0 }, notPaired: 0 }, equalRules: 1 },
        ],
      },
      notes: ["Made-up note.", "Made-up reason."],
      rows: [
        { group: "Similar, not equal", status: "Quotation", recordType: "All", ruleIds: [1, 2], differs: ["Condition"] },
        { group: "Not paired", side: "A", status: "Quotation", recordType: "All", ruleIds: [3] },
      ],
    });
    expect(JSON.stringify(compared)).not.toContain("Made-up-1");
    expect(JSON.stringify(compared)).not.toMatch(PAGE_WORDS);
  });

  it("counts the similar rules by the part that differs", () => {
    const [pair] = COMPARISON.pairs;
    const pairOf = (...labels: string[]) => ({ ...pair!, differences: labels.map((label) => ({ ...pair!.differences[0]!, label })) });
    const pairs = [pairOf("Condition"), pairOf("Condition", "Condition"), pairOf("Action Refer"), pairOf("Condition", "Action Refer"), pairOf()];
    expect(comparedRules({ ...COMPARISON, pairs }).counts).toMatchObject({ sides: [{ rulesThatTheOtherSideDoesNotHave: 6, ofThese: { similarRuleDiffers: { rules: 5, conditionOnly: 2, actionOnly: 1, conditionAndAction: 1, other: 1 } } }, {}] });
  });
});

describe("the comparisons of the page, for the model", () => {
  const NAMES = new Map([[41, "Synthetic Mutual"], [42, "Example Re"]]);
  const ruleOf = (id: number, insurerId: number, roof: string, reason: string) => rawRule(id, [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: roof }], [{ type: "Refer", values: { Reason: reason } }], { insurerId });
  const always = (id: number, insurerId: number) => rawRule(id, [{ type: "Always Run" }], [{ type: "Decline" }], { insurerId });
  const { rules } = parseRules([
    ruleOf(1, 41, "Flat", "a"), ruleOf(2, 42, "Flat", "a"), ruleOf(3, 42, "Flat", "a"), // equal, with two on one side
    ruleOf(4, 41, "Tile", "b"), ruleOf(5, 42, "Tile", "c"), // the action differs
    always(6, 41), // no similar rule
  ]);
  const texts = new Map<string, string>();
  const LACKS = { rules: 2, similar: { rules: 1, conditionOnly: 0, actionOnly: 1, conditionAndAction: 0 } };

  it("give the rules that the other insurer does not have as one count, with its parts", () => {
    const compared = comparedRules(insurerComparison(rules, 41, 42, NAMES, texts));
    expect(compared.counts).toEqual({
      sides: [
        { side: "Synthetic Mutual", rulesThatTheOtherSideDoesNotHave: LACKS.rules, ofThese: { similarRuleDiffers: LACKS.similar, notPaired: 1 }, equalRules: 1 },
        { side: "Example Re", rulesThatTheOtherSideDoesNotHave: 1, ofThese: { similarRuleDiffers: LACKS.similar, notPaired: 0 }, equalRules: 2 },
      ],
    });
    expect(JSON.stringify(compared)).not.toMatch(PAGE_WORDS);
  });

  it("say that a rule is not paired, and not that no rule is similar", () => {
    // Each roof of insurer 41 is another one, and insurer 42 has one rule on the roof. That rule looks at the same question as all three.
    const { rules: roofs } = parseRules([ruleOf(1, 41, "Flat", "a"), ruleOf(2, 41, "Tile", "a"), ruleOf(3, 41, "Slate", "a"), ruleOf(4, 42, "Thatched", "a")]);
    const compared = comparedRules(insurerComparison(roofs, 41, 42, NAMES, texts));
    expect(compared.counts).toMatchObject({ sides: [{ rulesThatTheOtherSideDoesNotHave: 3, ofThese: { similarRuleDiffers: { rules: 1 }, notPaired: 2 } }, { rulesThatTheOtherSideDoesNotHave: 1, ofThese: { notPaired: 0 } }] });
    expect(compared.rows[0]!.ruleIds[1]).toBe(4);
    expect(JSON.stringify(compared)).not.toMatch(/no ?similar/i);
  });

  it("agree with the list of a new insurer, which has the same rules", () => {
    const compared = comparedRules(insurerChangeComparison(rules, { mode: "add", from: 41, to: 42 }, NAMES, texts));
    expect(compared.counts).toEqual({ rulesThatTheNewInsurerDoesNotHave: 2, ofThese: { similarRuleDiffers: { rules: 1 }, notPaired: 1 } });
    expect(compared.rows).toEqual([
      expect.objectContaining({ group: "Similar, not equal", ruleIds: [4, 5] }),
      expect.objectContaining({ group: "Not paired", ruleIds: [6] }),
    ]);
    expect(JSON.stringify(compared)).not.toMatch(PAGE_WORDS);
  });

  it("give the rules that a run-off touches", () => {
    const compared = comparedRules(insurerChangeComparison(rules, { mode: "run-off", from: 42 }, NAMES, texts));
    expect(compared.counts).toEqual({ rulesThatTheRunOffTouches: 3 });
    expect(compared.rows.map(({ group }) => group)).toEqual(Array(3).fill("Touched by the run-off"));
  });

  it("give the two schemes as the two sides", () => {
    const compared = comparedRules(schemeComparison("Synthetic homes", rules, 40066, rules.slice(0, 5), 0, texts));
    expect(compared.counts).toMatchObject({ sides: [{ side: "Synthetic homes", rulesThatTheOtherSideDoesNotHave: 1, ofThese: { notPaired: 1 }, equalRules: 5 }, { side: "scheme 40066", rulesThatTheOtherSideDoesNotHave: 0, equalRules: 5 }] });
    expect(compared.rows).toEqual([expect.objectContaining({ group: "Not paired", side: "Synthetic homes", ruleIds: [6] })]);
    expect(JSON.stringify(compared)).not.toMatch(PAGE_WORDS);
  });
});

describe("a view after the person changed the source", () => {
  it("does not open", async () => {
    const showRules = vi.fn(NO_VIEWS.showRules);
    const views = guardViews({ ...NO_VIEWS, showRules }, () => false);
    expect(await views.showRules({ kind: "filter" })).toEqual({ ok: false, refused: VIEW_TEXT.sharing });
    expect(await views.openScheme({ schemeId: 1, name: "", version: "saved" })).toBe(false);
    expect(showRules).not.toHaveBeenCalled();
  });
});

describe("a call that cannot go on", () => {
  const pageWith = (parts: Partial<ChatPage>) => ({ blocked: () => undefined, closeFind: () => {}, view: "find", showFind: () => true, ...parts }) as unknown as ChatPage;
  const viewsOf = (page: () => ChatPage, isCurrent = () => true) => chatViews(page, CLIENT, new AbortController().signal, isCurrent, () => []);

  it("reads the block of the page again at the moment of the action", async () => {
    const showFind = vi.fn(() => true);
    const views = viewsOf(() => pageWith({ blocked: () => "Made-up reason.", showFind }));
    for (const call of [views.showRules({ kind: "filter" }), views.compareVersions("saved", "published"), views.listCases({ kind: "list-scheme-cases" }), views.findCases("made-up"), views.openPanel("export")]) {
      expect(await call).toEqual({ ok: false, refused: "Made-up reason." });
    }
    expect(showFind).not.toHaveBeenCalled();
  });

  it("gives the counts of each search, and nothing when another search replaced it", async () => {
    const listed = { kind: "listed", schemes: [], cases: [{}, {}], notes: ["A made-up name"], more: true } as unknown as FindResults["client"];
    const failed = { kind: "failed", text: "Made-up failure.", canRetry: true } as const;
    const viewsWith = (results: FindResults | undefined) => viewsOf(() => pageWith({ findFor: async () => results })).findCases("made-up");
    expect(await viewsWith({ client: listed, agent: failed })).toEqual({ ok: true, data: { client: { found: 2, more: true }, agent: "failed" } });
    expect(await viewsWith({ client: failed, agent: failed })).toEqual({ ok: false, what: VIEW_TEXT.searchFailed, failure: { kind: "not-read" } });
    expect(await viewsWith(undefined)).toEqual({ ok: false, refused: VIEW_TEXT.left });
  });

  it("closes a search that the chat opened before it shows another thing, and not before a search", async () => {
    const closeFind = vi.fn();
    const views = viewsOf(() => pageWith({ blocked: () => "Made-up reason.", closeFind }));
    await views.findCases("made-up");
    expect(closeFind).not.toHaveBeenCalled();
    await views.openPanel("export");
    expect(closeFind).toHaveBeenCalledTimes(1);
  });

  it("ends the wait for a list when the turn ends", async () => {
    const views = viewsOf(
      () => pageWith({ scheme: { schemeId: 1 } as ChatPage["scheme"], caseList: { state: { kind: "none" }, show: async () => false, datesReversed: false } }),
      () => false,
    );
    expect(await views.listCases({ kind: "list-scheme-cases" })).toEqual({ ok: false, refused: VIEW_TEXT.left });
  });
});

describe("the rules view for a tool", () => {
  const DATA = { scheme: { openId: "open-1", schemeId: 1 }, rules: [], total: 0, insurerNames: new Map(), questionTexts: new Map() } as unknown as RulesData;
  const STATE = { text: "Zelda Quibbleton", groupBy: "status", show: "both", insurer: 41, recordType: null, status: null, showRaw: false };
  const pageOn = (view: string) =>
    ({
      environment: "dev",
      blocked: () => undefined,
      closeFind: () => {},
      view,
      scheme: { openId: "open-1", schemeId: 1 },
      rules: { data: DATA, open: async () => true },
      requests: { apply: async () => ({ kind: "applied", reply: "", view: { state: STATE, count: 1 } }), showTest: () => {} },
    }) as unknown as ChatPage;
  const viewsOn = (page: ChatPage) => chatViews(() => page, CLIENT, new AbortController().signal, () => true, () => []);

  it("gives the search text only when the call set it", async () => {
    const views = viewsOn(pageOn("rules"));
    const other = await views.showRules({ kind: "filter", show: "both" });
    expect(other).toMatchObject({ ok: true, data: { ownText: true } });
    expect(JSON.stringify(other)).not.toContain("Quibbleton");
    const own = await views.showRules({ kind: "filter", text: "Zelda Quibbleton" });
    expect(own).toMatchObject({ ok: true, data: { filters: { text: "Zelda Quibbleton" } } });
    expect(own.ok && own.data).not.toHaveProperty("ownText");
  });
});

// Slice 13 Task 17.
describe("a status that the signed-in user cannot set", () => {
  const CASE = { openId: "open-1", caseId: 620001 } as ChatPage["openCase"];
  const wanted = { status: "Lapsed", words: ["Lapse it"], message: 1 } as const;
  const setUp = (statusRefusal: ChatPage["statusRefusal"]) => {
    const calls = { pickStatus: vi.fn(), openCaseById: vi.fn(async () => CASE) };
    const page = { blocked: () => undefined, closeFind: () => {}, openCase: CASE, statusRefusal, ...calls } as unknown as ChatPage;
    return { ...calls, views: chatViews(() => page, CLIENT, new AbortController().signal, () => true, () => []) };
  };

  it("gives the reason of the access group, and reads no case", async () => {
    const { views, pickStatus, openCaseById } = setUp(() => "Made-up reason of the group.");
    expect(await views.proposeStatus({ ...wanted, caseId: 620002 })).toEqual({ ok: false, refused: "Made-up reason of the group." });
    expect([...pickStatus.mock.calls, ...openCaseById.mock.calls]).toEqual([]);
  });

  // The reason holds the status of the record, and the person can share no case with the chat.
  it("shows the reason of the record to the person, gives none of it to the model, and opens no proposal", async () => {
    const { views, pickStatus } = setUp((_status, openCase) => (openCase ? "This case is Lapsed." : undefined));
    const shown = await views.proposeStatus(wanted);
    expect(shown).toMatchObject({ ok: false, line: "This case is Lapsed." });
    expect("refused" in shown && shown.refused).toMatch(/administrator/);
    expect("refused" in shown && shown.refused).not.toContain("Lapsed");
    expect(pickStatus).not.toHaveBeenCalled();
  });
});
