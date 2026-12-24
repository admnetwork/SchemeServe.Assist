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
import { askedItems, isItemOf, placeWords, subjectOf } from "./spec-place-words";
import { plainWords } from "./spec-texts";

// The place of a cover (slice 11 Task 33). Nic, 2026-12-24: a cover with its sum insured or value for each item is asked in
// each item, and the other covers are asked one time for the policy. The rule cover-per-item asks the model for this, but the
// model does not always obey it. So code moves such a question from its page to the MultiPage, with no model call.
//
// There are two ways to know that a cover is for each item: an amount of the table depends on it, or the specification says
// it. Code moves a question only when it is clearly a cover, and when nothing else can need it on its page. When a cover
// belongs in the table and a move is not possible, it stays and the person gets a doubt.

type Cover = {
  sectionId: string;
  text: string;
  // The text of the first amount that depends on the cover. It is the reason for the move. It is null when the reason is that
  // the specification asks the cover for each item.
  because: string | null;
};
// from is the old name, and name is "<table>_<column>". isClear is false when the specification does not say clearly that the
// cover is for each item.
export type PlaceMove = Cover & { tableText: string; from: string; name: string; isClear: boolean };
// - name-in-use, name-reserved: the column cannot have its name.
// - asked-there: the table has a question with the same text.
// - which-table: the specification asks the cover for each item, and not exactly one MultiPage has these items.
// - used-elsewhere: a question outside the table needs the cover, or the cover has a condition of its own.
// - unsure-dependent: a question outside the table can need the cover, but its match with the specification is not certain.
// - less-certain: a question of the specification then has no certain match.
// - checks: the set or the compare has more faults after the move.
export type PlaceDoubt = Cover & { tableText: string | null; name: string; why: "name-in-use" | "name-reserved" | "asked-there" | "which-table" | "used-elsewhere" | "unsure-dependent" | "less-certain" | "checks" };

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

// Evidence that a question is a cover: its own words, the title of its section, or the subject that it shares with the amount,
// such as "Hull" and "Hull sum insured". "Is the proposer VAT registered?" is not a cover, also when a value depends on it.
const COVER_WORDS = /\b(?:cover(?:s|ed|age)?|to be insured|insure)\b/;
const AMOUNT_ONLY = new Set(["sum", "value", "limit", "indemnity", "amount", "total", "cost", "rebuild", "rebuilding", "reinstatement", "replacement"]);
function isCover(texts: readonly string[], title: string, amount: string | null): boolean {
  if (texts.some((text) => /\bpolicy$/.test(plainWords(text)))) return false;
  if ([...texts, title].some((text) => COVER_WORDS.test(plainWords(text)))) return true;
  const shared = [...subjectOf(amount ?? "")].filter((word) => !AMOUNT_ONLY.has(word));
  return shared.length > 0 && texts.some((text) => shared.every((word) => subjectOf(text).has(word)));
}

// doubtful has the questions of the build that can be a question of the specification, by the id of its item.
type Facts = { build: SpecBuild; checklist: Checklist; records: ConditionRecord[]; matches: Match[]; missing: ReadonlySet<string>; doubtful: ReadonlyMap<string, string[]> };

function factsOf(build: SpecBuild, checklist: Checklist): Facts {
  const compared = compareBuild(checklist, build);
  const missing = new Set(compared.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "missing" ? [fault.itemId] : []))));
  const doubtful = new Map(compared.flatMap(({ unsure }) => unsure).flatMap(({ item, built }) => (item === null || built.length === 0 ? [] : [[item.id, built.map(({ name }) => name)] as const])));
  return { build, checklist, records: conditionRecords(build), matches: [...matchesOf(checklist, build), ...boxFieldsOf(checklist, build)], missing, doubtful };
}

// The row of the question. A question in other words has a row when only one row can be it.
function rowOf(name: string, { checklist, matches, doubtful }: Facts): ChecklistItem | undefined {
  const match = matches.find(({ built }) => built.name === name);
  if (match !== undefined) return match.item;
  const ids = [...doubtful].filter(([, names]) => names.length === 1 && names[0] === name).map(([id]) => id);
  return ids.length === 1 ? checklist.sections.flatMap((section) => section.items).find(({ id }) => id === ids[0]) : undefined;
}

