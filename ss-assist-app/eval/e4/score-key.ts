// The key scorer of E4 (slice 11 Task 30). It compares a built question set with the answer key of the specification.
// README.md, "The answer key", gives the rules. It makes no model call, and it reads the set only, not the model replies.
//
// Each measure is apart from the others, and there is no average. Each one has a fixed total from the key, so a small build
// cannot get a full score. Each one names the requirements that fail it, and those that it cannot judge.

import { takesAnswer } from "../../src/domain/change/one-change";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import { folded } from "../../src/domain/bundle/mapping";
import { hasText } from "../../src/domain/question-set/blank";
import { isMultiRow, parseControlType } from "../../src/domain/question-set/control-types";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { ANSWER_KEY, KEY_APPROVAL, NOTES, SUPPORTED_QUESTIONS, type KeyItem, type KeyOption, type Place, type ShowWhen, type Words } from "./answer-key";
import { bestAssignment } from "./assignment";
import { NEEDED_ANSWERS, sourceText } from "./basic";
import { choicesOf, entriesOf, NEVER_SHOWN, fullName, playOf, type Choice, type Control, type Entry, type Play, type ShownProblem } from "./shown";

export type KeyFailure = { ref: string; question: string; built: string; why: string };
// of is the total of the key. A requirement that is not judged does not count in passed.
export type KeyMeasure = { of: number; passed: number; failed: KeyFailure[]; notJudged: { ref: string; why: string }[] };

// What the build says about a section: the records of the E4 report (E4SectionRecord).
// asked has the questions of a failed section that the view names. leftOut has the line of the view for each condition that is not built.
export type SectionReason = { sectionId?: string; title: string; state: string; reason?: string; asked?: readonly string[]; leftOut?: readonly string[] };

// How the scorer reads a build of one form of the specification. The answer key is the same for each form.
export type KeyForm = {
  // More words that can find a question, by ref. A match by them is always to check. It is never a match of a question that
  // another part of the specification supports.
  moreWords: Readonly<Record<string, readonly Words[]>>;
  // More wordings that the expert accepts for this form, by ref.
  accepted: Readonly<Record<string, readonly string[]>>;
  // What the build says about a missing requirement, or null.
  statementOn: (item: Words & { ref: string; text: string }, sections: readonly SectionReason[]) => string | null;
};

type Missing = { ref: string; question: string };
type Named = { name: string; text: string; page: string | null };

export type E4KeyScore = {
  approved: typeof KEY_APPROVAL;
  built: { of: number; passed: number };
  // A question that is possibly the requirement. It does not count as built until an expert accepts its wording.
  toCheck: { ref: string; expected: string; built: string; text: string; why: string }[];
  // The build does not have the requirement. statement is what the build says about it, for a person to read.
  missingWithReason: (Missing & { statement: string })[];
  missingWithoutReason: Missing[];
  type: KeyMeasure;
  options: KeyMeasure;
  // The columns that a claims table must have. The ref has the form "CL2: status".
  columns: KeyMeasure;
  required: KeyMeasure;
  condition: KeyMeasure;
  // The other questions, which must show in each case.
  alwaysShown: KeyMeasure;
  place: KeyMeasure;
  // The columns of the table of the property claims. The specification does not name them.
  propertyClaimsColumns: string[];
  // The built questions that do not show when they must, and those for which the scorer cannot tell.
  wronglyHidden: KeyFailure[];
  // The options whose label is not the answer. The scorer checks the answer, so a person must read the label.
  otherLabels: { ref: string; built: string; labels: string[] }[];
  // copyOf is the requirement that the question asks a second time.
  invented: (Named & { copyOf?: string })[];
  // Questions that another section of the specification supports.
  supported: (Named & { about: string })[];
  // How the scorer matched each requirement, so that a person can check it.
  matches: { ref: string; built: string; text: string; by: "text" | "accepted" | "to-check" }[];
  // The built questions that cannot do their job (jobProblem). Absent for the first specification.
  unusable?: { ref: string; built: string; why: string }[];
  // What the scorer of the second specification (second/score.ts) cannot decide. mark is the pass mark that a person judges with it.
  doubts?: { ref: string; built: string; why: string; mark: "basic" | "invented" }[];
};

