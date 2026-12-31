import { applyChange, type ApplyProblem } from "../change/apply";
import { RESERVED_PAGE_IDS } from "../change/one-change";
import { isNumberControl } from "../ingest/check-mapping";
import { OPTION_TYPES, isMultiRow, parseControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { checksOf, conditionRecords, conditionsOf, newFailures, withoutEmptyPages, type BuiltItem, type SectionState, type SpecBuild } from "./spec-build";
import type { Checklist, ChecklistItem } from "./spec-checklist";
import { NO_QUESTION, boxFieldsOf, compareBuild, matchesOf, type Match } from "./spec-compare";
import { coverPlaces, placeOfTitle, type CoverPlace } from "./spec-cover-places";
import { resolveCondition } from "./spec-condition-text";
import { testedAnswers, withConditions, type AskedCondition, type ConditionRecord } from "./spec-conditions";
import { askedItems, asksAboutItem, canBeForPolicy, coverIsForItems, coversAreForItems, generalItems, isAboutAllItems, isItemOf, namesCover, mentionsItems, placeWords, subjectOf, withoutItems, type CoverWords } from "./spec-place-words";
import { isTotalText } from "./spec-totals";
import { hasAllWords, plainWords, withoutNote } from "./spec-texts";

// The place of a cover (slice 11 Task 33). Nic, 2026-12-24: a cover with its sum insured or value for each item is asked in
// each item, and the other covers are asked one time for the policy. The rule cover-per-item asks the model for this, but the
// model does not always obey it. So code moves such a question from its page to the MultiPage, with no model call.
//
// There are two ways to know that a cover is for each item: an amount of the table depends on it, or the specification says
// it. Code moves a question only when it is clearly a cover, and when nothing else can need it on its page. In each other case
// with a sign that the question belongs in a table, it stays and the person gets a doubt. Code is silent only when the row or
// the section of the question clearly says that it is for the policy, and nothing says "each item".
//
// A question can also name one item as the thing that it asks about: "whether the boat is laid up". It then belongs in each item of the only MultiPage
// with these items, and it does not need to be a cover (asksAboutItem). The questions that only its answer shows go with it.
//
// A question that a model read in a text (slice 11 Task 35) has the same checks. It is less certain than a row of a table, so it moves only
// when the text also says that the covers are for each item. Such a sentence can be the only sign, because the model can put a cover and its
// sum insured together on a page of the policy. Code then moves the cover with all the questions that depend on it, or it gives one doubt that
// names them all (groupOf). It is silent only when the text gives the cover to the policy.

type Cover = {
  sectionId: string;
  text: string;
  // The text of the first amount that depends on the cover. It is the reason for the move. It is null when the reason is that
  // the specification asks the cover for each item.
  because: string | null;
};
// from is the old name, and name is "<table>_<column>". isClear is false when the specification does not say clearly that the
// cover is for each item.
// named has the words of the specification that ask about one item, for a question that moved because of them.
// withCover is the text of the cover, for a question that moved with it because it depends on it.
export type PlaceMove = Cover & { tableText: string; from: string; name: string; isClear: boolean; withCover?: string; named?: string };
// - name-in-use, name-reserved: the column cannot have its name.
// - asked-there: the table has a question with the same text.
// - which-table: the specification asks the cover for each item, and not exactly one MultiPage has these items.
// - used-elsewhere: a question outside the table needs the cover, or the cover has a condition of its own.
// - missing-dependent: the specification has a question that needs it, and the build does not have that question.
// - unsure-dependent: a question outside the table can need the cover, but its match with the specification is not certain.
// - not-clear: an amount for each item depends on the question, or its row names the items, and code is not certain that the
//   question is a cover for each item.
// - words-differ: the specification says "each item" and also "the policy", or another section says "the policy".
// - grid: the table is not a MultiPage. The ruling is about a MultiPage only.
// - less-certain: a question of the specification then has no certain match.
// - checks: the set or the compare has more faults after the move.
// isGeneral is true when the only sign is a sentence about the covers in general. dependents then has the texts of the questions outside a
// table that depend on the cover. isAmount is true for a sum insured or a value of an item that no cover takes with it, and hasAmount when such an amount depends on the cover.
// stops says why a question with the reason used-elsewhere stays: the questions of the policy that need it, and if it has a condition of its own.
// given has the cover of the section and the words that give it to each item with the heading of their column, when only a table of another section
// says it (spec-cover-places.ts). There is one such doubt for a cover. names has its questions, and dependents has the texts of the ones after the first.
// isPolicyCover is true for a cover without an amount for each item. It stays with the policy (Nic, 2026-12-24), so it is no question to the person.
export type PlaceDoubt = Cover & { tableText: string | null; name: string; isGeneral?: true; isAmount?: true; hasAmount?: true; dependents?: string[]; isPolicyCover?: true; given?: Pick<CoverPlace, "cover" | "heading" | "words"> & { names: string[] }; stops?: { questions: string[]; hasCondition: boolean }; why: "name-in-use" | "name-reserved" | "asked-there" | "which-table" | "used-elsewhere" | "missing-dependent" | "unsure-dependent" | "not-clear" | "words-differ" | "grid" | "less-certain" | "checks" };

// A question that stays on its page when another question of its section is in the table of the items. Code moved the other one, or the model put it
// there. The person must see the question that stays, because the specification can ask it for each item too.
// isToCompare is true when only the model put questions in the table, and not more of them than the questions that stay. The page is then the usual
// place, so the question goes to the closed parts to compare.
export type PlaceStay = { sectionId: string; name: string; text: string; tableText: string; isPolicyCover?: true; isToCompare?: true };

const allQuestions = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const columnName = (table: Question, column: TableColumn) => `${table.formName ?? ""}_${column.formName ?? ""}`;
const isSame = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isYes = (answer: string) => ["yes", "ticked", "checked"].includes(plainWords(answer));

const isMultiPage = ({ controlType }: Question) => parseControlType(controlType) === "MultiPage";

function isYesNo({ controlType, options }: Pick<Question | TableColumn, "controlType" | "options">): boolean {
  const type = parseControlType(controlType);
  if (type === "YesNo" || type === "YesNoDropDown" || type === "CheckBox") return true;
  const answers = (options ?? []).map(({ value }) => plainWords(value ?? "")).filter((answer) => answer !== "");
  return (type === "Radio" || type === "DropDown") && answers.length === 2 && answers.includes("yes") && answers.includes("no");
}

const AMOUNT_WORDS = /\bsums? (?:to be )?insured\b|\bvalues?\b|\blimits?\b|\bindemnity\b|\bamount (?:insured|of cover|to insure)\b|\bcover amount\b|\b(?:rebuild(?:ing)?|reinstatement|replacement) costs?\b/;

// A sum insured, a value, or a limit. The amount of a claim is not the amount of a cover.
function isAmount({ controlType, text, options }: Pick<Question | TableColumn, "controlType" | "text" | "options">): boolean {
  const words = plainWords(text ?? "");
  const type = parseControlType(controlType);
  const answers = (options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  const isAmountList = (type === "DropDown" || type === "Radio") && answers.length > 0 && answers.every((answer) => /\d/.test(answer));
  return (isNumberControl(controlType) || isAmountList) && AMOUNT_WORDS.test(words) && !/\bclaims?\b/.test(words);
}

// Money with other words, such as "Hull SI", can also be the amount of a cover. It is only a reason for a doubt.
const isOtherMoney = ({ controlType, text }: Pick<Question | TableColumn, "controlType" | "text">) => parseControlType(controlType) === "Money" && !/\bclaims?\b/.test(plainWords(text ?? ""));

// Evidence that a question is a cover: its own words, the title of its section, or the subject that it shares with the amount,
// such as "Hull" and "Hull sum insured". "Is the proposer VAT registered?" is not a cover, also when a value depends on it.
const COVER_WORDS = /\b(?:cover(?:s|ed|age)?|to be insured|insure)\b/;
const AMOUNT_ONLY = new Set(["sum", "value", "limit", "indemnity", "amount", "total", "cost", "rebuild", "rebuilding", "reinstatement", "replacement"]);
function isCover(texts: readonly string[], title: string, amount: string | null): boolean {
  const shared = [...subjectOf(amount ?? "")].filter((word) => !AMOUNT_ONLY.has(word));
  const isShared = shared.length > 0 && texts.some((text) => shared.every((word) => subjectOf(text).has(word)));
  const hasWords = (text: string) => COVER_WORDS.test(plainWords(text));
  // "Is this a fleet policy?" is about the policy, but "Do you want hull cover on this policy?" is about the hull.
  if (texts.some((text) => /\bpolicy$/.test(plainWords(text)))) return isShared && texts.some(hasWords);
  return isShared || [...texts, title].some(hasWords);
}

// A question about the past, or a declaration, can have the word "cover" and choose none: "Has cover been declined before?".
const NOT_A_CHOICE = /\b(?:previous(?:ly)?|before|declined|cancell?ed|refused|voided|accepts?|agrees?|confirms?|understands?)\b/;
const ASKS_FOR_IT = /\b(?:required?|wanted|want|needed|need|included?|selected)\b/;
// "Legal expenses" with the answers yes and no is only a name. A question about a fact starts with one of these words.
const ASKS_A_FACT = /^(?:is|are|has|have|had|do|does|did|was|were|will|can|any|how|what|which|when|where|the)\b/;
// Evidence that a question that a model read chooses a cover. A question such as "Legal expenses required?" or "Legal expenses" has no word for a cover, so it also
// counts when the list of its section has a cover beside it. amount is an amount that depends on it.
function choosesCover(texts: readonly string[], beside: readonly string[], amount: string | null): boolean {
  if (texts.some((text) => NOT_A_CHOICE.test(plainWords(text)))) return false;
  const isCoverBeside = beside.some((text) => COVER_WORDS.test(plainWords(text)) && !NOT_A_CHOICE.test(plainWords(text)));
  return isCover(texts, "", amount) || (isCoverBeside && texts.some((text) => ASKS_FOR_IT.test(plainWords(text)) || !ASKS_A_FACT.test(plainWords(text))));
}

// The same for a question that stays with the policy. It is more strict, because its line is closed. A question about a fact, such as "Is cover in
// place with another insurer?", chooses no cover.
function asksForCover(texts: readonly string[], beside: readonly string[]): boolean {
  const words = texts.map(plainWords);
  const hasCover = (text: string) => COVER_WORDS.test(text) && !NOT_A_CHOICE.test(text);
  if (words.some((text) => NOT_A_CHOICE.test(text))) return false;
  return words.some((text) => (ASKS_FOR_IT.test(text) ? hasCover(text) || beside.some((other) => hasCover(plainWords(other))) : hasCover(text) && !ASKS_A_FACT.test(text)));
}

// totals has the extra totals of the policy (spec-totals.ts). They have a line of their own.
// listed has the questions that the compare gives to the person as invented or not certain.
// doubtful has the questions of the build that can be a question of the specification, by the id of its item. asking has fewer of them for an
// item that a model read in the text: only the ones whose subject is in its words, or the one that a correction call named. "Do they want hull
// cover?" does not ask for trailer cover.
type Facts = { build: SpecBuild; checklist: Checklist; records: ConditionRecord[]; matches: Match[]; missing: ReadonlySet<string>; listed: ReadonlySet<string>; doubtful: ReadonlyMap<string, string[]>; asking: ReadonlyMap<string, string[]>; totals: ReadonlySet<string> };

function factsOf(build: SpecBuild, checklist: Checklist): Facts {
  const compared = compareBuild(checklist, build);
  const missing = new Set(compared.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "missing" ? [fault.itemId] : []))));
  const invented = compared.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "invented" ? [fault.name] : [])));
  const listed = new Set([...invented, ...compared.flatMap(({ unsure }) => unsure.flatMap(({ built }) => built.map(({ name }) => name)))]);
  const doubtful = new Map(compared.flatMap(({ unsure }) => unsure).flatMap(({ item, built }) => (item === null || built.length === 0 ? [] : [[item.id, built.map(({ name }) => name)] as const])));
  const modelItems = new Map(checklist.sections.flatMap(({ items }) => items).flatMap(({ id, from, text }) => (from === undefined ? [] : [[id, text] as const])));
  const asking = new Map(
    compared.flatMap(({ unsure }) => unsure).flatMap(({ item, built, why }) => {
      const words = item === null ? undefined : modelItems.get(item.id);
      const names = built.filter(({ text }) => words === undefined || why === "same" || namesCover(words, text)).map(({ name }) => name);
      return item === null || names.length === 0 ? [] : [[item.id, names] as const];
    }),
  );
  const totals = new Set(compared.flatMap(({ unsure }) => unsure).flatMap(({ why, built }) => (why === "total" ? built.map(({ name }) => name) : [])));
  return { build, checklist, totals, records: conditionRecords(build), matches: [...matchesOf(checklist, build), ...boxFieldsOf(checklist, build)], missing, listed, doubtful, asking };
}