type Dependent = { target: string; forYes: boolean; isUnsure: boolean };

// What depends on the question, by name: from the conditions that the replies asked for, also when they are not built, from
// the triggers of the set, and from the conditions of the checklist. "" is a question that the build does not have. In the
// first reply the condition is often not built, so the checklist can be the only source.
function dependentsOf(name: string, item: ChecklistItem | undefined, { build, checklist, records, matches, missing, doubtful }: Facts): Dependent[] {
  const certain = { isUnsure: false };
  const asked = new Set(records.map(({ target }) => target));
  const fromRecords = records.filter(({ question }) => isSame(question, name)).map(({ target, answers }): Dependent => ({ target, forYes: answers.length > 0 && answers.every(isYes), ...certain }));
  const triggers = [...build.set.questionPages.flatMap((page) => page.questionTriggers).map(({ targetQuestion, rules }) => ({ target: targetQuestion ?? "", rules })), ...build.set.pageTriggers.map(({ rules }) => ({ target: "", rules }))];
  const fromSet = triggers.filter(({ target, rules }) => !asked.has(target) && rules.some(({ testQuestionName }) => testQuestionName === name)).map(({ target }): Dependent => ({ target, forYes: false, ...certain }));
  const items = checklist.sections.flatMap((section) => section.items);
  const nameOf = new Map(matches.map((match) => [match.item.id, match.built.name]));
  const fromList = items.flatMap((one): Dependent[] => {
    const found = item === undefined || one.condition === null ? null : resolveCondition(one.condition, one, items);
    if (found === null || found.itemId !== item?.id) return [];
    const target = nameOf.get(one.id);
    if (target !== undefined) return [{ target, forYes: found.answers.every(isYes), ...certain }];
    // A question that a later call can add can need the cover on its page.
    if (missing.has(one.id)) return [{ target: "", forYes: false, ...certain }];
    return (doubtful.get(one.id) ?? []).map((other) => ({ target: other, forYes: false, isUnsure: true }));
  });
  return [...fromRecords, ...fromSet, ...fromList];
}

function hasOwnCondition({ formName }: Question, pageId: string, item: ChecklistItem | undefined, { build, records }: Facts): boolean {
  if (item !== undefined && (item.condition !== null || item.required === "conditional")) return true;
  const triggers = build.set.questionPages.flatMap((page) => page.questionTriggers);
  return records.some(({ target }) => target === formName) || triggers.some(({ targetQuestion }) => targetQuestion === formName) || build.set.pageTriggers.some(({ pageName }) => pageName === pageId);
}

type Place = { cover: Cover; question: Question & { formName: string }; table: Question; before: number; isClear: boolean };
type Found = { place: Place } | { doubt: PlaceDoubt } | null;

