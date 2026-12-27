import { safeLines } from "../chat/withheld";
import { saidValues, type Said } from "../synthetic/said-values";
import { sourceKey, type Fact, type FactOf, type FactSource } from "./types";

// The summary of a scheme (slice 13 Task 33). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The summary".
// 1. summaryInput takes a list of facts and gives the items that go to the model. It reads nothing else, so the version of one
//    insurer gives the facts of that insurer only.
// 2. summaryUnits puts the items in units. Each unit is one call. No call joins the units.
// 3. The model writes sentences about the cover and the audience. checkSentences refuses each one that its items do not carry. A
//    sentence that passes is not proven true, so each one shows with its items. warningsFor finds a sentence that has a value on
//    which a rule refers or declines, because such a sentence can say the reverse of the rule.
// 4. For the rules that refer or decline, the model only picks a subject from a fixed list. A word check cannot prove the direction
//    of a decision. So code writes the decision, the number, and the rules, and puts each rule in exactly one group.

export const SUMMARY_PARTS = ["covers", "audience"] as const;
export type SummaryPart = (typeof SUMMARY_PARTS)[number];
// both: one rule refers and also declines.
export const DECISIONS = ["refers", "declines", "both"] as const;
export type Decision = (typeof DECISIONS)[number];

// The subjects of the rules. The model picks one for each rule. A rule with OTHER_SUBJECT stands with the rules that have none.
export const OTHER_SUBJECT = "Other";
export const SUBJECTS = [
  "Trade or occupation",
  "Claims",
  "Construction",
  "Use and occupancy",
  "Location",
  "Sums insured and limits",
  "Security",
  "Fire protection",
  "People and work",
  "Financial history",
  "Convictions and insurance history",
  "Dates and cover period",
  "Premium and terms",
  "Documents and declarations",
  OTHER_SUBJECT,
] as const;
export type Subject = (typeof SUBJECTS)[number];

// A decision-rule refers or declines. Code gives this kind, and the model never does.
export const SUMMARY_KINDS = ["scheme", "insurer", "page", "question", "risk-group", "rule", "decision-rule", "endorsement", "note"] as const;
export type SummaryKind = (typeof SUMMARY_KINDS)[number];

// What the model gets of one fact or one note. about is the id of the item that a note is about.
export type SentItem = Readonly<{ id: string; kind: SummaryKind; text: string; about?: string }>;
// decision is there for a decision-rule only. rule and endorsement have what the page and the files show. tests has the values in words
// on which a rule refers or declines. isStart: the value is a part of the answer. notCompared: the rule has a value in words that is not in
// tests, such as in "not equal".
export type TestValue = Readonly<{ value: string; isStart?: true }>;
export type RuleShown = Readonly<{ words: string; insurer: string; recordType: string; status: string; tests: readonly TestValue[]; notCompared?: true }>;
// hasExclusion: the title or the wording has a word that starts with "exclu".
export type EndorsementShown = Readonly<{ title: string; insurer: string; hasExclusion: boolean }>;
export type SummaryItem = SentItem & Readonly<{ source: FactSource; decision?: Decision; rule?: RuleShown; endorsement?: EndorsementShown }>;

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

