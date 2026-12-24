// The key scorer of E4 (slice 11 Task 30). It compares a built question set with the answer key of the specification.
// README.md, "The answer key", gives the rules. It makes no model call, and it reads the set only, not the model replies.
//
// Each measure is apart from the others, and there is no average. Each one names the requirements that fail it.

import { takesAnswer } from "../../src/domain/change/one-change";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import { folded } from "../../src/domain/bundle/mapping";
import { isMultiRow, parseControlType } from "../../src/domain/question-set/control-types";
import { hasText } from "../../src/domain/question-set/blank";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { ANSWER_KEY, KEY_APPROVAL, SUPPORTED_QUESTIONS, type KeyItem, type KeyOption, type Place, type ShowWhen, type Words } from "./answer-key";
import { choicesOf, entriesOf, fullName, shownProblem, type Answers, type Entry } from "./shown";

export type KeyFailure = { ref: string; question: string; built: string; why: string };
// of counts the requirements that the measure can judge. passed plus the failed ones gives of.
export type KeyMeasure = { of: number; passed: number; failed: KeyFailure[] };

// What the build says about a section: the records of the E4 report (E4SectionRecord).
export type SectionReason = { title: string; state: string; reason?: string };

type Missing = { ref: string; question: string };
type Named = { name: string; text: string; page: string | null };

export type E4KeyScore = {
  approved: typeof KEY_APPROVAL;
  built: { of: number; passed: number };
  missingWithReason: (Missing & { reason: string })[];
  missingWithoutReason: Missing[];
  type: KeyMeasure;
  options: KeyMeasure;
  // The columns that the specification gives for a table. The ref has the form "CL2: status".
  columns: KeyMeasure;
  required: KeyMeasure;
  // Conditional questions with a wrong condition. The required measure cannot judge them.
  requiredNotJudged: string[];
  condition: KeyMeasure;
  // The other questions, which must show in each case.
  alwaysShown: KeyMeasure;
  place: KeyMeasure;
  invented: Named[];
  // Questions that another section of the specification supports.
  supported: (Named & { about: string })[];
  // Questions that a rule of Assist leaves out. They are in no other measure.
  leftOutByRule: (Missing & { rule: string; state: "left-out" | "left-out-without-reason" | "built"; reason?: string })[];
  // How the scorer matched each requirement, so that a person can check it.
  matches: { ref: string; built: string; text: string; by: "text" | "words" }[];
};

