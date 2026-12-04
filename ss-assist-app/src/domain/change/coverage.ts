import { isMultiRow, parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionOption, QuestionSet } from "../question-set/types";
import type { OneChange } from "./one-change";

// The coverage of a request kind. Spec: docs/specs/doing/slice-2a-feedback-from-user.md, Phase A item 1. Plan:
// docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 1.
// Coverage is code, not model. Code reads the kind from the request text, finds every match of the kind in the set,
// and compares the matches with the planned changes. The model text never sets the match list, so a model claim of
// "none" never hides a match.
// Known limit: the read finds the kind only. It does not read a page scope, such as "on the Claims page". So for a
// request with a page scope, each match on another page shows as not covered.

// The kind of question that a request names. "yes-no" is a YesNo or a YesNoDropDown, or a Radio or a DropDown with
// exactly the options Yes and No. Core reads YesNo as Radio and YesNoDropDown as DropDown, each with Yes and No
// (QSA/BLL/QuestionSetSerializerService.cs:589-603, :744-758). Nic added the drop-down types on 2026-12-04.
// "control-type" is one control type of Core's list, by name.
export type RequestKind = { kind: "yes-no" } | { kind: "control-type"; controlType: ControlType };

// One match of a request kind. name is the name of the name index: the question form name, or "<question>_<column>"
// for a column (src/domain/question-set/names.ts). name is null when the question or the column has no form name.
// question and column are the form names, null when absent. column and columnIndex are null for a question. The
// indexes are positions from 0 in the set that the request read.
export type CoverageMatch = {
  level: "question" | "column";
  name: string | null;
  question: string | null;
  column: string | null;
  pageId: string | null;
  pageIndex: number;
  questionIndex: number;
  columnIndex: number | null;
};

// A match with its coverage. reason is present only for a match that the plan does not cover.
export type CoverageEntry = CoverageMatch & { covered: boolean; reason?: string };

// The coverage statement of one request: the kinds that it names and every match, in the order of the set. It holds
// names of scheme configuration only, so a later record of the previous proposal can keep it.
export type CoverageStatement = { kinds: RequestKind[]; entries: CoverageEntry[] };

export const COVERAGE_REASON = {
  // The one-change shape has no column operation yet (src/domain/change/one-change.ts).
  column: "Assist cannot change a column yet.",
  question: "The planned changes do not change this question.",
  // No change can name a question or a column with no form name. Core refuses a missing form name
  // (QSA/Models/QuestionSets/Question.cs:107-108, QSA/Models/QuestionSets/TableColumn.cs:24-25).
  questionNoFormName: "This question has no form name.",
  columnNoFormName: "This column has no form name.",
} as const;

// The phrases that name the Yes/No kind: "Yes/No", "Yes-No", "Yes No", and "YesNo", the case ignored.
const YES_NO = String.raw`yes\s*[/-]?\s*no`;
// A control type name: letters, with a dot for the Client and Standard types.
const TYPE_NAME = String.raw`[a-z][a-z.]*[a-z]`;
const QUANTIFIER = String.raw`\b(?:all|every|each)\s+(?:of\s+)?(?:the\s+)?`;
const NOUN = String.raw`(?:questions?|fields?|columns?|controls?)\b`;

// "all Yes/No", "every Yes/No question", "each YesNo field". The noun is optional for Yes/No only.
const YES_NO_PHRASE = new RegExp(String.raw`${QUANTIFIER}(${YES_NO})\b`, "gi");
// "all Dropdown questions", "every Text question". A control type needs the noun, so "all text of X" names no kind.
const TYPE_PHRASE = new RegExp(String.raw`${QUANTIFIER}(${TYPE_NAME})\s+${NOUN}`, "gi");
// "all questions of type Money", "every field with control type Text".
const OF_TYPE_PHRASE = new RegExp(String.raw`${QUANTIFIER}${NOUN}\s+(?:of|with)\s+(?:the\s+)?(?:control\s+)?type\s+(${YES_NO}|${TYPE_NAME})\b`, "gi");

function kindOf(phrase: string): RequestKind | null {
  if (new RegExp(`^${YES_NO}$`, "i").test(phrase)) return { kind: "yes-no" };
  const controlType = parseControlType(phrase);
  return controlType === null ? null : { kind: "control-type", controlType };
}

function sameKind(a: RequestKind, b: RequestKind): boolean {
  return a.kind === b.kind && (a.kind !== "control-type" || (b.kind === "control-type" && a.controlType === b.controlType));
}

