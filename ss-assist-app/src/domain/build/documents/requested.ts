import { specUnits, type SpecUnit } from "../rules/units";
import type { SpecSection } from "../spec-sections";
import type { DocumentLayout, Row } from "./layout";
import { LIMITS, SPECIAL_EXCESSES, STANDARD_EXCESSES, type ScheduleNeeds } from "./policy-schedule";
import { RELIANCE_SUBJECT } from "./statement-of-fact";
import type { CaseItem } from "./tokens";
import { hasWords, wordsOf } from "./words";

// The items that a specification asks for in the two documents, and what each document does with them. Code reads the items and matches
// them by their words. It makes no model call.
//
// Next step: a model call picks a system id for each item with the reason "no-match" or "part-only", and code refuses an id that is not
// in the set. The person then sees the pick as a decision.
//
// Limit: code finds the sections by the name of the document in their titles. The text of a PDF has no columns, so an item there can hold
// more than one thing, and it needs a decision.

export type DocumentKind = "statement" | "schedule";
// - part: a part of the document, or a thing in it.
// - field: a field of each property.
// - cover, excess, notice, limit, endorsements: as their names say. special-excess and standard-excess are the two groups of excesses.
// - reliance: the sentence that the insurer relies on the answers.
// - production: when SchemeServe makes the document, and for whom.
export type RequestKind = "part" | "field" | "cover" | "excess" | "standard-excess" | "special-excess" | "notice" | "limit" | "endorsements" | "reliance" | "production";
// group is the first cell of the row that an item comes from, such as "Premium summary".
export type DocumentRequest = { id: string; document: DocumentKind; kind: RequestKind; text: string; group: string | null; unit: SpecUnit };
export type DocumentRequests = { items: DocumentRequest[]; intros: SpecUnit[] };

// - no-match: code finds no question for the item.
// - part-only: code finds a question for one part of the item only.
// - wording: a person must write the text.
// - off: the document has the item, and it is off.
// - rules: the rules that make the document come with the bundle (Task 7 of the plan).
export type RequestReason = "no-match" | "part-only" | "wording" | "off" | "rules";
export type RequestState = "built" | "needs-decision" | "not-built";
// by has the labels in the document that answer the item. isCertain is false when only some words of a label are the same, so the
// person must look at by.
export type RequestedItem = DocumentRequest & { state: RequestState; reason: RequestReason | null; by: string[]; isCertain: boolean };

const TITLES: Readonly<Record<DocumentKind, RegExp>> = { statement: /\bstatement of facts?\b|\bsof\b/i, schedule: /\bpolicy schedule\b/i };
const KINDS = ["statement", "schedule"] as const satisfies readonly DocumentKind[];
const numberOf = (title: string) => /^(\d+(?:\.\d+)*)/.exec(title)?.[1] ?? null;

// The document of each section. A section under the section of a document, such as 11.1 under 11, belongs to it.
function documentOf(title: string, titles: readonly string[]): DocumentKind | null {
  const number = numberOf(title);
  return KINDS.find((kind) => TITLES[kind].test(title) || titles.some((other) => {
    const above = numberOf(other);
    return TITLES[kind].test(other) && above !== null && number !== null && number.startsWith(`${above}.`);
  })) ?? null;
}

const LIST_MARK = /^\s*(?:\d+[.)]|[-*•])\s+/;
const divided = (text: string, separator: RegExp) => text.split(separator).map((part) => part.trim()).filter((part) => part !== "");
const COMMA = /,\s*(?:and\s+)?/i;
const COMMA_OR_AND = /,\s*(?:and\s+)?|\s+and\s+/i;

type Draft = Pick<DocumentRequest, "kind" | "text"> & { group?: string };