// The row of the question. A question in other words has a row when only one row can be it.
function rowOf(name: string, { checklist, matches, asking }: Facts): ChecklistItem | undefined {
  const match = matches.find(({ built }) => built.name === name);
  if (match !== undefined) return match.item;
  const ids = [...asking].filter(([, names]) => names.length === 1 && names[0] === name).map(([id]) => id);
  return ids.length === 1 ? checklist.sections.flatMap((section) => section.items).find(({ id }) => id === ids[0]) : undefined;
}

// certainty is "missing" for a question of the specification that the build does not have.
type Dependent = { target: string; forYes: boolean; certainty: "certain" | "missing" | "unsure" };

// What depends on the question, by name: from the conditions that the replies asked for, also when they are not built, from
// the triggers of the set, and from the conditions of the checklist. "" is a question that the build does not have. In the
// first reply the condition is often not built, so the checklist can be the only source.
function dependentsOf(name: string, item: ChecklistItem | undefined, { build, checklist, records, matches, missing, doubtful }: Facts): Dependent[] {
  const certain = { certainty: "certain" } as const;
  const asked = new Set(records.map(({ target }) => target));
  const fromRecords = records.flatMap((record): Dependent[] =>
    testedAnswers(record).filter(({ question }) => isSame(question, name)).map(({ answers }) => ({ target: record.target, forYes: answers.length > 0 && answers.every(isYes), ...certain })),
  );
  const triggers = [...build.set.questionPages.flatMap((page) => page.questionTriggers).map(({ targetQuestion, rules }) => ({ target: targetQuestion ?? "", rules })), ...build.set.pageTriggers.map(({ rules }) => ({ target: "", rules }))];
  const fromSet = triggers.filter(({ target, rules }) => !asked.has(target) && rules.some(({ testQuestionName }) => testQuestionName === name)).map(({ target }): Dependent => ({ target, forYes: false, ...certain }));
  const items = checklist.sections.flatMap((section) => section.items);
  const nameOf = new Map(matches.map((match) => [match.item.id, match.built.name]));
  const fromList = items.flatMap((one): Dependent[] => {
    const found = item === undefined || one.condition === null ? null : resolveCondition(one.condition, one, items);
    // Words such as "Where hull cover is selected" can name the cover when code did not find its question with certainty.
    const isNamed = item?.from !== undefined && one.id !== item.id && one.from !== undefined && one.condition === null && one.doubt?.canHide === true && namesCover(one.doubt.text, item.text);
    // "Required where hull cover selected" in a row names the cover, but not in the form that code reads. It is certain that the amount needs the
    // cover, and not which answer shows it. So it gives a doubt, and the correction call can give the condition.
    if (found === null && item !== undefined && item.from === undefined && one.id !== item.id && one.from === undefined && one.condition !== null && namesCover(one.condition, item.text)) {
      const target = nameOf.get(one.id);
      return target === undefined ? [] : [{ target, forYes: false, ...certain }];
    }
    if (found?.itemId !== item?.id || found === null) {
      if (!isNamed || nameOf.has(one.id)) return [];
      return missing.has(one.id) ? [{ target: "", forYes: false, certainty: "missing" }] : (doubtful.get(one.id) ?? []).map((other) => ({ target: other, forYes: false, certainty: "unsure" }));
    }
    const target = nameOf.get(one.id);
    if (target !== undefined) return [{ target, forYes: found.answers.every(isYes), ...certain }];
    // A question that a later call can add can need the cover on its page.
    if (missing.has(one.id)) return [{ target: "", forYes: false, certainty: "missing" }];
    return (doubtful.get(one.id) ?? []).map((other) => ({ target: other, forYes: false, certainty: "unsure" }));
  });
  return [...fromRecords, ...fromSet, ...fromList];
}

