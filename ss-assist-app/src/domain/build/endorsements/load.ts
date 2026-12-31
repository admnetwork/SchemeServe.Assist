import { hasTwinPair, stem } from "../../checks/rules/missing-manual-twin";
import { coverageOf, type Coverage, type UnitRecord, type UnitState } from "../coverage";
import { ANY_INSURER, checkIdentifier, checkTitle, parseType, READ_TEXT, type EndorsementType, type ReadEndorsementFile } from "./file";

// The review of an endorsement load. Spec: docs/specs/doing/slice-11-build-from-specification.md, "Load".
// Plan: Task 3. Pure code: no read and no write.
//
// Each section of the file is one unit. Each unit gets one state for coverage (coverage.ts):
// - built: the section is new, and the write of Task 4 creates it.
// - not built: the scheme already holds the identifier for the same insurer, or the person left the section out with
//   a reason.
// - failed: the section is unreadable, an edit of the person is not valid, the same identifier and insurer are on more
//   than one row to create, or the insurer does not map to one insurer of the scheme.
// A failed unit blocks the write until the person fixes it or leaves it out.
//
// The insurer of a section is a name. It maps only to an insurer of the target scheme, by exact name. "Any insurer"
// maps to 0. So each endorsement to create holds target ids only. The identifier compare is exact, as the lost-save
// guard of the slice 7 import steps compare it (src/jobs/import/import-steps.ts).
//
// The key of a row is its identifier and its target insurer id (Nic, 2026-12-04), as in that guard. One code can have a
// row for each insurer of a panel scheme. The insurer id is the mapped id, or the id that the person chose.
// An edited identifier or title is trimmed. The file read keeps the spaces of a title on purpose, for the round trip.

export type TargetInsurer = { id: number; name: string };

// The target of the load, from the reads of this session: the identifier and the insurer id of each endorsement of the
// scheme's library, and the insurers of the scheme.
export type LibraryKey = { identifier: string | null; insurerId: number | null };
export type LoadTarget = { library: readonly LibraryKey[]; insurers: readonly TargetInsurer[] };

// The edits of the person on one row. `leftOut` holds the reason to leave the row out.
export type RowEdit = { identifier?: string; title?: string; type?: string; insurerId?: number; leftOut?: string };

export type RowMark = "new" | "exists" | "left-out" | "duplicate" | "unknown-insurer" | "unreadable" | "invalid";

// `insurer.name` is null for any insurer. `insurer.id` is undefined while the name does not map.
export type LoadRow = {
  unitId: string;
  line: number;
  identifier: string | undefined;
  title: string | undefined;
  type: EndorsementType | undefined;
  insurer: { name: string | null; id: number | undefined } | undefined;
  // The HTML that the write saves.
  body: string | undefined;
  mark: RowMark;
  state: Exclude<UnitState, "merged">;
  reasons: string[];
  warnings: string[];
  edited: boolean;
};

export type EndorsementToCreate = { unitId: string; identifier: string; title: string; type: EndorsementType; insurerId: number; body: string };

export type LoadReview = {
  rows: LoadRow[];
  coverage: Coverage;
  toCreate: EndorsementToCreate[];
  // The problems of the file header. They do not block.
  problems: string[];
  // True when no unit failed and at least one endorsement is to create.
  ready: boolean;
};

export const LOAD_TEXT = {
  exists: "The scheme already has an endorsement with this identifier for this insurer. Assist does not change an endorsement that exists.",
  leftOut: (reason: string) => `Left out: ${reason}`,
  noLeaveReason: "Give a reason to leave this row out.",
  duplicate: (identifier: string, count: number) =>
    `The identifier ${identifier} is on ${count} sections of the file for the same insurer. Change one, or leave a section out.`,
  unknownInsurer: (name: string) => `The scheme has no insurer named "${name}". Choose an insurer of the scheme.`,
  twoInsurers: (name: string, count: number) => `The scheme has ${count} insurers named "${name}". Choose one.`,
  notSchemeInsurer: "The chosen insurer is not an insurer of the scheme.",
  noTwin: (identifier: string, twin: string) =>
    `The scheme uses manual twins, such as 084A and 084M. The automatic endorsement ${identifier} has no manual twin ${twin} on the scheme or in the file.`,
  unusualHtml: (items: readonly string[]) => `The wording holds HTML that endorsements do not usually use: ${items.join(", ")}. Check the wording.`,
} as const;

export function unitIdOf(index: number): string {
  return `section-${index + 1}`;
}

// The key of an endorsement: its identifier and its insurer id.
function keyOf(identifier: string, insurerId: number): string {
  return JSON.stringify([identifier, insurerId]);
}

type Draft = Omit<LoadRow, "state" | "mark"> & { mark: RowMark | undefined };

function mapInsurer(name: string | null, insurers: readonly TargetInsurer[]): { id: number | undefined; reason?: string } {
  if (name === null) return { id: 0 };
  const matches = insurers.filter((insurer) => insurer.name === name);
  if (matches.length === 1) return { id: matches[0].id };
  return { id: undefined, reason: matches.length === 0 ? LOAD_TEXT.unknownInsurer(name) : LOAD_TEXT.twoInsurers(name, matches.length) };
}

function stateOf(mark: RowMark): LoadRow["state"] {
  if (mark === "new") return "built";
  if (mark === "exists" || mark === "left-out") return "not-built";
  return "failed";
}

