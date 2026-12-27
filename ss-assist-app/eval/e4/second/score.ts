// The scorer of the second specification of E4. It compares a built question set with the draft key of answer-key.ts. It makes no
// model call. It gives the same report as the scorer of the first key (score-key.ts), so the runner, the judge, and the text of the
// report serve both.
//
// It has rules of its own for the parts that the first key does not have:
// - Two lists, one for the drivers and one for the vehicles. The vehicles have a condition on the list itself (LIST_REF).
// - A condition on two answers, and a condition on a number.
// - The points where two builds are right (TWO_RIGHT).
//
// Certain and not certain. unusable holds the faults that are certain: a basic question that has one counts as missing. doubts holds
// what the scorer cannot decide, and a person reads each one. When the scorer does not know a word, an option, or a column, the
// result is a doubt and never a pass.

import { isMultiRow, parseControlType } from "../../../src/domain/question-set/control-types";
import { newSchemeSet } from "../../../src/domain/build/new-scheme-set";
import { hasText } from "../../../src/domain/question-set/blank";
import type { QuestionSet } from "../../../src/domain/question-set/types";
import { bestAssignment } from "../assignment";
import { BRACKETS, builtEntries, columnsOf, hasOtherLabel, hasWords, isOption, isSpelling, nameOf, namesOther, optionKey, optionsProblem, typeProblem, wordsOf, type E4KeyScore, type KeyForm, type KeyMeasure, type SectionReason } from "../score-key";
import { choicesOf, entriesOf, fullName, NEVER_SHOWN, NO_CONDITION, playOf, type Choice, type Control, type Entry, type ShownProblem } from "../shown";
import { ANSWER_KEY, GROUPS, HIDDEN_NEEDS, KEY_APPROVAL, type KeyItem, type Place, type ShowWhen } from "./answer-key";
import { ACCEPTED, AS_YES_NO, MORE_WORDS, NOT_NEEDED, NUMBERS, SECURITY_WORDS, TURNED } from "./words";

// The ref of the condition of the vehicle list itself.
export const LIST_REF = "VL";
export const LIST_TEXT = "The list of the vehicles that the business owns";

type Doubt = NonNullable<E4KeyScore["doubts"]>[number];
type Finding = { state: "fail" | "to-check"; why: string };
const wrong = (why: string): Finding => ({ state: "fail", why });
const open = (why: string): Finding => ({ state: "to-check", why });

type Kind = "text" | "accepted" | "brackets" | "words";
// entries has more than one question when two or more questions do the job of one: the make and the model, or the kinds of security.
type Match = { entries: Entry[]; by: Kind };
type Where = Place | "losses" | "other-table";

const withoutBrackets = (text: string) => text.replace(BRACKETS, " ");
const textOf = ({ own }: Entry) => own.text ?? "";
const searchWords = (entry: Entry) => wordsOf(withoutBrackets(textOf(entry)));
const same = (a: string, b: string) => wordsOf(a).join(" ") === wordsOf(b).join(" ");
const typeOf = ({ own }: Entry) => parseControlType(own.controlType);
const typeIn = (entry: Entry, types: readonly string[]) => types.includes(typeOf(entry) ?? "");
const itemOf = new Map(ANSWER_KEY.map((item) => [item.ref, item]));
const YES_NO: KeyItem["types"] = ["YesNo", "YesNoDropDown", "Radio", "DropDown"];
const isYesNo = (entry: Entry) => typeProblem(entry, YES_NO) === null;
const asksYesNo = ({ types, options }: KeyItem) => types.includes("YesNo") && options === undefined;

function kindOf(entry: Entry, item: KeyItem, isInPlace: boolean): Kind | null {
  const text = textOf(entry);
  if (same(text, item.text)) return "text";
  const accepted = ACCEPTED[item.ref] ?? [];
  if (accepted.some((wording) => same(text, wording))) return "accepted";
  if ([item.text, ...accepted].some((wording) => same(withoutBrackets(text), withoutBrackets(wording)))) return "brackets";
  const words = searchWords(entry);
  // The words of the key for a list are short, such as "name". So they count only in the list.
  if ((item.place === "page" || isInPlace) && hasWords(words, item)) return "words";
  return (MORE_WORDS[item.ref] ?? []).some((one) => hasWords(words, one)) ? "words" : null;
}

