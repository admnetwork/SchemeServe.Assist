import { itemNameHead } from "../change/rating-names";
import { LEFT_OUT } from "../chat/tools/question-set";
import { readReference } from "../formula/parse";
import { foldKey } from "../notes/note";
import { DELETED_CONDITIONS, WHAT } from "./facts";
import { sourceKey, type Fact, type FactOf, type FactSource, type LeftOut, type PartName, type RatingFactor, type SchemeFacts, type TriggerCondition } from "./types";

// The facts of the version for one insurer (slice 13 Task 34). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The version for one
// insurer". The document leaves the company, so this is a list of what goes in. A fact goes in only when code knows that it belongs to
// this insurer or to each insurer. Each other fact stays out, and left has it for the person.
// The facts that come out are new ones. They have new numbers in place of each id and each system id of SchemeServe. So the document,
// the summary, the links, and the warnings cannot show an id. Each item names this insurer, also an item for each insurer: the
// words "Any insurer" say that the scheme can have more of them.
// The marks say nothing on a name in a text. other-insurer-check.ts looks for that.

// notes has the keys of the notes that the person picked (NoteChoice). ratingValues is undefined until the person answers.
export type InsurerChoice = Readonly<{ insurerId: number; notes: ReadonlySet<string>; ratingValues?: boolean }>;

// Why a fact stays out.
// - other: it belongs to another insurer.
// - unknown: Assist does not know what it does, or which insurer it belongs to.
// - withheld: Assist held back a part of it.
// - price: it has a figure of the price, and the person did not ask for the rating values.
// - names: it names an item that is not in the document, such as an endorsement of another insurer.
// - names-unknown: it names a lookup, a file, or an email template. Assist does not know which insurer that belongs to.
// - names-insurer: it tests the insurer of a risk group, so it can be a rule for one insurer.
// - no-text: its words need a system id of SchemeServe, because a question has no text.
// - default: a default insurer says that the scheme can have more than one insurer.
export const LEFT_REASONS = ["other", "unknown", "withheld", "price", "names", "names-unknown", "names-insurer", "no-text", "default"] as const;
export type LeftReason = (typeof LEFT_REASONS)[number];
// source is that of SchemeServe. text and insurer are for the person only.
export type LeftItem = Readonly<{ kind: Fact["kind"]; source: FactSource; text: string; why: LeftReason; insurer?: number }>;

// A note that the person can pick. canPick is false when its item is not in the document.
export type NoteChoice = Readonly<{ key: string; source: FactSource; name: string; text: string; canPick: boolean }>;

export type InsurerName = Readonly<{ insurerId: number; name: string; onScheme: boolean | null }>;

