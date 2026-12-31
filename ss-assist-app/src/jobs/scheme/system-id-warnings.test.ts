import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { question, validSet } from "../../../test/question-set-builder";
import { openCookieSession } from "../../client/cookie-session";
import { fakeAccessToken } from "../../../test/fake-fetch";
import { curatedContext } from "../../domain/change/context";
import type { ChangeSystemId, OneChange } from "../../domain/change/one-change";
import type { OutsideReads, PlaceRead } from "../../domain/change/system-id-references";
import type { Issue } from "../../domain/proposal";
import type { QuestionSet } from "../../domain/question-set/types";
import { validateProposal } from "../../domain/validate-proposal";
import { buildSchemeEditProposal, withLookups, type EditBase, type OpenBase } from "./scheme-edit-proposal";
import { buildSchemeProposal, schemeHidden } from "./useOpenScheme";
import { systemIdWarnings, WARNING_IDS } from "./system-id-warnings";

// Slice 15 Task 14: the warnings of a system id change. Spec: docs/specs/doing/slice-15-system-id-change.md, "Warnings".
// A warning shows when it applies, and it does not block sign-off. All names are synthetic.

const rename = (formName: string, newName: string): ChangeSystemId => ({ op: "change-system-id", formName, newName });

function withQuestions(...names: string[]): QuestionSet {
  const set = validSet();
  set.questionPages[0].questions.push(...names.map((name) => question(name)));
  return set;
}

function ids(issues: readonly Issue[]): string[] {
  return issues.map((issue) => issue.id);
}

// The ids of the system id warnings in the issues, in their order.
function warningIds(issues: readonly Issue[]): string[] {
  const known: readonly string[] = Object.values(WARNING_IDS);
  return ids(issues).filter((id) => known.includes(id));
}

function find(issues: readonly Issue[], id: string): Issue {
  const found = issues.find((issue) => issue.id === id);
  if (!found) throw new Error(`No issue ${id}.`);
  return found;
}

describe("schemeHidden", () => {
  it("gives false when the scheme record has no disabled field, because Core leaves out a false value", () => {
    expect(schemeHidden({ schemeId: 55, name: "Synthetic cargo" })).toBe(false);
  });

  it("gives the disabled flag of the scheme record", () => {
    expect(schemeHidden({ schemeId: 55, disabled: true })).toBe(true);
    expect(schemeHidden({ schemeId: 55, disabled: false })).toBe(false);
  });

  it("gives null when the disabled field is not a boolean", () => {
    expect(schemeHidden({ schemeId: 55, disabled: "yes" })).toBeNull();
  });
});

describe("systemIdWarnings: existing cases", () => {
  it("warns on a visible scheme that existing cases keep their answers under the old system id", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "TradingName")], hidden: false });
    const issue = find(issues, WARNING_IDS.existingCases);
    expect(issue.blocking).toBe(false);
    expect(issue.title).toBe("Existing cases keep their answers under the old system id");
    expect(issue.reason).toBe(
      "This scheme is visible, so it can have cases. Assist changes no case. A case keeps its answer under the old system id: ShopName.",
    );
  });

  it("warns with a may text on a hidden scheme, because it can have cases from the time when it was visible", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "TradingName")], hidden: true });
    const issue = find(issues, WARNING_IDS.existingCases);
    expect(issue.blocking).toBe(false);
    expect(issue.reason).toBe(
      "This scheme is hidden. It may have cases from the time when it was visible. Assist changes no case. A case keeps its answer under the old system id: ShopName.",
    );
  });

  it("warns with a may text when Assist did not read if the scheme is visible", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "TradingName")], hidden: null });
    const issue = find(issues, WARNING_IDS.existingCases);
    expect(issue.blocking).toBe(false);
    expect(issue.reason).toBe(
      "Assist did not read if this scheme is visible, so it may have cases. Assist changes no case. A case keeps its answer under the old system id: ShopName.",
    );
  });
});