function hasOwnCondition({ formName }: Question, pageId: string, item: ChecklistItem | undefined, { build, checklist, records }: Facts): boolean {
  if (item !== undefined && (item.condition !== null || item.required === "conditional")) return true;
  // The text can limit when to ask the cover. Such a condition can need a question outside the table. The model can also give a condition
  // that code refused, because its quote is not exact. The text can still have it.
  const isRefused = checklist.sections.some(({ model }) => model?.state === "read" && model.dropped.some(({ itemId, part }) => part === "condition" && itemId === item?.id));
  if (item?.from !== undefined && (item.doubt?.canHide === true || isRefused)) return true;
  const triggers = build.set.questionPages.flatMap((page) => page.questionTriggers);
  return records.some(({ target }) => target === formName) || triggers.some(({ targetQuestion }) => targetQuestion === formName) || build.set.pageTriggers.some(({ pageName }) => pageName === pageId);
}

// A question that moves with its cover.
type Follower = { name: string; text: string };
type Place = { followers?: Follower[]; isGeneral?: true; cover: Cover; question: Question & { formName: string }; table: Question; before: number; isClear: boolean; named?: string };
// names has the questions that a doubt speaks of with its cover.
// forPolicy has the questions that depend on a cover that the text gives to the policy.
type Found = { place: Place } | { doubt: PlaceDoubt; names?: string[] } | { forPolicy: string[] } | null;

// True when the section put another cover in the table of another section.
function hasCoverIn(table: Question, sectionId: string, { pages }: SpecBuild): boolean {
  const items = pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" && state.sectionId === sectionId ? state.items : []));
  const columns = new Set(items.flatMap((item) => (item.kind === "column" && item.formName === table.formName ? [item.column] : [])));
  return !items.some((item) => item.kind === "table" && item.formName === table.formName) && table.columns.some((column) => columns.has(column.formName ?? "") && isYesNo(column));
}

// The words about one item are clear, so only the section of such a question can give it to the policy with words that code cannot read. A clear
// sentence of another section also counts (placeWords).
const ownSection = (checklist: Checklist, sectionId: string): Checklist => ({ ...checklist, sections: checklist.sections.filter((section) => section.sectionId === sectionId) });