// The kinds that the request names, each once, in the order of the request. The read is deterministic: it knows the
// phrases above only. A request with no such phrase names no kind.
export function requestKinds(request: string): RequestKind[] {
  const found: { index: number; kind: RequestKind }[] = [];
  for (const pattern of [YES_NO_PHRASE, TYPE_PHRASE, OF_TYPE_PHRASE]) {
    for (const match of request.matchAll(pattern)) {
      const kind = kindOf(match[1] ?? "");
      if (kind) found.push({ index: match.index ?? 0, kind });
    }
  }
  found.sort((a, b) => a.index - b.index);
  const kinds: RequestKind[] = [];
  for (const { kind } of found) if (!kinds.some((other) => sameKind(other, kind))) kinds.push(kind);
  return kinds;
}

// The name of a kind in plain words.
export function kindLabel(kind: RequestKind): string {
  return kind.kind === "yes-no" ? "Yes/No" : kind.controlType;
}

// True when the option values are exactly Yes and No, in any order, the case and outer spaces ignored.
function hasYesNoOptions(options: readonly QuestionOption[] | undefined): boolean {
  if (!options || options.length !== 2) return false;
  const values = new Set(options.map((option) => (option.value ?? "").trim().toLowerCase()));
  return values.size === 2 && values.has("yes") && values.has("no");
}

function matchesKind(kind: RequestKind, controlType: string | null, options: readonly QuestionOption[] | undefined): boolean {
  const type = parseControlType(controlType);
  if (kind.kind === "control-type") return type === kind.controlType;
  if (type === "YesNo" || type === "YesNoDropDown") return true;
  return (type === "Radio" || type === "DropDown") && hasYesNoOptions(options);
}

// Every question and column of the set that matches one of the kinds, once each, in the order of the set.
// Only the columns of a multi-row question count. Core reads the columns of a question only for a multi-row type
// (QuestionSetsService.cs:415, as control-types.ts cites). A question or a column with no form name is listed with
// no name, so that no match is hidden.
export function findMatches(set: QuestionSet, kinds: readonly RequestKind[]): CoverageMatch[] {
  const matches: CoverageMatch[] = [];
  const matchesAny = (controlType: string | null, options: readonly QuestionOption[] | undefined) =>
    kinds.some((kind) => matchesKind(kind, controlType, options));
  set.questionPages.forEach((page, pageIndex) => {
    const pageId = page.questionPageId;
    page.questions.forEach((question, questionIndex) => {
      const formName = question.formName;
      const at = { pageId, pageIndex, questionIndex };
      if (matchesAny(question.controlType, question.options)) {
        matches.push({ level: "question", name: formName, question: formName, column: null, ...at, columnIndex: null });
      }
      if (!isMultiRow(question.controlType)) return;
      question.columns.forEach((column, columnIndex) => {
        if (!matchesAny(column.controlType, column.options)) return;
        const name = formName === null || column.formName === null ? null : `${formName}_${column.formName}`;
        matches.push({ level: "column", name, question: formName, column: column.formName, ...at, columnIndex });
      });
    });
  });
  return matches;
}

// The reason why the plan does not cover the match.
function notCoveredReason(match: CoverageMatch): string {
  if (match.level === "question") return match.name === null ? COVERAGE_REASON.questionNoFormName : COVERAGE_REASON.question;
  return match.column === null ? COVERAGE_REASON.columnNoFormName : match.name === null ? COVERAGE_REASON.questionNoFormName : COVERAGE_REASON.column;
}

// The names that the plan changes. A change to a question or its options changes the question. A duplicate changes
// nothing. A column name ("<question>_<column>") joins this list when the plan can change a column.
function changedNames(changes: readonly OneChange[]): Set<string> {
  const names = new Set<string>();
  for (const change of changes) {
    if (change.op === "update-question" || change.op === "remove-question" || change.op === "add-option" || change.op === "update-option") {
      names.add(change.formName);
    }
  }
  return names;
}

// The coverage of a request: every match of its kinds in the set, each with covered true when the plan changes it.
// Undefined when the request names no kind. set is the set that the request read, before any change.
export function planCoverage(set: QuestionSet, request: string, changes: readonly OneChange[]): CoverageStatement | undefined {
  const kinds = requestKinds(request);
  if (kinds.length === 0) return undefined;
  const changed = changedNames(changes);
  const entries = findMatches(set, kinds).map((match): CoverageEntry => {
    if (match.name !== null && changed.has(match.name)) return { ...match, covered: true };
    return { ...match, covered: false, reason: notCoveredReason(match) };
  });
  return { kinds, entries };
}