function scheduleRow({ cells, header }: SpecUnit): Draft[] {
  const [group = "", content = group] = cells;
  if (header.some((title) => /\bexcess/i.test(title))) return [{ kind: "excess", text: `${group}: ${content}` }];
  const all = (kind: RequestKind, texts: readonly string[]) => texts.map((text) => ({ kind, text, group }));
  if (/\bnotice/i.test(group)) return all("notice", divided(content, COMMA));
  if (/\bexcess/i.test(group)) {
    const named = [...(/\bstandard\b/i.test(content) ? all("standard-excess", [STANDARD_EXCESSES]) : []), ...(/\bspecial\b/i.test(content) ? all("special-excess", [SPECIAL_EXCESSES]) : [])];
    return named.length > 0 ? named : all("standard-excess", [content]);
  }
  if (/\blimit/i.test(group)) return all("limit", [content]);
  if (/\bendorsement/i.test(group)) return all("endorsements", [content]);
  if (/\bpropert/i.test(group)) return all("part", [content]);
  if (/\bcover/i.test(group)) return all("cover", divided(content, COMMA_OR_AND));
  return all("part", divided(content, COMMA_OR_AND));
}

function draftsOf(unit: SpecUnit, document: DocumentKind): Draft[] {
  const text = unit.text.replace(LIST_MARK, "").trim();
  if (unit.source === "row") return document === "schedule" ? scheduleRow(unit) : [{ kind: "field", text: unit.cells[0] ?? text }];
  if (unit.source === "item") return [{ kind: "part", text }];
  if (/\bspecial excess/i.test(text)) return [{ kind: "special-excess", text }];
  return [{ kind: /\b(?:rely|relies|relied|reliance)\b/i.test(text) ? "reliance" : "part", text }];
}

export function readRequests(sections: readonly SpecSection[]): DocumentRequests {
  const titles = sections.map(({ title }) => title);
  const items: DocumentRequest[] = [];
  const intros: SpecUnit[] = [];
  for (const unit of specUnits(sections).units) {
    const document = documentOf(unit.sectionTitle, titles);
    if (document === null) {
      // A row of the list of documents, such as "Statement of Fact | Quote and bind".
      const [name = ""] = unit.cells;
      const kind = /\bdocuments?\b/i.test(unit.sectionTitle) ? KINDS.find((one) => TITLES[one].test(name)) : undefined;
      const when = unit.cells[Math.max(unit.header.findIndex((title) => /\bwhen\b|\bproduced\b/i.test(title)), 1)] ?? "";
      if (kind !== undefined) items.push({ id: `${unit.id}-1`, document: kind, kind: "production", text: `${name}: ${when}`, group: null, unit });
    } else if (unit.source === "text" && /:\s*$/.test(unit.text)) intros.push(unit);
    else draftsOf(unit, document).forEach(({ kind, text, group = null }, index) => items.push({ id: `${unit.id}-${index + 1}`, document, kind, text, group, unit }));
  }
  return { items, intros };
}

export function scheduleNeeds(items: readonly DocumentRequest[]): ScheduleNeeds {
  const own = items.filter(({ document }) => document === "schedule");
  const textsOf = (kind: RequestKind) => own.filter((item) => item.kind === kind).map(({ text }) => text);
  return {
    covers: textsOf("cover"),
    excesses: own.filter(({ kind }) => kind === "excess").map(({ unit: { cells } }) => ({ cover: cells[0] ?? "", excess: cells[1] ?? "" })),
    hasSpecialExcesses: textsOf("special-excess").length > 0,
    notices: textsOf("notice"),
  };
}