// The driver list, the vehicle list, and the table of the losses: for each one the table with the most columns that fit.
const MIN_COLUMNS = 3;
function tablesOf(entries: readonly Entry[]): Map<Entry, "driver" | "vehicle" | "losses"> {
  const losses = itemOf.get("H2")!;
  const own = (table: Entry) => entries.filter(({ parent }) => parent === table.own);
  const countOf = (table: Entry, place: Place) => own(table).filter((column) => ANSWER_KEY.some((item) => item.place === place && kindOf(column, item, true) !== null)).length;
  const ranked = entries
    .filter((entry) => entry.parent === null && isMultiRow(entry.own.controlType))
    .flatMap((table) => {
      const fit = losses.columns!.length - columnsOf(own(table), losses.columns!).missing.length;
      const counts = { driver: countOf(table, "driver"), vehicle: countOf(table, "vehicle"), losses: fit + (kindOf(table, losses, true) === null ? 0 : MIN_COLUMNS) };
      return (["driver", "vehicle", "losses"] as const).map((role) => ({ table, role, count: counts[role] }));
    })
    .filter(({ count }) => count >= MIN_COLUMNS)
    .sort((a, b) => b.count - a.count);
  const roles = new Map<Entry, "driver" | "vehicle" | "losses">();
  for (const { table, role } of ranked) if (!roles.has(table) && ![...roles.values()].includes(role)) roles.set(table, role);
  return roles;
}

// The kinds of security as a question each. Null when the build has one list, or nothing.
function securityParts(page: readonly Entry[]): (Entry | null)[] | null {
  const isSingle = (entry: Entry) => isYesNo(entry) || (typeOf(entry) === "CheckBox" && (entry.own.options ?? []).length <= 1);
  const used = new Set<Entry>();
  const parts = SECURITY_WORDS.map((words) => {
    const found = page.find((entry) => !used.has(entry) && isSingle(entry) && hasWords(searchWords(entry), words)) ?? null;
    if (found !== null) used.add(found);
    return found;
  });
  const hasList = page.some((entry) => !isSingle(entry) && (entry.own.options ?? []).length > 1 && kindOf(entry, itemOf.get("P4")!, true) !== null);
  return hasList || used.size === 0 ? null : parts;
}

// The worth of a pair, in this order: the kind of the text, one more match, the right place, the right type, and the fewest other words.
const WORTH = { text: 4e9, accepted: 4e9, brackets: 2e9, match: 2e7, place: 2e5, type: 2e3, otherWords: 20 };

function matchAll(entries: readonly Entry[], items: readonly KeyItem[], whereOf: (entry: Entry) => Where): Map<string, Match> {
  // The order of the contents decides between two equal pairs, so the form names have no effect.
  const contentsOf = ({ own: { formName: _formName, ...contents } }: Entry) => JSON.stringify(contents);
  const sorted = entries.map((entry) => ({ entry, contents: contentsOf(entry) })).sort((a, b) => (a.contents < b.contents ? -1 : a.contents > b.contents ? 1 : 0)).map(({ entry }) => entry);
  const kinds = items.map((item) =>
    sorted.map((entry) => {
      // Only the losses are a table. A text box for them is the wrong type.
      if (isMultiRow(entry.own.controlType) ? item.ref !== "H2" : item.ref === "H2" && !typeIn(entry, ["Text", "TextArea"])) return null;
      return kindOf(entry, item, whereOf(entry) === item.place);
    }),
  );
  const weights = items.map((item, row) =>
    sorted.map((entry, column) => {
      const kind = kinds[row]![column]!;
      if (kind === null) return null;
      const text = searchWords(entry);
      const keyWords = wordsOf(item.text);
      const others = text.filter((word) => !keyWords.includes(word)).length + keyWords.filter((word) => !text.includes(word)).length;
      const isInPlace = whereOf(entry) === item.place || (item.ref === "H2" && whereOf(entry) === "losses");
      return (kind === "words" ? 0 : WORTH[kind]) + WORTH.match + (isInPlace ? WORTH.place : 0) + (typeIn(entry, item.types) ? WORTH.type : 0) + Math.max(0, WORTH.otherWords - others);
    }),
  );
  const columns = bestAssignment(weights);
  return new Map(items.flatMap((item, row): [string, Match][] => (columns[row] === null ? [] : [[item.ref, { entries: [sorted[columns[row]!]!], by: kinds[row]![columns[row]!]! }]])));
}

const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const numbersIn = (text: string) => (text.toLowerCase().match(/\d+(?:\.\d+)?|[a-z]+/g) ?? []).flatMap((token) => (/^\d/.test(token) ? [Number(token)] : NUMBER_WORDS[token] === undefined ? [] : [NUMBER_WORDS[token]!]));

function numberFinding(entry: Entry, ref: string): Finding | null {
  const rule = NUMBERS[ref];
  if (rule === undefined) return null;
  const numbers = numbersIn(textOf(entry));
  if (numbers.length === 0) return rule.must ? open(`"${textOf(entry)}" does not say the number. ${rule.why}`) : null;
  if (numbers.every((number) => number === rule.is)) return null;
  return numbers.includes(rule.is) ? open(`"${textOf(entry)}" has another number too. ${rule.why}`) : wrong(`"${textOf(entry)}" is a wrong question. ${rule.why}`);
}

