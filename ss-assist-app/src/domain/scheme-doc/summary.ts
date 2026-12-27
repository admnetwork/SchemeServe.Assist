import { safeLines } from "../chat/withheld";
import { saidValues, type Said } from "../synthetic/said-values";
import { sourceKey, type Fact, type FactOf, type FactSource } from "./types";

// The summary of a scheme (slice 13 Task 33). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The summary".
// 1. summaryInput takes a list of facts and gives the items that go to the model. It reads nothing else, so the version of one
//    insurer gives the facts of that insurer only.
// 2. summaryUnits puts the items in units. Each unit is one call. No call joins the units.
// 3. The model writes sentences about the cover and the audience. checkSentences refuses each one that its items do not carry. A
//    sentence that passes is not proven true, so each one shows with its items.
// 4. For the rules that refer or decline, the model gives groups only: a subject and the ids. A word check cannot prove the
//    direction of a decision. So code writes the decision, the number, and the rules, and puts each rule in exactly one group.

export const SUMMARY_PARTS = ["covers", "audience"] as const;
export type SummaryPart = (typeof SUMMARY_PARTS)[number];
// both: one rule refers and also declines.
export const DECISIONS = ["refers", "declines", "both"] as const;
export type Decision = (typeof DECISIONS)[number];

// A decision-rule refers or declines. Code gives this kind, and the model never does.
export const SUMMARY_KINDS = ["scheme", "insurer", "page", "question", "risk-group", "rule", "decision-rule", "endorsement", "note"] as const;
export type SummaryKind = (typeof SUMMARY_KINDS)[number];

// What the model gets of one fact or one note. about is the id of the item that a note is about.
export type SentItem = Readonly<{ id: string; kind: SummaryKind; text: string; about?: string }>;
// decision is there for a decision-rule only. rule has what the page and the files show of a rule.
export type RuleShown = Readonly<{ words: string; insurer: string; recordType: string }>;
export type SummaryItem = SentItem & Readonly<{ source: FactSource; decision?: Decision; rule?: RuleShown }>;

// rulesOff: the rules that do not run. notesLeft: the notes whose item does not go. hidden: the pages, questions, and columns that a
// trigger hides at all times. held: the items that lost a part that can hold a secret. insurers has the names in the facts.
export type InputCounts = Readonly<{ rulesOff: number; notesLeft: number; hidden: number; held: number }>;
export type SummaryInput = InputCounts & Readonly<{ items: readonly SummaryItem[]; insurers: readonly string[] }>;

type Text = (text: string | null | undefined) => string;

const line = (label: string, text: string): string[] => (text.trim() === "" ? [] : [`${label}: ${text}`]);
type OptionList = FactOf<"question">["data"]["options"];
const optionsText = (options: OptionList, safe: Text): string => (options ?? []).map((option) => safe(typeof option === "string" ? option : option?.value)).filter((text) => text.trim() !== "").join("; ");

function questionText({ data }: FactOf<"question">, safe: Text): string {
  return [
    ...line("Question", safe(data.text || data.name)),
    ...line("Options", optionsText(data.options, safe)),
    ...line("Help", safe(data.help)),
    ...line("Information", safe(data.info)),
    ...(data.columns ?? []).flatMap((column) => [...line("Column", safe(column.text || column.name)), ...line("Options of the column", optionsText(column.options, safe)), ...line("Help of the column", safe(column.help)), ...line("Information of the column", safe(column.info))]),
  ].join("\n");
}

type RulePart = FactOf<"rule">["data"]["actions"][number];
const partWords = ({ words, withheld, type }: RulePart): string => (withheld ? "a part that Assist held back" : (words ?? `a part of the type ${type} that Assist has no words for`));

// The words of a whole rule, or those of its parts when code has no words for the whole.
const ruleWords = ({ words, conditions, actions }: FactOf<"rule">["data"]): string =>
  words ?? `${actions.map(partWords).join(" and ") || "no action"}, when ${conditions.map(partWords).join(" and ") || "there is no condition"}`;