// The place in a MultiPage for the question, a doubt, or null when it stays on its page.
function placeOf(name: string, sectionId: string, facts: Facts): Found {
  const { build, checklist, matches } = facts;
  const page = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === name));
  const question = page?.questions.find(({ formName }) => formName === name);
  if (page === undefined || question === undefined || RESERVED_PAGE_IDS.includes(page.questionPageId ?? "") || !isYesNo(question)) return null;
  const item = rowOf(name, facts);
  const text = question.text ?? "";
  const title = checklist.sections.find((section) => section.sectionId === sectionId)?.title ?? "";
  const isCoverOf = (amount: string | null) => isCover([text, ...(item === undefined ? [] : [item.text])], title, amount);
  const hasCondition = hasOwnCondition(question, page.questionPageId ?? "", item, facts);
  const dependents = dependentsOf(name, item, facts);
  const own = item === undefined ? [] : [item];

  const multiPages = allQuestions(build.set).filter(({ controlType }) => parseControlType(controlType) === "MultiPage");
  const namesOf = (table: Question) => table.columns.map((column) => columnName(table, column));
  const amountsOf = (table: Question) => table.columns.filter((column) => isAmount(column) && dependents.some(({ target, forYes, isUnsure }) => forYes && !isUnsure && target === columnName(table, column)));
  const outsideOf = (table: Question) => dependents.filter(({ target }) => !namesOf(table).includes(target));
  const placeIn = (table: Question, because: string | null, isClear: boolean): Found => {
    const first = namesOf(table).findIndex((one) => dependents.some(({ target }) => target === one));
    return { place: { cover: { sectionId, text, because }, question: { ...question, formName: name }, table, before: first === -1 ? table.columns.length : first, isClear } };
  };
  const doubt = (table: Question | null, because: string | null, why: PlaceDoubt["why"]): Found => ({ doubt: { sectionId, text, because, tableText: table === null ? null : (table.text ?? ""), name, why } });

  // The specification asks the cover for each item.
  const items = isCoverOf(null) ? askedItems(checklist, { text, sectionId, rows: own }) : [];
  const asked = multiPages.filter((table) => items.some((noun) => isItemOf(noun, table.text ?? "")));
  // An amount of a table depends on the cover.
  const withAmount = multiPages.filter((table) => amountsOf(table).length > 0);
  const [table] = withAmount;
  if (table !== undefined) {
    const because = amountsOf(table)[0]!.text ?? "";
    if (hasCondition || outsideOf(table).some(({ isUnsure }) => !isUnsure) || !isCoverOf(because)) return null;
    const amountRows = matches.filter(({ built }) => amountsOf(table).some((column) => columnName(table, column) === built.name)).map((match) => match.item);
    const words = placeWords(checklist, { text, sectionId, rows: [...own, ...amountRows] }, table.text ?? "");
    if (words === "policy") return null;
    return outsideOf(table).length > 0 ? doubt(table, because, "unsure-dependent") : placeIn(table, because, words === "each");
  }
  // With no MultiPage there is no list of items, so the page is the only place.
  if (items.length === 0 || multiPages.length === 0) return null;
  const [only] = asked;
  if (only === undefined || asked.length > 1) return doubt(null, null, "which-table");
  if (hasCondition || outsideOf(only).some(({ isUnsure }) => !isUnsure)) return doubt(only, null, "used-elsewhere");
  return outsideOf(only).length > 0 ? doubt(only, null, "unsure-dependent") : placeIn(only, null, true);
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
    if (item.kind === "question" && item.formName === from) return { sectionId: item.sectionId, kind: "column", formName: tableName, column: from, isMoved: true };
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

// Why the new build is worse, or null: a new fault of a check, a lost condition, more faults in the compare, or a match that is
// only less certain. Code sets required after the move, so that fault does not count here.
function whyWorse(build: SpecBuild, next: SpecBuild, checklist: Checklist): "checks" | "less-certain" | null {
  const now = conditionRecords(next);
  // The conditions keep their order.
  if (conditionRecords(build).some(({ state }, index) => state === "built" && now[index]?.state !== "built")) return "checks";
  if (newFailures(checksOf(build.set, {}), checksOf(next.set, {})).length > 0) return "checks";
  const [before, after] = [compareBuild(checklist, build), compareBuild(checklist, next)];
  const countOf = (all: typeof before) => all.flatMap(({ faults }) => faults).filter(({ kind }) => kind !== "required").length;
  if (countOf(after) > countOf(before)) return "checks";
  const matched = new Set(after.flatMap(({ matches }) => matches).map(({ itemId }) => itemId));
  return before.flatMap(({ matches }) => matches).some(({ itemId }) => !matched.has(itemId)) ? "less-certain" : null;
}

function whyRefused(problems: readonly ApplyProblem[]): PlaceDoubt["why"] {
  if (problems.some(({ kind }) => kind === "name-reserved")) return "name-reserved";
  return problems.some(({ kind }) => kind === "name-refused" || kind === "name-case-only") ? "name-in-use" : "checks";
}

// Move each cover that is for each item to its MultiPage. It never changes the input, and it returns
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
    const found = placeOf(formName, sectionId, facts);
    if (found === null) continue;
    if ("doubt" in found) {
      doubts.push(found.doubt);
      continue;
    }
    const { place } = found;
    const { cover, table, isClear } = place;
    const tableText = table.text ?? "";
    const doubt = (why: PlaceDoubt["why"]) => doubts.push({ ...cover, tableText, name: formName, why });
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
    const worse = whyWorse(build, next, checklist);
    if (worse !== null) {
      doubt(worse);
      continue;
    }
    build = next;
    facts = factsOf(build, checklist);
    moves.push({ ...cover, tableText, from: formName, name: `${table.formName}_${formName}`, isClear });
  }
  return { build, moves, doubts };
}