// The two answers of the key that Yes and No stand for, when the build asks a list of two answers as a yes or no question.
function asYesNo(entry: Entry, { ref, options }: KeyItem): { Yes: string; No: string } | null {
  const words = searchWords(entry);
  const found = isYesNo(entry) ? (AS_YES_NO[ref] ?? []).find((one) => hasWords(words, { words: [one.words], not: one.not })) : undefined;
  return found === undefined ? null : { Yes: found.yes, No: options!.map(([name]) => name!).find((name) => name !== found.yes)! };
}

const optionsOf = (entry: Entry): Choice[] | null => choicesOf(entry) ?? (typeOf(entry) === "CheckBox" ? (entry.own.options ?? []).map(({ key, value }) => ({ label: key ?? "", value: value ?? "" })) : null);
const unknownOptions = (entry: Entry, options: KeyItem["options"] = []) => (optionsOf(entry) ?? []).filter((choice) => !options.some((accepted) => isOption(choice, accepted)));

// Words that do not say what a question is about.
const GENERAL_WORDS = ["type", "kind", "sort", "form", "which", "what", "who", "where", "is", "are", "was", "the", "a", "an", "of", "for", "or", "on", "in", "at", "any", "one", "only", "name", "number", "level", "main"];

// A question can name the answers and not its subject, such as "Is the business a sole trader or a partnership?". So an unmatched list with
// exactly the options of a missing question is that question. The two must also share a word about the subject that is not a word of the
// options. With more than one such list or question, code does not choose. The words do not prove the meaning, so a person checks each one.
function matchOptions(entries: readonly Entry[], items: readonly KeyItem[]): [string, Match][] {
  const fits = (entry: Entry, item: KeyItem): boolean => {
    const choices = choicesOf(entry);
    const options = item.options ?? [];
    if (options.length === 0 || choices === null || choices.length !== options.length || !options.every((accepted) => choices.some((choice) => isOption(choice, accepted)))) return false;
    const more = MORE_WORDS[item.ref] ?? [];
    const outside = [...GENERAL_WORDS, ...options.flat().flatMap(wordsOf)];
    const subject = [...wordsOf(item.text), ...[item, ...more].flatMap(({ words }) => words.flat())].filter((word) => !outside.includes(word));
    return searchWords(entry).some((word) => subject.includes(word));
  };
  return items.flatMap((item): [string, Match][] => {
    const found = entries.filter((entry) => fits(entry, item));
    const isOnly = found.length === 1 && items.filter((other) => fits(found[0]!, other)).length === 1;
    return isOnly ? [[item.ref, { entries: found, by: "words" }]] : [];
  });
}

// The box for notes that each new scheme has. It answers H7 while the set keeps it as it is: an optional text area with the same text, on
// view. The scorer must see it, because a message of the build does not prove that the box is there.
const NOTES_REF = "H7";
const NOTES = entriesOf(newSchemeSet()).find((entry) => fullName(entry) === "AdditionalNotes")!;
const NOTES_ANSWER = "answered by a question that each new scheme has";
const isNotes = (entry: Entry) =>
  fullName(entry) === fullName(NOTES) && entry.page.questionPageId === NOTES.page.questionPageId && same(textOf(entry), textOf(NOTES)) && typeOf(entry) === "TextArea" && entry.own.required === false;

function listFindings(entry: Entry, { ref, options = [] }: KeyItem): Finding[] {
  const choices = optionsOf(entry);
  if (choices === null) return ref === "B17" && typeOf(entry) === "Number" ? [open("It is a number, and the text gives a list that ends with five or more.")] : [wrong(`The person cannot choose an answer, because the type is ${entry.own.controlType}.`)];
  if (choices.length === 0) return [wrong("The list has no options.")];
  if (asYesNo(entry, { ref, options } as KeyItem) !== null) return [open("It is a yes or no question in place of the two answers of the text.")];
  const unknown = unknownOptions(entry, options);
  const absent = options.filter((accepted) => !choices.some((choice) => isOption(choice, accepted))).map(([name]) => name!);
  const needed = absent.filter((name) => !(NOT_NEEDED[ref] ?? []).includes(name));
  const swapped = choices.filter((choice) => namesOther(choice, options));
  const twice = choices.filter((choice, index) => choices.findIndex((other) => optionKey(other.value) === optionKey(choice.value)) !== index);
  const extra = unknown.map(nameOf).join(", ");
  return [
    ...(swapped.length > 0 ? [wrong(`The label is another option: ${swapped.map(nameOf).join(", ")}.`)] : []),
    // An answer that code does not know can be a needed one in other words. With fewer such answers than absent ones, at least one is absent.
    ...(needed.length === 0 ? [] : [(needed.length > unknown.length ? wrong : open)(`The list has no ${needed.join(", ")}, and a rate or a rule needs it.${extra === "" ? "" : ` It has ${extra}, which the text does not have.`}`)]),
    ...(needed.length === 0 && absent.length > 0 ? [open(`The list has no ${absent.join(", ")}.`)] : []),
    ...(needed.length === 0 && extra !== "" ? [open(`The list has ${extra}, which the text does not have.`)] : []),
    ...(twice.length > 0 ? [open(`The list has ${twice.map(nameOf).join(", ")} two times.`)] : []),
    ...(swapped.length === 0 && choices.some(hasOtherLabel) ? [open(`A label is not the answer: ${choices.filter(hasOtherLabel).map(nameOf).join(", ")}.`)] : []),
  ];
}