// The place in a MultiPage for the question, a doubt, or null when it stays on its page in silence.
function placeOf(name: string, sectionId: string, facts: Facts): Found {
  const { build, checklist, matches, listed, asking } = facts;
  const page = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === name));
  const question = page?.questions.find(({ formName }) => formName === name);
  if (page === undefined || question === undefined || RESERVED_PAGE_IDS.includes(page.questionPageId ?? "")) return null;
  // No row of the specification asks the question. A move would hide the fault or the doubt of the compare. But a general sentence can still
  // give a doubt, when the question can be one that a model read.
  const hasRow = matches.some(({ built }) => built.name === name) || [...asking.values()].some((names) => names.includes(name));
  const isOnlyListed = !hasRow && listed.has(name);
  // The compare gives such a question to the person already.
  if (isOnlyListed && !checklist.sections.some(({ items }) => items.some(({ id, from }) => from !== undefined && facts.doubtful.get(id)?.includes(name) === true))) return null;
  // The table to which code moved other questions of the section.
  const joined = movedTables(build).get(sectionId);
  const item = rowOf(name, facts);
  // Also true when it can be more than one question that a model read. Code then cannot check any of them.
  const isFromText = item?.from !== undefined || (item === undefined && checklist.sections.some(({ items }) => items.some(({ id, from }) => from !== undefined && asking.get(id)?.includes(name) === true)));
  const text = question.text ?? "";
  const words: CoverWords = { text, sectionId, rows: item === undefined ? [] : [item] };
  const title = checklist.sections.find((section) => section.sectionId === sectionId)?.title ?? "";
  // The words for the item in the amount, such as "for this boat", are no words of its subject.
  const isCoverOf = (amount: string | null, table?: Question) => isCoverFor(amount) || (amount !== null && table !== undefined && isCoverFor(withoutItems(amount, table.text ?? "")));
  const isCoverFor = (amount: string | null) => isYesNo(question) && isCover([text, ...(item === undefined ? [] : [item.text])], title, amount);
  const dependents = dependentsOf(name, item, facts);

  const namesOf = (table: Question) => table.columns.map((column) => columnName(table, column));
  // A question that shows the whole table, such as "Do you have any boats?", cannot be in that table.
  // The amounts of a table of claims are not the amounts of a cover.
  const tables = allQuestions(build.set).filter(({ controlType, formName, text: words }) => isMultiRow(controlType) && !/\bclaims?\b/.test(plainWords(words ?? "")) && !dependents.some(({ target }) => target === formName));
  const group = (): Found => (isYesNo(question) ? groupOf({ sectionId, text, name, question, pageId: page.questionPageId ?? "", item, words, dependents, tables }, facts) : null);
  if (isOnlyListed) return group();
  const multiPages = tables.filter(isMultiPage);
  const doubt = (table: Question | null, because: string | null, why: PlaceDoubt["why"]): Found => ({ doubt: { sectionId, text, because, tableText: table === null ? null : (table.text ?? ""), name, why } });
  // The move to the table, or the doubt that says why it is not possible.
  const placeIn = (table: Question, because: string | null, isEach: boolean, named?: string): Found => {
    // The words of a running text need a stricter judge than the words of a table.
    const isClear = named !== undefined || (isFromText ? coverIsForItems(checklist, words, table.text ?? "") : isEach);
    if (!hasRow || (item === undefined && isFromText)) return doubt(table, because, "not-clear");
    if (!isMultiPage(table)) return doubt(table, because, "grid");
    const others = dependents.filter(({ target }) => !namesOf(table).includes(target));
    const outside = others.map(({ certainty }) => certainty).filter((certainty) => certainty !== "certain");
    const needing = [...new Set(others.filter(({ certainty }) => certainty === "certain").map(({ target }) => target))];
    const hasCondition = hasOwnCondition(question, page.questionPageId ?? "", item, facts);
    const followers = hasCondition ? null : heldBy({ name, text, sectionId, table, targets: needing, isNamed: named !== undefined }, facts);
    if (followers === null) {
      const textOf = new Map(allQuestions(build.set).flatMap((one) => [[one.formName ?? "", one.text ?? ""] as const, ...one.columns.map((column) => [columnName(one, column), column.text ?? ""] as const)]));
      return { doubt: { sectionId, text, because, tableText: table.text ?? "", name, stops: { questions: needing.flatMap((target) => textOf.get(target) ?? []), hasCondition }, why: "used-elsewhere" } };
    }
    if (outside.length > 0) return doubt(table, because, outside.includes("missing") ? "missing-dependent" : "unsure-dependent");
    if (isFromText && !isClear && !coversAreForItems(checklist, table.text ?? "")) return doubt(table, because, "not-clear");
    const first = namesOf(table).findIndex((one) => dependents.some(({ target }) => target === one));
    return { place: { cover: { sectionId, text, because }, question: { ...question, formName: name }, table, before: first === -1 ? table.columns.length : first, isClear, ...(named === undefined ? {} : { named }), ...(followers.length === 0 ? {} : { followers }) } };
  };

  // An amount of a table depends on the question. An amount for the answer No is only a reason for a doubt.
  const amountOf = (table: Question, forYes: boolean) => table.columns.find((column) => isAmount(column) && dependents.some((one) => one.certainty === "certain" && (one.forYes || !forYes) && one.target === columnName(table, column)))?.text;
  const withAmount = multiPages.find((table) => amountOf(table, true) != null) ?? tables.find((table) => amountOf(table, false) != null);
  const moneyOf = (table: Question) => table.columns.find((column) => isOtherMoney(column) && dependents.some((one) => one.certainty === "certain" && one.target === columnName(table, column)))?.text;
  const withMoney = tables.find((table) => moneyOf(table) != null);
  // The specification asks the cover for each item. It has a clear word for the items, so it also decides for other money.
  const itemPlace = (): Found => {
    const nouns = askedItems(checklist, words);
    const mentioned = tables.filter((table) => mentionsItems(words, table.text ?? "") || nouns.some((noun) => isItemOf(noun, table.text ?? "")));
    const onlyMentioned = mentioned.length === 1 ? mentioned[0]! : null;
    // The other questions of the section are there already, so a question that is no cover follows them when the specification asks it for each item.
    const own = multiPages.filter((table) => table.formName === joined && nouns.some((noun) => isItemOf(noun, table.text ?? "")));
    if (own.length === 1 && !isCoverOf(null) && placeWords(checklist, words, own[0]!.text ?? "").policy === null) return placeIn(own[0]!, null, true);
    if (nouns.length === 0 || !isCoverOf(null)) return mentioned.length > 0 ? doubt(onlyMentioned, null, "not-clear") : nouns.length > 0 ? doubt(null, null, "which-table") : null;
    const asked = multiPages.filter((table) => nouns.some((noun) => isItemOf(noun, table.text ?? "")));
    const [single] = multiPages;
    // The specification can have another word for the items than the table, such as "property" for the table "Locations".
    const table = asked.length === 1 ? asked[0]! : asked.length === 0 && multiPages.length === 1 && hasCoverIn(single!, sectionId, build) ? single! : null;
    if (placeWords(checklist, words, table?.text ?? "").policy !== null) return doubt(table ?? onlyMentioned, null, "words-differ");
    if (table !== null) return placeIn(table, null, true);
    if (asked.length === 0 && onlyMentioned !== null) return placeIn(onlyMentioned, null, true);
    return doubt(null, null, "which-table");
  };
  // The words of the question ask about one item of the only table that has such items. A doubt here can only repeat a line that the person has.
  const isMatched = item?.from !== undefined && matches.some(({ built }) => built.name === name);
  const namedTables = isMatched ? multiPages.filter((table) => asksAboutItem(item.from!.quote, text, table.text ?? "")) : [];
  if (namedTables.length === 1 && !canBeForPolicy(ownSection(checklist, sectionId), words) && placeWords(checklist, words, namedTables[0]!.text ?? "").policy === null && !isAboutAllItems(checklist, words, namedTables[0]!.text ?? "")) {
    const found = placeIn(namedTables[0]!, null, true, item!.from!.quote);
    if (found !== null && "place" in found) return found;
  }
  const forItems = withAmount === undefined ? itemPlace() : null;
  if (forItems !== null) return forItems;
  const shown = withAmount ?? withMoney;
  if (shown !== undefined) {
    const because = amountOf(shown, false) ?? moneyOf(shown)!;
    const { each: eachAnywhere, eachHere, policy } = placeWords(checklist, words, shown.text ?? "");
    // A sentence of a text can name the cover and the items and say something else, such as a list of what a document shows.
    const each = isFromText ? eachHere : eachAnywhere;
    const isForItems = each || mentionsItems(words, shown.text ?? "");
    if (policy !== null) return policy === "here" && !isForItems ? null : doubt(shown, because, "words-differ");
    const amount = amountOf(shown, true);
    return amount != null && isCoverOf(amount, shown) ? placeIn(shown, amount, each) : doubt(shown, because, "not-clear");
  }
  const found = group();
  // The rows of a table are more exact than a general sentence, so such a sentence alone never moves a question of a row.
  if (isFromText || found === null || !("place" in found)) return found;
  const { place } = found;
  return { doubt: { ...place.cover, tableText: place.table.text ?? "", name, isGeneral: true, dependents: (place.followers ?? []).map((one) => one.text), hasAmount: true, why: "not-clear" }, names: (place.followers ?? []).map((one) => one.name) };
}

