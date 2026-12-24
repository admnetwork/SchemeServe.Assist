import { applyChange, type ApplyProblem } from "../change/apply";
import { RESERVED_PAGE_IDS } from "../change/one-change";
import { isNumberControl } from "../ingest/check-mapping";
import { parseControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { checksOf, conditionRecords, conditionsOf, newFailures, withoutEmptyPages, type BuiltItem, type SectionState, type SpecBuild } from "./spec-build";
import type { Checklist, ChecklistItem } from "./spec-checklist";
import { boxFieldsOf, compareBuild, matchesOf, type Match } from "./spec-compare";
import { resolveCondition } from "./spec-condition-text";
import { withConditions, type ConditionRecord } from "./spec-conditions";
import { placeWords } from "./spec-place-words";
import { plainWords } from "./spec-texts";

// The place of a cover (slice 11 Task 33). Nic, 2026-12-24: a cover with its sum insured or value for each item is asked in
// each item, and the other covers are asked one time for the policy. The rule cover-per-item asks the model for this, but the
// model does not always obey it. So code moves such a question from its page to the MultiPage, with no model call.
//
// Code moves a question only when nothing else can need it on its page. When a move is not possible, the question stays and
// the person gets a doubt.

type Cover = {
  sectionId: string;
  text: string;
  tableText: string;
  // The text of the first amount that depends on the cover. It is the reason for the move.
  because: string;
};
// from is the old name, and name is "<table>_<column>". isClear is false when the specification does not say clearly that the
// cover is for each item.
export type PlaceMove = Cover & { from: string; name: string; isClear: boolean };
// - name-in-use, name-reserved: the column cannot have its name.
// - asked-there: the table has a question with the same text.
// - checks: the set or the compare is worse after the move.
export type PlaceDoubt = Cover & { name: string; why: "name-in-use" | "name-reserved" | "asked-there" | "checks" };

const allQuestions = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const columnName = (table: Question, column: TableColumn) => `${table.formName ?? ""}_${column.formName ?? ""}`;
const isSame = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isYes = (answer: string) => ["yes", "ticked", "checked"].includes(plainWords(answer));

function isYesNo({ controlType, options }: Question): boolean {
  const type = parseControlType(controlType);
  if (type === "YesNo" || type === "YesNoDropDown" || type === "CheckBox") return true;
  const answers = (options ?? []).map(({ value }) => plainWords(value ?? "")).filter((answer) => answer !== "");
  return (type === "Radio" || type === "DropDown") && answers.length === 2 && answers.includes("yes") && answers.includes("no");
}

const AMOUNT_WORDS = /\bsums? (?:to be )?insured\b|\bvalues?\b|\blimits?\b|\bindemnity\b|\bamount (?:insured|of cover|to insure)\b|\bcover amount\b|\b(?:rebuild(?:ing)?|reinstatement|replacement) costs?\b/;

// A sum insured, a value, or a limit. The amount of a claim is not the amount of a cover.
function isAmount({ controlType, text, options }: TableColumn): boolean {
  const words = plainWords(text ?? "");
  const type = parseControlType(controlType);
  const answers = (options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  const isAmountList = (type === "DropDown" || type === "Radio") && answers.length > 0 && answers.every((answer) => /\d/.test(answer));
  return (isNumberControl(controlType) || isAmountList) && AMOUNT_WORDS.test(words) && !/\bclaims?\b/.test(words);
}

type Facts = { build: SpecBuild; checklist: Checklist; records: ConditionRecord[]; matches: Match[]; missing: ReadonlySet<string> };

function factsOf(build: SpecBuild, checklist: Checklist): Facts {
  const missing = new Set(compareBuild(checklist, build).flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "missing" ? [fault.itemId] : []))));
  return { build, checklist, records: conditionRecords(build), matches: matchesOf(checklist, build), missing };
}

type Dependent = { target: string; forYes: boolean };

