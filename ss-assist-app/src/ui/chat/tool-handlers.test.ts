import { describe, expect, it, vi } from "vitest";
import { NO_VIEWS } from "../../../test/chat-reads";
import type { ApiClient } from "../../client/api";
import type { RulesComparison } from "../rules/request-text";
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
      rows: [
        { group: "Differs in a value", status: "Quotation", recordType: "All", ruleIds: [1, 2], differs: ["Condition"] },
        { group: "Only under A", status: "Quotation", recordType: "All", ruleIds: [3] },
      ],
    });
    expect(JSON.stringify(rows)).not.toContain("Made-up-1");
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
  const viewsOf = (page: () => ChatPage, isCurrent = () => true) => chatViews(page, CLIENT, new AbortController().signal, isCurrent);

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