const TEXT_TYPES = ["Text", "TextArea", "TextCapitalized"];
const NUMBER_TYPES = ["Number", "Money", "Percentage"];
const POSTCODE_TYPES = ["Address", "ePostcode_Address_Lookup", "Client.Address", "Postcode"];

// Why the type and the options stop the job of the question, or what a person must read.
function jobFindings(entry: Entry, item: KeyItem, hasPostcode: boolean): Finding[] {
  const { ref, types, options } = item;
  const type = entry.own.controlType;
  if (ref === "H2") return isMultiRow(type) ? [] : [wrong(`It has no line for each loss, because the type is ${type}.`)];
  if (ref === "P1") return typeIn(entry, POSTCODE_TYPES) || hasPostcode ? [] : [wrong(`The rate needs the postcode, and the type is ${type}.`)];
  if (types.includes("InceptionDate")) return typeIn(entry, types) ? [] : [wrong("SchemeServe does not take the start of the policy from this type.")];
  if (types.includes("DatePicker")) return typeIn(entry, types) ? [] : [wrong(`The rate and the rules need a date, and the type is ${type}.`)];
  if (types.some((one) => NUMBER_TYPES.includes(one))) return choicesOf(entry) !== null || !typeIn(entry, NUMBER_TYPES) ? [wrong(`The price and the rules need a number, and the type is ${type}.`)] : [];
  if (options !== undefined) return listFindings(entry, item);
  if (asksYesNo(item)) {
    if (typeIn(entry, types.filter((one) => one === "CheckBox"))) return [];
    const problem = typeProblem(entry, YES_NO);
    return problem === null ? [] : [wrong(`The person cannot give each of the answers Yes and No. ${problem}`)];
  }
  return choicesOf(entry) !== null || (!typeIn(entry, types) && !typeIn(entry, TEXT_TYPES)) ? [wrong(`The person cannot enter the answer, because the type is ${type}.`)] : [];
}

// The wordings of the columns that need no person.
const COLUMN_TEXTS: Readonly<Record<string, readonly string[]>> = {
  date: ["Date", "Date of the loss"],
  "driver involved": ["Driver involved", "The driver involved"],
  "what happened": ["What happened"],
  "amount paid": ["Amount paid", "The amount paid"],
  "amount outstanding": ["Amount outstanding", "Amount still outstanding", "The amount still outstanding"],
  "at fault": ["At fault", "Was our side at fault?"],
};

type Losses = { missing: string[]; unknown: Entry[]; used: Entry[]; findings: Finding[] };
function lossColumns(table: Entry, columns: readonly Entry[]): Losses {
  const wanted = itemOf.get("H2")!.columns!;
  const { missing, used } = columnsOf(columns, wanted);
  const unknown = columns.filter((column) => !used.includes(column));
  const findings: Finding[] = [];
  if (missing.length > 0) findings.push((missing.length > unknown.length ? wrong : open)(`The table ${fullName(table)} has no column for: ${missing.join(", ")}.${unknown.length === 0 ? "" : ` It has ${unknown.map((column) => `"${textOf(column)}"`).join(", ")}.`}`));
  for (const { name, words } of wanted) {
    const column = used.find((one) => hasWords(searchWords(one), { words }));
    if (column === undefined) continue;
    if (!COLUMN_TEXTS[name]!.some((text) => same(text, textOf(column)))) findings.push(open(`Read if the column "${textOf(column)}" is the ${name}.`));
    if (name.startsWith("amount") && !typeIn(column, ["Money", "Number"])) findings.push(wrong(`A referral needs the total, and the column "${textOf(column)}" has the type ${column.own.controlType}.`));
    if (name === "date" && !typeIn(column, ["DatePicker"])) findings.push(open(`The column "${textOf(column)}" has the type ${column.own.controlType}.`));
  }
  return { missing, unknown, used, findings };
}

const LIST_CASES = GROUPS.find(({ place }) => place === "vehicle")!.showWhen!;
const MOST_DRIVERS = GROUPS.find(({ place }) => place === "driver")!.most!;
const PREMISES_POSTCODES = ["Postcode", "Postcode of the premises", "Premises postcode", "Postcode of the premises address"];

