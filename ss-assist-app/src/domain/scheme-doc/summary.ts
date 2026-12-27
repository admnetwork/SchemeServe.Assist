import { safeLines } from "../chat/withheld";
import { saidValues, type Said } from "../synthetic/said-values";
import { sourceKey, type Fact, type FactOf, type FactSource } from "./types";

// The summary of a scheme (slice 13 Task 33). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The summary".
// 1. summaryInput takes a list of facts and gives the items that go to the model. It reads nothing else, so the version of one
//    insurer gives the facts of that insurer only.
// 2. summaryUnits puts the items in units. Each unit is one call. No call joins the units: code puts the sentences of all units
//    under the four parts, so no text of the model escapes the check.
// 3. checkSentences refuses each sentence that its own items do not carry. buildSummary gives what the person reads.
// A sentence that passes is not proven true. So each one shows with its items.

export const SUMMARY_PARTS = ["covers", "audience", "refers", "declines"] as const;
export type SummaryPart = (typeof SUMMARY_PARTS)[number];
export type Decision = Extract<SummaryPart, "refers" | "declines">;

export const SUMMARY_KINDS = ["scheme", "insurer", "page", "question", "risk-group", "rule", "endorsement", "note"] as const;
export type SummaryKind = (typeof SUMMARY_KINDS)[number];

// What the model gets of one fact or one note. about is the id of the item that a note is about.
export type SentItem = Readonly<{ id: string; kind: SummaryKind; text: string; about?: string }>;
// decides says if a rule refers or declines. It does not go to the model, because the text says it.
export type SummaryItem = SentItem & Readonly<{ source: FactSource; decides: readonly Decision[] }>;

// rulesOff: the rules that do not run. notesLeft: the notes whose item does not go. held: the items that lost a line that can
// hold a secret.
export type SummaryInput = Readonly<{ items: readonly SummaryItem[]; rulesOff: number; notesLeft: number; held: number }>;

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

function ruleText({ data }: FactOf<"rule">, safe: Text): string {
  const { words, conditions, actions, insurer, recordType, status } = data;
  const reasons = actions.flatMap(({ parameters = [] }) => parameters.filter(({ name }) => name === "Reason").map(({ value }) => safe(value)));
  return [
    ...(words === null ? [`Rule: ${safe(actions.map(partWords).join(" and "))}`, `When: ${safe(conditions.map(partWords).join(" and "))}`] : [`Rule: ${safe(words)}`]),
    ...reasons.flatMap((reason) => line("Reason in the rule", reason)),
    ...line("Insurer", insurer),
    ...line("Record type", recordType ?? ""),
    ...line("Status of the case", status ?? ""),
  ].join("\n");
}

const DECISION_OF_ACTION: Readonly<Record<string, Decision>> = { Refer: "refers", Decline: "declines" };
const decisionsOf = (fact: Fact): Decision[] => (fact.kind === "rule" ? [...new Set(fact.data.actions.flatMap(({ type }) => DECISION_OF_ACTION[type] ?? []))] : []);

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
      return [...line("Endorsement", [fact.data.code, fact.data.title].filter(Boolean).map((text) => safe(text)).join(": ") || "No title"), ...line("Type", safe(fact.data.type)), ...line("Insurer", fact.data.insurer ?? ""), ...line("Wording", safe(fact.data.body))].join("\n");
    default:
      return undefined;
  }
}