// The questions on a page of the policy that only the cover shows, and that go to the table with it. Such a question and its cover hold each other
// back. With isNamed, the cover is a question about one item. A question that only its answer shows is then about that item too, also when code is not
// certain which question of the section it is. It is null when one of them can be a question of the policy: no words of the specification ask it, the
// specification can give it to the policy, it is about all the items, it is a total or a cover of its own, its section has no question in the table, or another question of the policy also shows it.
function heldBy({ name, text, sectionId, table, targets, isNamed }: { name: string; text: string; sectionId: string; table: Question; targets: readonly string[]; isNamed: boolean }, facts: Facts): Follower[] | null {
  const { build, checklist, records, totals } = facts;
  const inTable = new Set(table.columns.map((column) => columnName(table, column)));
  const items = new Map(checklist.sections.flatMap((section) => section.items).map((item) => [item.id, item]));
  const states = build.pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? [state] : []));
  const isWithTable = (id: string) => states.some((state) => state.sectionId === id && state.items.some((item) => item.kind === "column" && item.formName === table.formName));
  const found = new Map<string, Follower>();
  const queue = [...targets];
  for (let target = queue.shift(); target !== undefined; target = queue.shift()) {
    if (target === name || inTable.has(target) || found.has(target)) continue;
    const page = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === target));
    const question = page?.questions.find(({ formName }) => formName === target);
    const own = states.find((state) => state.items.some((item) => item.kind === "question" && item.formName === target))?.sectionId;
    const row = rowOf(target, facts);
    const canBe = [...facts.doubtful].filter(([, names]) => names.includes(target)).flatMap(([id]) => items.get(id) ?? []);
    const rows = row !== undefined ? [row] : isNamed && canBe.every((one) => one.sectionId === own) ? canBe : [];
    if (question === undefined || own === undefined || rows.length === 0 || isMultiRow(question.controlType) || RESERVED_PAGE_IDS.includes(page?.questionPageId ?? "")) return null;
    if ((own !== sectionId && !isWithTable(own)) || totals.has(target)) return null;
    const words = question.text ?? "";
    const about: CoverWords = { text: words, sectionId: own, rows };
    if (isTotalText(words) || rows.some((one) => isTotalText(one.text)) || IS_LIMIT.test(plainWords(words)) || isAboutAllItems(checklist, about, table.text ?? "")) return null;
    // A sentence that code cannot read with certainty also stops the move.
    if (canBeForPolicy(isNamed ? ownSection(checklist, own) : checklist, about) || placeWords(checklist, about, table.text ?? "").policy !== null) return null;
    const beside = checklist.sections.find((section) => section.sectionId === own)?.items.filter((one) => !rows.includes(one)).map((one) => one.text) ?? [];
    if (isYesNo(question) && choosesCover([words, ...rows.map((one) => one.text)], beside, null)) return null;
    // The words can make it depend on more than the cover.
    if (!isNamed && row?.doubt?.canHide === true && ![text, ...[...found.values()].map((one) => one.text)].some((one) => namesCover(row.doubt!.text, one))) return null;
    const next = dependentsOf(target, row, facts);
    if (next.some(({ certainty }) => certainty !== "certain")) return null;
    found.set(target, { name: target, text: words });
    queue.push(...next.map((one) => one.target));
  }
  const canShow = (other: string | null) => [name, ...found.keys(), ...inTable].some((one) => isSame(one, other ?? ""));
  const isShownByOther = records.some((record) => found.has(record.target) && testedAnswers(record).some(({ question }) => !canShow(question))) || build.set.questionPages.flatMap((page) => page.questionTriggers).some(({ targetQuestion, rules }) => found.has(targetQuestion ?? "") && rules.some(({ testQuestionName }) => !canShow(testQuestionName)));
  return isShownByOther ? null : [...found.values()];
}

// The table of the questions that code moved, by section. A section with more than one has the first.
function movedTables({ pages }: SpecBuild): Map<string, string> {
  const items = pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : []));
  return new Map(items.flatMap((item) => (item.kind === "column" && item.isMoved === true ? [[item.sectionId, item.formName] as const] : [])).reverse());
}

// The MultiPage in which the model put questions of a section, by section. A table that the section built itself does not count, because its
// other questions then have their place beside the table. A section with more than one has the first.
function tablesOfModel({ set, pages }: SpecBuild): Map<string, string> {
  const isItems = new Set(allQuestions(set).filter(isMultiPage).map(({ formName }) => formName));
  return new Map(pages.flatMap((page) => page.sections).flatMap((state) => {
    const items = state.state === "built" ? state.items : [];
    const own = new Set(items.flatMap((item) => (item.kind === "table" ? [item.formName] : [])));
    const found = items.find((item) => item.kind === "column" && !own.has(item.formName) && isItems.has(item.formName));
    return found?.kind === "column" ? [[state.sectionId, found.formName] as const] : [];
  }));
}