function ruleText({ data }: FactOf<"rule">, safe: Text): string {
  const reasons = data.actions.flatMap(({ parameters = [] }) => parameters.filter(({ name }) => name === "Reason").map(({ value }) => safe(value)));
  return [
    `Rule: ${safe(ruleWords(data))}`,
    ...reasons.flatMap((reason) => line("Reason in the rule", reason)),
    ...line("Insurer", safe(data.insurer)),
    ...line("Record type", safe(data.recordType)),
    ...line("Status of the case", safe(data.status)),
  ].join("\n");
}

function decisionOf({ data: { actions } }: FactOf<"rule">): Decision | undefined {
  const [refers, declines] = ["Refer", "Decline"].map((name) => actions.some(({ type }) => type === name));
  return refers && declines ? "both" : refers ? "refers" : declines ? "declines" : undefined;
}

// The text of an item, or undefined for a fact that does not go. The summary does not need the triggers, the charges, the
// document templates, the lookups, and the ratings.
function textOf(fact: Fact, safe: Text): string | undefined {
  switch (fact.kind) {
    case "scheme":
      return `Scheme: ${safe(fact.data.name) || "No name"}`;
    case "insurer":
      return `Insurer: ${safe(fact.data.name) || "No name"}${fact.data.onScheme ? "" : fact.data.onScheme === null ? " (Assist does not know if it is on the scheme)" : " (not on the scheme)"}`;
    case "page":
      return `Page: ${safe(fact.data.title) || "No title"}`;
    case "question":
      return questionText(fact, safe) || "Question: No text";
    case "risk-group":
      return `Risk group: ${safe(fact.data.name) || "No name"}${fact.data.isAddOn ? " (an add-on)" : ""}`;
    case "rule":
      return ruleText(fact, safe);
    case "endorsement":
      return [...line("Endorsement", [fact.data.code, fact.data.title].filter(Boolean).map((text) => safe(text)).join(": ") || "No title"), ...line("Type", safe(fact.data.type)), ...line("Insurer", safe(fact.data.insurer)), ...line("Wording", safe(fact.data.body))].join("\n");
    default:
      return undefined;
  }
}

const fold = (text: string): string => text.trim().toLowerCase();

// The pages, questions, and columns that a trigger hides at all times. Core finds a target by its name, on each page. The name of a column
// has the name of its question in front.
function hiddenNames(facts: readonly Fact[]): (fact: Fact) => Fact | undefined {
  const names: Record<"page" | "question", Set<string>> = { page: new Set(), question: new Set() };
  for (const fact of facts) if (fact.kind === "trigger" && fact.data.hidden && fact.data.target !== null) names[fact.data.targetKind].add(fold(fact.data.target));
  const has = (kind: "page" | "question", name: string | null) => name !== null && names[kind].has(fold(name));
  return (fact) => {
    if (fact.kind === "page") return has("page", fact.data.id) ? undefined : fact;
    if (fact.kind !== "question") return fact;
    const { name, page, columns } = fact.data;
    if (has("page", page) || has("question", name)) return undefined;
    const shown = columns?.filter((column) => !has("question", `${name}_${column.name}`));
    return shown?.length === columns?.length ? fact : { ...fact, data: { ...fact.data, columns: shown } };
  };
}

