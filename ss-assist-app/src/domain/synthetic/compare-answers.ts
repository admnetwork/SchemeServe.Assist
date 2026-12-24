import type { CheckedMapping } from "../ingest/check-mapping";
import { CLIENT_TYPES, COVER_FIELD_LABELS, COVER_FIELDS, foldWhiteSpace, QUOTE_PIECE_SEPARATOR, quoteMatcher, quotePieces, type ClientType, type CoverField, type Destination, type Disposition, type Mapping, type MappedValue } from "../ingest/facts";
import { upper } from "../ingest/rule-match";
import { quoteScope, type QuoteType, type ScopedQuestion } from "../ingest/set-behaviour";
import { plainText } from "../change/system-id-references";
import { compositeSuffixes, parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { provePresentation, type Presentation } from "./document";
import type { SectionBlock } from "./presentation";
import type { ProofState } from "./proof";
import type { SubmissionItem } from "./submission-items";

// The comparison of a mapping with known answers. The first part is the comparison of the E3 scorer, and eval/e3/score.ts uses
// it (slice 13 Task 39). eval/e3/README.md, "Scoring rules", is the one source of its rules. The second part compares the
// ingestion of a made-up document with the answers of the document, with the same rules.

// The question that a client type or a cover field goes to in one scheme.
export type SchemeAliases = {
  client: Partial<Record<ClientType, string>>;
  cover: Partial<Record<CoverField, string>>;
};

// One expected mapped fact. accept lists other destinations and values that are also correct.
export type ExpectedFact = { label: string; destination: Destination; value: MappedValue; accept?: readonly { destination: Destination; value: MappedValue }[] };

// The score of one expected fact. destination: the reply maps a value to each name of the expected fact.
// value: each value that the reply maps to those names is the expected value.
// notCovered: the fact is on a page of a failed unit. It counts in no measure of the facts.
// shared: present and true when another expected fact of the case names the same answer name (Task 9q). The value of a
// shared fact is correct only when the reply maps the expected value there from as many facts as the case expects.
export type FactScore = { label: string; destination: boolean; value: boolean; notCovered: boolean; shared?: true };

export function fold(text: string): string {
  return upper(foldWhiteSpace(text));
}

// The key of a destination without its part: the question name, or the table and column with the row. A client or a
// cover destination takes the question of its alias. The match ignores case, as Core does.
export function destinationKey(destination: Destination, aliases: SchemeAliases): string {
  switch (destination.kind) {
    case "question":
    case "part":
      return fold(destination.name);
    case "cell":
      return `${fold(`${destination.table}_${destination.column}`)}#${destination.row}`;
    case "client": {
      const name = aliases.client[destination.type];
      return name === undefined ? `CLIENT:${fold(destination.type)}` : fold(name);
    }
    case "cover": {
      const name = aliases.cover[destination.field];
      return name === undefined ? `COVER:${fold(destination.field)}` : fold(name);
    }
  }
}

// The question name of a destination, with no row and no part, in upper case.
export function questionOf(destination: Destination, aliases: SchemeAliases): string {
  return destination.kind === "cell" ? fold(`${destination.table}_${destination.column}`) : destinationKey(destination, aliases);
}

function partOf(destination: Destination): string | null {
  if (destination.kind === "part") return destination.part;
  return destination.kind === "cell" || destination.kind === "client" ? (destination.part ?? null) : null;
}

// The answer names and values that one mapped value gives. A value with parts gives one name for each part.
export function pairsOf(destination: Destination, value: MappedValue, aliases: SchemeAliases): [string, string][] {
  const key = destinationKey(destination, aliases);
  if (typeof value !== "string") return Object.entries(value).map(([part, text]) => [`${key}/${fold(part)}`, fold(text)]);
  const part = partOf(destination);
  return [[part === null ? key : `${key}/${fold(part)}`, fold(value)]];
}

export type Reply = {
  // The folded values that the reply maps to each answer name.
  answers: Map<string, string[]>;
  // The destination keys that the reply maps a value to.
  mapped: Set<string>;
  // The destination keys of the clarifications that name one.
  clarified: Set<string>;
  // The fact ids that map each folded value to each answer name (Task 9q).
  factsAt: Map<string, Map<string, Set<string>>>;
  // The calculation names of the clarifications, by destination key.
  derivations: Map<string, Set<string>>;
};

export function readReply(dispositions: readonly Disposition[], aliases: SchemeAliases): Reply {
  const answers = new Map<string, string[]>();
  const mapped = new Set<string>();
  const clarified = new Set<string>();
  const derivations = new Map<string, Set<string>>();
  const factsAt = new Map<string, Map<string, Set<string>>>();
  for (const disposition of dispositions) {
    if (disposition.state === "needs clarification" && disposition.destination !== undefined) {
      const key = destinationKey(disposition.destination, aliases);
      clarified.add(key);
      if (disposition.conversion !== undefined) derivations.set(key, new Set([...(derivations.get(key) ?? []), disposition.conversion]));
    }
    if (disposition.state !== "mapped") continue;
    mapped.add(destinationKey(disposition.destination, aliases));
    for (const [name, value] of pairsOf(disposition.destination, disposition.value, aliases)) {
      answers.set(name, [...(answers.get(name) ?? []), value]);
      const values = factsAt.get(name) ?? new Map<string, Set<string>>();
      values.set(value, (values.get(value) ?? new Set()).add(disposition.factId));
      factsAt.set(name, values);
    }
  }
  return { answers, mapped, clarified, derivations, factsAt };
}

// The number of expected facts that name each answer name, by the main destination of each fact.
export function sharedNames(facts: readonly ExpectedFact[], aliases: SchemeAliases): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fact of facts) for (const [name] of pairsOf(fact.destination, fact.value, aliases)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

export function scoreFact(fact: ExpectedFact, reply: Reply, aliases: SchemeAliases, shared: ReadonlyMap<string, number>): FactScore {
  const alternatives = [{ destination: fact.destination, value: fact.value }, ...(fact.accept ?? [])].map((item) => pairsOf(item.destination, item.value, aliases));
  const destination = alternatives.some((pairs) => pairs.every(([name]) => reply.answers.has(name)));
  // Two facts that give one name different values conflict, so every value at the name must be correct.
  let value = alternatives.some((pairs) => pairs.every(([name, expected]) => (reply.answers.get(name) ?? []).length > 0 && reply.answers.get(name)?.every((given) => given === expected)));
  // Two expected facts that name one answer need a fact of the reply each (Task 9q, map rule 23).
  const main = pairsOf(fact.destination, fact.value, aliases);
  const isShared = main.some(([name]) => (shared.get(name) ?? 0) > 1);
  if (isShared) value = value && main.every(([name, expected]) => (reply.factsAt.get(name)?.get(expected)?.size ?? 0) >= (shared.get(name) ?? 1));
  return { label: fact.label, destination, value, notCovered: false, ...(isShared ? { shared: true as const } : {}) };
}

// The dispositions that checkMapping keeps: each of a fact whose quote, or each of its quote pieces, quoteMatcher finds
// in the submission.
// A disposition of a fact that does not exist is dropped too. The scorer never compares the quote span.
export function keptDispositions(mapping: Mapping, submission: string): { dispositions: Disposition[]; failed: number } {
  const inSubmission = quoteMatcher(submission);
  const found = new Set(mapping.facts.filter((fact) => inSubmission(quotePieces(fact))).map((fact) => fact.id));
  return { dispositions: mapping.dispositions.filter((d) => found.has(d.factId)), failed: mapping.facts.length - found.size };
}

// --- The ingestion of a made-up document ---

// One value that the ingestion gives, with the quote of its fact. isSent is false when the value is not in the answers that
// the mapping gives by itself, because the review asks the person first, or because its question is not in play.
export type GivenAnswer = { value: string; quote: string; isSent: boolean };

type Compared = {
  // The words of the question, with the table and the row.
  label: string;
  // The values of the document.
  known: string[];
  given: GivenAnswer[];
  // The text of the document that gives the answer, or null.
  stated: string | null;
};

// isAsked: the ingestion found the question, gave it no value, and asks the person.
// isTickText: the ingestion gives Yes for a tick box. Core has "checked" for a tick, and it does not read Yes as one: a text
// rule compares the whole text, and a true or false rule reads "true" only (../SchemeServe.Core, SchemeServe.QuoteApi,
// DAL/ValidationData.cs:263, BLL/RuleEvaluationService.cs:315 and :427).
export type ComparedAnswer = Compared & { state: "right" | "wrong" | "missing"; isAsked: boolean; isTickText: boolean };

// Why an answer counts neither for the ingestion nor against it:
// - proof: the document failed the proof of this answer, so its text can be wrong. proof gives the state.
// - typed: a person typed the answer, so the text for the model does not have it.
// - not-mapped: the model call for its page failed.
// - not-in-set: the question set of the ingestion does not have the question.
// - equal-row: the table has two equal rows, so nobody can tell which one the ingestion gives.
// - row-place: the place of the row in the document is not certain, because the row, or a row before it, failed the proof.
export type ApartAnswer = Compared & { reason: "proof" | "typed" | "not-mapped" | "not-in-set" | "equal-row" | "row-place"; proof: ProofState | null };

// An answer of the ingestion that no answer of the document gives. isInDocument: its quote has a text of the document that no
// answer gives, so the document is wrong too.
export type ExtraAnswer = { label: string; given: GivenAnswer[]; isInDocument: boolean };

export type AnswerComparison = { answers: ComparedAnswer[]; apart: ApartAnswer[]; extras: ExtraAnswer[] };

type Mapped = Extract<Disposition, { state: "mapped" }>;

const NONE: ReadonlyMap<string, number> = new Map();

const scopedLabel = ({ column, question, name }: ScopedQuestion) => plainText((column ? column.text : question.text) ?? "").replace(/\s+/gu, " ").trim() || name;

// The aliases of a question set, by the control type, as the destinations of checkMapping resolve.
function aliasesOf(questions: readonly ScopedQuestion[]): SchemeAliases {
  const aliases: SchemeAliases = { client: {}, cover: {} };
  for (const { name, parent, controlType } of questions) {
    if (parent !== null || controlType === null) continue;
    const client = /^client\.(.+)$/i.exec(controlType)?.[1];
    if (client !== undefined) {
      const type = CLIENT_TYPES.find((one) => fold(one) === fold(client));
      if (type !== undefined) aliases.client[type] ??= name;
    }
    const control = parseControlType(controlType);
    for (const field of COVER_FIELDS) if (control === (field === "inceptionDate" ? "InceptionDate" : "ExpiryDate")) aliases.cover[field] ??= name;
  }
  return aliases;
}

// A number in one form, so that "250000.00" is "250000".
const plainNumber = (value: string) => (/^-?\d+(?:\.\d+)?$/.test(value.trim()) ? String(Number(value)) : value);

function mapValue(value: MappedValue, change: (text: string) => string): MappedValue {
  return typeof value === "string" ? change(value) : Object.fromEntries(Object.entries(value).map(([part, text]) => [part, change(text)]));
}

// The text of each answer of the document, by the id of the answer.
function statedTexts(blocks: readonly SectionBlock[]): Map<string, string> {
  const texts = new Map<string, string>();
  for (const block of blocks) {
    for (const { text, ids } of block.kind === "table" ? block.rows.flat() : block.statements) for (const id of ids) texts.set(id, texts.has(id) ? `${texts.get(id)} … ${text}` : text);
  }
  return texts;
}

type RowPlaces = {
  // The row of the document for each row of the answers, from 0, by rowKeyOf.
  rows: ReadonlyMap<string, { place: number; number: number }>;
  // The rows whose answers do not count, by rowKeyOf.
  uncertain: ReadonlyMap<string, "equal-row" | "row-place">;
};

const rowKeyOf = ({ target: { destination } }: SubmissionItem) => (destination.kind === "cell" ? `${fold(destination.table)}#${destination.row}` : null);

// The place of each row in its table, by the order of the document. An untidy document can have the rows in another order than
// the answers, and an ingestion can only follow the document.
function rowPlaces(document: Presentation, states: ReadonlyMap<string, ProofState>): RowPlaces {
  const at = new Map<string, number>();
  for (const { blocks } of document.sections) for (const block of blocks ?? []) for (const { ids } of block.kind === "table" ? block.rows.flat() : block.statements) for (const id of ids) if (!at.has(id)) at.set(id, at.size);

  const tables = new Map<string, Map<string, SubmissionItem[]>>();
  for (const item of document.sections.flatMap((section) => section.items)) {
    const key = rowKeyOf(item);
    if (key === null || item.target.destination.kind !== "cell") continue;
    const table = fold(item.target.destination.table);
    const own = tables.get(table) ?? new Map<string, SubmissionItem[]>();
    own.set(key, [...(own.get(key) ?? []), item]);
    tables.set(table, own);
  }

  const rows = new Map<string, { place: number; number: number }>();
  const uncertain = new Map<string, "equal-row" | "row-place">();
  for (const table of tables.values()) {
    const firstOf = (items: readonly SubmissionItem[]) => Math.min(...items.map(({ id }) => at.get(id) ?? Infinity));
    const textOf = (items: readonly SubmissionItem[]) => JSON.stringify(items.map(({ target: { destination, value } }) => [destination.kind === "cell" ? fold(destination.column) : "", mapValue(value, fold)]).sort());
    // A row that is not in the text comes last.
    const placed = [...table].map(([key, items]) => ({ key, items, first: firstOf(items), text: textOf(items) })).sort((a, b) => (a.first === b.first ? 0 : a.first - b.first));
    // After a place where the text does not show the row, each later place can be another one.
    let isLost = false;
    placed.forEach(({ key, items, text }, place) => {
      rows.set(key, { place, number: items[0]!.row?.number ?? place + 1 });
      isLost ||= items.some(({ id }) => states.get(id) === "row");
      if (isLost || items.some(({ id }) => states.get(id) !== "held")) uncertain.set(key, "row-place");
      else if (placed.filter((other) => other.text === text).length > 1) uncertain.set(key, "equal-row");
    });
  }
  return { rows, uncertain };
}

// True when the short text stands in the long one as whole words, and it is long enough that this is not chance. A text such as
// "Yes" or "987" can stand anywhere.
function holds(long: string, short: string): boolean {
  if ((short.match(/[\p{L}\p{N}]/gu) ?? []).length < 5) return false;
  for (let index = long.indexOf(short); index >= 0; index = long.indexOf(short, index + 1)) {
    const [before, after] = [long[index - 1] ?? "", long[index + short.length] ?? ""];
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
  }
  return false;
}

// Compare the ingestion of a made-up document with its answers. checked is the mapping with no answer of the person, so the
// result does not change while the person works on the review. set is the question set of the ingestion. notMapped has the
// question names, in upper case, of the pages whose model call failed.
export function compareAnswers(document: Presentation, checked: CheckedMapping, set: QuestionSet, quoteType: QuoteType, notMapped: ReadonlySet<string>): AnswerComparison {
  const { questions } = quoteScope(set, quoteType);
  const byName = new Map(questions.map((scoped) => [fold(scoped.name), scoped]));
  const aliases = aliasesOf(questions);
  const proofs = provePresentation(document);
  const states = new Map(proofs.flatMap((proof) => proof.answers.map(({ id, state }) => [id, state] as const)));
  // Each row of a table gets the number of its place in the document, before the comparison.
  const { rows, uncertain } = rowPlaces(document, states);
  const items = document.sections
    .flatMap((section) => section.items)
    .map((item) => {
      const rowKey = rowKeyOf(item);
      const { destination } = item.target;
      return { ...item, place: (rowKey !== null && uncertain.get(rowKey)) || null, target: { ...item.target, destination: rowKey !== null && destination.kind === "cell" ? { ...destination, row: rows.get(rowKey)!.place } : destination } };
    });
  const keyOf = (item: SubmissionItem) => destinationKey(item.target.destination, aliases);
  const numbers = new Set(items.filter(({ kind }) => kind === "number").map(keyOf));
  const quotes = new Map(checked.facts.map((fact) => [fact.id, fact.quote]));

  // The value that the body has for a disposition, because code can give it another form. Null when the body does not have it.
  const sentValue = ({ factId, destination }: Mapped): MappedValue | null => {
    if (destination.kind === "cover" && aliases.cover[destination.field] === undefined) {
      const cover = checked.cover[destination.field];
      return cover?.factId === factId ? cover.value : null;
    }
    const name = questionOf(destination, aliases);
    const row = destination.kind === "cell" ? `_ROW#${destination.row}` : "";
    const find = (part: string | null) => checked.answers.find((answer) => answer.factId === factId && fold(answer.name) === `${name}${part === null ? "" : `_${fold(part)}`}${row}`)?.value;
    const own = partOf(destination);
    if (own !== null) return find(own) ?? null;
    const parts = compositeSuffixes(byName.get(name)?.controlType ?? null).flatMap((part) => (find(part) === undefined ? [] : [[part, find(part)!] as const]));
    return find(null) ?? (parts.length > 0 ? Object.fromEntries(parts) : null);
  };

  // Each value of the ingestion at its destination key.
  const given = new Map<string, { part: string | null; answer: GivenAnswer }[]>();
  const dispositions = checked.dispositions.map((disposition): Disposition => {
    if (disposition.state !== "mapped") return disposition;
    const key = destinationKey(disposition.destination, aliases);
    const sent = sentValue(disposition);
    const value = numbers.has(key) ? mapValue(sent ?? disposition.value, plainNumber) : (sent ?? disposition.value);
    const parts: [string | null, string][] = typeof value === "string" ? [[partOf(disposition.destination), value]] : Object.entries(value);
    given.set(key, [...(given.get(key) ?? []), ...parts.map(([part, text]) => ({ part: part === null ? null : fold(part), answer: { value: text, quote: quotes.get(disposition.factId) ?? "", isSent: sent !== null } }))]);
    return { ...disposition, value };
  });
  const reply = readReply(dispositions, aliases);
  const givenAt = (key: string) => (given.get(key) ?? []).map(({ answer }) => answer);

  const wrongTexts = proofs.flatMap((proof) => proof.extras.map(({ text }) => fold(text))).filter((text) => text !== "");
  const stated = statedTexts(document.sections.flatMap(({ blocks }) => blocks ?? []));
  const statedAll = [...stated.values()].map(fold);
  // A quote that is a part of a wrong text counts only when no answer has it in its own text.
  const isWrongText = (quote: string) =>
    quote.split(QUOTE_PIECE_SEPARATOR).map(fold).some((piece) => wrongTexts.some((text) => holds(piece, text) || (holds(text, piece) && !statedAll.some((own) => own.includes(piece)))));

  const result: AnswerComparison = { answers: [], apart: [], extras: [] };
  // The parts of each question that the document answers.
  const knownParts = new Map<string, Set<string> | null>();
  // The table and the place of each row that does not count, and the columns that the document answers.
  const looseRows = new Set<string>();
  const columns = new Set<string>();
  for (const item of [...items, ...document.typed.map((one) => ({ ...one, place: null }))]) {
    const { destination, value } = item.target;
    const key = keyOf(item);
    const isTyped = document.typed.some(({ id }) => id === item.id);
    const compared: Compared = { label: item.row === null ? item.label : `${item.row.table} ${item.row.number}: ${item.label}`, known: [...item.values], given: givenAt(key), stated: stated.get(item.id) ?? null };
    const proof = states.get(item.id) ?? null;
    const name = questionOf(destination, aliases);
    const reason = isTyped ? "typed" : !byName.has(name) ? "not-in-set" : notMapped.has(name) ? "not-mapped" : proof !== "held" ? "proof" : item.place;
    if (!isTyped && destination.kind === "cell") {
      columns.add(name);
      if (item.place !== null) looseRows.add(rowKeyOf(item)!);
    }
    if (reason !== null) {
      // The text for the model does not have a typed answer, so a value for it stays an extra answer.
      if (!isTyped) knownParts.set(key, null);
      result.apart.push({ ...compared, given: isTyped ? [] : compared.given, reason, proof: reason === "proof" ? proof : null });
      continue;
    }
    knownParts.set(key, typeof value === "string" ? new Set() : new Set(Object.keys(value).map(fold)));
    // The document gives two parts with one value one time, such as the two parts of an email. So the second part counts only
    // when the ingestion gives it.
    const parts = typeof value === "string" ? [] : Object.entries(value).filter(([part, text], index, all) => all.findIndex(([, other]) => other === text) === index || reply.answers.has(`${key}/${fold(part)}`));
    const expected = mapValue(typeof value === "string" ? value : Object.fromEntries(parts), item.kind === "number" ? plainNumber : (text) => text);
    const score = scoreFact({ label: item.label, destination, value: expected }, reply, aliases, NONE);
    const state = score.value ? "right" : compared.given.length > 0 ? "wrong" : "missing";
    result.answers.push({ ...compared, state, isAsked: state === "missing" && reply.clarified.has(key), isTickText: state === "wrong" && value === "checked" && compared.given.every((one) => /^(?:yes|true)$/i.test(one.value.trim())) });
  }

  // The number that the document gives to the row at each place.
  const numberAt = new Map([...rows].map(([key, { place, number }]) => [`${key.slice(0, key.lastIndexOf("#"))}#${place}`, number]));
  for (const [key, values] of given) {
    const known = knownParts.get(key);
    if (known === null) continue;
    // One text for a question with parts is a wrong value of that question, so it is not an extra answer too.
    const extra = values.filter(({ part }) => known === undefined || (part !== null && !known.has(part)));
    const [name, row] = key.split("#") as [string, string | undefined];
    const scoped = byName.get(name);
    const parent = scoped?.parent ? byName.get(fold(scoped.parent)) : undefined;
    const rowKey = parent && row !== undefined ? `${fold(parent.name)}#${row}` : null;
    // The value can belong to another cell of the table when the place of its row is not certain.
    if (rowKey !== null && looseRows.has(rowKey) && columns.has(name)) continue;
    const number = rowKey === null ? null : (numberAt.get(rowKey) ?? Number(row) + 1);
    const cover = COVER_FIELDS.find((field) => key === `COVER:${fold(field)}`);
    const label = `${parent && number !== null ? `${scopedLabel(parent)} ${number}: ` : ""}${scoped ? scopedLabel(scoped) : cover ? COVER_FIELD_LABELS[cover] : name}`;
    for (const part of new Set(extra.map((one) => one.part))) {
      const answers = extra.filter((one) => one.part === part).map(({ answer }) => answer);
      result.extras.push({ label: part === null ? label : `${label}, ${part.toLowerCase()}`, given: answers, isInDocument: answers.some(({ quote }) => isWrongText(quote)) });
    }
  }
  return result;
}