export type InsurerVersion = Readonly<{
  insurer: InsurerName;
  facts: SchemeFacts;
  left: readonly LeftItem[];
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
const ROW = /_Row#?\d+(?=_|$)/i;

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
const codesOf = (parts: readonly AnyPart[]): string[] => [
  ...valuesOf(parts, (name) => name === "EndorsementValue").flatMap((value) => value.split(/[,/]/)).filter((code) => code.trim() !== ""),
  ...parts.flatMap(({ parameters = [] }) => parameters).flatMap(({ value }) => [...(value ?? "").matchAll(/HasEndorsement\s*\(\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, one, two]) => (one ?? two)!)),
];

// The system ids that the words can show: words.ts shows the id of a question or a column with no text, outside the quotes.
function hasSystemId(words: string, parts: readonly AnyPart[]): boolean {
  const names = [...valuesOf(parts, (name) => /^(?:QuestionName\d*|ColumnName)$/i.test(name)), ...referencesOf(parts), ...referencesOf(parts).flatMap((name) => questionOf(name).split("_"))].filter((name) => name.trim() !== "");
  const bare = words.replace(/“[^”]*”/g, " ");
  return names.some((name) => new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u").test(bare));
}

const FILE_OPERATORS: ReadonlySet<string> = new Set(["In_File", "Not_In_File"]);

type Inside = Readonly<{ endorsements: ReadonlySet<string>; documents: ReadonlySet<string>; questionsOut: ReadonlySet<string> }>;

function ruleLeft(data: RuleData, inside: Inside): LeftReason | undefined {
  const parts = partsOf(data);
  const references = referencesOf(parts);
  if (data.words === null) return "unknown";
  if (references.some((name) => /insurer/i.test(name))) return "names-insurer";
  if (parts.some(({ operator }) => FILE_OPERATORS.has(operator ?? "")) || valuesOf(parts, (name) => /template|lookup|file/i.test(name)).length > 0) return "names-unknown";
  if (codesOf(parts).some((code) => !inside.endorsements.has(fold(code)))) return "names";
  if (valuesOf(parts, (name) => name === "DocumentName").some((name) => !inside.documents.has(fold(name)))) return "names";
  const questions = [...valuesOf(parts, (name) => /^QuestionName\d*$/i.test(name)), ...references.map(questionOf)];
  if (questions.some((name) => inside.questionsOut.has(fold(name.replace(ROW, ""))))) return "names";
  return hasSystemId(data.words, parts) ? "no-text" : undefined;
}

// A part of a rule with no system id. The summary reads the type, the reason, the test, and the texts of a formula.
const publicPart = <Part extends AnyPart>(part: Part): Part => ({
  ...part,
  parameters: part.parameters?.flatMap(({ name, value }) => (name === "Reason" ? [{ name, value }] : name?.startsWith("Formula") ? [{ name, value: (value ?? "").replace(REFERENCES, "[]") }] : [])),
});

// The triggers

const LOOKUP_TESTS: ReadonlySet<string> = new Set(["LOOKUP_EQUAL", "LOOKUP_NOT_EQUAL", "IN_LOOKUP", "NOT_IN_LOOKUP"]);

function publicCondition(condition: TriggerCondition, names: PublicNames): TriggerCondition | LeftReason {
  const { question, comparison, value, valueType, parameter } = condition;
  // The parameter is the name of a data lookup (figures.ts).
  if (LOOKUP_TESTS.has(comparison) || valueType === "Lookup" || parameter) return "names-unknown";
  const tested = question === null ? undefined : names.of(question);
  const compared = valueType === "Field" && value !== null ? names.of(value) : undefined;
  if (tested === undefined || (valueType === "Field" && value !== null && compared === undefined)) return "names";
  return { ...condition, question: tested.shown, ...(compared ? { value: compared.shown, valueType: "String" } : {}) };
}

// The ratings

const HIDDEN_NAME = "an item that this document does not show";
// The kinds of items of a rating whose parameter and value name questions, values, and endorsements only. Each other kind can name a lookup
// or a system, so it shows with its name only.
const PLAIN_ITEMS: ReadonlySet<string> = new Set([
  ...["Answer", "Cover", "Modifier", "Rate", "Result", "Formula", "RecordType", "MonthDiff", "DayDiff", "YearDiff", "BrokerPostcodeArea", "ClientPostcodeArea", "ClientPostcodeFull", "AnswerPostcodeArea", "TableRowCount"],
  ...["Invalid", "SetFee", "SetResult", "SetRate", "SetCover", "SetValue", "IncludeEndorsement", "IncludeEndorsements", "RemoveEndorsement", "RemoveAllEndorsements", "AddExcess", "SetExcess", "SetMinNet", "SetRiskGroupMinNet", "SetInceptionDate", "SetExpiryDate", "SetFreeTrialMonths", "SetPolicyTermMonths"],
]);

const shownQuestion = (name: string, names: PublicNames): string => (names.of(name) ?? names.of(questionOf(name)))?.shown ?? HIDDEN_NAME;
const publicFactor = (names: PublicNames) => (factor: RatingFactor): RatingFactor => ({ ...factor, name: itemNameHead(factor.name), questions: factor.questions.map((name) => shownQuestion(name, names)) });

type RatingItem = FactOf<"rating-values">["data"]["rows"][number]["conditions"][number];

function publicItem(item: RatingItem, names: PublicNames, inside: Inside): RatingItem {
  const head = itemNameHead(item.name);
  if (!PLAIN_ITEMS.has(head)) return { name: `${head} (this document does not show the details)` };
  // A reference in a formula, and a whole text that is the name of a question.
  const text = (given: string | undefined): string | undefined => given?.replace(REFERENCES, (_all, name: string) => shownQuestion(name, names)).split("|").map((part) => names.of(part.trim())?.shown ?? part).join("|");
  const isEndorsement = /Endorsement/.test(head);
  const code = (given: string | undefined): string | undefined => given?.split(/([,/|])/).map((part) => (/^[,/|]?$/.test(part.trim()) || inside.endorsements.has(fold(part)) ? part : HIDDEN_NAME)).join("");
  const own = isEndorsement ? code : text;
  const more = item.name.includes(":") ? own(item.name.slice(item.name.indexOf(":") + 1).trim()) : undefined;
  return { ...item, name: more ? `${head}: ${more}` : head, ...(item.parameter === undefined ? {} : { parameter: own(item.parameter) }), ...(item.value === undefined ? {} : { value: own(item.value) }) };
}

// The version

// The lines of the internal document that say nothing on another insurer. A new line stays out until this list has it.
const SHOWN_LEFT_OUT: ReadonlySet<string> = new Set([LEFT_OUT.validators, LEFT_OUT.defaults, WHAT.warnings, WHAT.formatting, WHAT.files]);
// The parts of this document. The insurers and the lookups are no parts of it.
const PARTS: readonly PartName[] = ["pages", "questions", "triggers", "riskGroups", "rules", "endorsements", "documents", "ratings", "notes"];
export const NO_QUESTION_TEXT = "Question with no text";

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
    case "insurer":
    case "document":
    case "lookup":
      return fact.data.name ?? "";
    default:
      return "";
  }
}

