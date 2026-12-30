import schemeRules from "./fixtures/rules/scheme-rules.json";
import { rawRule, validSet } from "./chat-reads";
import type { ReadResult } from "../src/domain/chat/tool";
import { notesTable } from "../src/domain/notes/table";
import type { Note } from "../src/domain/notes/note";
import type { FactKind, FactOf, FactReads, SchemeFacts } from "../src/domain/scheme-doc/types";

// The reads for the scheme facts (slice 13 Task 30). Every name and value is made up.

export const ok = <T>(data: T) => ({ ok: true, data }) as const;
export const http = (status: number) => ({ ok: false, kind: "http", status }) as const;

export const noteFor = (kind: Note["item"]["kind"], id: string, text = `Made-up reason for ${kind} ${id}`): Note => ({
  item: { kind, id },
  name: id,
  text,
  author: "synthetic.author",
  savedAt: "2026-12-24T10:15Z",
});

export function notesLookup(...notes: Note[]) {
  const made = notesTable(notes);
  if (!made.ok) throw new Error("The notes do not make a table.");
  return ok({ lookup: made.table });
}

export const endorsement = (id: number, insurerId: unknown = 0, over: Record<string, unknown> = {}) => ({
  endorsementLibId: id,
  schemeId: 40001,
  insurerId,
  title: `Synthetic wording ${id}`,
  body: `<p>Body &amp; text ${id}</p>`,
  type: "Conditions",
  identifier: `SYN${id}`,
  ...over,
});

export const template = (documentTemplateId: number, insurerId = 0) => ({ documentTemplateId, name: `Synthetic schedule ${documentTemplateId}`, insurerId });

export const ratingEntry = (ratingId: number, insurerId: number | null = 41, over = {}) => ({ ratingId, insurerId, riskGroupId: null, recordType: "FirstPremium", ...over });

type Item = { name: string; parameter?: string; value?: string; columnIndex?: number };
export const rawRating = (ratingId: number, conditions: Item[], actions: Item[], over = {}) => ({
  ratingId,
  schemeId: 40001,
  insurerId: 41,
  riskGroupId: 0,
  recordType: "FirstPremium",
  isMainRiskGroup: true,
  tables: [{ runIndex: 0, rows: [{ conditions: conditions.map((item) => ({ columnIndex: 0, ...item })), actions: actions.map((item) => ({ columnIndex: 1, ...item })) }] }],
  ...over,
});

export const refer = (id: number, insurerId = 0, over = {}) =>
  rawRule(id, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Retail" }], [{ type: "Refer", values: { AuthLevel: "2", Reason: "Made-up reason" } }], { insurerId, ...over });

// A read of a scheme in which every list was read.
export function readsWith(over: Partial<FactReads> = {}): FactReads {
  return {
    scheme: { schemeId: 40001, name: "Synthetic shops", version: "saved" },
    environment: "dev",
    readAt: "2026-12-24T10:00:00.000Z",
    questionSet: ok(validSet()),
    publishedSet: ok(validSet()),
    rules: ok(schemeRules),
    insurers: ok([{ insurerId: 5, name: "Synthetic Fire" }, { insurerId: 41, name: "Synthetic Mutual" }]),
    otherInsurers: new Map(),
    endorsements: ok({ items: [endorsement(1), endorsement(2, 41)], reported: 2 }),
    documents: ok({ items: [template(7), template(8, 5)], reported: 2 }),
    lookups: ok([]),
    ratings: ok([ratingEntry(901)]),
    ratingRecords: new Map<number, ReadResult<unknown>>([[901, ok(rawRating(901, [{ name: "Answer", parameter: "ShopType", value: "Retail" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }]))]]),
    riskGroups: ok([]),
    notes: ok({ lookup: null }),
    ...over,
  };
}

export const ofKind = <Kind extends FactKind>(result: SchemeFacts, kind: Kind): FactOf<Kind>[] => result.facts.filter((fact) => fact.kind === kind) as FactOf<Kind>[];