describe("systemIdWarnings: Acturis", () => {
  it("warns on a scheme with the Acturis questions, and names only the changes with an Acturis section name", () => {
    const set = withQuestions("ActurisReference", "ActurisRFQId");
    const issues = systemIdWarnings({ set, changes: [rename("ShopName", "ShopFrontName"), rename("ShopType", "Kind"), rename("ShopKind", "StockKind")], hidden: true });
    const issue = find(issues, WARNING_IDS.acturis);
    expect(issue.blocking).toBe(false);
    expect(issue.title).toBe("Acturis: a changed system id can break the Acturis name match");
    expect(issue.reason).toBe(
      "This scheme has Acturis pages, because it has the question ActurisReference or ActurisRFQId. " +
        "Acturis finds each question by a part of its system id. Assist does not change the Acturis match. " +
        "After the change, Acturis can find no question, or a different question.\n" +
        "System ids with an Acturis section name: ShopName to ShopFrontName, ShopKind to StockKind",
    );
  });

  it("finds the Acturis question with a different case", () => {
    const set = withQuestions("acturisrfqid");
    const issue = find(systemIdWarnings({ set, changes: [rename("ShopName", "ShopFrontName")], hidden: true }), WARNING_IDS.acturis);
    expect(issue.title).toBe("Acturis: a changed system id can break the Acturis name match");
  });

  it("gives no Acturis warning on a scheme with the Acturis questions when no system id holds an Acturis section name", () => {
    const set = withQuestions("ActurisReference");
    expect(ids(systemIdWarnings({ set, changes: [rename("ShopName", "TradingName")], hidden: true }))).not.toContain(WARNING_IDS.acturis);
  });

  it("warns with a may text when a system id holds an Acturis section name on a scheme with no Acturis question", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "ShopFrontName"), rename("ShopType", "Kind")], hidden: true });
    const issue = find(issues, WARNING_IDS.acturis);
    expect(issue.blocking).toBe(false);
    expect(issue.title).toBe("Acturis: a changed system id may break the Acturis name match");
    expect(issue.reason).toBe(
      "Assist cannot tell if this scheme has Acturis pages. Acturis finds each question by a part of its system id. " +
        "If this scheme has Acturis pages, Acturis may find no question, or a different question, after the change.\n" +
        "System ids with an Acturis section name: ShopName to ShopFrontName",
    );
  });

  it("gives no Acturis warning when the scheme has no Acturis question and no system id holds an Acturis section name", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "TradingName")], hidden: true });
    expect(ids(issues)).not.toContain(WARNING_IDS.acturis);
  });
});

describe("systemIdWarnings: report columns", () => {
  it("warns for each change that report columns that name the old system id do not change", () => {
    const issues = systemIdWarnings({ set: validSet(), changes: [rename("ShopName", "TradingName"), rename("ShopType", "Kind")], hidden: true });
    const issue = find(issues, WARNING_IDS.reportColumns);
    expect(issue.blocking).toBe(false);
    expect(issue.title).toBe("Report columns that name an old system id do not change");
    expect(issue.reason).toBe(
      "Report columns belong to the account, not to the scheme. Assist does not read them, so it cannot find the columns that name an old system id. " +
        "Assist does not change a report column. Examine the report columns for each old system id: ShopName, ShopType.",
    );
  });

  it("names a column system id with its question", () => {
    const change: ChangeSystemId = { op: "change-system-id", formName: "StockItems", column: "Description", newName: "Detail" };
    const issues = systemIdWarnings({ set: validSet(), changes: [change], hidden: true });
    expect(find(issues, WARNING_IDS.reportColumns).reason).toContain("Examine the report columns for each old system id: StockItems_Description.");
  });
});

// The warnings in the proposal of a system id change. Each place outside the set is read and has no reference, so
// only a warning can stop sign-off.
const READ = <T,>(records: readonly T[]): PlaceRead<T> => ({ status: "read", records });
const noOutside = (): OutsideReads => ({ rules: READ([]), ratings: READ([]), endorsements: READ([]), emailTemplates: READ([]), documentTemplates: READ([]) });

function editBase(overrides: Partial<EditBase> = {}): EditBase {
  return { schemeId: 55, name: "Synthetic cargo", set: validSet(), sources: [], notRead: [], riskGroupsRead: true, raw: undefined, unknownFields: [], lookups: [], ...overrides };
}