// The amount for each item can have any type, such as a text for "Agreed hull value". Money with other words can be one too. A limit of the policy is
// none. A table counts when one of its columns does.
function canBeItemAmount(question: Question | TableColumn): boolean {
  if ("columns" in question && question.columns.some(canBeItemAmount)) return true;
  const words = plainWords(question.text ?? "");
  const isLimit = IS_LIMIT.test(words);
  return isLimit ? AMOUNT_WORDS.test(words.replace(/\b(?:limits?|indemnity)\b/g, " ")) : AMOUNT_WORDS.test(words) || isOtherMoney(question);
}

// True when nothing that depends on the question, directly or through another one, can be an amount for each item. An amount that code cannot see counts as one.
function hasNoItemAmount(name: string, item: ChecklistItem | undefined, facts: Facts): boolean {
  const fields = new Map<string, Question | TableColumn>(allQuestions(facts.build.set).flatMap((question) => [[question.formName ?? "", question] as const, ...question.columns.map((column) => [columnName(question, column), column] as const)]));
  const seen = new Set([name]);
  const queue = [...dependentsOf(name, item, facts)];
  for (let one = queue.shift(); one !== undefined; one = queue.shift()) {
    const field = fields.get(one.target);
    if (one.certainty !== "certain" || field === undefined || canBeItemAmount(field)) return false;
    if (seen.has(one.target)) continue;
    seen.add(one.target);
    queue.push(...dependentsOf(one.target, rowOf(one.target, facts), facts));
  }
  return true;
}

type Group = { sectionId: string; text: string; name: string; question: Question; pageId: string; item: ChecklistItem | undefined; words: CoverWords; dependents: readonly Dependent[]; tables: readonly Question[] };

// The sum insured or the value of an item. A limit or an indemnity is often one amount for the policy.
const IS_LIMIT = /\b(?:limits?|indemnity)\b/;
const isItemAmount = (question: Question) => isAmount(question) && !IS_LIMIT.test(plainWords(question.text ?? ""));

// The place of a cover when the only sign is a general sentence, such as "Cover is arranged boat by boat". The cover moves with each question
// that depends on it, but only when one of them is the sum insured or the value of an item. Each other cover gives a doubt.
function groupOf({ sectionId, text, name, question, pageId, item, words, dependents, tables }: Group, facts: Facts): Found {
  const { build, checklist } = facts;
  const nouns = generalItems(checklist).flatMap(({ noun, about }) => (about === "covers" ? [noun] : []));
  if (nouns.length === 0) return null;
  const found = tables.filter((table) => isMultiPage(table) && nouns.some((noun) => isItemOf(noun, table.text ?? "")));
  const table = found.length === 1 ? found[0]! : null;
  const { policy } = placeWords(checklist, words, table?.text ?? "");

  // Each question that depends on the cover, directly or through another one.
  const group = new Map<string, Question>();
  const certainties = new Set<Dependent["certainty"]>();
  let isElsewhere = hasOwnCondition(question, pageId, item, facts);
  const queue = [...dependents];
  for (let one = queue.shift(); one !== undefined; one = queue.shift()) {
    certainties.add(one.certainty);
    if (one.certainty !== "certain" || one.target === name || group.has(one.target)) continue;
    const own = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === one.target));
    const target = own?.questions.find(({ formName }) => formName === one.target);
    if (target === undefined || isMultiRow(target.controlType) || RESERVED_PAGE_IDS.includes(own?.questionPageId ?? "")) {
      isElsewhere = true;
      continue;
    }
    group.set(one.target, target);
    queue.push(...dependentsOf(one.target, rowOf(one.target, facts), facts));
  }
  if (policy === "here") return { forPolicy: [...group.keys()] };
  const inGroup = (other: string | null) => [name, ...group.keys()].some((one) => isSame(one, other ?? ""));
  const hasOther = facts.records.some((record) => group.has(record.target) && testedAnswers(record).some(({ question: by }) => !inGroup(by))) || build.set.questionPages.flatMap((page) => page.questionTriggers).some(({ targetQuestion, rules }) => group.has(targetQuestion ?? "") && rules.some(({ testQuestionName }) => !inGroup(testQuestionName)));

  const amount = [...group.values()].find(isItemAmount)?.text ?? null;
  const beside = checklist.sections.find((section) => section.sectionId === sectionId)?.items.filter((one) => one !== item).map((one) => one.text) ?? [];
  // The sum insured or the value of an item that depends on the question needs a doubt, also when the question can be no cover.
  const isChoice = choosesCover([text, ...(item === undefined ? [] : [item.text])], beside, amount);
  if (!isChoice && amount === null) return null;
  const followers = [...group].map(([formName, one]): Follower => ({ name: formName, text: one.text ?? "" }));
  const isForPolicy = policy !== null || [...group].some(([formName, one]) => placeWords(checklist, { text: one.text ?? "", sectionId, rows: [rowOf(formName, facts)].filter((row) => row !== undefined) }, table?.text ?? "").policy !== null);
  const why: PlaceDoubt["why"] | null =
    table === null ? "which-table" : isForPolicy ? "words-differ" : isElsewhere || hasOther ? "used-elsewhere" : certainties.has("missing") ? "missing-dependent" : certainties.has("unsure") ? "unsure-dependent" : item === undefined || amount === null || !isChoice ? "not-clear" : null;
  const isPolicyCover = isChoice && hasNoItemAmount(name, item, facts);
  if (table === null || why !== null) return { doubt: { sectionId, text, because: null, tableText: table?.text ?? null, name, isGeneral: true, dependents: followers.map((one) => one.text), ...(amount === null ? {} : { hasAmount: true as const }), ...(isPolicyCover ? { isPolicyCover: true as const } : {}), why: why ?? "which-table" }, names: [...group.keys()] };
  return { place: { cover: { sectionId, text, because: null }, question: { ...question, formName: name }, table, before: table.columns.length, isClear: false, followers, isGeneral: true } };
}