export function insurerVersion(all: SchemeFacts, { insurerId, notes: picked, ratingValues = false }: InsurerChoice): InsurerVersion {
  const insurer = insurersOf(all).find((one) => one.insurerId === insurerId);
  if (insurer === undefined) throw new Error("The facts have no name for this insurer.");
  const left: LeftItem[] = [];
  const out = (fact: Fact, why: LeftReason) => {
    const { insurer: owner } = fact.mark;
    left.push({ kind: fact.kind, source: fact.source, text: leftText(fact), why, ...(why === "other" && typeof owner === "number" ? { insurer: owner } : {}) });
  };
  // The list of what goes in, by the mark. A mark that is new here gives "unknown".
  const byMark = ({ mark: { insurer: owner, internal } }: Fact): LeftReason | undefined => {
    if (typeof owner === "number" && owner !== insurerId) return "other";
    if (owner !== insurerId && owner !== "any") return "unknown";
    if (internal === undefined) return undefined;
    if (internal === "commercial") return ratingValues ? undefined : "price";
    return internal === "withheld" ? "withheld" : "unknown";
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
  const inside: Inside = {
    endorsements: new Set(goesIn("endorsement").flatMap(({ data }) => (data.code?.trim() ? [fold(data.code)] : []))),
    documents: new Set(goesIn("document").flatMap(({ data }) => (data.name?.trim() ? [fold(data.name)] : []))),
    questionsOut: new Set(ofKind(all.facts, "question").flatMap(({ source, data }) => (numbers.has(source.id) || !data.name ? [] : [fold(data.name)]))),
  };
  const riskGroups = new Set(goesIn("risk-group").flatMap(({ data }) => data.name ?? []));

  const facts: Fact[] = [];
  const notes: NoteChoice[] = [];
  const counted = { rule: 0, endorsement: 0, document: 0, rating: 0 };
  const triggers = new Map<string, number>();
  // The new source of each item that goes in, by the key of its old one.
  const sources = new Map<string, FactSource>();
  const add = <Kind extends Fact["kind"]>(fact: FactOf<Kind>, id: string, data: FactOf<Kind>["data"]) => {
    const key = sourceKey(fact.source);
    const source = sources.get(key) ?? { kind: fact.source.kind, id };
    sources.set(key, source);
    facts.push({ ...fact, source, mark: { insurer: "any" }, data } as unknown as Fact);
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
      if (canPick && [...picked].some((one) => foldKey(one) === key)) facts.push({ kind: "note", source, mark: { insurer: "any", internal: "note" }, data: { state, name: "", text, author: "", savedAt } });
      continue;
    }
    const why = byMark(fact);
    if (why !== undefined) {
      out(fact, why);
      continue;
    }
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
          lookup: given.lookup === undefined ? undefined : "The options come from a list that this document does not have",
        });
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
        const tests = hidden ? [] : conditions.map((condition) => publicCondition(condition, names));
        const reason = goal === undefined || (page !== undefined && !pages.has(page)) ? "names" : tests.find((test): test is LeftReason => typeof test === "string");
        if (goal === undefined || reason !== undefined) {
          out(fact, reason ?? "names");
          break;
        }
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
      case "charge":
        if (!hasItem(fact)) out(fact, "names");
        else add(fact, "", { ...fact.data, name: fact.data.name?.trim() ? fact.data.name : "No name", systemId: null, coverColumn: undefined, insurer: fact.data.insurer === undefined ? undefined : insurer.name });
        break;
      case "rule": {
        const reason = ruleLeft(fact.data, inside);
        if (reason !== undefined) {
          out(fact, reason);
          break;
        }
        const { data } = fact;
        const ruleId = next("rule");
        add(fact, String(ruleId), { ...data, ruleId, insurer: insurer.name, conditions: data.conditions.map(publicPart), actions: data.actions.map(publicPart) });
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
        const riskGroup = data.riskGroup === "Main" || riskGroups.has(data.riskGroup) ? data.riskGroup : "Risk group with no name";
        add(fact, String(ratingId), { ...data, ratingId, insurer: insurer.name, riskGroup, factors: data.factors?.map(publicFactor(names)) ?? null });
        break;
      }
      case "rating-values":
        if (!hasItem(fact)) out(fact, "names");
        else {
          const { rows } = fact.data;
          const items = (list: readonly RatingItem[]) => list.map((item) => publicItem(item, names, inside));
          add(fact, "", { ratingId: counted.rating, rows: rows.map((row) => ({ ...row, conditions: items(row.conditions), actions: items(row.actions) })) });
        }
        break;
    }
  }

  // A place of the internal document counts the rules that are out, and shows by a hole that they exist.
  const places = new Map<string | null, number[]>();
  for (const { data } of ofKind(facts, "rule")) if (data.position !== null) places.set(data.status, [...(places.get(data.status) ?? []), data.position]);
  for (const list of places.values()) list.sort((a, b) => a - b);
  const placed = facts.map((fact) => (fact.kind === "rule" && fact.data.position !== null ? { ...fact, data: { ...fact.data, position: places.get(fact.data.status)!.indexOf(fact.data.position) + 1 } } : fact));

  const count = (kind: Fact["kind"]) => ofKind(placed, kind).length;
  const own = { insurers: 1, pages: count("page"), questions: count("question"), triggers: count("trigger"), riskGroups: count("risk-group"), rules: count("rule"), endorsements: count("endorsement"), documents: count("document"), lookups: 0, ratings: count("rating"), notes: count("note") } satisfies Record<PartName, number>;
  // The person knows the notes that Assist did not read. They are no part that the reader misses.
  const gapParts = PARTS.filter((part) => part !== "notes" && (all.counts[part] === null || all.gaps.some((gap) => gap.part === part && gap.source === undefined)));
  const counts = { ...own, ...Object.fromEntries(gapParts.map((part) => [part, null])) } as SchemeFacts["counts"];

  const { scheme, environment, readAt } = all;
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
    left,
    notes,
    rulesLeft: left.filter(({ kind }) => kind === "rule").length,
    gapParts,
  };
}