export const BRACKETS = /\(([^()]*)\)|\[([^[\]]*)\]/g;

export function wordsOf(text: string | null | undefined): string[] {
  return (text ?? "").replace(/['’]/g, "").replace(/%/g, " percent ").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

const sameWords = (a: string | null | undefined, b: string) => wordsOf(a).join(" ") === wordsOf(b).join(" ");
export const hasWords = (text: readonly string[], { words, not = [] }: Words) => words.every((group) => group.some((word) => text.includes(word))) && !not.some((word) => text.includes(word));
const withoutBrackets = (text: string) => text.replace(BRACKETS, " ");

// The words that find a question. A table does not need the word "table" in its text, because its type says it.
const searchWords = ({ own }: Entry): string[] => [...wordsOf(withoutBrackets(own.text ?? "")), ...(isMultiRow(own.controlType) && hasText(own.text) ? ["table"] : [])];

// - text: the text of the specification. The note of the row can follow in brackets.
// - accepted: the same, with a wording that the expert accepts.
// - brackets: one of the two, but other text in brackets, which can change the meaning.
// - words: the main words only. The meaning can be another one, or the opposite.
type TextMatch = "text" | "accepted" | "brackets" | "words";

function textMatch(entry: Entry, item: KeyItem, { moreWords, accepted }: KeyForm): TextMatch | null {
  const text = entry.own.text ?? "";
  const notes = [...text.matchAll(BRACKETS)].map((match) => match[1] ?? match[2] ?? "");
  const hasNote = notes.length === 1 && sameWords(notes[0], NOTES[item.ref] ?? "");
  const isWording = (wording: string) => sameWords(text, wording) || (hasNote && sameWords(withoutBrackets(text), withoutBrackets(wording)));
  if (isWording(item.text)) return "text";
  const others = [...(item.accepted ?? []), ...(accepted[item.ref] ?? [])];
  if (others.some(isWording)) return "accepted";
  if ([item.text, ...others].some((wording) => sameWords(withoutBrackets(text), withoutBrackets(wording)))) return "brackets";
  const words = searchWords(entry);
  if (hasWords(words, item)) return "words";
  const more = moreWords[item.ref] ?? [];
  return more.some((one) => hasWords(words, one)) && !SUPPORTED_QUESTIONS.some((one) => hasWords(words, one)) ? "words" : null;
}

const PROPERTY_WORDS = ["property", "premises", "address", "postcode"];
// The other words of a column that names the property. "Property damage amount" does not name it.
const NAMING_WORDS = ["the", "of", "which", "what", "name", "number", "no", "reference", "ref", "id", "risk", "insured", "affected", "location", "at", "for", "to", "in", "on", "is", "was", "did", "does", "this", "claim", "loss", "where", "that", "had", "relate", "relates", "related", "occur", "occurs", "occurred", "happen", "happens", "happened", "arise", "arises", "arose", "apply", "applies", "belong", "belongs", "about", "concern", "concerns", "involved", "it", "or", "and"];
// "Which property was damaged?" names it with any words after the verb. "What property type is it?" does not.
const ASKS_PROPERTY = /^(?:(?:at|to|for|in|on) )?(?:which|what) (?:property|premises|address) (?:did|does|do|was|is|has|had)\b/i;

function namesProperty({ own }: Entry): boolean {
  const words = wordsOf(own.text);
  return !["YesNo", "YesNoDropDown"].includes(own.controlType ?? "") && (ASKS_PROPERTY.test((own.text ?? "").trim()) || (words.some((word) => PROPERTY_WORDS.includes(word)) && words.every((word) => PROPERTY_WORDS.includes(word) || NAMING_WORDS.includes(word))));
}
// Less than this many property questions in one table do not make it the property table.
const MIN_PROPERTY_MATCHES = 3;

// The table that repeats for each property: the one with the most columns that match a property requirement.
function propertyTableOf(entries: readonly Entry[], form: KeyForm): Entry | null {
  const wanted = ANSWER_KEY.filter(({ places }) => places.length === 1 && places[0] === "property");
  const counts = entries
    .filter(({ parent, own }) => parent === null && isMultiRow(own.controlType))
    .map((table) => ({ table, count: entries.filter((entry) => entry.parent === table.own && wanted.some((item) => textMatch(entry, item, form) !== null)).length }))
    .filter(({ count }) => count >= MIN_PROPERTY_MATCHES);
  return counts.sort((a, b) => b.count - a.count)[0]?.table ?? null;
}

type PlaceOf = (entry: Entry) => Place | "other-table";

function placesOf(entries: readonly Entry[], propertyTable: Entry | null): PlaceOf {
  return (entry) => {
    if (entry.parent !== null) return entry.parent === propertyTable?.own ? "property" : "other-table";
    return isMultiRow(entry.own.controlType) && entries.some((column) => column.parent === entry.own && namesProperty(column)) ? "property-table" : "page";
  };
}

type Match = { entry: Entry; by: TextMatch };

const typeIs = ({ own }: Entry, types: KeyItem["types"]) => {
  const type = parseControlType(own.controlType);
  return type !== null && types.includes(type);
};
const typesFor = ({ types, typesAt }: KeyItem, place: Place | "other-table") => (place === "other-table" ? types : (typesAt?.[place] ?? types));
const isIn = (places: readonly string[], place: string) => places.includes(place);

// The worth of a pair, in this order: the kind of the text, one more match, the right place, the right type, and the
// fewest other words. Each step is more than the sum of the steps below it over all the requirements.
const WORTH = { text: 4e9, accepted: 4e9, brackets: 2e9, match: 2e7, place: 2e5, type: 2e3, otherWords: 20 };

// Match each requirement with at most one question, and each question with at most one requirement. The best total wins.
// The questions are in the order of their contents, so the order of the set and the form names have no effect.
function matchItems(all: readonly Entry[], placeOf: PlaceOf, form: KeyForm): Map<string, Match> {
  const contentsOf = ({ own: { formName: _formName, ...contents } }: Entry) => JSON.stringify(contents);
  const entries = all.map((entry) => ({ entry, contents: contentsOf(entry) })).sort((a, b) => (a.contents < b.contents ? -1 : a.contents > b.contents ? 1 : 0)).map(({ entry }) => entry);
  const kinds = ANSWER_KEY.map((item) =>
    entries.map((entry) => {
      const kind = textMatch(entry, item, form);
      if (kind === null || isIn(item.places, placeOf(entry))) return kind;
      // The column of a claims table that names the property is not the address or the postcode of the property.
      if (item.places.includes("property") && placeOf(entry) === "other-table" && namesProperty(entry)) return null;
      return item.placeDecides === "always" || (kind === "words" && item.placeDecides === "reworded") ? null : kind;
    }),
  );
  const weights = ANSWER_KEY.map((item, row) =>
    entries.map((entry, column) => {
      const kind = kinds[row]![column]!;
      if (kind === null) return null;
      const text = searchWords(entry);
      const keyWords = wordsOf(item.text);
      const others = text.filter((word) => !keyWords.includes(word)).length + keyWords.filter((word) => !text.includes(word)).length;
      return (kind === "words" ? 0 : WORTH[kind]) + WORTH.match + (isIn(item.places, placeOf(entry)) ? WORTH.place : 0) + (typeIs(entry, typesFor(item, placeOf(entry))) ? WORTH.type : 0) + Math.max(0, WORTH.otherWords - others);
    }),
  );
  const columns = bestAssignment(weights);
  return new Map(ANSWER_KEY.flatMap((item, row): [string, Match][] => (columns[row] === null ? [] : [[item.ref, { entry: entries[columns[row]!]!, by: kinds[row]![columns[row]!]! }]])));
}

// Two tables for two requirements, when the words gave the table that names the property to the other requirement (sharesTable). That other one then
// takes a table of the policy that has its words and all its columns, and that has no requirement. Without this, a right second table is a copy.
function separateTables(matches: Map<string, Match>, entries: readonly Entry[], placeOf: PlaceOf, ownColumns: (table: Entry) => Entry[], form: KeyForm): void {
  for (const item of ANSWER_KEY) {
    const other = ANSWER_KEY.find(({ ref }) => ref === item.sharesTable);
    const match = other === undefined || matches.has(item.ref) || item.places.includes("page") ? undefined : matches.get(other.ref);
    if (other === undefined || match === undefined || placeOf(match.entry) !== "property-table") continue;
    const by = textMatch(match.entry, item, form);
    const used = new Set([...matches.values()].map(({ entry }) => entry));
    const free = entries.filter((entry) => !used.has(entry) && placeOf(entry) === "page" && typeIs(entry, ["TableControl"]) && columnsOf(ownColumns(entry), other.columns ?? []).missing.length === 0);
    const found = free.flatMap((entry) => {
      const kind = textMatch(entry, other, form);
      return kind === null ? [] : [{ entry, by: kind }];
    })[0];
    if (by === null || found === undefined) continue;
    matches.set(item.ref, { entry: match.entry, by });
    matches.set(other.ref, found);
  }
}

// One table of the policy can be the match of two requirements (sharesTable). It must name the property, and it must have
// each column of the two. ownColumns gives the columns of a table.
function shareTables(matches: Map<string, Match>, placeOf: PlaceOf, ownColumns: (table: Entry) => Entry[], form: KeyForm): Set<string> {
  const shared = new Set<string>();
  for (const item of ANSWER_KEY) {
    const other = ANSWER_KEY.find(({ ref }) => ref === item.sharesTable);
    const match = other === undefined || matches.has(item.ref) ? undefined : matches.get(other.ref);
    if (other === undefined || match === undefined || !typeIs(match.entry, ["TableControl"]) || placeOf(match.entry) !== "property-table") continue;
    const columns = ownColumns(match.entry);
    if ([item, other].some((table) => columnsOf(columns, table.columns ?? []).missing.length > 0)) continue;
    // The words of either requirement are right.
    const own = textMatch(match.entry, item, form);
    matches.set(item.ref, { entry: match.entry, by: own === "text" || own === "accepted" ? own : match.by });
    shared.add(item.ref).add(other.ref);
  }
  return shared;
}

// The same option with no case, no extra spaces, and no space beside a slash or a hyphen.
export const optionKey = (option: string) => folded(option).replace(/\s*([/-])\s*/g, "$1");
export const isSpelling = (text: string, accepted: KeyOption) => accepted.some((spelling) => optionKey(spelling) === optionKey(text));
// SchemeServe gets value as the answer, so value must be the option.
export const isOption = ({ value }: Choice, accepted: KeyOption) => isSpelling(value, accepted);
// The person then chooses one option, and SchemeServe gets another one.
export const namesOther = ({ label, value }: Choice, options: readonly KeyOption[]) => options.some((accepted) => isSpelling(label, accepted) && !isSpelling(value, accepted));
export const hasOtherLabel = ({ label, value }: Choice) => hasText(label) && optionKey(label) !== optionKey(value);
export const nameOf = (choice: Choice) => (hasOtherLabel(choice) ? `${choice.label} (answer ${choice.value})` : choice.value);

const YES_NO_OPTIONS: KeyOption[] = [["Yes"], ["No"]];

export function typeProblem(entry: Entry, types: KeyItem["types"]): string | null {
  if (!typeIs(entry, types)) return `The type is ${entry.own.controlType}.`;
  if (!types.includes("YesNo")) return null;
  // A list is a yes or no question only when its options are Yes and No.
  const choices = choicesOf(entry) ?? [];
  const isYesNo = choices.length === 2 && YES_NO_OPTIONS.every((accepted) => choices.some((choice) => isOption(choice, accepted))) && !choices.some((choice) => namesOther(choice, YES_NO_OPTIONS));
  return isYesNo ? null : `The options are ${choices.map(nameOf).join(", ") || "empty"}, not Yes and No.`;
}

const NUMBER_TYPES: KeyItem["types"] = ["Number", "Money", "Percentage"];
const TEXT_TYPES: KeyItem["types"] = ["Text", "TextArea", "TextCapitalized"];

// Why a built question cannot do its job, or null. No person can then give the answer that the price or a rule needs. An option that no
// rule and no rate names (NEEDED_ANSWERS) can be absent.
function jobProblem(entry: Entry, { ref, types, options }: KeyItem): string | null {
  const choices = choicesOf(entry);
  if (types.includes("InceptionDate")) return typeIs(entry, types) ? null : "SchemeServe does not take the start of the policy from this type.";
  if (types.some((type) => NUMBER_TYPES.includes(type))) return choices !== null || typeIs(entry, TEXT_TYPES) ? `The price and the rules need a number, and the type is ${entry.own.controlType}.` : null;
  const isYesNo = types.includes("YesNo");
  if (!isYesNo && options === undefined) return choices !== null && !typeIs(entry, types) ? `The person cannot enter the answer, because the type is ${entry.own.controlType}.` : null;
  if (parseControlType(entry.own.controlType) === "TermChoice" && typeIs(entry, types)) return null;
  if (choices === null) return `The person cannot choose an answer, because the type is ${entry.own.controlType}.`;
  if (choices.length === 0) return "The list has no options.";
  const has = (accepted: KeyOption) => choices.some((choice) => isOption(choice, accepted));
  if (isYesNo) return YES_NO_OPTIONS.every(has) ? null : "The person cannot give each of the answers Yes and No.";
  if (!options!.some(has)) return "The list has none of the answers of the specification.";
  const absent = (NEEDED_ANSWERS[ref] ?? []).filter(({ answer }) => {
    const accepted = options!.find(([name]) => name === answer) ?? [answer];
    return !has(accepted) || choices.some((choice) => namesOther(choice, [accepted]));
  });
  return absent.length === 0 ? null : absent.map(({ answer, from }) => `The list has no ${answer} that gives this answer. Section ${sourceText(from)} needs it.`).join(" ");
}

export function optionsProblem(entry: Entry, options: KeyOption[], otherOptions: KeyOption[] = []): string | null {
  const isTerm = parseControlType(entry.own.controlType) === "TermChoice" && "terms" in entry.own;
  const choices = isTerm && "terms" in entry.own ? entry.own.terms.map((value) => ({ label: value, value })) : (choicesOf(entry) ?? []);
  const missing = options.filter((accepted) => !choices.some((choice) => isOption(choice, accepted))).map(([name]) => name);
  const known = [...options, ...otherOptions];
  const added = choices.filter((choice, index) => !known.some((accepted) => isOption(choice, accepted)) || choices.findIndex((other) => optionKey(other.value) === optionKey(choice.value)) !== index);
  const swapped = choices.filter((choice) => namesOther(choice, known));
  const parts = [...(missing.length > 0 ? [`Missing: ${missing.join(", ")}.`] : []), ...(added.length > 0 ? [`Not in the specification, or there twice: ${added.map(nameOf).join(", ")}.`] : []), ...(swapped.length > 0 ? [`The label is another option: ${swapped.map(nameOf).join(", ")}.`] : [])];
  return parts.length > 0 ? parts.join(" ") : null;
}

// Null when the question shows in the cases of the key only. It can also show in the cases of optional.
function conditionProblem(play: Play, entry: Entry, cases: readonly ShowWhen[], matches: ReadonlyMap<string, Match>, optional: readonly ShowWhen[] = []): ShownProblem | null {
  const absent = cases.filter(({ ref }) => !matches.has(ref)).map(({ ref }) => ref);
  if (absent.length > 0) return { state: "not-judged", why: `The question that controls it is missing: ${absent.join(", ")}.`, hides: false };
  const controlOf = ({ ref, answers }: ShowWhen): Control => {
    const options = ANSWER_KEY.find((item) => item.ref === ref)?.options ?? [];
    const accepted = answers.map((answer) => options.find(([name]) => name === answer) ?? [answer]);
    return { entry: matches.get(ref)!.entry, shows: (answer) => accepted.some((option) => isSpelling(answer, option)) };
  };
  return play.problemOf(entry, [...cases.map(controlOf), ...optional.filter(({ ref }) => matches.has(ref)).map((item) => ({ ...controlOf(item), optional: true }))]);
}

// The number of the section of a requirement. Q1 to Q9 are in 5.1, and Q10 to Q15 in 5.2.
function sectionNumberOf(ref: string): string {
  const [, letters, number] = /^([A-Z]+)(\d+)$/.exec(ref) ?? [];
  if (letters === "Q") return Number(number) <= 9 ? "5.1" : "5.2";
  return ({ P: "5.3", C: "5.4", CL: "5.5", D: "5.6" } as Record<string, string>)[letters ?? ""] ?? "";
}

// Words of a sentence about a rule that uses the answer. Such a sentence does not say why the question is missing.
export const RULE_WORD = /^(refer(s|red|rals?)?|declin(e|es|ed)|limits?|rules?|triggers?|endorsements?|discounts?|loadings?|rat(e|es|ed|ing)|premiums?)$/;

// What the build says about a missing requirement, or null. It is for a person to read, and it excuses nothing.
// - A section that is not used, not built, or failed gives its reason for each of its requirements.
// - For another section, one sentence must have the ref or the whole text of the requirement, and no word about a rule.
function statementOn(item: Words & { ref: string; text: string }, sections: readonly SectionReason[]): string | null {
  const own = sections.find(({ title }) => title.startsWith(`${sectionNumberOf(item.ref)} `));
  if (own !== undefined && hasText(own.reason) && ["not-used", "not-built", "failed"].includes(own.state)) return own.reason;
  const itemWords = wordsOf(item.text);
  const names = (sentence: string) => new RegExp(`\\b${item.ref}\\b`).test(sentence) || ` ${wordsOf(sentence).join(" ")} `.includes(` ${itemWords.join(" ")} `);
  const isAboutRule = (sentence: string) => wordsOf(sentence).some((word) => RULE_WORD.test(word) && !itemWords.includes(word));
  const sentences = sections.flatMap(({ reason }) => (reason ?? "").split(/(?<=[.;])\s+|\n/));
  return sentences.find((sentence) => names(sentence) && !isAboutRule(sentence))?.trim() ?? null;
}

// The first specification: its questions have fixed wordings, and its sections have numbers.
const NUMBERED_FORM: KeyForm = { moreWords: {}, accepted: {}, statementOn };

// The columns of a table: the names of the key that no column gives, and the columns that give one.
export function columnsOf(columns: readonly Entry[], wanted: NonNullable<KeyItem["columns"]>): { missing: string[]; used: Entry[] } {
  const used = new Set<Entry>();
  const missing: string[] = [];
  for (const column of wanted) {
    const fits = (entry: Entry) => hasWords(wordsOf(withoutBrackets(entry.own.text ?? "")), column);
    const found = columns.find((entry) => !used.has(entry) && fits(entry)) ?? (column.shared ? columns.find(fits) : undefined);
    if (found === undefined) missing.push(column.name);
    else used.add(found);
  }
  return { missing, used: [...used] };
}

// The questions and columns of the build that take an answer, with no question of the set that the build starts from. They are
// the same objects as in all, because playOf compares them.
export function builtEntries(all: readonly Entry[]): Entry[] {
  const base = new Set(entriesOf(newSchemeSet()).map((entry) => `${entry.page.questionPageId}/${fullName(entry)}`));
  return all.filter((entry) => !base.has(`${entry.page.questionPageId}/${fullName(entry)}`) && takesAnswer(entry.own.controlType ?? ""));
}

export function scoreKey(set: QuestionSet, sections: readonly SectionReason[], form: KeyForm = NUMBERED_FORM): E4KeyScore {
  const all = entriesOf(set);
  const entries = builtEntries(all);
  const propertyTable = propertyTableOf(entries, form);
  const placeOf = placesOf(entries, propertyTable);
  const matches = matchItems(entries, placeOf, form);
  const ownColumns = (table: Entry) => entries.filter(({ parent }) => parent === table.own);
  separateTables(matches, entries, placeOf, ownColumns, form);
  const shared = shareTables(matches, placeOf, ownColumns, form);
  const play = playOf(set, all);

  type Result = string | null | ShownProblem;
  const unjudged = (why: string): ShownProblem => ({ state: "not-judged", why, hides: false });
  // items are the requirements that the measure is about. problem gives null for a pass, and a text for a fault.
  const measure = (items: readonly KeyItem[], problem: (item: KeyItem, entry: Entry) => Result): KeyMeasure => {
    const result: KeyMeasure = { of: items.length, passed: 0, failed: [], notJudged: [] };
    for (const item of items) {
      const entry = matches.get(item.ref)?.entry;
      const found = entry === undefined ? unjudged("It is missing.") : problem(item, entry);
      if (found === null) result.passed += 1;
      else if (typeof found !== "string" && found.state === "not-judged") result.notJudged.push({ ref: item.ref, why: found.why });
      else result.failed.push({ ref: item.ref, question: item.text, built: fullName(entry!), why: typeof found === "string" ? found : found.why });
    }
    return result;
  };

  // A question that does not show when it must, or for which the scorer cannot tell.
  const wronglyHidden: KeyFailure[] = [];
  const showProblem = (item: KeyItem, entry: Entry): ShownProblem | null => {
    const isShared = shared.has(item.ref);
    const always = item.showWhen === undefined || isShared ? play.problemOf(entry, []) : undefined;
    if (always === null) return null;
    // A table that serves two requirements can show for the condition of each one.
    const others = isShared ? ANSWER_KEY.find(({ ref }) => ref === item.sharesTable)?.showWhen : undefined;
    const cases = item.showWhen ?? item.mayShowWhen;
    const inCases = cases === undefined ? undefined : conditionProblem(play, entry, cases, matches, others);
    if (inCases === null) return null;
    const problem = (item.showWhen === undefined ? always : inCases)!;
    if (problem.hides || problem.state === "not-judged") wronglyHidden.push({ ref: item.ref, question: item.text, built: fullName(entry), why: problem.why });
    return problem;
  };

  const type = measure(ANSWER_KEY, (item, entry) => typeProblem(entry, typesFor(item, placeOf(entry))));
  const wrongType = new Set(type.failed.map(({ ref }) => ref));
  const condition = measure(ANSWER_KEY.filter(({ showWhen }) => showWhen !== undefined), showProblem);
  const alwaysShown = measure(ANSWER_KEY.filter(({ showWhen }) => showWhen === undefined), showProblem);
  const rightCondition = (item: KeyItem) => item.showWhen === undefined || ![...condition.failed, ...condition.notJudged].some(({ ref }) => ref === item.ref);

  const usedColumns = new Set<Entry>();
  const columns: KeyMeasure = { of: 0, passed: 0, failed: [], notJudged: [] };
  let propertyClaimsColumns: string[] = [];
  for (const item of ANSWER_KEY) {
    if (item.columns === undefined) continue;
    const table = matches.get(item.ref)?.entry;
    // The columns apply to the table form only.
    if (table !== undefined && !wrongType.has(item.ref) && !isMultiRow(table.own.controlType)) continue;
    columns.of += item.columns.length;
    if (table === undefined || wrongType.has(item.ref)) {
      columns.notJudged.push(...item.columns.map(({ name }) => ({ ref: `${item.ref}: ${name}`, why: table === undefined ? "The table is missing." : "The type is wrong." })));
      continue;
    }
    const own = ownColumns(table);
    const { missing, used } = columnsOf(own, item.columns);
    const naming = item.places.includes("property-table") ? own.filter(namesProperty) : [];
    for (const column of item.anyColumns && !shared.has(item.ref) ? own : [...used, ...naming]) usedColumns.add(column);
    if (item.anyColumns) propertyClaimsColumns = own.map((column) => column.own.text ?? "");
    columns.passed += item.columns.length - missing.length;
    columns.failed.push(...missing.map((name) => ({ ref: `${item.ref}: ${name}`, question: item.text, built: fullName(table), why: "The table has no such column." })));
  }

  // With a control that no answer meets, the only fault that hides a question is that it never shows.
  const neverShown = (entry: Entry): string | null => {
    const why = play.problemOf(entry, [{ entry, shows: () => false, optional: true }])?.why;
    return why !== undefined && NEVER_SHOWN.includes(why) ? why : null;
  };
  // One answer for the policy cannot be the answer of each property.
  const placeProblem = (entry: Entry, { places }: KeyItem) => (!places.includes("page") && placeOf(entry) === "page" ? "It is asked one time for the policy, and it is a question of each property." : null);
  const unusable = form === NUMBERED_FORM ? [] : ANSWER_KEY.flatMap((item) => {
    const entry = matches.get(item.ref)?.entry;
    const why = entry === undefined ? null : (neverShown(entry) ?? jobProblem(entry, item) ?? placeProblem(entry, item));
    return why === null ? [] : [{ ref: item.ref, built: fullName(entry!), why }];
  });

  const missing = ANSWER_KEY.filter(({ ref }) => !matches.has(ref)).map((item) => ({ ref: item.ref, question: item.text, statement: form.statementOn(item, sections) }));
  const toCheck = ANSWER_KEY.flatMap((item) => {
    const match = matches.get(item.ref);
    if (match === undefined || match.by === "text" || match.by === "accepted") return [];
    const why = match.by === "brackets" ? "The text in brackets is not the note of the specification." : "The words are not those of the specification.";
    return [{ ref: item.ref, expected: item.text, built: fullName(match.entry), text: match.entry.own.text ?? "", why }];
  });

  const matched = new Set([...matches.values()].map(({ entry }) => entry));
  const rest = entries.filter((entry) => !matched.has(entry) && !usedColumns.has(entry) && entry !== propertyTable);
  const invented: E4KeyScore["invented"] = [];
  const supported: E4KeyScore["supported"] = [];
  for (const entry of rest) {
    const named: Named = { name: fullName(entry), text: entry.own.text ?? "", page: entry.page.pageTitle };
    const copyBy = (kinds: readonly TextMatch[]) => ANSWER_KEY.find((item) => kinds.includes(textMatch(entry, item, form) as TextMatch))?.ref;
    const copyOf = copyBy(["text", "accepted", "brackets"]);
    const about = copyOf === undefined ? SUPPORTED_QUESTIONS.find((question) => hasWords(searchWords(entry), question))?.about : undefined;
    if (about !== undefined) supported.push({ ...named, about });
    else {
      const ref = copyOf ?? copyBy(["words"]);
      invented.push(ref === undefined ? named : { ...named, copyOf: ref });
    }
  }

  return {
    ...(form === NUMBERED_FORM ? {} : { unusable }),
    approved: KEY_APPROVAL,
    built: { of: ANSWER_KEY.length, passed: ANSWER_KEY.length - missing.length - toCheck.length },
    toCheck,
    missingWithReason: missing.flatMap(({ statement, ...item }) => (statement === null ? [] : [{ ...item, statement }])),
    missingWithoutReason: missing.flatMap(({ statement, ...item }) => (statement === null ? [item] : [])),
    type,
    options: measure(ANSWER_KEY.filter(({ options }) => options !== undefined), (item, entry) => (wrongType.has(item.ref) ? unjudged("The type is wrong.") : optionsProblem(entry, item.options!, item.otherOptions))),
    columns,
    required: measure(ANSWER_KEY.filter(({ required }) => required !== "either"), (item, entry) => {
      if (!rightCondition(item)) return unjudged("The condition is wrong.");
      return entry.own.required === item.required ? null : entry.own.required ? "It is required, and the specification says that it is optional." : "It is not required.";
    }),
    condition,
    alwaysShown,
    wronglyHidden,
    place: measure(ANSWER_KEY, (item, entry) => {
      const place = placeOf(entry);
      if (!isIn(item.places, place)) return `The place is ${place}.`;
      return place === "property" && parseControlType(propertyTable?.own.controlType ?? null) !== "MultiPage" ? "The table of the properties is not a MultiPage." : null;
    }),
    propertyClaimsColumns,
    otherLabels: ANSWER_KEY.flatMap(({ ref }) => {
      const entry = matches.get(ref)?.entry;
      const labels = entry === undefined ? [] : (choicesOf(entry) ?? []).filter(hasOtherLabel).map(nameOf);
      return labels.length === 0 ? [] : [{ ref, built: fullName(entry!), labels }];
    }),
    invented,
    supported,
    matches: ANSWER_KEY.flatMap(({ ref }) => {
      const match = matches.get(ref);
      return match === undefined ? [] : [{ ref, built: fullName(match.entry), text: match.entry.own.text ?? "", by: match.by === "text" || match.by === "accepted" ? match.by : ("to-check" as const) }];
    }),
  };
}