// What depends on the question, by name: from the conditions that the replies asked for, also when they are not built, from
// the triggers of the set, and from the conditions of the checklist. "" is a question that the build does not have. In the
// first reply the condition is often not built, so the checklist can be the only source.
function dependentsOf(name: string, item: ChecklistItem | undefined, { build, checklist, records, matches, missing }: Facts): Dependent[] {
  const asked = new Set(records.map(({ target }) => target));
  const fromRecords = records.filter(({ question }) => isSame(question, name)).map(({ target, answers }): Dependent => ({ target, forYes: answers.length > 0 && answers.every(isYes) }));
  const triggers = [...build.set.questionPages.flatMap((page) => page.questionTriggers).map(({ targetQuestion, rules }) => ({ target: targetQuestion ?? "", rules })), ...build.set.pageTriggers.map(({ rules }) => ({ target: "", rules }))];
  const fromSet = triggers.filter(({ target, rules }) => !asked.has(target) && rules.some(({ testQuestionName }) => testQuestionName === name)).map(({ target }): Dependent => ({ target, forYes: false }));
  const items = checklist.sections.flatMap((section) => section.items);
  const nameOf = new Map(matches.map((match) => [match.item.id, match.built.name]));
  const fromList = items.flatMap((one): Dependent[] => {
    const found = item === undefined || one.condition === null ? null : resolveCondition(one.condition, one, items);
    if (found === null || found.itemId !== item?.id) return [];
    const target = nameOf.get(one.id);
    // A question that is not certain has no effect. A question that a later call can add can need the cover on its page.
    return target !== undefined ? [{ target, forYes: found.answers.every(isYes) }] : missing.has(one.id) ? [{ target: "", forYes: false }] : [];
  });
  return [...fromRecords, ...fromSet, ...fromList];
}

function hasOwnCondition({ formName }: Question, pageId: string, item: ChecklistItem | undefined, { build, records }: Facts): boolean {
  if (item !== undefined && (item.condition !== null || item.required === "conditional")) return true;
  const triggers = build.set.questionPages.flatMap((page) => page.questionTriggers);
  return records.some(({ target }) => target === formName) || triggers.some(({ targetQuestion }) => targetQuestion === formName) || build.set.pageTriggers.some(({ pageName }) => pageName === pageId);
}

type Place = { cover: Cover; question: Question & { formName: string }; table: Question; before: number; isClear: boolean };

// The place in a MultiPage for the question, or null when it stays on its page.
function placeOf(name: string, sectionId: string, facts: Facts): Place | null {
  const { build, checklist, matches } = facts;
  const page = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === name));
  const question = page?.questions.find(({ formName }) => formName === name);
  if (page === undefined || question === undefined || RESERVED_PAGE_IDS.includes(page.questionPageId ?? "") || !isYesNo(question)) return null;
  const item = [...matches, ...boxFieldsOf(checklist, build)].find(({ built }) => built.name === name)?.item;
  if (hasOwnCondition(question, page.questionPageId ?? "", item, facts)) return null;
  const dependents = dependentsOf(name, item, facts);
  const tables = allQuestions(build.set).filter((one) => one.columns.some((column) => dependents.some(({ target }) => target === columnName(one, column))));
  const [table] = tables;
  if (table === undefined || tables.length > 1 || parseControlType(table.controlType) !== "MultiPage") return null;
  const names = table.columns.map((column) => columnName(table, column));
  if (dependents.some(({ target }) => !names.includes(target))) return null;
  const amounts = table.columns.filter((column) => isAmount(column) && dependents.some(({ target, forYes }) => forYes && target === columnName(table, column)));
  if (amounts.length === 0) return null;
  const amountRows = matches.filter(({ built }) => amounts.some((column) => columnName(table, column) === built.name)).map((match) => match.item);
  const text = question.text ?? "";
  const tableText = table.text ?? "";
  const words = placeWords(checklist, { text, sectionId, rows: [...(item === undefined ? [] : [item]), ...amountRows], tableText });
  if (words === "policy") return null;
  const before = names.findIndex((one) => dependents.some(({ target }) => target === one));
  return { cover: { sectionId, text, tableText, because: amounts[0]!.text ?? "" }, question: { ...question, formName: name }, table, before, isClear: words === "each" };
}

// The set with the question as a column. The slice 2 apply makes and checks the column, as for each other column of a build.
function withColumn(set: QuestionSet, { question, table, before }: Place): { ok: true; set: QuestionSet } | { ok: false; problems: ApplyProblem[] } {
  const { formName, controlType, required, options, showOnFirstPremiumQuote, showOnMtaQuote, showOnRenewalQuote } = question;
  const without = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter((one) => one.formName !== formName) })) };
  const fields = { formName, controlType, text: question.text ?? "", required, options: (options ?? []).map(({ key, value }) => ({ key: key ?? value ?? "", value: value ?? "" })), showOnFirstPremiumQuote, showOnMtaQuote, showOnRenewalQuote };
  return applyChange(without, { op: "add-columns", formName: table.formName!, after: table.columns[before - 1]?.formName ?? null, columns: [fields] });
}