// A doubt for the sum insured or the value of an item on a page of the policy, when a general sentence arranges the covers for each item. The
// question that it depends on is not always yes or no, such as the level of a cover.
function amountDoubt(name: string, sectionId: string, { build, checklist, ...facts }: Facts): PlaceDoubt | null {
  const page = build.set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === name));
  const question = page?.questions.find(({ formName }) => formName === name);
  const nouns = generalItems(checklist).flatMap(({ noun, about }) => (about === "covers" ? [noun] : []));
  if (question === undefined || nouns.length === 0 || !isItemAmount(question) || RESERVED_PAGE_IDS.includes(page?.questionPageId ?? "")) return null;
  const found = allQuestions(build.set).filter((table) => isMultiPage(table) && nouns.some((noun) => isItemOf(noun, table.text ?? "")));
  const tableText = found.length === 1 ? (found[0]!.text ?? "") : null;
  const text = question.text ?? "";
  if (facts.totals.has(name)) return null;
  const row = rowOf(name, { build, checklist, ...facts });
  if (placeWords(checklist, { text, sectionId, rows: row === undefined ? [] : [row] }, tableText ?? "").policy === "here") return null;
  return { sectionId, text, because: null, tableText, name, isGeneral: true, isAmount: true, why: tableText === null ? "which-table" : "not-clear" };
}

// The amount of something else than the cover, such as "Voluntary excess". A note in brackets, or words after "including", only explain the amount.
const NO_COVER_AMOUNT = /\b(?:excess\w*|deductibles?|premiums?|fees?|turnover|wages?)\b/;

// True when a question of the section of a cover chooses the cover or asks for its amount. "Name of the yard" and "Any hull claims?" do neither.
function isOfCover(question: Question, cover: string): boolean {
  const text = question.text ?? "";
  const type = parseControlType(question.controlType);
  // A broker can also type a value in a text field.
  const isValue = type === "Text" && /\b(?:sums? insured|values?)$/.test(plainWords(withoutNote(text)));
  if ((isAmount(question) || isOtherMoney(question) || isValue) && !NO_COVER_AMOUNT.test(plainWords(withoutNote(text)).replace(/ (?:including|excluding|less) .*$/, ""))) return true;
  return type !== null && OPTION_TYPES.includes(type) && !/\bclaims?\b/.test(plainWords(text)) && (asksForCover([text], [`${cover} cover`]) || isSame(plainWords(text), plainWords(cover)));
}

// One doubt for the questions of a cover on a page of the policy, when a table of the specification gives the cover to each item. The sentences of
// the section can say nothing about the place, and the call that built the section can put the cover on the page all the same. names has the questions
// of the section with no doubt yet.
function givenDoubt(sectionId: string, names: readonly string[], places: readonly CoverPlace[], facts: Facts): PlaceDoubt | null {
  const { build, checklist } = facts;
  const given = placeOfTitle(checklist.sections.find((section) => section.sectionId === sectionId)?.title ?? "", places);
  if (given === null || given.noun === null) return null;
  const { noun, cover, heading, words } = given;
  const found = allQuestions(build.set).filter((table) => isMultiPage(table) && isItemOf(noun, table.text ?? ""));
  const tableText = found.length === 1 ? (found[0]!.text ?? "") : null;
  const pages = build.set.questionPages.filter(({ questionPageId }) => !RESERVED_PAGE_IDS.includes(questionPageId ?? ""));
  const questions = names.flatMap((name) => {
    const question = pages.flatMap((page) => page.questions).find(({ formName }) => formName === name);
    if (question === undefined || isMultiRow(question.controlType) || !isOfCover(question, cover)) return [];
    const text = question.text ?? "";
    const row = rowOf(name, facts);
    return isTotalText(text) || placeWords(checklist, { text, sectionId, rows: row === undefined ? [] : [row] }, tableText ?? "").policy === "here" ? [] : [{ name, text }];
  });
  const [first, ...others] = questions;
  if (first === undefined) return null;
  return { sectionId, text: first.text, because: null, tableText, name: first.name, ...(others.length === 0 ? {} : { dependents: others.map(({ text }) => text) }), given: { cover, heading, words, names: questions.map(({ name }) => name) }, why: tableText === null ? "which-table" : "not-clear" };
}

// The build with the cover and its followers in the table, in the order of the followers. It gives the problems when one of them does not apply.
function withGroup(build: SpecBuild, place: Place): { ok: true; build: SpecBuild } | { ok: false; problems: ApplyProblem[] } {
  let next = build;
  for (const name of [place.question.formName, ...(place.followers ?? []).map((one) => one.name)]) {
    const questions = allQuestions(next.set);
    const question = questions.find(({ formName }) => formName === name)!;
    const table = questions.find(({ formName }) => formName === place.table.formName)!;
    const one: Place = name === place.question.formName ? place : { ...place, question: { ...question, formName: name }, table, before: table.columns.length };
    const applied = withColumn(next.set, one);
    if (!applied.ok) return applied;
    next = withMove(next, applied.set, name, one);
  }
  return { ok: true, build: next };
}