export function reviewLoad(file: ReadEndorsementFile, target: LoadTarget, edits: ReadonlyMap<string, RowEdit>): LoadReview {
  const onScheme = new Set(target.library.flatMap((item) => (item.identifier === null || item.insurerId === null ? [] : [keyOf(item.identifier, item.insurerId)])));
  const schemeIdentifiers = target.library.flatMap((item) => (item.identifier === null ? [] : [item.identifier]));

  // First pass: the fields after the edits, and each mark that does not depend on the other rows.
  const drafts: Draft[] = file.sections.map((section, index) => {
    const unitId = unitIdOf(index);
    const edit = edits.get(unitId) ?? {};
    const edited = Object.keys(edit).length > 0;
    const leaveReason = edit.leftOut?.trim();
    const leave = (draft: Draft): Draft => {
      if (edit.leftOut === undefined) return draft;
      if (leaveReason === "") return { ...draft, mark: "invalid", reasons: [LOAD_TEXT.noLeaveReason] };
      return { ...draft, mark: "left-out", reasons: [LOAD_TEXT.leftOut(leaveReason ?? "")] };
    };
    if (!section.ok) {
      const draft: Draft = { unitId, line: section.line, identifier: section.identifier, title: section.title, type: undefined, insurer: undefined, body: undefined, mark: "unreadable", reasons: [section.reason], warnings: [], edited };
      return leave(draft);
    }
    const identifier = edit.identifier?.trim() ?? section.identifier;
    const title = edit.title?.trim() ?? section.title;
    const reasons: string[] = [];
    const identifierProblem = edit.identifier === undefined ? undefined : checkIdentifier(identifier);
    if (identifierProblem) reasons.push(identifierProblem);
    const titleProblem = edit.title === undefined ? undefined : checkTitle(title);
    if (titleProblem) reasons.push(titleProblem);
    let type: EndorsementType | undefined = section.type;
    if (edit.type !== undefined) {
      type = parseType(edit.type);
      if (type === undefined) reasons.push(edit.type.trim() === "" ? READ_TEXT.noType : READ_TEXT.badType(edit.type));
    }
    let insurer: LoadRow["insurer"];
    let insurerReason: string | undefined;
    if (edit.insurerId !== undefined) {
      const chosen = edit.insurerId === 0 ? { id: 0, name: null } : target.insurers.find((item) => item.id === edit.insurerId);
      if (chosen) insurer = { name: chosen.name, id: chosen.id };
      else {
        insurer = { name: section.insurerName, id: undefined };
        reasons.push(LOAD_TEXT.notSchemeInsurer);
      }
    } else {
      const mapped = mapInsurer(section.insurerName, target.insurers);
      insurer = { name: section.insurerName, id: mapped.id };
      insurerReason = mapped.reason;
    }
    const warnings = section.unusualHtml.length > 0 ? [LOAD_TEXT.unusualHtml(section.unusualHtml)] : [];
    const base: Draft = { unitId, line: section.line, identifier, title, type, insurer, body: section.body, mark: undefined, reasons, warnings, edited };
    if (edit.leftOut !== undefined) return leave(base);
    if (reasons.length > 0) return { ...base, mark: "invalid" };
    if (insurerReason !== undefined || insurer.id === undefined) return { ...base, mark: "unknown-insurer", reasons: insurerReason === undefined ? [] : [insurerReason] };
    if (onScheme.has(keyOf(identifier, insurer.id))) return { ...base, mark: "exists", reasons: [LOAD_TEXT.exists] };
    return base;
  });

  // Second pass: the same identifier and insurer on more than one row to create. Each such row fails.
  const draftKey = (draft: Draft) => (draft.identifier === undefined || draft.insurer?.id === undefined ? undefined : keyOf(draft.identifier, draft.insurer.id));
  const counts = new Map<string, number>();
  for (const draft of drafts) {
    const key = draftKey(draft);
    if (draft.mark === undefined && key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const marked = drafts.map((draft): Draft => {
    if (draft.mark !== undefined) return draft;
    const key = draftKey(draft);
    const count = key === undefined ? 0 : (counts.get(key) ?? 0);
    if (count > 1 && draft.identifier !== undefined) return { ...draft, mark: "duplicate", reasons: [LOAD_TEXT.duplicate(draft.identifier, count)] };
    return { ...draft, mark: "new" };
  });

  // Twins: where the scheme or the rows to create hold a pair, each automatic identifier to create needs its manual twin.
  const built = marked.filter((draft) => draft.mark === "new" && draft.identifier !== undefined).map((draft) => draft.identifier as string);
  const identifiers = new Set([...schemeIdentifiers, ...built]);
  const usesTwins = hasTwinPair(identifiers);
  const rows = marked.map((draft): LoadRow => {
    const mark = draft.mark ?? "new";
    const row: LoadRow = { ...draft, mark, state: stateOf(mark) };
    if (!usesTwins || mark !== "new" || row.identifier === undefined) return row;
    const base = stem(row.identifier, "A");
    if (base === null || identifiers.has(`${base}M`)) return row;
    return { ...row, warnings: [LOAD_TEXT.noTwin(row.identifier, `${base}M`), ...row.warnings] };
  });

  const records: UnitRecord[] = rows.map((row) => (row.state === "built" ? { unitId: row.unitId, state: "built" } : { unitId: row.unitId, state: row.state, reason: row.reasons.join(" ") }));
  const coverage = coverageOf(
    rows.map((row) => row.unitId),
    records,
  );
  const toCreate: EndorsementToCreate[] = rows.flatMap((row) =>
    row.mark === "new" && row.identifier !== undefined && row.title !== undefined && row.type !== undefined && row.body !== undefined && row.insurer?.id !== undefined
      ? [{ unitId: row.unitId, identifier: row.identifier, title: row.title, type: row.type, insurerId: row.insurer.id, body: row.body }]
      : [],
  );
  return { rows, coverage, toCreate, problems: file.problems, ready: !coverage.blocked && toCreate.length > 0 };
}