// The words of a text. A note in brackets is not a part of the question.
function wordsOf(text: string | null | undefined): string[] {
  const plain = (text ?? "").replace(/\([^()]*\)|\[[^[\]]*\]/g, " ").replace(/['’]/g, "").replace(/%/g, " percent ");
  return plain.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

// The words of the text of a question. A table does not need the word "table" in its text, because its type says it.
const wordsOfEntry = ({ own }: Entry): string[] => [...wordsOf(own.text), ...(isMultiRow(own.controlType) && hasText(own.text) ? ["table"] : [])];

const sameWords = (a: readonly string[], b: readonly string[]) => a.join(" ") === b.join(" ");
const hasWords = (text: readonly string[], { words, not = [] }: Words) => words.every((group) => group.some((word) => text.includes(word))) && !not.some((word) => text.includes(word));
const isExact = ({ own }: Entry, item: KeyItem) => sameWords(wordsOf(own.text), wordsOf(item.text));

const PROPERTY_WORDS = ["property", "premises", "address", "postcode"];
// Less than this many property questions in one table do not make it the property table.
const MIN_PROPERTY_MATCHES = 3;

// The table that repeats for each property: the one with the most columns that match a property requirement.
function propertyTableOf(entries: readonly Entry[]): Entry | null {
  const wanted = ANSWER_KEY.filter(({ places }) => places.length === 1 && places[0] === "property");
  const isWanted = (entry: Entry) => wanted.some((item) => isExact(entry, item) || hasWords(wordsOfEntry(entry), item));
  const counts = entries
    .filter(({ parent, own }) => parent === null && isMultiRow(own.controlType))
    .map((table) => ({ table, count: entries.filter((entry) => entry.parent === table.own && isWanted(entry)).length }))
    .filter(({ count }) => count >= MIN_PROPERTY_MATCHES);
  return counts.sort((a, b) => b.count - a.count)[0]?.table ?? null;
}

function placeOf(entry: Entry, entries: readonly Entry[], propertyTable: Entry | null): Place | "other-table" {
  if (entry.parent !== null) return entry.parent === propertyTable?.own ? "property" : "other-table";
  const namesProperty = isMultiRow(entry.own.controlType) && entries.some(({ parent, own }) => parent === entry.own && wordsOf(own.text).some((word) => PROPERTY_WORDS.includes(word)));
  return namesProperty ? "property-table" : "page";
}

type Match = { entry: Entry; by: "text" | "words" };

const typeIs = ({ own }: Entry, types: KeyItem["types"]) => {
  const type = parseControlType(own.controlType);
  return type !== null && types.includes(type);
};

// Match each requirement with at most one question, and each question with at most one requirement. The best pair of the
// whole set goes first: the same text, then the right place, then the right type, then the fewest other words. So the
// order of the questions has no effect. The last sort key is the contents of the question, for two equal questions.
function matchItems(entries: readonly Entry[], placeIn: (entry: Entry) => Place | "other-table"): Map<string, Match> {
  const pairs = ANSWER_KEY.flatMap((item, keyIndex) =>
    entries.flatMap((entry) => {
      const text = wordsOfEntry(entry);
      const exact = isExact(entry, item);
      const inPlace = (item.places as readonly string[]).includes(placeIn(entry));
      if (!exact && !hasWords(text, item)) return [];
      if (!inPlace && (item.placeDecides === "always" || (!exact && item.placeDecides === "reworded"))) return [];
      const keyWords = wordsOf(item.text);
      const others = text.filter((word) => !keyWords.includes(word)).length + keyWords.filter((word) => !text.includes(word)).length;
      const { formName: _formName, ...contents } = entry.own;
      return [{ item, entry, by: exact ? ("text" as const) : ("words" as const), rank: [exact ? 0 : 1, inPlace ? 0 : 1, typeIs(entry, item.types) ? 0 : 1, others, keyIndex], contents: JSON.stringify(contents) }];
    }),
  );
  pairs.sort((a, b) => a.rank.map((value, index) => value - b.rank[index]!).find((difference) => difference !== 0) ?? (a.contents < b.contents ? -1 : a.contents > b.contents ? 1 : 0));
  const matches = new Map<string, Match>();
  const used = new Set<Entry>();
  for (const { item, entry, by } of pairs) {
    if (matches.has(item.ref) || used.has(entry)) continue;
    matches.set(item.ref, { entry, by });
    used.add(entry);
  }
  return matches;
}

// The same option with no case, no extra spaces, and no space beside a slash or a hyphen.
const optionKey = (option: string) => folded(option).replace(/\s*([/-])\s*/g, "$1");
const isOption = (option: string, accepted: KeyOption) => accepted.some((spelling) => optionKey(spelling) === optionKey(option));

const YES_NO_OPTIONS: KeyOption[] = [["Yes"], ["No"]];

function typeProblem(entry: Entry, { types }: KeyItem): string | null {
  if (!typeIs(entry, types)) return `The type is ${entry.own.controlType}.`;
  if (!types.includes("YesNo")) return null;
  // A list is a yes or no question only when its options are Yes and No.
  const choices = choicesOf(entry) ?? [];
  return choices.length === 2 && YES_NO_OPTIONS.every((accepted) => choices.some((choice) => isOption(choice, accepted))) ? null : `The options are ${choices.join(", ") || "empty"}, not Yes and No.`;
}

function optionsProblem(entry: Entry, options: KeyOption[], otherOptions: KeyOption[] = []): string | null {
  const choices = entry.parent === null && "terms" in entry.own && parseControlType(entry.own.controlType) === "TermChoice" ? entry.own.terms : (choicesOf(entry) ?? []);
  const missing = options.filter((accepted) => !choices.some((choice) => isOption(choice, accepted))).map(([name]) => name);
  const added = choices.filter((choice, index) => ![...options, ...otherOptions].some((accepted) => isOption(choice, accepted)) || choices.findIndex((other) => optionKey(other) === optionKey(choice)) !== index);
  const parts = [...(missing.length > 0 ? [`Missing: ${missing.join(", ")}.`] : []), ...(added.length > 0 ? [`Not in the specification, or there twice: ${added.join(", ")}.`] : [])];
  return parts.length > 0 ? parts.join(" ") : null;
}

// Null when the question shows in the cases of the key only.
function conditionProblem(set: QuestionSet, entries: readonly Entry[], entry: Entry, cases: readonly ShowWhen[], matches: ReadonlyMap<string, Match>): string | null {
  const absent = cases.filter(({ ref }) => !matches.has(ref)).map(({ ref }) => ref);
  if (absent.length > 0) return `The question that controls it is not built: ${absent.join(", ")}.`;
  const controls = cases.map(({ ref, answers }) => {
    const options = ANSWER_KEY.find((item) => item.ref === ref)?.options ?? [];
    return { controller: matches.get(ref)!.entry, accepted: answers.map((answer) => options.find(([name]) => name === answer) ?? [answer]) };
  });
  const expected = (answers: Answers) => controls.some(({ controller, accepted }) => accepted.some((option) => isOption(answers.get(controller) ?? "", option)));
  return shownProblem(set, entries, entry, controls.map(({ controller }) => controller), expected);
}

// The number of the section of a requirement. Q1 to Q9 are in 5.1, and Q10 to Q15 in 5.2.
function sectionNumberOf(ref: string): string {
  const [, letters, number] = /^([A-Z]+)(\d+)$/.exec(ref) ?? [];
  if (letters === "Q") return Number(number) <= 9 ? "5.1" : "5.2";
  return ({ P: "5.3", C: "5.4", CL: "5.5", D: "5.6" } as Record<string, string>)[letters ?? ""] ?? "";
}

// The reason that the build gives for a missing requirement, or null.
// - A section that is not used, not built, or failed gives its reason for each of its requirements.
// - For another section, one sentence of the reason must name the requirement: its ref, its text, or, for a requirement
//   with two word groups or more, a word of each group with no comma between them.
// A model also names a question when it explains a rule that uses the answer. So the report gives the sentence to read.
function reasonFor(item: KeyItem, sections: readonly SectionReason[]): string | null {
  const own = sections.find(({ title }) => title.startsWith(`${sectionNumberOf(item.ref)} `));
  if (own?.reason !== undefined && ["not-used", "not-built", "failed"].includes(own.state)) return own.reason;
  const sentences = sections.flatMap(({ reason }) => (reason ?? "").split(/(?<=[.;])\s+|\n/));
  const hasRef = new RegExp(`\\b${item.ref}\\b`);
  const itemText = ` ${wordsOf(item.text).join(" ")} `;
  const names = (sentence: string) =>
    hasRef.test(sentence) || ` ${wordsOf(sentence).join(" ")} `.includes(itemText) || (item.words.length > 1 && sentence.split(/[,:]/).some((part) => hasWords(wordsOf(part), item)));
  return sentences.find(names)?.trim() ?? null;
}

// The columns of a table: the names of the key that no column gives, and the columns that give none.
function columnsOf(entries: readonly Entry[], table: Entry, wanted: NonNullable<KeyItem["columns"]>): { missing: string[]; used: Set<Entry> } {
  const columns = entries.filter(({ parent }) => parent === table.own);
  const used = new Set<Entry>();
  const missing: string[] = [];
  for (const column of wanted) {
    const found = columns.find((entry) => !used.has(entry) && hasWords(wordsOf(entry.own.text), column)) ?? (column.shared ? columns.find((entry) => hasWords(wordsOf(entry.own.text), column)) : undefined);
    if (found === undefined) missing.push(column.name);
    else used.add(found);
  }
  return { missing, used };
}

export function scoreKey(set: QuestionSet, sections: readonly SectionReason[]): E4KeyScore {
  const base = new Set(entriesOf(newSchemeSet()).map((entry) => `${entry.page.questionPageId}/${fullName(entry)}`));
  const all = entriesOf(set);
  const entries = all.filter((entry) => !base.has(`${entry.page.questionPageId}/${fullName(entry)}`) && takesAnswer(entry.own.controlType ?? ""));
  const propertyTable = propertyTableOf(entries);
  const matches = matchItems(entries, (entry) => placeOf(entry, entries, propertyTable));

  const scored = ANSWER_KEY.filter((item) => item.leftOutByRule === undefined);
  const built = scored.flatMap((item) => {
    const match = matches.get(item.ref);
    return match === undefined ? [] : [{ item, entry: match.entry }];
  });
  type Built = (typeof built)[number];
  // problem gives null for a pass, and undefined for a requirement that the measure cannot judge.
  const measure = (problem: (pair: Built) => string | null | undefined): KeyMeasure => {
    const judged = built.flatMap((pair) => {
      const why = problem(pair);
      return why === undefined ? [] : [{ ...pair, why }];
    });
    const failed = judged.flatMap(({ item, entry, why }) => (why === null ? [] : [{ ref: item.ref, question: item.text, built: fullName(entry), why }]));
    return { of: judged.length, passed: judged.length - failed.length, failed };
  };

  const type = measure(({ item, entry }) => typeProblem(entry, item));
  const wrongType = new Set(type.failed.map(({ ref }) => ref));
  const condition = measure(({ item, entry }) => (item.showWhen ? conditionProblem(set, all, entry, item.showWhen, matches) : undefined));
  const wrongCondition = new Set(condition.failed.map(({ ref }) => ref));

  const usedColumns = new Set<Entry>();
  const columns: KeyMeasure = { of: 0, passed: 0, failed: [] };
  for (const { item, entry } of built) {
    if (item.ref === "P30") for (const column of entries.filter(({ parent }) => parent === entry.own)) usedColumns.add(column);
    if (item.columns === undefined || wrongType.has(item.ref)) continue;
    const { missing, used } = columnsOf(entries, entry, item.columns);
    for (const column of used) usedColumns.add(column);
    columns.of += item.columns.length;
    columns.passed += item.columns.length - missing.length;
    columns.failed.push(...missing.map((name) => ({ ref: `${item.ref}: ${name}`, question: item.text, built: fullName(entry), why: "The table has no such column." })));
  }

  const missing = scored.filter(({ ref }) => !matches.has(ref)).map((item) => ({ ref: item.ref, question: item.text, reason: reasonFor(item, sections) }));
  const matched = new Set([...matches.values()].map(({ entry }) => entry));
  const rest = entries.filter((entry) => !matched.has(entry) && !usedColumns.has(entry) && entry !== propertyTable);
  const named = (entry: Entry): Named => ({ name: fullName(entry), text: entry.own.text ?? "", page: entry.page.pageTitle });
  const support = (entry: Entry) => SUPPORTED_QUESTIONS.find((question) => hasWords(wordsOf(entry.own.text), question));

  return {
    approved: KEY_APPROVAL,
    built: { of: scored.length, passed: built.length },
    missingWithReason: missing.flatMap(({ reason, ...item }) => (reason === null ? [] : [{ ...item, reason }])),
    missingWithoutReason: missing.flatMap(({ reason, ...item }) => (reason === null ? [item] : [])),
    type,
    options: measure(({ item, entry }) => (item.options === undefined || wrongType.has(item.ref) ? undefined : optionsProblem(entry, item.options, item.otherOptions))),
    columns,
    required: measure(({ item, entry }) => {
      if (item.required === "either" || wrongCondition.has(item.ref)) return undefined;
      return entry.own.required === item.required ? null : entry.own.required ? "It is required, and the specification says that it is optional." : "It is not required.";
    }),
    requiredNotJudged: built.filter(({ item }) => item.required !== "either" && wrongCondition.has(item.ref)).map(({ item }) => item.ref),
    condition,
    alwaysShown: measure(({ item, entry }) => {
      if (item.showWhen) return undefined;
      const problem = shownProblem(set, all, entry, [], () => true);
      return problem !== null && item.mayShowWhen && conditionProblem(set, all, entry, item.mayShowWhen, matches) === null ? null : problem;
    }),
    place: measure(({ item, entry }) => {
      const place = placeOf(entry, entries, propertyTable);
      if (!(item.places as readonly string[]).includes(place)) return `The place is ${place}.`;
      return place === "property" && parseControlType(propertyTable?.own.controlType ?? null) !== "MultiPage" ? "The table of the properties is not a MultiPage." : null;
    }),
    invented: rest.filter((entry) => support(entry) === undefined).map(named),
    supported: rest.flatMap((entry) => {
      const about = support(entry)?.about;
      return about === undefined ? [] : [{ ...named(entry), about }];
    }),
    leftOutByRule: ANSWER_KEY.flatMap((item): E4KeyScore["leftOutByRule"] => {
      if (item.leftOutByRule === undefined) return [];
      const about = { ref: item.ref, question: item.text, rule: item.leftOutByRule };
      if (matches.has(item.ref)) return [{ ...about, state: "built" }];
      const reason = reasonFor(item, sections);
      return [reason === null ? { ...about, state: "left-out-without-reason" } : { ...about, state: "left-out", reason }];
    }),
    matches: ANSWER_KEY.flatMap(({ ref }) => {
      const match = matches.get(ref);
      return match === undefined ? [] : [{ ref, built: fullName(match.entry), text: match.entry.own.text ?? "", by: match.by }];
    }),
  };
}
