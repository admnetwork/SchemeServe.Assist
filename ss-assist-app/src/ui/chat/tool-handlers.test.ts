import { describe, expect, it, vi } from "vitest";
import { NO_VIEWS } from "../../../test/chat-reads";
import type { ApiClient } from "../../client/api";
import type { RulesComparison } from "../rules/request-text";
import type { RulesData } from "../rules/useRules";
import { chatViews, comparedRules, guardViews, VIEW_TEXT, type ChatPage } from "./tool-handlers";

// The parts of the view actions that the test of the whole app does not reach (chat-views.test.tsx). All names are made up.

const CLIENT = {} as ApiClient;

const line = (ruleId: number) => ({ ruleId, canOpen: true, words: [], raw: ["Made-up raw text"], recordType: "All", reason: null });
const COMPARISON: RulesComparison = {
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
  lists: [{ heading: "Only under A", note: "Made-up reason.", count: 1, statuses: [{ status: "Quotation", lines: [line(3)] }] }],
  same: { heading: "The same under both", lines: [line(4)] },
};

describe("a comparison for the model", () => {
  it("has ids and names of parts, and no value of a rule", () => {
    const rows = comparedRules(COMPARISON);
    expect(rows).toEqual({
      title: "Compare A and B",
      notes: ["Made-up note.", "Made-up reason."],
      counts: "A: 1 the same. Only under A: 1. The same under both: 1.",
      pairsThatDifferIn: { conditionOnly: 1, actionOnly: 0, conditionAndAction: 0, other: 0 },
      rows: [
        { group: "Differs in a value", status: "Quotation", recordType: "All", ruleIds: [1, 2], differs: ["Condition"] },
        { group: "Only under A", status: "Quotation", recordType: "All", ruleIds: [3] },
      ],
    });
    expect(JSON.stringify(rows)).not.toContain("Made-up-1");
  });
});

describe("the counts of the pairs of a comparison", () => {
  const [pair] = COMPARISON.pairs;
  const pairOf = (...labels: string[]) => ({ ...pair!, differences: labels.map((label) => ({ ...pair!.differences[0]!, label })) });

  it("come from code, by the part that differs", () => {
    const pairs = [pairOf("Condition"), pairOf("Condition", "Condition"), pairOf("Action Refer"), pairOf("Condition", "Action Refer"), pairOf()];
    expect(comparedRules({ ...COMPARISON, pairs }).pairsThatDifferIn).toEqual({ conditionOnly: 2, actionOnly: 1, conditionAndAction: 1, other: 1 });
  });

  it("are absent with no pair", () => {
    expect(comparedRules({ ...COMPARISON, pairs: [] })).not.toHaveProperty("pairsThatDifferIn");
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
  const pageWith = (parts: Partial<ChatPage>) => ({ blocked: () => undefined, view: "find", showFind: () => true, ...parts }) as unknown as ChatPage;
  const viewsOf = (page: () => ChatPage, isCurrent = () => true) => chatViews(page, CLIENT, new AbortController().signal, isCurrent, () => []);

  it("reads the block of the page again at the moment of the action", async () => {
    const showFind = vi.fn(() => true);
    const views = viewsOf(() => pageWith({ blocked: () => "Made-up reason.", showFind }));
    for (const call of [views.showRules({ kind: "filter" }), views.compareVersions("saved", "published"), views.listCases({ kind: "list-scheme-cases" }), views.searchClients("made-up"), views.openPanel("export")]) {
      expect(await call).toEqual({ ok: false, refused: "Made-up reason." });
    }
    expect(showFind).not.toHaveBeenCalled();
  });

  it("ends the wait for a search when the person searches for another text", async () => {
    const search: ChatPage["clientSearch"]["state"]["search"] = { kind: "listed", query: "another text", clients: [], total: 0, problems: 0, more: false, readAt: "" };
    const views = viewsOf(() => pageWith({ clientSearch: { state: { revision: 1, search, picked: null }, searchFor: async () => false } }));
    expect(await views.searchClients("made-up")).toEqual({ ok: false, refused: VIEW_TEXT.left });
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
    const page = { blocked: () => undefined, openCase: CASE, statusRefusal, ...calls } as unknown as ChatPage;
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