export function scoreSecond(set: QuestionSet, sections: readonly SectionReason[], form: KeyForm): E4KeyScore {
  const all = entriesOf(set);
  const built = builtEntries(all);
  const roles = tablesOf(built);
  const tableOf = (role: "driver" | "vehicle" | "losses") => [...roles].find(([, own]) => own === role)?.[0];
  const whereOf = (entry: Entry): Where => {
    if (roles.get(entry) === "losses") return "losses";
    if (entry.parent === null) return "page";
    return [...roles].find(([table]) => table.own === entry.parent)?.[1] ?? "other-table";
  };
  const lists = ["driver", "vehicle"].flatMap((role) => tableOf(role as "driver" | "vehicle") ?? []);
  const pool = built.filter((entry) => !lists.includes(entry) && !(entry.parent !== null && whereOf(entry) === "losses"));

  const parts = securityParts(pool.filter((entry) => whereOf(entry) === "page"));
  const partEntries = (parts ?? []).flatMap((part) => part ?? []);
  const matches = matchAll(pool.filter((entry) => !partEntries.includes(entry)), ANSWER_KEY.filter(({ ref }) => ref !== "P4" || parts === null), whereOf);
  if (parts !== null) matches.set("P4", { entries: partEntries, by: parts.every((part, index) => part === null || isSpelling(textOf(part), itemOf.get("P4")!.options![index]!)) ? "text" : "words" });

  const isMatched = (entry: Entry) => [...matches.values()].some(({ entries }) => entries.includes(entry));
  for (const [ref, match] of matchOptions(pool.filter((entry) => !partEntries.includes(entry) && !isMatched(entry)), ANSWER_KEY.filter((item) => !matches.has(item.ref)))) matches.set(ref, match);
  // The lookup gives the make and the model too.
  const registration = matches.get("V1");
  const lookup = registration !== undefined && typeOf(registration.entries[0]!) === "DvlaLookup" ? registration : undefined;
  if (lookup !== undefined && !matches.has("V2")) matches.set("V2", { entries: lookup.entries, by: lookup.by });
  // The make and the model can be two questions.
  const makeModel = matches.get("V2");
  let makeModelGap: string | null = null;
  if (makeModel !== undefined && lookup === undefined) {
    const [first] = makeModel.entries;
    const absent = ["make", "model"].filter((word) => !searchWords(first!).includes(word));
    if (absent.length === 1) {
      const other = pool.find((entry) => entry !== first && entry.parent === first!.parent && !isMatched(entry) && searchWords(entry).includes(absent[0]!));
      if (other === undefined) makeModelGap = absent[0]!;
      else makeModel.entries.push(other);
    }
  }

  const play = playOf(set, all);
  const notes = matches.has(NOTES_REF) ? undefined : all.find((entry) => isNotes(entry) && play.problemOf(entry, []) === null);
  if (notes !== undefined) matches.set(NOTES_REF, { entries: [notes], by: "accepted" });
  const notJudged = (why: string): ShownProblem => ({ state: "not-judged", why, hides: false });
  // The control of a case, or why the scorer cannot judge it.
  const controlOf = (when: ShowWhen): Control | string => {
    const match = matches.get(when.ref);
    if (match === undefined) return `The question that controls it is missing: ${when.ref}.`;
    const entry = match.entries[0]!;
    const item = itemOf.get(when.ref)!;
    if ("moreThan" in when) {
      const limit = when.moreThan;
      if (choicesOf(entry) !== null) return `${when.ref} is a list, so the scorer cannot try each amount.`;
      return { entry, shows: (answer) => answer.trim() !== "" && Number(answer) > limit, tries: [limit, limit + 1].map(String) };
    }
    const two = asYesNo(entry, item);
    if (two !== null) return { entry, shows: (answer) => when.answers.includes(two[answer as "Yes" | "No"] ?? "") };
    const choices = choicesOf(entry);
    if (choices === null) return `${when.ref} has no list of answers, so the scorer cannot try them.`;
    const known = item.options ?? [["Yes"], ["No"]];
    if (choices.some((choice) => !known.some((accepted) => isOption(choice, accepted)))) return `${when.ref} has an answer that the text does not have.`;
    const isTurned = searchWords(entry).some((word) => (TURNED[when.ref] ?? []).includes(word));
    const answers = isTurned ? ["Yes", "No"].filter((answer) => !when.answers.includes(answer)) : when.answers;
    const accepted = answers.map((answer) => known.find(([name]) => name === answer) ?? [answer]);
    return { entry, shows: (answer) => accepted.some((option) => isSpelling(answer, option)) };
  };
  const problemOf = (entry: Entry, cases: readonly ShowWhen[], needsAll: boolean): ShownProblem | null => {
    const controls = cases.map(controlOf);
    const unclear = controls.find((control) => typeof control === "string");
    if (typeof unclear === "string") return notJudged(unclear);
    return play.problemOf(entry, controls as Control[], needsAll);
  };

  const vehicles = tableOf("vehicle");
  // The list itself. SchemeServe can have the condition on the list or on its page.
  const listProblem = vehicles === undefined ? null : problemOf(vehicles, LIST_CASES, false);
  const hasOwnTrigger = (entry: Entry) => set.questionPages.some((page) => page.questionTriggers.some(({ targetQuestion }) => targetQuestion === fullName(entry)));
  const showProblem = (item: KeyItem, entry: Entry): ShownProblem | null => {
    const own = item.showWhenAll ?? item.showWhen ?? [];
    if (whereOf(entry) === "vehicle" && item.place === "vehicle") {
      if (listProblem !== null) return notJudged(`The condition of the list is ${listProblem.state === "failed" ? "wrong" : "not certain"}.`);
      if (own.length > 0 && !hasOwnTrigger(entry)) return { state: "failed", why: NO_CONDITION, hides: false };
      // Each question of the list has at most one case of its own, so all the cases must be true.
      return problemOf(entry, [...LIST_CASES, ...own], true);
    }
    return problemOf(entry, own, item.showWhenAll !== undefined);
  };
  const showProblems = new Map<string, ShownProblem | null>();
  for (const item of ANSWER_KEY) {
    const match = matches.get(item.ref);
    if (match === undefined) continue;
    const found = match.entries.map((entry) => showProblem(item, entry)).filter((problem) => problem !== null);
    showProblems.set(item.ref, found.find(({ state }) => state === "failed") ?? found[0] ?? null);
  }

  type Result = string | null | ShownProblem;
  const measure = (items: readonly KeyItem[], problem: (item: KeyItem, entry: Entry, match: Match) => Result): KeyMeasure => {
    const result: KeyMeasure = { of: items.length, passed: 0, failed: [], notJudged: [] };
    for (const item of items) {
      const match = matches.get(item.ref);
      const found = match === undefined ? [notJudged("It is missing.")] : match.entries.map((entry) => problem(item, entry, match)).filter((one) => one !== null);
      const fault = found.find((one) => typeof one === "string" || one.state === "failed") ?? found[0];
      if (fault === undefined) result.passed += 1;
      else if (typeof fault !== "string" && fault.state === "not-judged") result.notJudged.push({ ref: item.ref, why: fault.why });
      else result.failed.push({ ref: item.ref, question: item.text, built: match!.entries.map(fullName).join(", "), why: typeof fault === "string" ? fault : fault.why });
    }
    return result;
  };

  const placeFinding = (item: KeyItem, entry: Entry): Finding | null => {
    const where = whereOf(entry);
    if (where === item.place || (item.ref === "H2" && where === "losses")) return null;
    if (where === "other-table" || where === "losses") return open(`It is in the table ${entry.parent?.formName ?? fullName(entry)}, and code cannot tell what the table holds.`);
    if (item.place === "page") return wrong(`It is asked for each ${where}, and the text asks for it one time for the policy.`);
    return wrong(where === "page" ? `It is asked one time for the policy, and the text asks for it for each ${item.place}.` : `It is asked for each ${where}, and the text asks for it for each ${item.place}.`);
  };
  // A required column stops a quote when a table has no rows, so the flag does not count there (TWO_RIGHT).
  const isTableColumn = (entry: Entry) => typeOf({ ...entry, own: entry.parent ?? entry.own }) === "TableControl" && entry.parent !== null;
  const requiredProblem = (item: KeyItem, entry: Entry): string | null => {
    if (item.ref === "P4") return typeOf(entry) === "CheckBox" && entry.own.required ? "It is required, so a business with no such security gets no price." : null;
    if (item.required === "either" || isTableColumn(entry) || entry.own.required === item.required) return null;
    return entry.own.required ? "It is required, and the text says that it is optional." : "It is not required, so the broker can get a price with no answer.";
  };

  const pagePostcode = pool.find((entry) => !isMatched(entry) && whereOf(entry) === "page" && typeOf(entry) === "Postcode" && searchWords(entry).includes("postcode"));
  const losses = matches.get("H2")?.entries[0];
  const lossReport = losses === undefined || !isMultiRow(losses.own.controlType) ? null : lossColumns(losses, built.filter(({ parent }) => parent === losses.own));

  const unusable: NonNullable<E4KeyScore["unusable"]> = [];
  const doubts: Doubt[] = [];
  for (const item of ANSWER_KEY) {
    const match = matches.get(item.ref);
    if (match === undefined) continue;
    const isWording = match.by === "text" || match.by === "accepted";
    const isLookup = item.ref === "V2" && match === matches.get("V2") && lookup !== undefined && match.entries[0] === lookup.entries[0];
    const conditionIsRight = showProblems.get(item.ref) === null;
    const findings = match.entries.flatMap((entry): Finding[] => {
      const never = play.problemOf(entry, [{ entry, shows: () => false, optional: true }])?.why;
      const place = placeFinding(item, entry);
      const number = isWording ? null : numberFinding(entry, item.ref);
      const required = conditionIsRight ? requiredProblem(item, entry) : null;
      return [
        ...(never !== undefined && NEVER_SHOWN.includes(never) ? [wrong(never)] : []),
        ...(place === null ? [] : [place]),
        ...(number === null ? [] : [number]),
        ...(isLookup || (item.ref === "P4" && parts !== null) ? [] : jobFindings(entry, item, pagePostcode !== undefined)),
        ...(required === null ? [] : [wrong(required)]),
      ];
    });
    if (item.ref === "P4" && parts !== null) {
      const absent = item.options!.filter((_, index) => parts[index] === null).map(([name]) => name!);
      const needed = absent.filter((name) => !NOT_NEEDED.P4!.includes(name));
      if (needed.length > 0) findings.push(wrong(`The build does not ask about: ${needed.join(", ")}.`));
      else if (absent.length > 0) findings.push(open(`The build does not ask about: ${absent.join(", ")}.`));
    }
    if (item.ref === "V2" && makeModelGap !== null) findings.push(wrong(`The build does not ask for the ${makeModelGap}.`));
    if (item.ref === "H2" && lossReport !== null) {
      findings.push(...lossReport.findings);
      const hidden = lossReport.used.filter((column) => hasOwnTrigger(column) || !column.own.showOnFirstPremiumQuote || !column.own.showOnMtaQuote || !column.own.showOnRenewalQuote);
      if (hidden.length > 0) findings.push(open(`A case hides a column of the losses, and the text gives no such case: ${hidden.map(textOf).join(", ")}.`));
    }
    if (item.ref === "D1") {
      const drivers = tableOf("driver")?.own;
      const limit = drivers !== undefined && "maxPageLimit" in drivers ? drivers.maxPageLimit : undefined;
      if (limit !== undefined && limit !== MOST_DRIVERS) findings.push(open(`The list takes ${limit} drivers, and the text permits ${MOST_DRIVERS}.`));
    }
    const name = match.entries.map(fullName).join(", ");
    const certain = findings.filter(({ state }) => state === "fail");
    if (certain.length > 0) unusable.push({ ref: item.ref, built: name, why: certain.map(({ why }) => why).join(" ") });
    doubts.push(...findings.filter(({ state }) => state === "to-check").map(({ why }): Doubt => ({ ref: item.ref, built: name, why, mark: "basic" })));
  }

  // Each new scheme has the box for notes, so the set has no answer to H7 only when the build took the box away. No message excuses that.
  const missing = ANSWER_KEY.filter(({ ref }) => !matches.has(ref)).map((item) => ({ ref: item.ref, question: item.text, statement: item.ref === NOTES_REF ? null : form.statementOn(item, sections) }));
  const toCheck = ANSWER_KEY.flatMap((item) => {
    const match = matches.get(item.ref);
    if (match === undefined || match.by === "text" || match.by === "accepted") return [];
    return [{ ref: item.ref, expected: item.text, built: match.entries.map(fullName).join(", "), text: match.entries.map(textOf).join(" / "), why: match.by === "brackets" ? "The text in brackets is not in the key." : "The words are not those of the key." }];
  });

  const invented: E4KeyScore["invented"] = [];
  const supported: E4KeyScore["supported"] = [];
  const named = (entry: Entry) => ({ name: fullName(entry), text: textOf(entry), page: entry.page.pageTitle });
  for (const entry of built) {
    const isLossColumn = losses !== undefined && entry.parent === losses.own;
    if (isMatched(entry) || lists.includes(entry) || isLossColumn) continue;
    if (entry === pagePostcode && matches.has("P1")) {
      // TWO_RIGHT: the postcode can be a question of its own.
      if (!PREMISES_POSTCODES.some((text) => same(text, textOf(entry)))) supported.push({ ...named(entry), about: "The postcode of the premises" });
      continue;
    }
    // Only the same wording is a certain copy: that of the key, or that of a matched question in the same place. By words, it can also be a missing question.
    const isTwin = (other: Entry) => same(textOf(entry), textOf(other)) && whereOf(entry) === whereOf(other);
    const copy = ANSWER_KEY.find((item) => ["text", "accepted"].includes(kindOf(entry, item, false) ?? "")) ?? ANSWER_KEY.find(({ ref }) => matches.get(ref)?.entries.some(isTwin));
    const need = copy === undefined ? HIDDEN_NEEDS.find((one) => hasWords(wordsOf(`${textOf(entry)} ${entry.parent?.text ?? ""}`), one)) : undefined;
    if (need !== undefined) supported.push({ ...named(entry), about: need.about });
    else if (copy === undefined) invented.push(named(entry));
    else {
      const first = matches.get(copy.ref)?.entries;
      // The judge puts the name at the start of its line, so the name holds the message and both form names.
      invented.push({ ...named(entry), ...(first === undefined ? {} : { name: `Asked twice, as ${(first.filter(isTwin).length > 0 ? first.filter(isTwin) : first).map(fullName).join(", ")} and ${fullName(entry)}` }), copyOf: copy.ref });
    }
  }
  if (lossReport !== null && lossReport.unknown.length > 0) {
    // With no more such columns than absent ones, each can be an absent one in other words.
    if (lossReport.unknown.length > lossReport.missing.length) invented.push(...lossReport.unknown.map(named));
    else doubts.push(...lossReport.unknown.map((column): Doubt => ({ ref: "H2", built: fullName(column), why: `The column "${textOf(column)}" is invented, or it is the column for ${lossReport.missing.join(" or ")}.`, mark: "invented" })));
  }

  const conditional = (item: KeyItem) => item.showWhen !== undefined || item.showWhenAll !== undefined;
  const shown = (item: KeyItem) => showProblems.get(item.ref) ?? null;
  const condition = measure(ANSWER_KEY.filter(conditional), shown);
  condition.of += 1;
  if (vehicles === undefined) condition.notJudged.push({ ref: LIST_REF, why: "It is missing." });
  else if (listProblem === null) condition.passed += 1;
  else if (listProblem.state === "failed") condition.failed.push({ ref: LIST_REF, question: LIST_TEXT, built: fullName(vehicles), why: listProblem.why });
  else condition.notJudged.push({ ref: LIST_REF, why: listProblem.why });

  const columns: KeyMeasure = { of: itemOf.get("H2")!.columns!.length, passed: 0, failed: [], notJudged: [] };
  for (const { name } of itemOf.get("H2")!.columns!) {
    const ref = `H2: ${name}`;
    if (lossReport === null) columns.notJudged.push({ ref, why: "The table is missing, or its type is wrong." });
    else if (lossReport.missing.includes(name)) columns.failed.push({ ref, question: itemOf.get("H2")!.text, built: fullName(losses!), why: "The table has no such column." });
    else columns.passed += 1;
  }

  const isPart = (item: KeyItem) => item.ref === "P4" && parts !== null;
  return {
    approved: KEY_APPROVAL as E4KeyScore["approved"],
    unusable,
    doubts,
    built: { of: ANSWER_KEY.length, passed: ANSWER_KEY.length - missing.length - toCheck.length },
    toCheck,
    missingWithReason: missing.flatMap(({ statement, ...item }) => (statement === null ? [] : [{ ...item, statement }])),
    missingWithoutReason: missing.flatMap(({ statement, ...item }) => (statement === null ? [item] : [])),
    type: measure(ANSWER_KEY, (item, entry) => {
      if (item.ref === "V2" && lookup !== undefined && entry === lookup.entries[0]) return null;
      if (item.ref === "P4") return typeOf(entry) === "CheckBox" || (isPart(item) && isYesNo(entry)) ? null : `The type is ${entry.own.controlType}.`;
      if (asksYesNo(item) && typeOf(entry) !== "CheckBox") return typeProblem(entry, YES_NO);
      return typeIn(entry, item.types) ? null : `The type is ${entry.own.controlType}.`;
    }),
    options: measure(ANSWER_KEY.filter(({ options }) => options !== undefined), (item, entry) => {
      if (isPart(item)) return partEntries.length === item.options!.length ? null : "The build does not ask about each kind of security.";
      if (typeOf(entry) === "CheckBox") return listFindings(entry, item)[0]?.why ?? null;
      return choicesOf(entry) === null ? notJudged("The type is wrong.") : optionsProblem(entry, item.options!);
    }),
    columns,
    required: measure(ANSWER_KEY.filter(({ required }) => required !== "either"), (item, entry) => (showProblems.get(item.ref) === null ? requiredProblem(item, entry) : notJudged("The condition is not right, or not certain."))),
    condition,
    alwaysShown: measure(ANSWER_KEY.filter((item) => !conditional(item)), shown),
    wronglyHidden: ANSWER_KEY.flatMap((item) => {
      const problem = shown(item);
      return problem === null || !(problem.hides || problem.state === "not-judged") ? [] : [{ ref: item.ref, question: item.text, built: matches.get(item.ref)!.entries.map(fullName).join(", "), why: problem.why }];
    }),
    place: measure(ANSWER_KEY, (item, entry) => {
      const found = placeFinding(item, entry);
      return found === null ? null : found.state === "fail" ? found.why : notJudged(found.why);
    }),
    propertyClaimsColumns: [],
    otherLabels: ANSWER_KEY.flatMap(({ ref }) => (matches.get(ref)?.entries ?? []).flatMap((entry) => {
      const labels = (optionsOf(entry) ?? []).filter((choice) => hasText(choice.label) && hasOtherLabel(choice)).map(nameOf);
      return labels.length === 0 ? [] : [{ ref, built: fullName(entry), labels }];
    })),
    invented,
    supported,
    matches: ANSWER_KEY.flatMap(({ ref }) => {
      const match = matches.get(ref);
      return match === undefined ? [] : [{ ref, built: match.entries.map(fullName).join(", "), text: `${match.entries.map(textOf).join(" / ")}${match.entries[0] === notes ? ` (${NOTES_ANSWER})` : ""}`, by: match.by === "text" || match.by === "accepted" ? match.by : ("to-check" as const) }];
    }),
  };
}