// The items of a list of facts, in its order. The facts put a note directly after its item. The author of a note does not go.
export function summaryInput(facts: readonly Fact[]): SummaryInput {
  const items: SummaryItem[] = [];
  const seen = new Set<string>();
  let [rulesOff, notesLeft, held] = [0, 0, 0];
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
  for (const fact of facts) {
    isHeld = false;
    if (fact.kind === "note") {
      const isOwn = owner !== undefined && fact.data.state === "found" && sourceKey(owner.source) === sourceKey(fact.source);
      if (!isOwn) notesLeft += 1;
      else items.push({ id: `N${(noteIds += 1)}`, kind: "note", text: safe(fact.data.text), about: owner!.id, source: fact.source, decides: [] });
      if (isHeld) held += 1;
      continue;
    }
    owner = undefined;
    if (fact.kind === "rule" && fact.data.position === null) {
      rulesOff += 1;
      continue;
    }
    const kind = SUMMARY_KINDS.find((one) => one === fact.kind);
    const text = kind && textOf(fact, safe);
    if (kind === undefined || text === undefined) continue;
    // A question on two pages gives two facts with the same text.
    const key = `${sourceKey(fact.source)}\n${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    owner = { id: `F${(factIds += 1)}`, kind, text, source: fact.source, decides: decisionsOf(fact) };
    items.push(owner);
    if (isHeld) held += 1;
  }
  return { items, rulesOff, notesLeft, held };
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

export function summarySchema(): Record<string, unknown> {
  const sentence = {
    type: "object",
    additionalProperties: false,
    required: ["part", "text", "ids"],
    properties: { part: { type: "string", enum: [...SUMMARY_PARTS] }, text: { type: "string" }, ids: { type: "array", items: { type: "string" } } },
  };
  return { type: "object", additionalProperties: false, required: ["sentences"], properties: { sentences: { type: "array", items: sentence } } };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// The sentences of a reply, or null when the reply has another form. A list with no sentence is an answer. An id that does not
// exist is not a fault of the form: checkSentences refuses its sentence and counts it.
export function parseSentences(value: unknown): ModelSentence[] | null {
  if (!isObject(value) || !hasOnly(value, ["sentences"]) || !Array.isArray(value.sentences)) return null;
  const sentences: ModelSentence[] = [];
  for (const item of value.sentences as unknown[]) {
    if (!isObject(item) || !hasOnly(item, ["part", "text", "ids"])) return null;
    const { text, ids } = item;
    const part = SUMMARY_PARTS.find((one) => one === item.part);
    if (part === undefined || typeof text !== "string" || text.trim() === "" || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return null;
    sentences.push({ part, text: text.trim(), ids: ids as string[] });
  }
  return sentences;
}

// The check of a sentence

// Why a sentence does not show. The first reason that applies counts.
// - no-item: it names no item.
// - unknown-item: it names an item that is not in its unit.
// - figure: it has a number, an amount, a percentage, or a date that its items do not have.
// - note: it names a note and does not say that an author wrote it, or it says so and names no note.
// - decision: it says that the product refers or declines, and its items do not.
export const REFUSALS = ["no-item", "unknown-item", "figure", "note", "decision"] as const;
export type Refusal = (typeof REFUSALS)[number];

// The words that a sentence from a note must have. The prompt gives them.
export const AUTHOR_WORDS = "An author wrote";
const SAYS_AUTHOR = /(?<!\p{L})authors? wrote(?!\p{L})/iu;

const WORD_EDGES = /^[\s.,;:!?()[\]"'“”‘’]+|[\s.,;:!?()[\]"'“”‘’]+$/g;
const wordsOf = (text: string): string[] => text.split(/\s+/).map((word) => word.replace(WORD_EDGES, "").toLowerCase());

// The whole word around a value, such as "24/7" or "3rd".
function wordAround(text: string, { from, to }: Said): string {
  let [start, end] = [from, to];
  while (start > 0 && !/\s/.test(text[start - 1]!)) start -= 1;
  while (end < text.length && !/\s/.test(text[end]!)) end += 1;
  return text.slice(start, end).replace(WORD_EDGES, "").toLowerCase();
}

// True when each number, amount, percentage, and date of the sentence is in the texts. A number in words counts from two to
// twenty (said-values.ts). "30%" is not "£30".
export function hasFigures(sentence: string, texts: readonly string[]): boolean {
  const given = texts.flatMap(saidValues);
  const words = new Set(texts.flatMap(wordsOf));
  const hasOne = texts.some((text) => /(?<!\p{L})one(?!\p{L})/iu.test(text));
  return saidValues(sentence).every((said) => {
    if (said.kind === "yes-no") return true;
    // A code such as "B2", and a value that code cannot read, must be there as the same word.
    const word = wordAround(sentence, said);
    if (/[\p{L}/:-]/u.test(word) && words.has(word)) return true;
    if (said.kind === "date") return given.some((one) => one.kind === "date" && one.dates.some((date) => said.dates.includes(date)));
    if (hasOne && said.numbers.includes(1) && said.unit === null) return true;
    return given.some((one) => one.kind === "number" && (one.unit === said.unit || one.unit === null || said.unit === null) && one.numbers.some((number) => said.numbers.includes(number)));
  });
}

const SAYS: Readonly<Record<Decision, RegExp>> = { refers: /(?<!\p{L})refer(?:s|red|rals?)?(?!\p{L})/iu, declines: /(?<!\p{L})declin(?:e|es|ed|ing)(?!\p{L})/iu };

function decisionHolds({ part, text }: ModelSentence, items: readonly SummaryItem[]): boolean {
  for (const decision of ["refers", "declines"] as const) {
    const says = items.some((item) => item.decides.includes(decision) || SAYS[decision].test(item.text));
    if (SAYS[decision].test(text) && !says) return false;
    if (part !== decision) continue;
    // A rule that only refers cannot carry a sentence about what the product declines.
    const deciding = items.filter(({ decides }) => decides.length > 0);
    if (!says || deciding.some(({ decides }) => !decides.includes(decision))) return false;
  }
  return true;
}

function refusalOf(sentence: ModelSentence, byId: ReadonlyMap<string, SummaryItem>): Refusal | undefined {
  if (sentence.ids.length === 0) return "no-item";
  const items = sentence.ids.flatMap((id) => byId.get(id) ?? []);
  if (items.length !== sentence.ids.length) return "unknown-item";
  if (!hasFigures(sentence.text, items.map(({ text }) => text))) return "figure";
  if (SAYS_AUTHOR.test(sentence.text) !== items.some(({ kind }) => kind === "note")) return "note";
  return decisionHolds(sentence, items) ? undefined : "decision";
}

export type CheckedSentence = Readonly<{ sentence: ModelSentence; items: readonly SummaryItem[]; refusal?: Refusal }>;

// Each sentence of the reply for one unit, in its order. The items are those of the unit only.
export function checkSentences({ items }: Pick<SummaryUnit, "items">, sentences: readonly ModelSentence[]): CheckedSentence[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return sentences.map((sentence) => {
    const refusal = refusalOf(sentence, byId);
    return { sentence, items: [...new Set(sentence.ids)].flatMap((id) => byId.get(id) ?? []), ...(refusal === undefined ? {} : { refusal }) };
  });
}

// The summary

// original is the sentence of the model. isEdited: a person changed the text, and nothing checks the new one. An empty text is a
// sentence that a person removed.
export type SummarySentence = Readonly<{ key: string; part: SummaryPart; text: string; original: string; items: readonly SummaryItem[]; isEdited: boolean }>;

// "no-sentence": the model answered, and no sentence of the unit shows. "no-answer": the call failed or stopped.
export type UnitState = "answered" | "no-sentence" | "no-answer";
export type UnitCoverage = Readonly<{ unit: SummaryUnit; state: UnitState }>;

// The sentences of one unit, or null when the unit has no answer.
export type UnitAnswer = Readonly<{ unit: SummaryUnit; sentences: readonly ModelSentence[] | null }>;

export type SchemeSummary = Readonly<{
  sentences: readonly SummarySentence[];
  units: readonly UnitCoverage[];
  refused: Readonly<Record<Refusal, number>>;
  // The rules that refer or decline, and that no sentence of the summary names.
  unnamed: readonly SummaryItem[];
  // The number of the rules that refer or decline.
  deciding: number;
  input: Omit<SummaryInput, "items">;
}>;

// edits has the text of the person for the key of a sentence.
export function buildSummary({ items, ...input }: SummaryInput, answers: readonly UnitAnswer[], edits: ReadonlyMap<string, string> = new Map()): SchemeSummary {
  const refused: Record<Refusal, number> = { "no-item": 0, "unknown-item": 0, figure: 0, note: 0, decision: 0 };
  const sentences = new Map<string, SummarySentence>();
  const units = answers.map(({ unit, sentences: given }): UnitCoverage => {
    if (given === null) return { unit, state: "no-answer" };
    let shown = 0;
    checkSentences(unit, given).forEach(({ sentence: { part, text }, items: named, refusal }, index) => {
      if (refusal !== undefined) {
        refused[refusal] += 1;
        return;
      }
      shown += 1;
      // Two units can give the same sentence. It shows one time, with the items of both.
      const same = `${part}\n${text}`;
      const first = sentences.get(same);
      if (first) {
        sentences.set(same, { ...first, items: [...new Set([...first.items, ...named])] });
        return;
      }
      const key = `${unit.number}/${index + 1}`;
      const edit = edits.get(key);
      sentences.set(same, { key, part, text: edit ?? text, original: text, items: named, isEdited: edit !== undefined && edit.trim() !== text });
    });
    return { unit, state: shown === 0 ? "no-sentence" : "answered" };
  });
  const all = [...sentences.values()];
  const named = new Set(all.filter(({ text }) => text.trim() !== "").flatMap(({ items: own }) => own));
  const deciding = items.filter(({ decides }) => decides.length > 0);
  return { sentences: all, units, refused, unnamed: deciding.filter((item) => !named.has(item)), deciding: deciding.length, input };
}
