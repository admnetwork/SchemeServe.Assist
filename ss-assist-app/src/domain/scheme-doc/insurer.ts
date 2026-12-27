import { itemNameHead, questionNamesOf } from "../change/rating-names";
import { LEFT_OUT } from "../chat/tools/question-set";
import { readReference } from "../formula/parse";
import { foldKey } from "../notes/note";
import { DELETED_CONDITIONS, WHAT } from "./facts";
import type { ComparisonType } from "../question-set/types";
import { COMPARISON_TEXT } from "./document";
import { insurerNameSearch } from "./other-insurer-check";
import { sourceKey, type Fact, type FactOf, type FactSource, type LeftOut, type PartName, type RatingFactor, type SchemeFacts, type TriggerCondition } from "./types";

// The facts of the version for one insurer (slice 13 Task 34). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The version for one
// insurer". The document leaves the company, so this is a list of what goes in. A fact goes in only when code knows that it belongs to
// this insurer or to each insurer. Each other fact stays out, and left has it for the person.
// The facts that come out are new ones. They have new numbers in place of each id and each system id of SchemeServe. So the document,
// the summary, the links, and the warnings cannot show an id. Each item names this insurer, also an item for each insurer: the
// words "Any insurer" say that the scheme can have more of them.
// The marks say nothing on a name in a text. other-insurer-check.ts looks for that.

// notes has the keys of the notes that the person picked (NoteChoice). ratingValues is undefined until the person answers.
// leave has what the person leaves out: the place of a fact in the list of all facts, such as "12", or one field of it, such as "12:help".
export type InsurerChoice = Readonly<{ insurerId: number; notes: ReadonlySet<string>; ratingValues?: boolean; leave?: readonly string[] }>;

// Why a fact stays out.
// - other: it belongs to another insurer.
// - unknown: Assist does not know what it does, or which insurer it belongs to.
// - withheld: Assist held back a part of it.
// - price: it has a figure of the price, and the person did not ask for the rating values.
// - names: it names an item that is not in the document, such as an endorsement of another insurer.
// - names-unknown: it names a lookup, a file, or an email template. Assist does not know which insurer that belongs to.
// - case-field: a formula of a rating reads a field of the case record.
// - no-words: a rating uses something that has no words in this document, such as a tag or an account.
// - names-insurer: it tests the insurer of a risk group, or the name of another insurer. So it is for one insurer.
// - no-text: its words need a system id of SchemeServe, because a question has no text.
// - default: a default insurer says that the scheme can have more than one insurer.
// - off: the rule is off in SchemeServe.
// - person: the person left it out.
export const LEFT_REASONS = ["other", "unknown", "withheld", "price", "names", "names-unknown", "case-field", "no-words", "names-insurer", "no-text", "default", "off", "person"] as const;
export type LeftReason = (typeof LEFT_REASONS)[number];
// source is that of SchemeServe. text and insurer are for the person only.
export type LeftItem = Readonly<{ kind: Fact["kind"]; source: FactSource; text: string; why: LeftReason; insurer?: number }>;

// A note that the person can pick. canPick is false when its item is not in the document.
export type NoteChoice = Readonly<{ key: string; source: FactSource; name: string; text: string; canPick: boolean }>;

export type InsurerName = Readonly<{ insurerId: number; name: string; onScheme: boolean | null }>;

// A question about an insurer, or a rule or a trigger for each insurer that tests such a question. It can be for one insurer
// only, and no mark says so. origin is the place in the list of all facts. questions has the texts of the questions.
export type InsurerAsk = Readonly<{ origin: number; questions: readonly string[]; texts: readonly string[] }>;

export type InsurerVersion = Readonly<{
  insurer: InsurerName;
  facts: SchemeFacts;
  // The place of each fact of facts in the list of all facts.
  origins: readonly number[];
  left: readonly LeftItem[];
  // The items that go in and that the person must decide on, because they are about an insurer.
  asks: readonly InsurerAsk[];
  // For the person only: a text that the person left out of an item that goes in, and each part of a rating that Assist hides.
  parts: readonly LeftItem[];
  notes: readonly NoteChoice[];
  // The number of the rules that Assist read and that are not in the document.
  rulesLeft: number;
  // The parts of this document that Assist did not read in full.
  gapParts: readonly PartName[];
}>;

const ofKind = <Kind extends Fact["kind"]>(facts: readonly Fact[], kind: Kind): Extract<Fact, { kind: Kind }>[] => facts.filter((fact): fact is Extract<Fact, { kind: Kind }> => fact.kind === kind);

// The insurers that the person can pick. An insurer with no name is not one of them, because the document needs the name.
export const insurersOf = ({ facts }: SchemeFacts): InsurerName[] => ofKind(facts, "insurer").flatMap(({ data: { insurerId, name, onScheme } }) => (name === null ? [] : [{ insurerId, name, onScheme }]));