// The words that a specification uses for a fact of the case.
const CASE_WORDS: readonly { items: readonly CaseItem[]; phrases: readonly string[] }[] = [
  { items: ["scheme"], phrases: ["scheme", "scheme name"] },
  { items: ["reference"], phrases: ["policy number", "policy reference", "quote reference"] },
  { items: ["insurer"], phrases: ["insurer", "insurer name"] },
  { items: ["start", "end"], phrases: ["policy period", "period of insurance", "policy dates"] },
  { items: ["broker"], phrases: ["broker", "broker name"] },
  { items: ["broker", "broker-reference"], phrases: ["broker details"] },
  { items: ["broker-reference"], phrases: ["broker reference"] },
  { items: ["today"], phrases: ["date generated", "document date", "date of document"] },
  { items: ["net-premium"], phrases: ["net premium"] },
  { items: ["fee"], phrases: ["fees", "policy fee"] },
  { items: ["commission"], phrases: ["commission"] },
  { items: ["tax"], phrases: ["ipt", "insurance premium tax", "tax"] },
  { items: ["total-premium"], phrases: ["gross premium", "total premium"] },
  { items: ["referral-notes"], phrases: ["referral notes"] },
];
const plain = (text: string) => wordsOf(text).join(" ");
const CASE_BY_PHRASE = new Map(CASE_WORDS.flatMap(({ items, phrases }) => phrases.map((phrase) => [plain(phrase), items] as const)));

// The words that say nothing about the question. "Claims history" asks for the claims.
const WEAK = new Set(wordsOf("details status history schedule summary declared disclosures selections selected section information each all the of a"));
const CONDITION = /\s+(?:if shown|if applicable|where applicable|where shown)\s*$/i;
const PROPERTIES = /^(?:each )?(?:insured )?property(?: schedule)?$/;

type Printed = { label: string; item: CaseItem | null; table: string | null; isOff: boolean };
type Found = { by: string[]; isOff: boolean; isCertain: boolean };

function printedOf({ sections }: DocumentLayout): Printed[] {
  return sections.flatMap(({ heading, blocks, isOff: sectionOff = false }) => blocks.flatMap((block): Printed[] => {
    if (block.kind === "case") return [{ label: heading, item: block.item, table: null, isOff: sectionOff }];
    if (block.kind === "table") return [{ label: block.heading, item: null, table: null, isOff: sectionOff }];
    if (block.kind !== "rows" && block.kind !== "each") return [];
    const table = block.kind === "each" ? block.table : null;
    // A row with a text is a standard excess. It is no proof that the document has the cover.
    return block.rows.filter(({ value }) => value.kind !== "text").map(({ label, value, isOff = false }: Row) => ({ label, item: value.kind === "case" ? value.item : null, table, isOff: sectionOff || isOff }));
  }));
}

const foundIn = (found: readonly Pick<Printed, "label" | "isOff">[], isCertain = true): Found | null => (found.length === 0 ? null : { by: [...new Set(found.map(({ label }) => label))], isOff: found.every(({ isOff }) => isOff), isCertain });

function findPart(part: string, { kind, group }: DocumentRequest, layout: DocumentLayout, printed: readonly Printed[]): Found | null {
  const inGroup = group === null ? "" : wordsOf(group).filter((word) => !WEAK.has(word)).join(" ");
  const facts = CASE_BY_PHRASE.get(`${inGroup} ${plain(part)}`) ?? CASE_BY_PHRASE.get(plain(part));
  if (facts !== undefined) {
    const own = facts.map((fact) => printed.find(({ item }) => item === fact));
    if (own.every((one) => one !== undefined)) return { by: own.map(({ label }) => label), isOff: own.some(({ isOff }) => isOff), isCertain: true };
  }
  const headings = layout.sections.map(({ heading, isOff = false, blocks }) => ({ label: heading, isOff, blocks }));
  if (PROPERTIES.test(plain(part))) return foundIn(headings.filter(({ blocks }) => blocks.some((block) => block.kind === "each" && !block.withEndorsements)));

  const answers = printed.filter(({ item, table }) => item === null && (kind !== "field" || table !== null));
  const pages = kind === "field" ? [] : headings;
  const exact = [...answers, ...pages].filter(({ label }) => plain(label) === plain(part));
  if (exact.length > 0) return foundIn(exact);
  const words = wordsOf(part).filter((word) => !WEAK.has(word));
  const near = answers.filter(({ label }) => hasWords(label, words));
  // "Proposer details" asks for "Proposer name", and not for a declaration of the proposer.
  const first = near.filter(({ label }) => plain(label).startsWith(words.join(" ")));
  return foundIn(first.length > 0 ? first : near, false) ?? foundIn(pages.filter(({ label }) => hasWords(label, words)), false);
}