function proposalOf(change: OneChange, base: EditBase) {
  const request = "ShopName - Shop => Trading";
  return buildSchemeEditProposal({
    id: "scheme-edit-1",
    identity: { environment: "dev", accountId: 7, readOnly: false },
    request,
    base,
    context: curatedContext(base.set, [], request),
    reply: { change, model: "", durationMs: 0, issues: [] },
    byCode: true,
    outside: noOutside(),
  }).proposal;
}

describe("buildSchemeEditProposal: the system id warnings", () => {
  it("shows the three warnings on a visible scheme with Acturis pages, and the proposal can be signed off", () => {
    const base = editBase({ set: withQuestions("ActurisReference"), schemeHidden: false });
    const proposal = proposalOf(rename("ShopName", "ShopFrontName"), base);
    expect(ids(proposal.action.issues)).toEqual(expect.arrayContaining([WARNING_IDS.existingCases, WARNING_IDS.acturis, WARNING_IDS.reportColumns]));
    expect(proposal.action.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
    expect(proposal.change.steps.length).toBeGreaterThan(0);
  });

  it("shows one of each warning for a group of system id changes", () => {
    const group: OneChange = {
      op: "change-system-ids",
      items: [
        { item: 1, change: rename("ShopName", "Store") },
        { item: 2, change: rename("ShopType", "Kind") },
      ],
    };
    const proposal = proposalOf(group, editBase({ schemeHidden: false }));
    const warnings = warningIds(proposal.action.issues);
    expect(warnings.sort()).toEqual([WARNING_IDS.existingCases, WARNING_IDS.reportColumns].sort());
    expect(find(proposal.action.issues, WARNING_IDS.reportColumns).reason).toContain("ShopName, ShopType.");
    expect(validateProposal(proposal, { readOnly: false })).toEqual([]);
  });

  it("shows the existing cases and report columns warnings on a hidden scheme with no Acturis pages", () => {
    const proposal = proposalOf(rename("ShopName", "TradingName"), editBase({ schemeHidden: true }));
    expect(warningIds(proposal.action.issues)).toEqual([WARNING_IDS.existingCases, WARNING_IDS.reportColumns]);
  });

  it("shows no system id warning for a change of another kind", () => {
    const proposal = proposalOf({ op: "update-question", formName: "ShopName", field: "text", value: "Trading name" }, editBase({ schemeHidden: false }));
    expect(warningIds(proposal.action.issues)).toEqual([]);
  });
});

describe("the scheme hidden flag from the open to the edit base", () => {
  it("keeps the hidden flag of the scheme record in the open scheme", () => {
    const session = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!session.ok) throw new Error("no session");
    const opened = buildSchemeProposal({
      id: "open-1",
      identity: session.session.identity,
      choice: { schemeId: 55, name: "Synthetic cargo", version: "saved" },
      scheme: { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7, disabled: true },
      questionSet: JSON.parse(validRaw),
      readAt: new Date("2026-12-16T10:00:00Z"),
    });
    expect(opened.scheme.hidden).toBe(true);
  });

  it("gives the edit base the hidden flag of the open scheme, and null when the open has no flag", () => {
    const { lookups: _lookups, insurers: _insurers, accountInsurers: _account, ...rest } = editBase();
    const open = (hidden?: boolean | null): OpenBase => ({
      ...rest,
      lookups: Promise.resolve({ ok: true, list: [], readAt: "2026-12-16T10:00:00.000Z" }),
      insurers: Promise.resolve({ status: "failed" }),
      accountInsurers: Promise.resolve({ status: "failed" }),
      scheme: { schemeId: 55, name: "Synthetic cargo", insurerIds: null, openId: "open-1", ...(hidden === undefined ? {} : { hidden }) },
    });
    const read = { ok: true, list: [], readAt: "2026-12-16T10:00:00.000Z" } as const;
    expect(withLookups(open(false), read, "dev").schemeHidden).toBe(false);
    expect(withLookups(open(true), read, "dev").schemeHidden).toBe(true);
    expect(withLookups(open(), read, "dev").schemeHidden).toBeNull();
  });
});