const fold = (text: string): string => text.trim().toLowerCase();

// The public names of the questions and their columns. number is the new id. shown is for a reader.
type PublicName = Readonly<{ number: string; shown: string }>;
export const ROW = /_Row#?\d+(?=_|$)/i;

class PublicNames {
  private readonly exact = new Map<string, PublicName>();
  private readonly folded = new Map<string, PublicName>();

  add(name: string, value: PublicName) {
    if (!this.exact.has(name)) this.exact.set(name, value);
    if (!this.folded.has(fold(name))) this.folded.set(fold(name), value);
  }

  // SchemeServe finds a question with no regard to case (question-set/row-facts.ts).
  of(name: string): PublicName | undefined {
    const known = (one: string) => this.exact.get(one) ?? this.folded.get(fold(one));
    return known(name) ?? known(name.replace(ROW, ""));
  }
}

// The name of a question in a reference, such as StockValue for StockValue_Value.
function questionOf(reference: string): string {
  try {
    const read = readReference(reference, 0);
    return read.kind === "row" ? `${read.name}_${read.column}` : "name" in read ? read.name : "";
  } catch {
    return reference;
  }
}

// The rules

type RuleData = FactOf<"rule">["data"];
type AnyPart = Readonly<{ parameters?: RuleData["actions"][number]["parameters"]; testValue?: string; operator?: string }>;
const partsOf = ({ conditions, actions }: RuleData): readonly AnyPart[] => [...conditions, ...actions];
const valuesOf = (parts: readonly AnyPart[], isIt: (name: string) => boolean): string[] => parts.flatMap(({ parameters = [] }) => parameters.flatMap(({ name, value }) => (isIt(name ?? "") && value ? [value] : [])));
const REFERENCES = /\[([^\]]+)\]/g;
const referencesOf = (parts: readonly AnyPart[]): string[] => parts.flatMap(({ parameters = [], testValue }) => [...parameters.map(({ value }) => value), testValue]).flatMap((text) => [...(text ?? "").matchAll(REFERENCES)].map(([, name]) => name!));

// The endorsement codes that a rule names. EndorsementValue splits on "," and "/", as in chat/tools/rules.ts.
export const codesOf = (parts: readonly AnyPart[]): string[] => [
  ...valuesOf(parts, (name) => name === "EndorsementValue").flatMap((value) => value.split(/[,/]/)).filter((code) => code.trim() !== ""),
  ...parts.flatMap(({ parameters = [] }) => parameters).flatMap(({ value }) => [...(value ?? "").matchAll(/HasEndorsement\s*\(\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, one, two]) => (one ?? two)!)),
];