type Outcome = Pick<RequestedItem, "state" | "reason" | "by" | "isCertain">;
const built = (by: string[], isCertain = true): Outcome => ({ state: "built", reason: null, by, isCertain });
const NO_MATCH: Outcome = { state: "needs-decision", reason: "no-match", by: [], isCertain: true };
const outcomeOf = (found: Found | null): Outcome => (found === null ? NO_MATCH : found.isOff ? { state: "not-built", reason: "off", by: found.by, isCertain: found.isCertain } : built(found.by, found.isCertain));

// The state of a text that a person must write.
function writtenOutcome(subject: string, { sections }: DocumentLayout): Outcome {
  for (const { heading, isOff, blocks } of sections) {
    const block = blocks.find((one) => one.kind === "text" && one.subject === subject);
    if (block?.kind !== "text") continue;
    if (isOff) return { state: "not-built", reason: "off", by: [heading], isCertain: true };
    return block.needsWording ? { state: "needs-decision", reason: "wording", by: [heading], isCertain: true } : built([heading]);
  }
  return NO_MATCH;
}

function matchedOutcome(item: DocumentRequest, layout: DocumentLayout, printed: readonly Printed[]): Outcome {
  const text = item.text.replace(CONDITION, "");
  const whole = CASE_BY_PHRASE.has(plain(text)) ? [text] : divided(text, /,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/i);
  const parts = whole.map((part) => findPart(part, item, layout, printed));
  const found = parts.filter((part) => part !== null);
  if (found.length === 0) return NO_MATCH;
  const by = [...new Set(found.flatMap((part) => part.by))];
  if (found.length < parts.length) return { state: "needs-decision", reason: "part-only", by, isCertain: false };
  return outcomeOf({ by, isOff: found.some(({ isOff }) => isOff), isCertain: found.every(({ isCertain }) => isCertain) });
}

function stateOf(item: DocumentRequest, layout: DocumentLayout): Outcome {
  const printed = printedOf(layout);
  const { cells } = item.unit;
  switch (item.kind) {
    case "production":
      return { state: "not-built", reason: "rules", by: [], isCertain: true };
    case "reliance":
      return writtenOutcome(RELIANCE_SUBJECT, layout);
    case "limit":
      return writtenOutcome(LIMITS, layout);
    case "special-excess":
      return writtenOutcome(SPECIAL_EXCESSES, layout);
    case "notice":
      return writtenOutcome(item.text, layout);
    case "standard-excess": {
      const written = writtenOutcome(STANDARD_EXCESSES, layout);
      return written === NO_MATCH ? outcomeOf(foundIn(excessRows(layout))) : written;
    }
    case "excess":
      return outcomeOf(foundIn(excessRows(layout).filter(({ label, text }) => label === cells[0] && text === cells[1])));
    case "endorsements":
      return outcomeOf(foundIn(printed.filter((one) => one.item === "policy-endorsements")));
    default:
      return matchedOutcome(item, layout, printed);
  }
}

function excessRows({ sections }: DocumentLayout) {
  return sections.flatMap(({ blocks, isOff: sectionOff = false }) => blocks.flatMap((block) => (block.kind === "rows" ? block.rows : []))
    .flatMap(({ label, value, isOff = false }) => (value.kind === "text" ? [{ label, text: value.text, isOff: sectionOff || isOff }] : [])));
}

export const requestStates = (items: readonly DocumentRequest[], documents: Readonly<Record<DocumentKind, DocumentLayout>>): RequestedItem[] => items.map((item) => ({ ...item, ...stateOf(item, documents[item.document]) }));

export type RequestCounts = { total: number; built: number; needsDecision: number; notBuilt: number };
export function requestCounts(items: readonly RequestedItem[]): RequestCounts {
  const count = (state: RequestState) => items.filter((item) => item.state === state).length;
  return { total: items.length, built: count("built"), needsDecision: count("needs-decision"), notBuilt: count("not-built") };
}