// The set with the question as a column. The slice 2 apply makes and checks the column, as for each other column of a build.
function withColumn(set: QuestionSet, { question, table, before }: Place): { ok: true; set: QuestionSet } | { ok: false; problems: ApplyProblem[] } {
  const { formName, controlType, required, options, showOnFirstPremiumQuote, showOnMtaQuote, showOnRenewalQuote } = question;
  const without = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter((one) => one.formName !== formName), questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => targetQuestion !== formName) })) };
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
  const nameNow = (name: string) => (isSame(name, from) ? `${tableName}_${from}` : name);
  const withName = (asked: AskedCondition): AskedCondition => ({
    ...asked,
    question: nameNow(asked.question),
    target: nameNow(asked.target),
    ...(asked.and === undefined ? {} : { and: asked.and.map((tested) => ({ ...tested, question: nameNow(tested.question) })) }),
  });
  const renamed = mapStates(build.pages, (state) => {
    const conditions = "conditions" in state && state.conditions !== undefined ? { conditions: state.conditions.map((asked) => withName(asked)) } : {};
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

// True when the column can be the question in the same words or in other words. A column of another row of the specification,
// such as "Extended hull cover required?", is another question.
function asksSame(column: TableColumn, table: Question, { cover, question }: Place, facts: Facts): boolean {
  const text = column.text ?? "";
  if (plainWords(text) === plainWords(cover.text)) return true;
  const row = facts.matches.find(({ built }) => built.name === columnName(table, column))?.item;
  // "Hull sum insured" and "Hull description" have the subject of "Hull?", but they do not ask it.
  const type = parseControlType(column.controlType);
  return type !== null && OPTION_TYPES.includes(type) && hasAllWords(text, cover.text) && (row === undefined || row === rowOf(question.formName, facts));
}

function whyRefused(problems: readonly ApplyProblem[]): PlaceDoubt["why"] {
  if (problems.some(({ kind }) => kind === "name-reserved")) return "name-reserved";
  return problems.some(({ kind }) => kind === "name-refused" || kind === "name-case-only") ? "name-in-use" : "checks";
}

// Move each cover that is for each item to its MultiPage. It never changes the input, and it returns the same build when
// nothing moves. The required setting stays, so the caller runs setRequired after it. With no checklist code cannot know the
// words of the specification, so nothing moves. A move can show where another cover of its section goes, so the last pass is
// the first one that moves nothing, and the doubts are from it.
export function moveCovers(from: SpecBuild, checklist: Checklist): { build: SpecBuild; moves: PlaceMove[]; doubts: PlaceDoubt[]; stayed: PlaceStay[] } {
  const moves: PlaceMove[] = [];
  let pass = movePass(from, checklist);
  while (pass.moves.length > 0) {
    moves.push(...pass.moves);
    pass = movePass(pass.build, checklist);
  }
  return { build: pass.build, moves, doubts: pass.doubts, stayed: stayedIn(pass.build, checklist, pass.named) };
}

// Each question that stays when others of its section are in the table of the items. named has the ones with a doubt, and the ones that a cover of the policy keeps. A
// question that the specification clearly gives to the policy is right on its page.
function stayedIn(build: SpecBuild, checklist: Checklist, named: ReadonlySet<string>): PlaceStay[] {
  // The table of the moves comes before the one of the model.
  const byCode = movedTables(build);
  const moved = new Map([...tablesOfModel(build), ...byCode]);
  if (moved.size === 0) return [];
  const facts = factsOf(build, checklist);
  const byName = new Map(allQuestions(build.set).map((question) => [question.formName ?? "", question]));
  const isTableOfMoves = new Set(moved.values());
  const items = build.pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : []));
  const stayed = items.flatMap((item): PlaceStay[] => {
    if (item.kind !== "question" && item.kind !== "table") return [];
    const table = byName.get(moved.get(item.sectionId) ?? "");
    const question = isTableOfMoves.has(item.formName) || named.has(item.formName) ? undefined : byName.get(item.formName);
    if (table === undefined || question === undefined || NO_QUESTION.includes(parseControlType(question.controlType))) return [];
    const [text, tableText] = [question.text ?? "", table.text ?? ""];
    const row = rowOf(item.formName, facts);
    if (placeWords(checklist, { text, sectionId: item.sectionId, rows: row === undefined ? [] : [row] }, tableText).policy === "here") return [];
    const own = checklist.sections.find(({ sectionId }) => sectionId === item.sectionId);
    const beside = own?.items.filter((one) => one !== row).map((one) => one.text) ?? [];
    const isPolicyCover = isYesNo(question) && hasNoItemAmount(item.formName, row, facts) && asksForCover([text, ...(row === undefined ? [] : [row.text])], beside);
    return [{ sectionId: item.sectionId, name: item.formName, text, tableText, ...(isPolicyCover ? { isPolicyCover: true as const } : {}) }];
  });
  // A cover of the policy has its own line, so it does not count.
  const isUsual = (sectionId: string) => !byCode.has(sectionId) && items.filter((item) => item.kind === "column" && item.sectionId === sectionId && item.formName === moved.get(sectionId)).length <= stayed.filter((one) => one.sectionId === sectionId && one.isPolicyCover !== true).length;
  return stayed.map((one) => (one.isPolicyCover !== true && isUsual(one.sectionId) ? { ...one, isToCompare: true } : one));
}

function movePass(from: SpecBuild, checklist: Checklist): { build: SpecBuild; moves: PlaceMove[]; doubts: PlaceDoubt[]; named: ReadonlySet<string> } {
  let build = from;
  const moves: PlaceMove[] = [];
  const doubts: PlaceDoubt[] = [];
  // The questions that moved, or that a doubt names.
  const named = new Set<string>();
  if (checklist.sections.length === 0) return { build, moves, doubts, named };
  const questions = from.pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : [])).flatMap((item) => (item.kind === "question" ? [item] : []));
  let facts = factsOf(build, checklist);
  for (const { sectionId, formName } of questions) {
    const found = placeOf(formName, sectionId, facts);
    if (found === null) continue;
    named.add(formName);
    if ("forPolicy" in found) {
      found.forPolicy.forEach((name) => named.add(name));
      continue;
    }
    if ("doubt" in found) {
      doubts.push(found.doubt);
      found.names?.forEach((name) => named.add(name));
      continue;
    }
    const { place } = found;
    const { cover, table, isClear } = place;
    const tableText = table.text ?? "";
    const { followers = [], isGeneral } = place;
    followers.forEach(({ name }) => named.add(name));
    const doubt = (why: PlaceDoubt["why"]) => doubts.push({ ...cover, tableText, name: formName, ...(isGeneral === undefined ? {} : { isGeneral, dependents: followers.map(({ text }) => text), hasAmount: true as const }), why });
    const isThere = ({ name, text }: Follower) => table.columns.some((column) => asksSame(column, table, { ...place, cover: { ...cover, text }, question: { ...place.question, formName: name } }, facts));
    if ([{ name: formName, text: cover.text }, ...followers].some(isThere)) {
      doubt("asked-there");
      continue;
    }
    const applied = withGroup(build, place);
    if (!applied.ok) {
      doubt(whyRefused(applied.problems));
      continue;
    }
    const next = applied.build;
    const worse = whyWorse(build, next, checklist);
    if (worse !== null) {
      doubt(worse);
      continue;
    }
    build = next;
    facts = factsOf(build, checklist);
    moves.push({ ...cover, tableText, from: formName, name: `${table.formName}_${formName}`, isClear, ...(place.named === undefined ? {} : { named: place.named }) });
    moves.push(...followers.map((one): PlaceMove => ({ sectionId: cover.sectionId, text: one.text, because: null, tableText, from: one.name, name: `${table.formName}_${one.name}`, isClear, withCover: cover.text })));
  }
  doubts.push(...questions.flatMap(({ sectionId, formName }) => (named.has(formName) ? [] : (amountDoubt(formName, sectionId, facts) ?? []))));
  doubts.forEach(({ name }) => named.add(name));
  const places = coverPlaces(checklist);
  const given = places.length === 0 ? [] : [...new Set(questions.map(({ sectionId }) => sectionId))].flatMap((sectionId) => givenDoubt(sectionId, questions.filter((one) => one.sectionId === sectionId && !named.has(one.formName)).map(({ formName }) => formName), places, facts) ?? []);
  doubts.push(...given);
  given.flatMap((doubt) => doubt.given?.names ?? []).forEach((name) => named.add(name));
  return { build, moves, doubts, named };
}