// The items of a list of facts, in its order. The facts put a note directly after its item. The author of a note does not go.
export function summaryInput(facts: readonly Fact[]): SummaryInput {
  const items: SummaryItem[] = [];
  const seen = new Set<string>();
  const shownOf = hiddenNames(facts);
  let [rulesOff, notesLeft, held, hidden] = [0, 0, 0, 0];
  let [factIds, noteIds] = [0, 0];
  let isHeld = false;
  // What the chat holds back also stays out of this request. Each text goes alone, so a label never holds back the next text.
  const safe: Text = (text) => {
    const read = safeLines((text ?? "").split("\n"));
    if (read.held > 0) isHeld = true;
    return read.lines.join("\n").trim();
  };
  // The item of the fact before, when it goes.
  let owner: SummaryItem | undefined;
  for (const given of facts) {
    const fact = shownOf(given);
    if (fact !== given) hidden += 1;
    if (fact === undefined) {
      owner = undefined;
      continue;
    }
    // Code already held back a part of the rule (facts.ts).
    isHeld = fact.kind === "rule" && fact.data.withheld === true;
    if (fact.kind === "note") {
      const isOwn = owner !== undefined && fact.data.state === "found" && sourceKey(owner.source) === sourceKey(fact.source);
      if (!isOwn) notesLeft += 1;
      else items.push({ id: `N${(noteIds += 1)}`, kind: "note", text: safe(fact.data.text), about: owner!.id, source: fact.source });
      if (isHeld) held += 1;
      continue;
    }
    owner = undefined;
    if (fact.kind === "rule" && fact.data.position === null) {
      rulesOff += 1;
      continue;
    }
    const decision = fact.kind === "rule" ? decisionOf(fact) : undefined;
    const kind = decision ? "decision-rule" : SUMMARY_KINDS.find((one) => one === fact.kind);
    const text = kind && textOf(fact, safe);
    if (kind === undefined || text === undefined) continue;
    // A question on two pages gives two facts with the same text.
    const key = `${sourceKey(fact.source)}\n${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    owner = { id: `F${(factIds += 1)}`, kind, text, source: fact.source, ...(decision ? { decision } : {}), ...(fact.kind === "rule" ? { rule: { words: ruleWords(fact.data), insurer: fact.data.insurer, recordType: fact.data.recordType ?? "" } } : {}) };
    items.push(owner);
    if (isHeld) held += 1;
  }
  const insurers = facts.flatMap((fact) => (fact.kind === "insurer" && fact.data.name ? [fact.data.name] : []));
  return { items, insurers, rulesOff, notesLeft, hidden, held };
}

// What goes in the body of a call.
export const sentItem = ({ id, kind, text, about }: SummaryItem): SentItem => ({ id, kind, text, ...(about === undefined ? {} : { about }) });

// The units

// The characters of the items of one unit, as JSON. A longer unit gives fewer sentences for each rule, and a shorter unit gives
// more calls. The size is a first choice, and pnpm eval:summary --unit-chars measures it. It is no limit: an item that is longer
// is a unit of its own, and code never cuts it.
export const UNIT_CHARS = 60_000;

export type SummaryUnit = Readonly<{ number: number; items: readonly SummaryItem[] }>;

export function summaryUnits(items: readonly SummaryItem[], size = UNIT_CHARS): SummaryUnit[] {
  const units: SummaryItem[][] = [];
  let used = 0;
  // An item and its note stay together.
  for (let from = 0; from < items.length; ) {
    let to = from + 1;
    while (to < items.length && items[to]!.kind === "note") to += 1;
    const group = items.slice(from, to);
    const length = group.reduce((sum, item) => sum + JSON.stringify(sentItem(item)).length, 0);
    if (units.length === 0 || used + length > size) {
      units.push([]);
      used = 0;
    }
    units.at(-1)!.push(...group);
    used += length;
    from = to;
  }
  return units.map((list, index) => ({ number: index + 1, items: list }));
}

// True when the units hold each item one time, in the same order.
export function unitsCover(units: readonly Pick<SummaryUnit, "items">[], items: readonly SummaryItem[]): boolean {
  const all = units.flatMap((unit) => unit.items);
  return all.length === items.length && all.every((item, index) => item === items[index]);
}

// The reply of the model

// ids has the ids as the model gave them.
export type ModelSentence = Readonly<{ part: SummaryPart; text: string; ids: readonly string[] }>;
export type ModelGroup = Readonly<{ subject: string; ids: readonly string[] }>;
export type ModelSummary = Readonly<{ sentences: readonly ModelSentence[]; groups: readonly ModelGroup[] }>;

const objectOf = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export function summarySchema(): Record<string, unknown> {
  const text = { type: "string" };
  const ids = { type: "array", items: text };
  return objectOf({
    sentences: { type: "array", items: objectOf({ part: { type: "string", enum: [...SUMMARY_PARTS] }, text, ids }) },
    groups: { type: "array", items: objectOf({ subject: text, ids }) },
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");

// The reply of one unit, or null when it has another form. An empty list is an answer. A wrong id or a bad subject is not a fault of
// the form: the checks below find it and count it.
export function parseSummary(value: unknown): ModelSummary | null {
  if (!isObject(value) || !hasOnly(value, ["sentences", "groups"]) || !Array.isArray(value.sentences) || !Array.isArray(value.groups)) return null;
  const sentences = (value.sentences as unknown[]).map((item): ModelSentence | null => {
    if (!isObject(item) || !hasOnly(item, ["part", "text", "ids"])) return null;
    const part = SUMMARY_PARTS.find((one) => one === item.part);
    return part !== undefined && typeof item.text === "string" && item.text.trim() !== "" && isIds(item.ids) ? { part, text: item.text.trim(), ids: item.ids } : null;
  });
  const groups = (value.groups as unknown[]).map((item): ModelGroup | null => (isObject(item) && hasOnly(item, ["subject", "ids"]) && typeof item.subject === "string" && isIds(item.ids) ? { subject: item.subject.trim(), ids: item.ids } : null));
  return sentences.every((item) => item !== null) && groups.every((item) => item !== null) ? { sentences, groups } : null;
}

// The checks

// Why a sentence does not show. The first reason that applies counts.
// - no-item: it names no item.
// - unknown-item: it names an item that is not in its unit.
// - decision: it names a rule that refers or declines, or it has a word of a decision. Code writes the decisions.
// - insurer: it names an insurer that its items do not name.
// - figure: it has a number, an amount, a percentage, or a date that its items do not have.
// - note: it names a note and does not say that an author wrote it, or it says so and names no note.
export const REFUSALS = ["no-item", "unknown-item", "decision", "insurer", "figure", "note"] as const;
export type Refusal = (typeof REFUSALS)[number];

// The words that a sentence from a note must have. The prompt gives them.
export const AUTHOR_WORDS = "An author wrote";
const SAYS_AUTHOR = /(?<!\p{L})authors? wrote(?!\p{L})/iu;
// Each form of refer, decline, accept, exclude, refuse, and reject. "Reference" and "referee" are not forms of refer.
const DECISION_WORD = /(?<!\p{L})(?:refer(?:s|red|ring|rals?|able)?|declin\p{L}*|(?:un|non)?accept\p{L}*|exclu[ds]\p{L}*|refus\p{L}*|reject\p{L}*)(?!\p{L})/iu;

const plain = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
// The name with and without its legal form, such as "Limited", because a sentence can leave that out.
const mentions = (text: string, name: string): boolean => {
  const short = plain(name.trim().replace(/\s+(?:limited|ltd|plc|llp)\.?$/iu, ""));
  return short.trim() !== "" && plain(text).includes(short);
};

const WORD_EDGES = /^[\s.,;:!?()[\]"'“”‘’]+|[\s.,;:!?()[\]"'“”‘’]+$/g;
const wordsOf = (text: string): string[] => text.split(/\s+/).map((word) => word.replace(WORD_EDGES, "").toLowerCase());

// The whole word around a value, such as "24/7" or "3rd".
function wordAround(text: string, { from, to }: Said): string {
  let [start, end] = [from, to];
  while (start > 0 && !/\s/.test(text[start - 1]!)) start -= 1;
  while (end < text.length && !/\s/.test(text[end]!)) end += 1;
  return text.slice(start, end).replace(WORD_EDGES, "").toLowerCase();
}

// The number words that said-values.ts does not read alone.
const NUMBER_WORD = /(?<!\p{L})(?:zero|one|once|twice|double|triple|half|halves|quarters?|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?)(?!\p{L})/giu;
const numberWords = (text: string): string[] => [...text.matchAll(NUMBER_WORD)].map(([word]) => word.toLowerCase());
// A range of whole numbers, such as the option "1-5". A date, a code, and a telephone number have other signs beside them.
const RANGE = /(?<![\p{L}\p{N}/.,:-])(0|[1-9]\d{0,6})\s?[-–]\s?([1-9]\d{0,6})(?![\p{L}\p{N}/:%-]|[.,]\d)/gu;
const withRanges = (text: string): string => text.replace(RANGE, "$1 to $2");

// True when each number, amount, percentage, and date of the sentence is in the texts. "30%" is not "£30". A number word that code
// cannot read must be there as the same word. The check does not read the words beside a number, such as "over" and "under".
export function hasFigures(sentence: string, texts: readonly string[]): boolean {
  const [own, ...items] = [sentence, ...texts].map(withRanges);
  const given = items.flatMap(saidValues);
  const words = new Set(texts.flatMap(wordsOf));
  const said = saidValues(own!);
  const isIn = (one: Said): boolean => {
    if (one.kind === "yes-no") return true;
    const word = wordAround(own!, one);
    if (/[\p{L}/:-]/u.test(word) && words.has(word)) return true;
    if (one.kind === "date") return given.some((other) => other.kind === "date" && other.dates.some((date) => one.dates.includes(date)));
    return given.some((other) => other.kind === "number" && (other.unit === one.unit || other.unit === null || one.unit === null) && other.numbers.some((number) => one.numbers.includes(number)));
  };
  if (!said.every(isIn)) return false;
  // "Million" in "£2 million" is a part of a number that code read.
  const rest = said.reduce((text, one) => (one.kind === "number" && one.numbers.length > 0 ? text.slice(0, one.from) + " ".repeat(one.to - one.from) + text.slice(one.to) : text), own!);
  const known = new Set(items.flatMap(numberWords));
  const hasOne = given.some((one) => one.kind === "number" && one.numbers.includes(1));
  return numberWords(rest).every((word) => known.has(word) || (word === "one" && hasOne));
}

function refusalOf({ text, ids }: ModelSentence, byId: ReadonlyMap<string, SummaryItem>, insurers: readonly string[]): Refusal | undefined {
  if (ids.length === 0) return "no-item";
  const items = ids.flatMap((id) => byId.get(id) ?? []);
  if (items.length !== ids.length) return "unknown-item";
  if (DECISION_WORD.test(text) || items.some(({ decision }) => decision !== undefined)) return "decision";
  if (insurers.some((name) => mentions(text, name) && !items.some((item) => mentions(item.text, name)))) return "insurer";
  if (!hasFigures(text, items.map((item) => item.text))) return "figure";
  return SAYS_AUTHOR.test(text) === items.some(({ kind }) => kind === "note") ? undefined : "note";
}

export type CheckedSentence = Readonly<{ sentence: ModelSentence; items: readonly SummaryItem[]; refusal?: Refusal }>;

// Each sentence of the reply for one unit, in its order. The items are those of the unit only.
export function checkSentences({ items }: Pick<SummaryUnit, "items">, sentences: readonly ModelSentence[], insurers: readonly string[]): CheckedSentence[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return sentences.map((sentence) => {
    const refusal = refusalOf(sentence, byId, insurers);
    return { sentence, items: [...new Set(sentence.ids)].flatMap((id) => byId.get(id) ?? []), ...(refusal === undefined ? {} : { refusal }) };
  });
}

export const SUBJECT_WORDS = 8;
// True when code can use the subject of a group: a short text with no figure, no word of a decision, and no insurer.
export const isSubject = (subject: string, insurers: readonly string[]): boolean =>
  /\p{L}/u.test(subject) &&
  subject.split(/\s+/).length <= SUBJECT_WORDS &&
  !/\p{N}/u.test(subject) &&
  hasFigures(subject, []) &&
  !DECISION_WORD.test(subject) &&
  !insurers.some((name) => mentions(subject, name));

// The summary

// key is there for the edits: the part and the text of the model. So a new answer of another unit never moves an edit. original is
// the sentence of the model. isEdited: a person changed the text, and nothing checks the new one. An empty text is a sentence that a
// person removed.
export type SummarySentence = Readonly<{ key: string; part: SummaryPart; text: string; original: string; items: readonly SummaryItem[]; isEdited: boolean }>;

// A group of rules with one decision. subject is null for "Other rules", which code makes.
export type SummaryGroup = Readonly<{ key: string; decision: Decision; subject: string | null; original: string | null; rules: readonly SummaryItem[]; isEdited: boolean }>;

// Why a rule is in "Other rules".
// - no-answer: its unit has no answer.
// - left-out: the model named it in no group.
// - twice: the model named it in two groups.
// - subject: the subject of its group did not pass the check.
export const OTHER_REASONS = ["no-answer", "left-out", "twice", "subject"] as const;
export type OtherReason = (typeof OTHER_REASONS)[number];

// "no-sentence": the model answered, and no sentence of the unit shows. A unit that has only rules that refer or decline needs none.
// "no-answer": the call failed or stopped, or it did not end yet.
export type UnitState = "answered" | "no-sentence" | "no-answer";
export type UnitCoverage = Readonly<{ unit: SummaryUnit; state: UnitState }>;
export type UnitAnswer = Readonly<{ unit: SummaryUnit; answer: ModelSummary | null }>;

export type SchemeSummary = Readonly<{
  sentences: readonly SummarySentence[];
  // Each rule that refers or declines is in exactly one group. "Other rules" comes last.
  groups: readonly SummaryGroup[];
  units: readonly UnitCoverage[];
  refused: Readonly<Record<Refusal, number>>;
  other: Readonly<Record<OtherReason, number>>;
  // The subjects of the model that did not pass the check.
  failedSubjects: readonly string[];
  // The number of the rules that refer or decline.
  deciding: number;
  counts: InputCounts;
}>;

// True when a unit has an item that a sentence can be about.
function needsSentence({ items }: SummaryUnit): boolean {
  const rules = new Set(items.filter(({ decision }) => decision !== undefined).map(({ id }) => id));
  return items.some(({ id, about }) => !rules.has(id) && !(about !== undefined && rules.has(about)));
}

const countsOf = <Key extends string>(keys: readonly Key[]) => Object.fromEntries(keys.map((key) => [key, 0])) as Record<Key, number>;

// edits has the text of the person for the key of a sentence or a group.
export function buildSummary({ insurers, items: _items, ...counts }: SummaryInput, answers: readonly UnitAnswer[], edits: ReadonlyMap<string, string> = new Map()): SchemeSummary {
  const refused = countsOf(REFUSALS);
  const other = countsOf(OTHER_REASONS);
  const failedSubjects: string[] = [];
  const sentences = new Map<string, SummarySentence>();
  const groups = new Map<string, SummaryGroup>();
  const addRule = (item: SummaryItem, decision: Decision, original: string | null) => {
    const key = `${decision}\n${original === null ? "" : plain(original)}`;
    const group = groups.get(key);
    const edit = original === null ? "" : (edits.get(key)?.trim() ?? "");
    const isEdited = edit !== "" && edit !== original;
    groups.set(key, group ? { ...group, rules: [...group.rules, item] } : { key, decision, subject: isEdited ? edit : original, original, rules: [item], isEdited });
  };
  const units = answers.map(({ unit, answer }): UnitCoverage => {
    // The subjects that the model gave for each id. The same subject two times is one subject.
    const subjects = new Map<string, Map<string, string>>();
    for (const { subject, ids } of answer?.groups ?? []) {
      if (!isSubject(subject, insurers)) failedSubjects.push(subject);
      for (const id of ids) subjects.set(id, (subjects.get(id) ?? new Map<string, string>()).set(plain(subject), subject));
    }
    // Each rule goes in one group here, and nowhere else.
    for (const item of unit.items) {
      if (item.decision === undefined) continue;
      const own = [...(subjects.get(item.id)?.values() ?? [])];
      const reason: OtherReason | undefined = answer === null ? "no-answer" : own.length === 0 ? "left-out" : own.length > 1 ? "twice" : isSubject(own[0]!, insurers) ? undefined : "subject";
      if (reason !== undefined) other[reason] += 1;
      addRule(item, item.decision, reason === undefined ? own[0]! : null);
    }
    if (answer === null) return { unit, state: "no-answer" };
    let shown = 0;
    for (const { sentence: { part, text }, items: named, refusal } of checkSentences(unit, answer.sentences, insurers)) {
      if (refusal !== undefined) {
        refused[refusal] += 1;
        continue;
      }
      shown += 1;
      // Two units can give the same sentence. It shows one time, with the items of both.
      const key = `${part}\n${text}`;
      const first = sentences.get(key);
      const edit = edits.get(key);
      sentences.set(key, first ? { ...first, items: [...new Set([...first.items, ...named])] } : { key, part, text: edit ?? text, original: text, items: named, isEdited: edit !== undefined && edit.trim() !== text });
    }
    return { unit, state: shown === 0 && needsSentence(unit) ? "no-sentence" : "answered" };
  });
  const all = [...groups.values()];
  return {
    sentences: [...sentences.values()],
    groups: DECISIONS.flatMap((decision) => [true, false].flatMap((isNamed) => all.filter((group) => group.decision === decision && (group.original !== null) === isNamed))),
    units,
    refused,
    other,
    failedSubjects,
    deciding: all.reduce((sum, { rules }) => sum + rules.length, 0),
    counts,
  };
}