// Yes, No, a number, and a value that code held back are no values in words.
const isInWords = (value: string): boolean => /\p{L}{2}/u.test(value) && !/^(?:yes|no|true|false)$/iu.test(value);
// A list has more values. Its separator is an assumption, because no source gives it (FILE_AND_LIST_OPERATORS in rules/readings.ts). So
// each line and each sign that no value has ends a value.
const partsOf = (text: string): string[] => text.split(/[^\p{L}\p{M}\p{N} \t&'’-]+/u);
const wholeOf = (value: string): TestValue => ({ value });
const startOf = (value: string): TestValue => ({ value, isStart: true });
// The values of a test by its operator. Another operator, such as "not equal" or a file, gives none.
const VALUES_OF: Readonly<Record<string, (testValue: string) => TestValue[]>> = {
  Equal_To: (value) => [wholeOf(value)],
  Contained_In_List: (value) => partsOf(value).map(wholeOf),
  Contains: (value) => [startOf(value)],
  // An escape, such as \b, is no letter of a value. A pattern with "(?!" or "[^" can turn the test.
  Regular_Expression: (value) => (/\(\?<?!|\[\^/.test(value) ? [] : partsOf(value.replace(/\\[a-z]/gi, "|")).map(startOf)),
};
const FORMULA_TEXT = /'([^']+)'|"([^"]+)"/g;

// A formula gives a text after "=" only, and none when it has NOT or when the rule waits for "false".
function formulaValues(formula: string, isTrue: boolean): { tests: TestValue[]; all: number } {
  const texts = [...formula.matchAll(FORMULA_TEXT)].filter(([, one, two]) => isInWords((one ?? two)!));
  const isTurned = !isTrue || /\bNOT\b/i.test(formula.replace(FORMULA_TEXT, "''"));
  const taken = isTurned ? [] : texts.filter(({ index }) => /(?<![<>!])=\s*$/.test(formula.slice(0, index)));
  return { tests: taken.map(([, one, two]) => wholeOf((one ?? two)!)), all: texts.length };
}

function testsOf({ conditions }: FactOf<"rule">["data"]): Pick<RuleShown, "tests" | "notCompared"> {
  let isPart = false;
  const tests = conditions.flatMap(({ testValue, operator = "Equal_To", parameters = [], withheld }): TestValue[] => {
    if (withheld) return [];
    const formulas = parameters.filter(({ name }) => name?.startsWith("Formula"));
    const isText = testValue !== undefined && isInWords(testValue);
    // A formula can also give a text, and then the test value is that text.
    if (isText && formulas.some(({ value }) => formulaValues(value ?? "", true).all > 0)) isPart = true;
    if (formulas.length > 0 && !isText) {
      return formulas.flatMap(({ value }) => {
        const read = formulaValues(value ?? "", operator === "Equal_To" && !/^(?:false|no|0)$/i.test(testValue ?? ""));
        if (read.tests.length < read.all) isPart = true;
        return read.tests;
      });
    }
    if (!isText) return [];
    const values = (VALUES_OF[operator]?.(testValue) ?? []).map((one) => ({ ...one, value: one.value.trim() })).filter(({ value }) => isInWords(value));
    if (values.length === 0) isPart = true;
    return values;
  });
  return { tests, ...(isPart ? { notCompared: true } : {}) };
}

const endorsementTitle = ({ code, title }: FactOf<"endorsement">["data"]): string => [code, title].filter(Boolean).join(": ") || "No title";

// What the page and the files show beside the id of an item.
function shownOfItem(fact: Fact): Pick<SummaryItem, "rule" | "endorsement"> {
  if (fact.kind === "rule") return { rule: { words: ruleWords(fact.data), insurer: fact.data.insurer, recordType: fact.data.recordType ?? "", status: fact.data.status ?? "", ...testsOf(fact.data) } };
  if (fact.kind === "endorsement") return { endorsement: { title: endorsementTitle(fact.data), insurer: fact.data.insurer ?? "Not known", hasExclusion: /exclu/i.test(`${fact.data.title ?? ""} ${fact.data.body}`) } };
  return {};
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
      return [...line("Endorsement", safe(endorsementTitle(fact.data))), ...line("Type", safe(fact.data.type)), ...line("Insurer", safe(fact.data.insurer)), ...line("Wording", safe(fact.data.body))].join("\n");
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
    owner = { id: `F${(factIds += 1)}`, kind, text, source: fact.source, ...(decision ? { decision } : {}), ...shownOfItem(fact) };
    items.push(owner);
    if (isHeld) held += 1;
  }
  const insurers = facts.flatMap((fact) => (fact.kind === "insurer" && fact.data.name ? [fact.data.name] : []));
  return { items, insurers, rulesOff, notesLeft, hidden, held };
}

// What goes in the body of a call.
export const sentItem = ({ id, kind, text, about }: SummaryItem): SentItem => ({ id, kind, text, ...(about === undefined ? {} : { about }) });

// The units

// The characters of the items of one unit, as JSON. A shorter unit gives more calls. In a longer unit the model can leave out more
// rules, and "Other rules" then has them. The size is a first choice, and pnpm eval:summary --unit-chars measures it. It is no limit:
// an item that is longer is a unit of its own, and code never cuts it.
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
export type ModelGroup = Readonly<{ subject: Subject; ids: readonly string[] }>;
export type ModelSummary = Readonly<{ sentences: readonly ModelSentence[]; groups: readonly ModelGroup[] }>;

const objectOf = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export function summarySchema(): Record<string, unknown> {
  const text = { type: "string" };
  const ids = { type: "array", items: text };
  return objectOf({
    sentences: { type: "array", items: objectOf({ part: { type: "string", enum: [...SUMMARY_PARTS] }, text, ids }) },
    groups: { type: "array", items: objectOf({ subject: { type: "string", enum: [...SUBJECTS] }, ids }) },
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");

// The reply of one unit, or null when it has another form. An empty list is an answer. A wrong id is not a fault of the form:
// the checks below find it and count it.
export function parseSummary(value: unknown): ModelSummary | null {
  if (!isObject(value) || !hasOnly(value, ["sentences", "groups"]) || !Array.isArray(value.sentences) || !Array.isArray(value.groups)) return null;
  const sentences = (value.sentences as unknown[]).map((item): ModelSentence | null => {
    if (!isObject(item) || !hasOnly(item, ["part", "text", "ids"])) return null;
    const part = SUMMARY_PARTS.find((one) => one === item.part);
    return part !== undefined && typeof item.text === "string" && item.text.trim() !== "" && isIds(item.ids) ? { part, text: item.text.trim(), ids: item.ids } : null;
  });
  const groups = (value.groups as unknown[]).map((item): ModelGroup | null => {
    if (!isObject(item) || !hasOnly(item, ["subject", "ids"])) return null;
    const subject = SUBJECTS.find((one) => one === item.subject);
    return subject !== undefined && isIds(item.ids) ? { subject, ids: item.ids } : null;
  });
  return sentences.every((item) => item !== null) && groups.every((item) => item !== null) ? { sentences, groups } : null;
}

// The checks

// Why a sentence does not show. The first reason that applies counts.
// - no-item: it names no item.
// - unknown-item: it names an item that is not in its unit.
// - decision: it names a rule that refers or declines, or a note about one, or it has a word of a decision. Code writes the decisions.
// - insurer: it names an insurer that its items do not name.
// - figure: it has a number, an amount, a percentage, or a date that its items do not have.
// - question: it rests on questions and pages only, and it does not only say what the product asks. A question proves no cover, and an option
//   of a list proves no audience.
// - note: it names a note and does not say that an author wrote it, or it says so and names no note.
export const REFUSALS = ["no-item", "unknown-item", "decision", "insurer", "figure", "question", "note"] as const;
export type Refusal = (typeof REFUSALS)[number];

// The words that a sentence from a note must have. The prompt gives them.
export const AUTHOR_WORDS = "An author wrote";
const SAYS_AUTHOR = /(?<!\p{L})authors? wrote(?!\p{L})/iu;
// A sentence from questions and pages only must say what the product asks, and nothing more. A name of an insurer is "|" here. A second
// statement, such as "and is for jewellers", can say the reverse of a rule. Code finds the usual forms only.
const STARTS_ASKS = /^(?:for \|(?: (?:limited|ltd|plc|llp)\.?)?(?: only)?, )?the product asks (?:about|for|if|whether|what|which|how|when|where|who)(?!\p{L})/iu;
const SECOND_STATEMENT = /(?<!\p{L})(?:is|are) (?:(?:also|only) )?for(?!\p{L})|(?<!\p{L})(?:it|and|which) (?:(?:also|only) )?(?:covers|insures|includes|provides)(?!\p{L})|[.!?]\s+\S/iu;
const onlyAsks = (text: string, insurers: readonly string[]): boolean => {
  const { rest } = readInsurers(text, insurers);
  return STARTS_ASKS.test(rest) && !SECOND_STATEMENT.test(rest);
};
// The words of a decision, by kind. "Reference" and "referee" are not forms of refer. Other words can state a decision too, so this
// finds the usual ones only.
const DECISION_WORDS: Readonly<Record<string, RegExp>> = {
  refer: /(?<!\p{L})refer(?:s|red|ring|rals?|able)?(?!\p{L})/iu,
  decline: /(?<!\p{L})declin/iu,
  accept: /(?<!\p{L})(?:un|non)?accept/iu,
  exclude: /(?<!\p{L})exclu[ds]/iu,
  refuse: /(?<!\p{L})refus/iu,
  reject: /(?<!\p{L})reject/iu,
  underwriter: /(?<!\p{L})underwrit/iu,
  approval: /(?<!\p{L})(?:un)?approv/iu,
  eligible: /(?<!\p{L})(?:in)?eligib/iu,
  appetite: /(?<!\p{L})appetite/iu,
  "not cover": /(?:(?<!\p{L})(?:not|never|cannot|no)|n['’]t)\s+(?:\p{L}+\s+)?cover/iu,
  "not available": /(?:(?<!\p{L})(?:not|never)|n['’]t)\s+(?:\p{L}+\s+)?available|(?<!\p{L})unavailable/iu,
  "not insure": /(?:(?<!\p{L})(?:not|never|cannot)|n['’]t)\s+(?:\p{L}+\s+)?insur(?:e[ds]?|ing|able)(?!\p{L})|(?<!\p{L})uninsurable/iu,
  "turn away": /(?<!\p{L})turn(?:s|ed|ing)?\s+(?:\p{L}+\s+)?away(?!\p{L})/iu,
};
// The kind of the first word of a decision in a text.
export const decisionWordOf = (text: string): string | undefined => Object.keys(DECISION_WORDS).find((kind) => DECISION_WORDS[kind]!.test(text));

const plain = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
// The insurers that a text names, and the text with no name of them. The longest name comes first, so "Synthetic Fire & Marine" does not also
// count as "Synthetic Fire". A text can leave out the legal form, such as "Limited".
const shortName = (name: string): string => plain(name.trim().replace(/\s+(?:limited|ltd|plc|llp)\.?$/iu, "")).trim();
function readInsurers(text: string, insurers: readonly string[]): { named: Set<string>; rest: string } {
  const named = new Set<string>();
  let rest = text;
  for (const name of [...new Set(insurers.map(shortName))].filter((one) => one !== "").sort((a, b) => b.length - a.length)) {
    const without = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${name.replaceAll(" ", "[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "giu"), "|");
    if (without !== rest) named.add(name);
    rest = without;
  }
  return { named, rest };
}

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
// said-values.ts reads the words "two" to "twenty". These words are numbers here too, in the sentence and in the items. "One" in "each
// one" and "one of" is no number. "Twenty-eight" is one number, and never 20 or 8. "One hundred" stays as it is, because code does not read
// a hundred.
const TENS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TENS_AND_UNIT = new RegExp(`(?<![\\p{L}\\p{N}-])(${Object.keys(TENS).join("|")})[\\s-]+(${UNITS.join("|")})(?!\\p{L})`, "giu");
const MORE_NUMBER = /(?<![\p{L}\p{N}-])(?<!(?<!\p{L})(?:no|each|every|any|this|that|which|the|another)\s)(one|(?:thir|for|fif|six|seven|eigh|nine)ty)(?!\p{L}|-off(?!\p{L})|\s+(?:of|hundred|dozen|billion)(?!\p{L}))/giu;
const withDigits = (text: string): string =>
  text
    .replace(TENS_AND_UNIT, (_all, ten: string, unit: string) => String(TENS[ten.toLowerCase()]! + UNITS.indexOf(unit.toLowerCase()) + 1))
    .replace(MORE_NUMBER, (word) => String(TENS[word.toLowerCase()] ?? 1));

// True when each number, amount, percentage, and date of the sentence is in the texts. "30%" is not "£30". A number word that code
// cannot read, such as "dozen", must be there as the same word. The check does not read the words beside a number, such as "over" and "under".
export function hasFigures(sentence: string, texts: readonly string[]): boolean {
  const [own, ...items] = [sentence, ...texts].map((text) => withRanges(withDigits(text)));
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
  return numberWords(rest).every((word) => known.has(word));
}

const areQuestions = (items: readonly SummaryItem[]): boolean => items.every(({ kind }) => kind === "question" || kind === "page");

function refusalOf({ text, ids }: ModelSentence, byId: ReadonlyMap<string, SummaryItem>, insurers: readonly string[]): Refusal | undefined {
  if (ids.length === 0) return "no-item";
  const items = ids.flatMap((id) => byId.get(id) ?? []);
  if (items.length !== ids.length) return "unknown-item";
  const own = readInsurers(text, insurers);
  // The name of an insurer can have a word of a decision, such as "Underwriting".
  if (decisionWordOf(own.rest) !== undefined || items.some(({ about, decision }) => decision !== undefined || (about !== undefined && byId.get(about)?.decision !== undefined))) return "decision";
  const named = new Set(items.flatMap((item) => [...readInsurers(item.text, insurers).named]));
  if ([...own.named].some((name) => !named.has(name))) return "insurer";
  if (!hasFigures(text, items.map((item) => item.text))) return "figure";
  if (areQuestions(items) && !onlyAsks(text, insurers)) return "question";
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

// The warnings

// The rules of one decision that refer or decline on a value in words of a sentence, and these values. Such a sentence can say the reverse of
// the rules.
export type Warning = Readonly<{ decision: Decision; values: readonly string[]; rules: readonly SummaryItem[] }>;

const SMALL_WORDS: ReadonlySet<string> = new Set("a an and are as at be by for from had has have in is it its of on or that the their then there these they this those to was were what when where which who whose with".split(" "));
// A value of these words alone gives no warning, because it says nothing alone. Beside another word, such as in "Other trade", the text must
// have the same word.
const VAGUE_WORDS: ReadonlySet<string> = new Set("all any applicable each every known less more no none not only other others some such than unknown".split(" "));
// An accent is no difference, and "take-away" is also "takeaway".
const contentWords = (text: string): string[] => plain(text.normalize("NFD").replace(/\p{M}/gu, "")).trim().split(" ").filter((word) => word !== "" && !SMALL_WORDS.has(word));
const joined = (text: string): string => text.replace(/(?<=\p{L})-(?=\p{L})/gu, "");

// The endings of two forms of a word, such as "jeweller" and "jewellers", "thatch" and "thatched", or "bakery" and "bakers".
const ENDINGS: ReadonlySet<string> = new Set(["", "s", "e", "es", "d", "ed", "r", "rs", "er", "ers", "ery", "eries", "y", "ies", "ing", "ings", "ry", "en"]);
// "Decorator" and "decorating", but not "contractor" and "contract".
const OR_ENDINGS: ReadonlySet<string> = new Set(["or", "ors", "ing", "ed"]);
const isPlural = (many: string, one: string): boolean => many === `${one}s` || (one.endsWith("y") && many === `${one.slice(0, -1)}ies`);
// These words are common, and they are no form of "builder" and "store".
const OWN_WORDS: ReadonlySet<string> = new Set(["building", "buildings", "storey", "storeys"]);
function isSameWord(a: string, b: string): boolean {
  if (a === b || isPlural(a, b) || isPlural(b, a)) return true;
  if (VAGUE_WORDS.has(a) || VAGUE_WORDS.has(b) || OWN_WORDS.has(a) || OWN_WORDS.has(b)) return false;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  return same >= 4 && [ENDINGS, OR_ENDINGS].some((endings) => endings.has(a.slice(same)) && endings.has(b.slice(same)));
}

type Tested = Readonly<{ value: string; isStart: boolean; forms: readonly (readonly string[])[]; item: SummaryItem }>;
const testedValues = (items: readonly SummaryItem[]): Tested[] =>
  items.flatMap((item) => (item.decision === undefined ? [] : (item.rule?.tests ?? [])).flatMap(({ value, isStart = false }) => {
    const forms = [value, joined(value)].map(contentWords);
    return forms[0]!.every((word) => VAGUE_WORDS.has(word)) ? [] : [{ value, isStart, forms, item }];
  }));

// The tested values whose words are all in the text, in any order, with one warning for each decision.
function warningsFor(text: string, tested: readonly Tested[]): Warning[] {
  const words = [text, joined(text)].flatMap(contentWords);
  const isIn = ({ forms, isStart }: Tested) => forms.some((form) => form.every((word) => words.some((own) => isSameWord(own, word) || (isStart && word.length >= 4 && own.startsWith(word)))));
  const found = tested.filter(isIn);
  return DECISIONS.flatMap((decision) => {
    const own = found.filter(({ item }) => item.decision === decision);
    // "Jeweller" and "jeweller" are one value.
    const values = new Map(own.map(({ value, forms }) => [forms[1]!.join(" "), value] as const).reverse());
    return own.length === 0 ? [] : [{ decision, values: [...values.values()].reverse(), rules: [...new Set(own.map(({ item }) => item))] }];
  });
}

// The summary

// key is the part and the text of the model. So a new answer of another unit never moves an edit. original is
// the sentence of the model. isEdited: a person changed the text, and nothing checks the new one. An empty text is a sentence that a
// person removed.
// warnings are about the text that shows, so they also cover an edit.
export type SummarySentence = Readonly<{ key: string; part: SummaryPart; text: string; original: string; items: readonly SummaryItem[]; isEdited: boolean; warnings: readonly Warning[] }>;

// A group of rules with one decision. OTHER_SUBJECT is "Other rules": it also has the rules that the model did not group.
export type SummaryGroup = Readonly<{ key: string; decision: Decision; subject: Subject; rules: readonly SummaryItem[] }>;

// Why a rule is in "Other rules".
// - no-answer: its unit has no answer.
// - left-out: the model named it in no group.
// - twice: the model named it in two groups.
// - other: the model gave it the subject "Other".
export const OTHER_REASONS = ["no-answer", "left-out", "twice", "other"] as const;
export type OtherReason = (typeof OTHER_REASONS)[number];

// "no-sentence": the model answered, and no sentence of the unit shows. A unit that has only rules that refer or decline needs none.
// "no-answer": the call failed or stopped, or it did not end yet.
export type UnitState = "answered" | "no-sentence" | "no-answer";
export type UnitCoverage = Readonly<{ unit: SummaryUnit; state: UnitState }>;
export type UnitAnswer = Readonly<{ unit: SummaryUnit; answer: ModelSummary | null }>;

// "rule" is a rule that does not refer or decline.
export const UNNAMED_KINDS = ["question", "page", "endorsement", "rule", "note"] as const;
// all is the number of the items of the kind.
export type Unnamed = Readonly<{ kind: (typeof UNNAMED_KINDS)[number]; all: number; items: readonly SummaryItem[] }>;

export type SchemeSummary = Readonly<{
  sentences: readonly SummarySentence[];
  // Each rule that refers or declines is in exactly one group. "Other rules" comes last.
  groups: readonly SummaryGroup[];
  units: readonly UnitCoverage[];
  refused: Readonly<Record<Refusal, number>>;
  other: Readonly<Record<OtherReason, number>>;
  // The endorsements with a word that starts with "exclu". The model writes nothing about them.
  exclusions: readonly SummaryItem[];
  // What no shown sentence names, by kind. The model chooses what to leave out, so the reader must see it.
  unnamed: readonly Unnamed[];
  // The number of the rules with a value in words that code did not compare with the sentences.
  notCompared: number;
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

// edits has the text of the person for the key of a sentence.
export function buildSummary({ insurers, items, ...counts }: SummaryInput, answers: readonly UnitAnswer[], edits: ReadonlyMap<string, string> = new Map()): SchemeSummary {
  const refused = countsOf(REFUSALS);
  const other = countsOf(OTHER_REASONS);
  const sentences = new Map<string, Omit<SummarySentence, "warnings">>();
  const groups = new Map<string, SummaryGroup>();
  const units = answers.map(({ unit, answer }): UnitCoverage => {
    // The subjects that the model gave for each id.
    const subjects = new Map<string, Set<Subject>>();
    for (const { subject, ids } of answer?.groups ?? []) for (const id of ids) subjects.set(id, (subjects.get(id) ?? new Set<Subject>()).add(subject));
    // Each rule goes in one group here, and nowhere else.
    for (const item of unit.items) {
      if (item.decision === undefined) continue;
      const own = [...(subjects.get(item.id) ?? [])];
      const subject = own.length === 1 ? own[0]! : OTHER_SUBJECT;
      if (subject === OTHER_SUBJECT) other[answer === null ? "no-answer" : own.length === 0 ? "left-out" : own.length > 1 ? "twice" : "other"] += 1;
      const key = `${item.decision}\n${subject}`;
      groups.set(key, { key, decision: item.decision, subject, rules: [...(groups.get(key)?.rules ?? []), item] });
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
  const tested = testedValues(items);
  // A person can write another text, so an edited sentence names nothing for sure.
  const named = new Set([...sentences.values()].flatMap((sentence) => (sentence.isEdited ? [] : sentence.items)));
  // The check of the model's sentence already proved that a sentence from questions only says what the product asks. It says nothing on who
  // the product takes, so it needs no warning.
  const needsWarning = ({ items: own, isEdited }: Omit<SummarySentence, "warnings">) => isEdited || !areQuestions(own);
  return {
    sentences: [...sentences.values()].map((sentence) => ({ ...sentence, warnings: needsWarning(sentence) ? warningsFor(sentence.text, tested) : [] })),
    groups: DECISIONS.flatMap((decision) => SUBJECTS.flatMap((subject) => groups.get(`${decision}\n${subject}`) ?? [])),
    units,
    refused,
    other,
    exclusions: items.filter(({ endorsement }) => endorsement?.hasExclusion),
    unnamed: UNNAMED_KINDS.map((kind) => {
      const all = items.filter((item) => item.kind === kind);
      return { kind, all: all.length, items: all.filter((item) => !named.has(item)) };
    }),
    deciding: items.filter(({ decision }) => decision !== undefined).length,
    notCompared: items.filter(({ decision, rule }) => decision !== undefined && rule?.notCompared).length,
    counts,
  };
}