const mapStates = (pages: SpecBuild["pages"], edit: (state: SectionState) => SectionState): SpecBuild["pages"] => pages.map((page) => ({ ...page, sections: page.sections.map(edit) }));

// The build with the question in its new place. The conditions and the records use the new name.
function withMove(build: SpecBuild, set: QuestionSet, from: string, { table }: Place): SpecBuild {
  const tableName = table.formName!;
  const moved = (item: BuiltItem): BuiltItem => {
    if (item.kind === "question" && item.formName === from) return { sectionId: item.sectionId, kind: "column", formName: tableName, column: from };
    return item.kind === "option" && item.formName === from ? { ...item, formName: `${tableName}_${from}` } : item;
  };
  const renamed = mapStates(build.pages, (state) => {
    const conditions = "conditions" in state && state.conditions !== undefined ? { conditions: state.conditions.map((asked) => (isSame(asked.question, from) ? { ...asked, question: `${tableName}_${from}` } : asked)) } : {};
    return state.state === "built" ? { ...state, ...conditions, items: state.items.map(moved) } : { ...state, ...conditions };
  });
  const items = renamed.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : []));
  const all = withoutEmptyPages({ set, items });
  const kept = new Set(all.items);
  const pages = mapStates(renamed, (state) => (state.state === "built" ? { ...state, items: state.items.filter((item) => kept.has(item)) } : state));
  return { set: withConditions(all.set, conditionsOf({ pages })), pages };
}

// True when the new build has no new fault of a check, no lost condition, no lost match, and no more faults in the compare.
// Code sets required after the move, so that fault does not count here.
function isAsGood(build: SpecBuild, next: SpecBuild, checklist: Checklist): boolean {
  const now = conditionRecords(next);
  // The conditions keep their order.
  if (conditionRecords(build).some(({ state }, index) => state === "built" && now[index]?.state !== "built")) return false;
  if (newFailures(checksOf(build.set, {}), checksOf(next.set, {})).length > 0) return false;
  const [before, after] = [compareBuild(checklist, build), compareBuild(checklist, next)];
  const matched = new Set(after.flatMap(({ matches }) => matches).map(({ itemId }) => itemId));
  if (before.flatMap(({ matches }) => matches).some(({ itemId }) => !matched.has(itemId))) return false;
  const countOf = (all: typeof before) => all.flatMap(({ faults }) => faults).filter(({ kind }) => kind !== "required").length;
  return countOf(after) <= countOf(before);
}

function whyRefused(problems: readonly ApplyProblem[]): PlaceDoubt["why"] {
  if (problems.some(({ kind }) => kind === "name-reserved")) return "name-reserved";
  return problems.some(({ kind }) => kind === "name-refused" || kind === "name-case-only") ? "name-in-use" : "checks";
}

// Move each cover with its sum insured or value in each item to its MultiPage. It never changes the input, and it returns
// the same build when nothing moves. The required setting stays, so the caller runs setRequired after it. With no checklist
// code cannot know the words of the specification, so nothing moves.
export function moveCovers(from: SpecBuild, checklist: Checklist): { build: SpecBuild; moves: PlaceMove[]; doubts: PlaceDoubt[] } {
  let build = from;
  const moves: PlaceMove[] = [];
  const doubts: PlaceDoubt[] = [];
  if (checklist.sections.length === 0) return { build, moves, doubts };
  const questions = from.pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : [])).flatMap((item) => (item.kind === "question" ? [item] : []));
  let facts = factsOf(build, checklist);
  for (const { sectionId, formName } of questions) {
    const place = placeOf(formName, sectionId, facts);
    if (place === null) continue;
    const { cover, table, isClear } = place;
    const doubt = (why: PlaceDoubt["why"]) => doubts.push({ ...cover, name: formName, why });
    if (table.columns.some(({ text }) => plainWords(text ?? "") === plainWords(cover.text))) {
      doubt("asked-there");
      continue;
    }
    const applied = withColumn(build.set, place);
    if (!applied.ok) {
      doubt(whyRefused(applied.problems));
      continue;
    }
    const next = withMove(build, applied.set, formName, place);
    if (!isAsGood(build, next, checklist)) {
      doubt("checks");
      continue;
    }
    build = next;
    facts = factsOf(build, checklist);
    moves.push({ ...cover, from: formName, name: `${table.formName}_${formName}`, isClear });
  }
  return { build, moves, doubts };
}