// The system ids that the words can show: words.ts shows the id of a question or a column with no text, outside the quotes.
function hasSystemId(words: string, parts: readonly AnyPart[]): boolean {
  const names = [...valuesOf(parts, (name) => /^(?:QuestionName\d*|ColumnName)$/i.test(name)), ...referencesOf(parts), ...referencesOf(parts).flatMap((name) => questionOf(name).split("_"))].filter((name) => name.trim() !== "");
  const bare = words.replace(/“[^”]*”/g, " ");
  return names.some((name) => new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u").test(bare));
}

// A question about an insurer, such as "Preferred insurer". A question such as "Has an insurer refused you?" is also one, and so is one on
// solar panels. So the person decides.
const INSURER_WORD = /(?<!\p{L})(?:insurer|underwriter|carrier|panel)s?(?!\p{L})/iu;
const isAboutInsurer = (text: string): boolean => INSURER_WORD.test(text.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").replace(/_/g, " "));

const quotedName = (name: string | null | undefined): string => (name ? `“${name}”` : "no value");

const FILE_OPERATORS: ReadonlySet<string> = new Set(["In_File", "Not_In_File"]);

type Inside = Readonly<{ endorsements: ReadonlySet<string>; documents: ReadonlySet<string>; riskGroups: ReadonlySet<string>; aboutInsurer: ReadonlyMap<string, string>; namesInsurer: (text: string) => boolean }>;
// The texts of the questions about an insurer in a list of names. A name can also be that of a column.
const insurerQuestions = (names: readonly string[], { aboutInsurer }: Inside): string[] => [
  ...new Set(
    names.flatMap((name) => {
      const plain = name.replace(ROW, "");
      return aboutInsurer.get(fold(plain)) ?? aboutInsurer.get(fold(plain.split("_")[0]!)) ?? (isAboutInsurer(plain) ? plain : []);
    }),
  ),
];
export const testedQuestions = (parts: readonly AnyPart[]): string[] => [...valuesOf(parts, (name) => /^QuestionName\d*$/i.test(name)), ...referencesOf(parts).map(questionOf)];

function ruleLeft(data: RuleData, names: PublicNames, inside: Inside): LeftReason | undefined {
  const parts = partsOf(data);
  const references = referencesOf(parts);
  if (!data.on) return "off";
  if (data.words === null) return "unknown";
  // The reason of the rule is a text for the person, so other-insurer-check.ts looks there.
  const values = [...parts.map(({ testValue }) => testValue ?? ""), ...valuesOf(parts, (name) => name !== "Reason")];
  if (values.some(inside.namesInsurer)) return "names-insurer";
  if (references.some((name) => /insurer/i.test(name))) return "names-insurer";
  if (parts.some(({ operator }) => FILE_OPERATORS.has(operator ?? "")) || valuesOf(parts, (name) => /template|lookup|file/i.test(name)).length > 0) return "names-unknown";
  if (codesOf(parts).some((code) => !inside.endorsements.has(fold(code)))) return "names";
  if (valuesOf(parts, (name) => name === "DocumentName").some((name) => !inside.documents.has(fold(name)))) return "names";
  if (testedQuestions(parts).some((name) => name.trim() !== "" && names.of(name) === undefined)) return "names";
  return hasSystemId(data.words, parts) ? "no-text" : undefined;
}

// A part of a rule with no system id. The summary reads the type, the reason, the test, and the texts of a formula.
const publicPart = <Part extends AnyPart>(part: Part): Part => ({
  ...part,
  parameters: part.parameters?.flatMap(({ name, value }) => (name === "Reason" ? [{ name, value }] : name?.startsWith("Formula") ? [{ name, value: (value ?? "").replace(REFERENCES, "[]") }] : [])),
});

// The triggers

const LOOKUP_TESTS: ReadonlySet<string> = new Set(["LOOKUP_EQUAL", "LOOKUP_NOT_EQUAL", "IN_LOOKUP", "NOT_IN_LOOKUP"]);

function publicCondition(condition: TriggerCondition, names: PublicNames, inside: Inside): TriggerCondition | LeftReason {
  const { question, comparison, value, valueType, parameter } = condition;
  if (inside.namesInsurer(value ?? "")) return "names-insurer";
  // The parameter is the name of a data lookup (figures.ts).
  if (LOOKUP_TESTS.has(comparison) || valueType === "Lookup" || parameter) return "names-unknown";
  if (!(comparison in COMPARISON_TEXT)) return "unknown";
  const tested = question === null ? undefined : names.of(question);
  const compared = valueType === "Field" && value !== null ? names.of(value) : undefined;
  if (tested === undefined || (valueType === "Field" && value !== null && compared === undefined)) return "names";
  return { ...condition, question: tested.shown, ...(compared ? { value: compared.shown, valueType: "String" } : {}) };
}

// The ratings

// The kinds of items of a rating whose parameter and value name questions, values, and endorsements only. Each other kind can name a lookup
// or a system, so it is hidden, and its factor has the type only.
const PLAIN_ITEMS: ReadonlySet<string> = new Set([
  ...["Answer", "Cover", "Modifier", "Rate", "Result", "Formula", "RecordType", "MonthDiff", "DayDiff", "YearDiff", "BrokerPostcodeArea", "ClientPostcodeArea", "ClientPostcodeFull", "AnswerPostcodeArea", "TableRowCount"],
  ...["Invalid", "SetFee", "SetResult", "SetRate", "SetCover", "SetValue", "IncludeEndorsement", "IncludeEndorsements", "RemoveEndorsement", "RemoveAllEndorsements", "AddExcess", "SetExcess", "SetMinNet", "SetRiskGroupMinNet", "SetInceptionDate", "SetExpiryDate", "SetFreeTrialMonths", "SetPolicyTermMonths"],
]);

// The references that name no item of the scheme.
const PUBLIC_REFERENCES: ReadonlyMap<string, string> = new Map([["Now", "the date of today"], ["Policy.InceptionDate", "the start date of the policy"]]);
// The words for a question, or for a column in the form Table[Column]. undefined when the document does not have it. Do not show the name then.
const shownQuestion = (name: string, names: PublicNames): string | undefined =>
  PUBLIC_REFERENCES.get(name) ?? (names.of(name) ?? names.of(name.trim().replace(/^([^[\]]+)\[([^[\]]+)\]$/, "$1_$2")) ?? names.of(questionOf(name)))?.shown;
type RatingItem = FactOf<"rating-values">["data"]["rows"][number]["conditions"][number];

// The type names of SchemeServe as words, such as "First premium" for "FirstPremium".
export const typeWords = (name: string): string => {
  const words = name.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

// The name of an excess is a free text. Code looks for the names of insurers in it.
const EXCESS_ITEMS: ReadonlySet<string> = new Set(["AddExcess", "SetExcess"]);

function publicFactor(factor: RatingFactor, names: PublicNames): RatingFactor | undefined {
  const questions = factor.questions.map((name) => shownQuestion(name, names));
  return questions.includes(undefined) ? undefined : { ...factor, name: typeWords(itemNameHead(factor.name)), questions: questions as string[] };
}

// Why a name that is not in the document is hidden.
const nameReason = (name: string): LeftReason => (/^Record\./.test(name) ? "case-field" : /^RiskGroup_\d+\.Insurer/i.test(name) ? "names-insurer" : /^Agent\./.test(name) ? "no-words" : "names");
const namesIn = (item: RatingItem, kind: RatingFactor["kind"]): string[] => questionNamesOf({ ...item, columnIndex: 0, parameter: item.parameter ?? null, value: item.value ?? null }, kind === "condition");
// The reason for a list of names. A missing item of the scheme goes before the other reasons.
function namesLeft(given: readonly string[], names: PublicNames): LeftReason | undefined {
  const reasons = given.filter((name) => shownQuestion(name, names) === undefined).map(nameReason);
  return reasons.includes("names") ? "names" : reasons[0];
}

// The item in public words, or why it is hidden. A row with a hidden item gives a false rate, so the document then has no row of that rating.
// Each name that code cannot place hides the item.
function publicItem(item: RatingItem, kind: RatingFactor["kind"], names: PublicNames, inside: Inside): RatingItem | LeftReason {
  const head = itemNameHead(item.name);
  if (!PLAIN_ITEMS.has(head)) return /Lookup/.test(head) ? "names-unknown" : "no-words";
  const questions = namesIn(item, kind);
  const reason = namesLeft(questions, names);
  if (reason !== undefined) return reason;
  let isHidden = false;
  const known = (text: string | undefined): string => {
    if (text === undefined) isHidden = true;
    return text ?? "";
  };
  const eachPart = (given: string, change: (part: string) => string): string => given.split("|").map((part) => (part.trim() === "" ? part : change(part))).join("|");
  const references = (given: string): string => given.replace(REFERENCES, (_all, name: string) => known(shownQuestion(name, names)));
  // A name: a question, a number, or a risk group of the document. Only a place that rating-names.ts reads as a question has one.
  const name = (given: string): string => eachPart(given, (part) => (questions.includes(part.replace(/\[.*$/, "").trim()) ? known(shownQuestion(part, names)) : known(/^[\s\d.,-]+$/.test(part) || inside.riskGroups.has(part.trim()) ? part : undefined)));
  // A value that the row compares or sets. For these kinds it names a question in square brackets only (valuePlaces of rating-names.ts). A plain
  // word is an option, also when a question has the same system id.
  const value = (given: string): string => references(head === "RecordType" ? eachPart(given, typeWords) : given);
  const code = (given: string): string => {
    if (given.split(/[,/|]/).some((part) => part.trim() !== "" && !inside.endorsements.has(fold(part)))) isHidden = true;
    return given;
  };
  const isCode = /Endorsement/.test(head);
  const nameText = isCode ? code : head === "Formula" ? references : EXCESS_ITEMS.has(head) ? value : name;
  const more = item.name.includes(":") ? nameText(item.name.slice(item.name.indexOf(":") + 1).trim()) : undefined;
  const made = { ...item, name: more ? `${typeWords(head)}: ${more}` : typeWords(head), ...(item.parameter == null ? {} : { parameter: nameText(item.parameter) }), ...(item.value == null ? {} : { value: (isCode ? code : value)(item.value) }) };
  return isHidden ? "names" : made;
}

const itemKey = (kind: RatingFactor["kind"], name: string, questions: readonly string[]): string => JSON.stringify([kind, itemNameHead(name), questions]);

// The rows in public words, and the hidden items for the person. factors has the key of each factor with an item that can show. A lookup has a
// factor with its type only, so it counts as one of them.
function publicRows(rows: FactOf<"rating-values">["data"]["rows"], names: PublicNames, inside: Inside) {
  const hidden: { text: string; why: LeftReason }[] = [];
  const factors = new Set<string>();
  const made = rows.map((row) => {
    const items = (kind: RatingFactor["kind"], list: readonly RatingItem[]) =>
      list.flatMap((item): RatingItem[] => {
        const own = publicItem(item, kind, names, inside);
        if (typeof own !== "string" || own === "names-unknown" || own === "no-words") factors.add(itemKey(kind, item.name, namesIn(item, kind)));
        if (typeof own !== "string") return [own];
        hidden.push({ text: `table ${row.table}, row ${row.row}: ${[item.name, item.parameter, item.value].filter(Boolean).join(" ")}`, why: own });
        return [];
      });
    return { ...row, conditions: items("condition", row.conditions), actions: items("action", row.actions) };
  });
  return { rows: made, hidden, factors };
}

// The version

// The lines of the internal document that say nothing on another insurer. A new line stays out until this list has it.
const SHOWN_LEFT_OUT: ReadonlySet<string> = new Set([LEFT_OUT.validators, LEFT_OUT.defaults, WHAT.warnings, WHAT.formatting, WHAT.files]);
// The parts of this document. The insurers and the lookups are no parts of it.
const PARTS: readonly PartName[] = ["pages", "questions", "triggers", "riskGroups", "rules", "endorsements", "documents", "ratings", "notes"];
export const NO_LIST = "The options come from a list that this document does not have";
export const NO_QUESTION_TEXT = "Question with no text";
// The risk group of a rating with no name in the document. The words do not tell if the group is hidden or has no name.
export const ONE_PART = "One part of the scheme";

// What the person sees of a fact that stays out.
function leftText(fact: Fact): string {
  switch (fact.kind) {
    case "rule":
      return fact.data.words ?? "Assist has no words for this rule";
    case "endorsement":
      return [fact.data.code, fact.data.title].filter(Boolean).join(": ");
    case "page":
      return fact.data.title ?? "";
    case "question":
      return fact.data.text ?? "";
    case "charge":
      return `Charge ${fact.data.name ?? "with no name"}`;
    case "default-insurer":
      return `Default insurer ${fact.data.insurer}`;
    case "trigger":
      return `${fact.data.action}: the ${fact.data.targetKind} ${fact.data.target ?? "with no name"}`;
    case "rating":
      return `Risk group ${fact.data.riskGroup}`;
    case "rating-values":
      return "Rating values";
    case "note":
      return fact.data.text;
    case "insurer":
    case "document":
    case "lookup":
      return fact.data.name ?? "";
    default:
      return "";
  }
}

// The fact with no text in one field, such as "help" or "columns.0.help".
function withoutField<T extends Fact>(fact: T, field: string): T {
  const data = structuredClone(fact.data) as Record<string, unknown>;
  const path = field.split(".");
  const last = path.pop()!;
  const at = path.reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], data) as Record<string, unknown> | undefined;
  if (at) at[last] = fact.kind === "scheme" ? "" : undefined;
  return { ...fact, data };
}

// The ratings that can belong to this insurer and that have no values in the document, each with the reasons. A rating of another insurer does
// not count. No reason means that Assist did not read the rating.
export function ratingsWithout(all: SchemeFacts, { origins, left, parts }: Pick<InsurerVersion, "origins" | "left" | "parts">): { all: number; without: { source: FactSource; items: LeftItem[] }[] } {
  const keyOf = ({ source }: Pick<LeftItem, "source">) => sourceKey(source);
  const others = new Set(left.filter(({ kind, why }) => kind === "rating" && why === "other").map(keyOf));
  const own = ofKind(all.facts, "rating").filter((fact) => !others.has(keyOf(fact)));
  const withValues = new Set(origins.flatMap((origin) => (all.facts[origin]!.kind === "rating-values" ? [keyOf(all.facts[origin]!)] : [])));
  const reasons = (source: FactSource): LeftItem[] => {
    const of = (items: readonly LeftItem[]) => items.filter((item) => item.kind === "rating-values" && keyOf(item) === sourceKey(source));
    const [hidden, whole] = [of(parts), of(left)];
    return hidden.length > 0 ? hidden : whole.length > 0 ? whole : left.filter((item) => item.kind === "rating" && keyOf(item) === sourceKey(source));
  };
  return { all: own.length, without: own.filter((fact) => !withValues.has(keyOf(fact))).map(({ source }) => ({ source, items: reasons(source) })) };
}

export function insurerVersion(given: SchemeFacts, { insurerId, notes: picked, ratingValues = false, leave = [] }: InsurerChoice): InsurerVersion {
  const insurer = insurersOf(given).find((one) => one.insurerId === insurerId);
  if (insurer === undefined) throw new Error("The facts have no name for this insurer.");
  const left: LeftItem[] = [];
  const parts: LeftItem[] = [];
  const fields = new Map<number, string[]>();
  for (const [index, field] of leave.flatMap((key) => (key.includes(":") ? [[Number(key.split(":")[0]), key.slice(key.indexOf(":") + 1)] as const] : []))) fields.set(index, [...(fields.get(index) ?? []), field]);
  const all = { ...given, facts: given.facts.map((fact, index) => (fields.get(index) ?? []).reduce(withoutField, fact)) };
  const places = new Map(all.facts.map((fact, index) => [fact, index]));
  const isLeft = (fact: Fact): boolean => leave.includes(String(places.get(fact)));
  const out = (fact: Fact, why: LeftReason) => {
    const { insurer: owner } = fact.mark;
    left.push({ kind: fact.kind, source: fact.source, text: leftText(fact), why, ...(why === "other" && typeof owner === "number" ? { insurer: owner } : {}) });
  };
  // The list of what goes in, by the mark. A mark that is new here gives "unknown".
  const byMark = (fact: Fact): LeftReason | undefined => {
    const { insurer: owner, internal } = fact.mark;
    if (typeof owner === "number" && owner !== insurerId) return "other";
    if (owner !== insurerId && owner !== "any") return "unknown";
    if (internal === "withheld") return "withheld";
    if (internal === "commercial" && !ratingValues) return "price";
    if (internal !== undefined && internal !== "commercial") return "unknown";
    return isLeft(fact) ? "person" : undefined;
  };

  // First the items that others name.
  const goesIn = <Kind extends Fact["kind"]>(kind: Kind) => ofKind(all.facts, kind).filter((fact) => byMark(fact) === undefined);
  const names = new PublicNames();
  const pages = new Map(goesIn("page").map(({ source }, index) => [source.id, String(index + 1)]));
  const questionsIn = goesIn("question").filter(({ data }) => pages.has(data.page));
  const numbers = new Map<string, string>();
  for (const { source, data } of questionsIn) {
    const number = numbers.get(source.id) ?? String(numbers.size + 1);
    numbers.set(source.id, number);
    const text = data.text?.trim() || NO_QUESTION_TEXT;
    if (data.name) names.add(data.name, { number, shown: `“${text}” (question ${number})` });
    data.columns?.forEach((column, index) => column.name && names.add(`${data.name}_${column.name}`, { number: `${number}_${index + 1}`, shown: `“${column.text?.trim() || `Column ${index + 1}`}” in “${text}” (question ${number})` }));
  }
  const riskGroups = new Set(goesIn("risk-group").flatMap(({ data }) => data.name ?? []));
  const inside: Inside = {
    endorsements: new Set(goesIn("endorsement").flatMap(({ data }) => (data.code?.trim() ? [fold(data.code)] : []))),
    documents: new Set(goesIn("document").flatMap(({ data }) => (data.name?.trim() ? [fold(data.name)] : []))),
    riskGroups,
    aboutInsurer: new Map(ofKind(all.facts, "question").flatMap(({ data }) => (data.name && [data.name, data.text, ...(data.columns ?? []).map((column) => column.text)].some((text) => isAboutInsurer(text ?? "")) ? [[fold(data.name), data.text?.trim() || data.name] as const] : []))),
    namesInsurer: insurerNameSearch(all, insurer),
  };
  const facts: Fact[] = [];
  const origins: number[] = [];
  const asks: InsurerAsk[] = [];
  const ask = (fact: Fact, questions: readonly string[], texts: readonly (string | null | undefined)[]) => {
    if (questions.length > 0) asks.push({ origin: places.get(fact)!, questions, texts: texts.filter((text): text is string => Boolean(text?.trim())) });
  };
  const goIn = (fact: Fact, from: Fact) => {
    facts.push(fact);
    origins.push(places.get(from)!);
  };
  // The rows of each rating, by the key of the rating.
  const rowsOf = new Map(ofKind(all.facts, "rating-values").map(({ source, data }) => [sourceKey(source), publicRows(data.rows, names, inside)]));
  const notes: NoteChoice[] = [];
  const counted = { rule: 0, endorsement: 0, document: 0, rating: 0 };
  const triggers = new Map<string, number>();
  // The new source of each item that goes in, by the key of its old one.
  const sources = new Map<string, FactSource>();
  const add = <Kind extends Fact["kind"]>(fact: FactOf<Kind>, id: string, data: FactOf<Kind>["data"]) => {
    const key = sourceKey(fact.source);
    const source = sources.get(key) ?? { kind: fact.source.kind, id };
    sources.set(key, source);
    goIn({ ...fact, source, mark: { insurer: "any" }, data } as unknown as Fact, fact as unknown as Fact);
  };
  const next = (kind: keyof typeof counted): number => (counted[kind] += 1);
  // A fact that belongs to an item, such as a charge, goes in only after its item.
  const hasItem = (fact: Fact): boolean => sources.has(sourceKey(fact.source));

  for (const fact of all.facts) {
    if (fact.kind === "note") {
      const { state, name, text, savedAt } = fact.data;
      const before = facts.at(-1);
      const source = sources.get(sourceKey(fact.source));
      const canPick = state === "found" && source !== undefined && before !== undefined && sourceKey(before.source) === sourceKey(source);
      const key = foldKey(sourceKey(fact.source));
      notes.push({ key: sourceKey(fact.source), source: fact.source, name, text, canPick });
      // The name of the author is personal data of a colleague. The name of the item can be a system id.
      if (!canPick || ![...picked].some((one) => foldKey(one) === key)) continue;
      if (isLeft(fact)) out(fact, "person");
      else goIn({ kind: "note", source, mark: { insurer: "any", internal: "note" }, data: { state, name: "", text, author: "", savedAt } }, fact);
      continue;
    }
    const why = byMark(fact);
    if (why !== undefined) {
      out(fact, why);
      continue;
    }
    for (const field of fields.get(places.get(fact)!) ?? []) parts.push({ kind: fact.kind, source: fact.source, text: field, why: "person" });
    switch (fact.kind) {
      case "scheme":
        add(fact, "1", { schemeId: 0, name: fact.data.name, version: fact.data.version });
        break;
      case "insurer":
        // The document is for this insurer, so it does not say if the insurer is on the scheme.
        add(fact, "1", { insurerId: 1, name: insurer.name, onScheme: true });
        break;
      case "page":
        add(fact, pages.get(fact.source.id)!, { ...fact.data, id: pages.get(fact.source.id)! });
        break;
      case "question": {
        const number = numbers.get(fact.source.id);
        if (number === undefined) {
          out(fact, "names");
          break;
        }
        const { data } = fact;
        type Control = Pick<typeof data, "options" | "lookup">;
        // An option can have a key of SchemeServe. A lookup belongs to the account, so its insurer is not known.
        const control = <T extends Control>(given: T): T => ({
          ...given,
          options: given.options?.map((option) => (typeof option === "object" && option !== null ? (option.value ?? null) : option)),
          lookup: given.lookup === undefined ? undefined : NO_LIST,
        });
        const controls = [data, ...(data.columns ?? [])];
        const optionsOf = ({ text, options }: (typeof controls)[number]) => [text, options?.map((option) => (typeof option === "object" ? option?.value : option) ?? "").join("; ")].filter(Boolean).join(": ");
        if ([data.name, ...controls.map(({ text }) => text)].some((text) => isAboutInsurer(text ?? ""))) ask(fact, [data.text?.trim() || NO_QUESTION_TEXT], controls.flatMap((control) => [optionsOf(control), control.help, control.info]));
        add(fact, number, {
          ...control(data),
          name: number,
          text: data.text?.trim() ? data.text : NO_QUESTION_TEXT,
          page: pages.get(data.page)!,
          riskGroup: data.riskGroup !== undefined && riskGroups.has(data.riskGroup) ? data.riskGroup : undefined,
          columns: data.columns?.map((column, index) => ({ ...control(column), name: String(index + 1), text: column.text?.trim() ? column.text : `Column ${index + 1}` })),
        });
        break;
      }
      case "trigger": {
        const { action, targetKind, target, page, conditions, hidden } = fact.data;
        const goal = target === null ? undefined : targetKind === "page" ? pages.get(target) : names.of(target)?.number;
        const tests = hidden ? [] : conditions.map((condition) => publicCondition(condition, names, inside));
        const reason = goal === undefined || (page !== undefined && !pages.has(page)) ? "names" : tests.find((test): test is LeftReason => typeof test === "string");
        if (goal === undefined || reason !== undefined) {
          out(fact, reason ?? "names");
          break;
        }
        const textOf = (name: string | null) => quotedName(ofKind(all.facts, "question").find(({ data }) => data.name === name)?.data.text || name);
        ask(fact, insurerQuestions(conditions.flatMap(({ question, value, valueType }) => [question ?? "", valueType === "Field" ? (value ?? "") : ""]), inside), [
          `${action}: the ${targetKind} ${targetKind === "question" ? textOf(target) : quotedName(ofKind(all.facts, "page").find(({ source }) => source.id === target)?.data.title || target)}, when ${conditions.map(({ question, comparison, value }) => `${textOf(question)} ${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison} ${quotedName(value)}`).join(" and ")}`,
        ]);
        const place = page === undefined ? "pages" : pages.get(page)!;
        triggers.set(place, (triggers.get(place) ?? 0) + 1);
        add(fact, `${place}/${triggers.get(place)}`, { action, targetKind, target: goal, ...(page === undefined ? {} : { page: place }), conditions: tests as TriggerCondition[], ...(hidden ? { hidden } : {}) });
        break;
      }
      case "risk-group":
        add(fact, fact.source.id, fact.data);
        break;
      case "default-insurer":
        out(fact, "default");
        break;
      case "charge": {
        const { riskGroup, coverColumn } = fact.data;
        const table = ofKind(all.facts, "question").find(({ source }) => fact.source.kind === "question" && source.id === fact.source.id)?.data.name;
        const column = coverColumn === undefined ? undefined : names.of(`${table}_${coverColumn}`)?.shown;
        // A charge with no word on its group or its column says something false.
        if (!hasItem(fact) || (riskGroup !== undefined && !riskGroups.has(riskGroup)) || (coverColumn !== undefined && column === undefined)) out(fact, "names");
        else add(fact, "", { ...fact.data, name: fact.data.name?.trim() ? fact.data.name : "No name", systemId: null, coverColumn: column, insurer: fact.data.insurer === undefined ? undefined : insurer.name });
        break;
      }
      case "rule": {
        const reason = ruleLeft(fact.data, names, inside);
        if (reason !== undefined) {
          out(fact, reason);
          break;
        }
        const { data } = fact;
        if (fact.mark.insurer === "any") ask(fact, insurerQuestions(testedQuestions(partsOf(data)), inside), [data.words, ...valuesOf(data.actions, (name) => name === "Reason")]);
        const ruleId = next("rule");
        add(fact, String(ruleId), { ...data, ruleId, recordType: data.recordType && typeWords(data.recordType), insurer: insurer.name, conditions: data.conditions.map(publicPart), actions: data.actions.map(publicPart) });
        break;
      }
      case "endorsement": {
        const id = next("endorsement");
        add(fact, String(id), { ...fact.data, id, insurer: insurer.name });
        break;
      }
      case "document": {
        const id = next("document");
        add(fact, String(id), { id, name: fact.data.name?.trim() ? fact.data.name : "No name", insurer: insurer.name });
        break;
      }
      case "lookup":
        out(fact, "unknown");
        break;
      case "rating": {
        const { data } = fact;
        const ratingId = next("rating");
        // A risk group with no name shows its id (chat/tools/library.ts).
        const riskGroup = data.riskGroup === "Main" || riskGroups.has(data.riskGroup) ? data.riskGroup : ONE_PART;
        const shown = rowsOf.get(sourceKey(fact.source))?.factors;
        add(fact, String(ratingId), { ...data, ratingId, insurer: insurer.name,
          riskGroup,
          factors: data.factors?.flatMap((factor) => {
            const made = shown === undefined || shown.has(itemKey(factor.kind, factor.name, factor.questions)) ? publicFactor(factor, names) : undefined;
            // The rows have the same item, and the list has it one time.
            if (made === undefined && !ratingValues) parts.push({ kind: "rating", source: fact.source, text: [factor.name, ...factor.questions].join(" "), why: namesLeft(factor.questions, names) ?? "names" });
            return made ?? [];
          }) ?? null,
        });
        break;
      }
      case "rating-values": {
        const { rows, hidden } = rowsOf.get(sourceKey(fact.source))!;
        if (hidden.length > 0 || !hasItem(fact)) out(fact, hidden[0]?.why ?? "names");
        else add(fact, "", { ratingId: counted.rating, rows });
        for (const one of hidden) parts.push({ kind: "rating-values", source: fact.source, ...one });
        break;
      }
    }
  }

  // A place of the internal document counts the rules that are out, and shows by a hole that they exist.
  const runs = new Map<string | null, number[]>();
  for (const { data } of ofKind(facts, "rule")) if (data.position !== null) runs.set(data.status, [...(runs.get(data.status) ?? []), data.position]);
  for (const list of runs.values()) list.sort((a, b) => a - b);
  const placed = facts.map((fact) => (fact.kind === "rule" && fact.data.position !== null ? { ...fact, data: { ...fact.data, position: runs.get(fact.data.status)!.indexOf(fact.data.position) + 1 } } : fact));

  const count = (kind: Fact["kind"]) => ofKind(placed, kind).length;
  const own = { insurers: 1, pages: count("page"), questions: count("question"), triggers: count("trigger"), riskGroups: count("risk-group"), rules: count("rule"), endorsements: count("endorsement"), documents: count("document"), lookups: 0, ratings: count("rating"), notes: count("note") } satisfies Record<PartName, number>;
  // The person knows the notes that Assist did not read. They are no part that the reader misses.
  // An item that Assist did not read is a gap of this document, when it can belong to this insurer.
  const unread = new Set(all.facts.flatMap(({ source, mark }) => (mark.internal === "unknown" && (mark.insurer === insurerId || typeof mark.insurer === "string") ? [sourceKey(source)] : [])));
  const gapParts = PARTS.filter((part) => part !== "notes" && (all.counts[part] === null || all.gaps.some((gap) => gap.part === part && (gap.source === undefined || unread.has(sourceKey(gap.source))))));
  const counts = { ...own, ...Object.fromEntries(gapParts.map((part) => [part, null])) } as SchemeFacts["counts"];

  const { environment, readAt } = all;
  // The person can leave out the name of the scheme.
  const scheme = { ...all.scheme, name: ofKind(placed, "scheme")[0]?.data.name ?? "" };
  return {
    insurer,
    facts: {
      scheme: { schemeId: 0, name: scheme.name, version: scheme.version },
      environment,
      readAt,
      facts: placed,
      counts,
      // The texts of the gaps name items by id, also those of other insurers. So this document names the parts only.
      gaps: gapParts.map((part) => ({ part, text: "" })),
      leftOut: all.leftOut.flatMap(({ part, what, count: number, items }): LeftOut[] => {
        if (!SHOWN_LEFT_OUT.has(what) || number === 0) return [];
        const stay = items?.flatMap((item) => sources.get(sourceKey(item)) ?? []);
        if (stay !== undefined && stay.length === 0) return [];
        return [{ part, what, reason: "", count: stay?.length === items?.length ? number : null, ...(stay ? { items: stay } : {}) }];
      }),
      cautions: all.cautions.filter(({ part, text }) => part === "scheme" || (text === DELETED_CONDITIONS && own.rules > 0)),
    },
    origins,
    asks,
    left,
    parts,
    notes,
    rulesLeft: left.filter(({ kind }) => kind === "rule").length,
    gapParts,
  };
}
