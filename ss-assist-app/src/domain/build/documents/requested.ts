import { specUnits, type SpecUnit } from "../rules/units";
import type { SpecSection } from "../spec-sections";
import { brokerFactOf } from "./broker";
import { clientQuestions, coverList, coverQuestions, stateQuestion } from "./certain";
import { blockKey, rowKey, sectionKeys, type DocumentLayout } from "./layout";
import { LIMITS, SPECIAL_EXCESSES, STANDARD_EXCESSES, type ScheduleNeeds } from "./policy-schedule";
import { RELIANCE_SUBJECT } from "./statement-of-fact";
import type { CaseItem } from "./tokens";
import type { ControlType } from "../../question-set/control-types";
import { hasWords, plainOf as plain, wordsOf } from "./words";

// The items that a specification asks for in the two documents, and what each document does with them. Code reads the items and matches
// them by their words. It makes no model call.
//
// The person decides each item that code cannot match. No model call helps, because few items have no match (the manager, 2026-12-31).
//
// Each unit of the sections of a document gives at least one item, or it is an introduction. Limit: code finds the sections by the name of
// the document in their titles. mentions has each other text that names a document, and each row of another table of excesses. The text of
// a PDF has no columns, so an item there can hold more than one thing, and it needs a decision.

export type DocumentKind = "statement" | "schedule";
// - part: a part of the document, or a thing in it.
// - field: a field of each property.
// - cover, excess, notice, limit, endorsements: as their names say. An excess is a row of the table of excesses. standard-excess and
//   special-excess are texts about them.
// - detail: a text in another column. Code does not use it.
// - reliance: the sentence that the insurer relies on the answers.
// - production: when SchemeServe makes the document, and for whom.
export type RequestKind = "part" | "field" | "detail" | "cover" | "excess" | "standard-excess" | "special-excess" | "notice" | "limit" | "endorsements" | "reliance" | "production";
// group is the first cell of the row that an item comes from, such as "Premium summary".
// questions has the texts of the questions that the specification lists in a section with the name of the item.
export type DocumentRequest = { id: string; document: DocumentKind; kind: RequestKind; text: string; group: string | null; unit: SpecUnit; questions: readonly string[] };
export type DocumentRequests = { items: DocumentRequest[]; intros: SpecUnit[]; mentions: SpecUnit[] };

// - no-match: code finds no question for the item.
// - part-only: the document has only a part of the item.
// - not-used: a text that code does not read, such as a note.
// - wording: a person must write the text.
// - off: the document has the item, and it is off.
// - left-out: the person does not want the item, or the document (review.ts).
// - times: code does not understand all of the text that says when, so the document has the default times.
// - rules: no rule makes the document at each time that the item gives (review.ts reads the times).
export type RequestReason = "no-match" | "part-only" | "not-used" | "wording" | "off" | "left-out" | "times" | "rules";
export type RequestState = "built" | "needs-decision" | "not-built";
// by has the labels in the document that answer the item. isCertain is false when only some words of a label are the same, so the
// person must look at by. missing names each part of the item that the document does not have, for the reason "part-only". parts has the
// key of each part of the layout that by names.
// also has the questions of the build that make a match unsure and that the document does not have.
export type RequestedItem = DocumentRequest & { state: RequestState; reason: RequestReason | null; by: string[]; isCertain: boolean; missing: string[]; parts: string[]; also: string[] };

const TITLES: Readonly<Record<DocumentKind, RegExp>> = { statement: /\bstatement of facts?\b|\bsof\b/i, schedule: /\bpolicy schedule\b/i };
const KINDS = ["statement", "schedule"] as const satisfies readonly DocumentKind[];
const numberOf = (title: string) => /^(\d+(?:\.\d+)*)/.exec(title)?.[1] ?? null;

// The documents of a section. A section under the section of a document, such as 11.1 under 11, belongs to it.
function documentsOf(title: string, titles: readonly string[]): DocumentKind[] {
  const number = numberOf(title);
  return KINDS.filter((kind) => TITLES[kind].test(title) || titles.some((other) => {
    const above = numberOf(other);
    return TITLES[kind].test(other) && above !== null && number !== null && number.startsWith(`${above}.`);
  }));
}

const LIST_MARK = /^\s*(?:\d+[.)]|[-*•])\s+/;
const divided = (text: string, separator: RegExp) => text.split(separator).map((part) => part.trim()).filter((part) => part !== "");
const COMMA = /,\s*(?:and\s+)?/i;
const COMMA_OR_AND = /,\s*(?:and\s+)?|\s+and\s+/i;

type Draft = Pick<DocumentRequest, "kind" | "text"> & { group?: string };

// The other cells of a row, each with the name of its column.
const detailsOf = ({ cells, header }: SpecUnit, from: number) => cells.slice(from).flatMap((cell, index) => (cell === "" ? [] : [header[from + index] ? `${header[from + index]}: ${cell}` : cell]));

// "Standard and special excesses" are two things.
const excessTexts = (content: string) => divided(content, COMMA_OR_AND).map((part) => (/^\S+$/.test(part) && !/\bexcess/i.test(part) ? `${part} excesses` : part));

// A row of a table that names the parts of a document, such as "Premium summary | Net premium, fees".
function sectionRow(unit: SpecUnit): Draft[] {
  const [group = "", content = ""] = unit.cells;
  const details = detailsOf(unit, 2).map((text): Draft => ({ kind: "detail", text, group }));
  const all = (kind: RequestKind, texts: readonly string[]): Draft[] => [...texts.map((text) => ({ kind, text, group })), ...details];
  if (content === "") return all("part", [group]);
  if (/\bnotice/i.test(group)) return all("notice", divided(content, COMMA));
  if (/\bexcess/i.test(group)) return [...excessTexts(content).map((text): Draft => ({ kind: /\bspecial\b/i.test(text) ? "special-excess" : "standard-excess", text, group })), ...details];
  if (/\blimit/i.test(group)) return all("limit", [content]);
  if (/\bendorsement/i.test(group)) return all("endorsements", [content]);
  if (/\bpropert/i.test(group)) return all("part", [content]);
  return all(/\bcover/i.test(group) ? "cover" : "part", divided(content, COMMA_OR_AND));
}

// The client must see each amount of an excess, so the text has each column.
const excessOf = (unit: SpecUnit) => ({ cover: unit.cells[0] ?? "", excess: [...(unit.cells[1] ? [unit.cells[1]] : []), ...detailsOf(unit, 2)].join("; ") });

function draftsOf(unit: SpecUnit, document: DocumentKind): Draft[] {
  const text = unit.text.replace(LIST_MARK, "").trim();
  if (unit.source === "row") {
    if (document === "schedule" && unit.header.some((title) => /\bexcess/i.test(title))) {
      const { cover, excess } = excessOf(unit);
      return [{ kind: "excess", text: excess === "" ? cover : `${cover}: ${excess}` }];
    }
    if (document === "schedule" || /\bcontents?\b|\bdetails?\b/i.test(unit.header[1] ?? "")) return sectionRow(unit);
    const [field = text] = unit.cells;
    return [{ kind: "field", text: field }, ...detailsOf(unit, 1).map((detail): Draft => ({ kind: "detail", text: detail, group: field }))];
  }
  if (unit.source === "item") return [{ kind: "part", text }];
  // Each sentence is an item, so the wording of one does not answer the others.
  return text.split(/(?<=[.!?])\s+/).map((sentence): Draft => ({ kind: /\bspecial excess/i.test(sentence) ? "special-excess" : /\b(?:rely|relies|relied|reliance)\b/i.test(sentence) ? "reliance" : "part", text: sentence }));
}

// "The schedule should include:" asks for nothing by itself. A text with a list in it does. A title with the name of the document and
// nothing under it asks for nothing too.
const isIntro = ({ source, text, sectionTitle }: SpecUnit) =>
  source === "text" && ((/:\s*$/.test(text) && !/,|\band\b/i.test(text)) || (text.replace(/^#+\s*/, "").trim() === sectionTitle && KINDS.some((kind) => TITLES[kind].test(sectionTitle))));

// A text outside the sections of a document that starts with its name. A row such as "Statement of Fact | Quote and bind", and an item such
// as "Policy Schedule on cover", say when SchemeServe makes it. Another text says what it has.
const STARTS_WITH_NAME = /^(?:the |an? )?(?:statement of facts?|sof|policy schedule)\b/i;
const SAYS_WHAT = /\b(?:shows?|includes?|contains?|states?|lists?|prints?|has|have)\b/i;
function namedOutside(unit: SpecUnit): { documents: DocumentKind[]; draft: Draft } | null {
  const [name = "", ...others] = unit.source === "row" ? unit.cells : [unit.text.replace(LIST_MARK, "").trim()];
  if (!STARTS_WITH_NAME.test(name)) return null;
  const when = others[Math.max(unit.header.findIndex((title) => /\bwhen\b|\bproduced\b/i.test(title)) - 1, 0)];
  return { documents: KINDS.filter((kind) => TITLES[kind].test(name)), draft: { kind: SAYS_WHAT.test(name) ? "part" : "production", text: when ? `${name}: ${when}` : name } };
}

// The texts of the questions that a specification lists in a section, by the name of the section. A section is here only when code reads
// each text of it: a row with a column such as "Question" or "Declaration", an introduction that ends with ":", or a sentence about the
// answers. A section with another text, with a section below it, or with the name of another section can have more questions, so it is not
// here.
const ASKS = /\b(?:questions?|declarations?|assumptions?)\b/i;
const NO_QUESTION = /:\s*$|^any (?:no|yes) answer\b/i;
const levelOf = ({ text }: SpecSection) => /^\s*(#+)\s/.exec(text)?.[1]?.length ?? null;
function hasSectionBelow(sections: readonly SpecSection[], index: number): boolean {
  const [own, next] = [sections[index], sections[index + 1]];
  if (own === undefined || next === undefined) return false;
  const [number, level, nextLevel] = [numberOf(own.title), levelOf(own), levelOf(next)];
  return (number !== null && sections.some(({ title }) => numberOf(title)?.startsWith(`${number}.`))) || (level !== null && nextLevel !== null && nextLevel > level);
}
function questionsBySection(units: readonly SpecUnit[], sections: readonly SpecSection[], titles: readonly string[]): Map<string, string[]> {
  const found = new Map<string, string[] | null>();
  sections.forEach((section, index) => {
    const name = plain(section.title.replace(/^[\d.]+\s*/, ""));
    if (name === "" || documentsOf(section.title, titles).length > 0) return;
    const texts = units.filter(({ sectionId }) => sectionId === section.id).flatMap(({ source, cells, header, text }) => (source === "row" ? [cells[header.findIndex((title) => ASKS.test(title))] || null] : source === "text" && NO_QUESTION.test(text.trim()) ? [] : [null]));
    const read = texts.filter((text) => text !== null);
    found.set(name, found.has(name) || read.length < texts.length || hasSectionBelow(sections, index) ? null : read);
  });
  return new Map([...found].flatMap(([name, texts]) => (texts === null ? [] : [[name, texts] as const])));
}

export function readRequests(sections: readonly SpecSection[]): DocumentRequests {
  const titles = sections.map(({ title }) => title);
  const items: DocumentRequest[] = [];
  const intros: SpecUnit[] = [];
  const mentions: SpecUnit[] = [];
  const { units } = specUnits(sections);
  const questions = questionsBySection(units, sections, titles);
  for (const unit of units) {
    const outside = namedOutside(unit);
    const documents = documentsOf(unit.sectionTitle, titles);
    // A table of the documents can also be in the section of one document.
    const isOutside = outside !== null && (documents.length === 0 || unit.source === "row");
    if (!isOutside && documents.length === 0) {
      if (KINDS.some((kind) => TITLES[kind].test(unit.text)) || unit.header.some((title) => /\bexcess/i.test(title))) mentions.push(unit);
    } else if (!isOutside && isIntro(unit)) intros.push(unit);
    else {
      const drafts = isOutside ? outside.documents.map((document) => ({ document, ...outside.draft })) : documents.flatMap((document) => draftsOf(unit, document).map((draft) => ({ document, ...draft })));
      drafts.forEach(({ document, kind, text, group = null }, index) => items.push({ id: `${unit.id}-${index + 1}`, document, kind, text, group, unit, questions: questions.get(plain(text)) ?? [] }));
    }
  }
  return { items, intros, mentions };
}

export function scheduleNeeds(items: readonly DocumentRequest[]): ScheduleNeeds {
  const own = items.filter(({ document }) => document === "schedule");
  const textsOf = (kind: RequestKind) => own.filter((item) => item.kind === kind).map(({ text }) => text);
  return {
    covers: textsOf("cover"),
    excesses: own.filter(({ kind }) => kind === "excess").map(({ unit }) => excessOf(unit)).filter(({ excess }) => excess !== ""),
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
  { items: ["start"], phrases: ["policy start date", "start date", "inception date", "policy inception date"] },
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
const CASE_BY_PHRASE = new Map(CASE_WORDS.flatMap(({ items, phrases }) => phrases.map((phrase) => [plain(phrase), items] as const)));

// The words that say nothing about the question. "Claims history" asks for the claims.
export const WEAK: ReadonlySet<string> = new Set(wordsOf("details status history schedule summary declared disclosures selections selected section information each all the of a"));
// The words of a group that is about this policy. "Previous insurance" is not, so its policy number is another number.
const OWN_GROUP = new Set(wordsOf("policy heading header footer document insurance insurer scheme insured proposer client broker agent premium property cover certificate"));
const CONDITION = /\s+(?:if shown|if applicable|where applicable|where shown)\s*$/i;
const PROPERTIES = /^(?:each )?(?:insured )?property(?: schedule)?$/;

// item is the fact of the case. fact is that too, or the fact that the answer of a question gives.
type Printed = { key: string; label: string; item: CaseItem | null; fact: CaseItem | null; type: ControlType | null; table: string | null; isOff: boolean };
type Found = { by: string[]; parts: string[]; isOff: boolean; isCertain: boolean; missing: string[]; also: string[] };

function printedOf({ sections }: DocumentLayout): Printed[] {
  const keys = sectionKeys(sections);
  return sections.flatMap(({ heading, blocks, isOff: sectionOff = false }, index) => blocks.flatMap((block): Printed[] => {
    const section = keys[index] ?? "";
    if (block.kind === "case") return [{ key: blockKey(section, block), label: heading, item: block.item, fact: block.item, type: null, table: null, isOff: sectionOff || (block.isOff ?? false) }];
    if (block.kind === "table") return [{ key: blockKey(section, block), label: block.heading, item: null, fact: null, type: "TableControl", table: null, isOff: sectionOff || (block.isOff ?? false) }];
    if (block.kind !== "rows" && block.kind !== "each") return [];
    const table = block.kind === "each" ? block.table : null;
    // A row with a text is a standard excess. It is no proof that the document has the cover.
    // The rows of the block of the endorsements say which row it is. They are no answer to an item.
    if (block.kind === "each" && block.withEndorsements) return [];
    // A prompt for the broker is no answer.
    return block.rows.filter(({ value, isPrompt }) => value.kind !== "text" && !isPrompt).map((row) => ({ key: rowKey(section, row), label: row.label, item: row.value.kind === "case" ? row.value.item : null, fact: row.value.kind === "case" ? row.value.item : brokerFactOf(row), type: row.value.kind === "answer" ? row.value.controlType : null, table, isOff: sectionOff || (row.isOff ?? false) }));
  }));
}

// A part that is on wins over one that is off.
function foundIn(found: readonly Pick<Printed, "key" | "label" | "isOff">[], isCertain = true): Found | null {
  const on = found.filter(({ isOff }) => !isOff);
  const shown = on.length > 0 ? on : found;
  return shown.length === 0 ? null : { by: [...new Set(shown.map(({ label }) => label))], parts: shown.map(({ key }) => key), isOff: on.length === 0, isCertain, missing: [], also: [] };
}

const BARE_DATES = new Set(["Start date", "Inception date"].map(plain));

// The row for a fact. An answer wins over the account of the broker, and a row that is on wins over one that is off.
function rowOfFact(fact: CaseItem, printed: readonly Printed[]): Printed | undefined {
  const own = printed.filter((row) => row.fact === fact).sort((a, b) => Number(a.item !== null) - Number(b.item !== null));
  return own.find(({ isOff }) => !isOff) ?? own[0];
}

// covers has the covers that the specification lists. build has the questions of the build.
function findPart(part: string, { kind, group, text }: DocumentRequest, layout: DocumentLayout, printed: readonly Printed[], covers: readonly string[], build: readonly Printed[]): Found | null {
  const groupWords = group === null ? [] : wordsOf(group).filter((word) => !WEAK.has(word));
  const isOwn = groupWords.every((word) => OWN_GROUP.has(word));
  const inGroup = groupWords.join(" ");
  const answers = printed.filter(({ item, table }) => item === null && (kind !== "field" || table !== null));
  const same = answers.filter(({ label }) => plain(label) === plain(part));
  // "Start date" alone can be the date of another thing, such as the business.
  const isOtherDate = ({ label, item, type }: Printed) => BARE_DATES.has(plain(part)) && item === null && type !== "InceptionDate" && hasWords(label, wordsOf(part));
  const [dates, allDates] = [answers.filter(isOtherDate), build.filter(isOtherDate)];
  // "Start date" in the table of the sites is the start date of each site.
  const facts = kind === "field" && same.length > 0 ? undefined : CASE_BY_PHRASE.get(`${inGroup} ${plain(part)}`) ?? CASE_BY_PHRASE.get(plain(part));
  if (facts !== undefined) {
    const own = facts.map((fact) => rowOfFact(fact, printed));
    if (own.every((one) => one !== undefined)) {
      // Each fact is necessary: "policy period" is the start and the end.
      // The reference of the account is not always the reference that the broker uses.
      const all = foundIn([...own, ...dates], isOwn && own.every(({ item }) => item !== "broker-reference") && allDates.length === 0);
      return all === null || all.isOff ? all : { ...all, missing: own.filter(({ isOff }) => isOff).map(({ label }) => label), also: allDates.map(({ label }) => label).filter((label) => !all.by.includes(label)) };
    }
  }
  const keys = sectionKeys(layout.sections);
  const headings = layout.sections.map(({ heading, isOff = false, blocks }, index) => ({ key: keys[index] ?? "", label: heading, isOff, blocks }));
  if (PROPERTIES.test(plain(part))) return foundIn(headings.filter(({ blocks }) => blocks.some((block) => block.kind === "each" && !block.withEndorsements)));

  const pages = kind === "field" ? [] : headings;
  const exact = [...same, ...pages.filter(({ label }) => plain(label) === plain(part))];
  if (exact.length > 0) return foundIn(exact, isOwn);
  // A question by its form or by its type.
  const certain = [
    kind === "cover" ? coverQuestions(part, answers) : null,
    coverList(part, covers, answers),
    stateQuestion(text, part, answers),
    clientQuestions(part, group, answers),
  ].find((found) => found !== null);
  if (certain) return foundIn(certain.rows, certain.isCertain && isOwn);
  const words = wordsOf(part).filter((word) => !WEAK.has(word));
  const near = answers.filter(({ label }) => hasWords(label, words));
  // "Proposer details" asks for "Proposer name", and not for a declaration of the proposer.
  const first = near.filter(({ label }) => plain(label).startsWith(words.join(" ")));
  return foundIn(first.length > 0 ? first : near, false) ?? foundIn(pages.filter(({ label }) => hasWords(label, words)), false);
}

type Outcome = Pick<RequestedItem, "state" | "reason" | "by" | "isCertain" | "missing" | "parts" | "also">;
const NO_MATCH: Outcome = { state: "needs-decision", reason: "no-match", by: [], isCertain: true, missing: [], parts: [], also: [] };
function outcomeOf(found: Found | null): Outcome {
  if (found === null) return NO_MATCH;
  const { by, parts, isCertain, missing, also } = found;
  if (found.isOff) return { state: "not-built", reason: "off", by, parts, isCertain, missing: [], also };
  return missing.length > 0 ? { state: "needs-decision", reason: "part-only", by, parts, isCertain: false, missing, also } : { state: "built", reason: null, by, parts, isCertain, missing, also };
}

// The state of a text that a person must write.
function writtenOutcome(subject: string, { sections }: DocumentLayout): Outcome {
  const keys = sectionKeys(sections);
  for (const [index, { heading, isOff, blocks }] of sections.entries()) {
    const block = blocks.find((one) => one.kind === "text" && one.subject === subject);
    if (block?.kind !== "text") continue;
    const own = { by: [heading], parts: [keys[index] ?? ""], isCertain: true, missing: [], also: [] };
    if (isOff || block.isOff) return { ...own, state: "not-built", reason: "off" };
    return block.needsWording ? { ...own, state: "needs-decision", reason: "wording" } : { ...own, state: "built", reason: null };
  }
  return NO_MATCH;
}

function matchedOutcome(item: DocumentRequest, layout: DocumentLayout, printed: readonly Printed[], covers: readonly string[], build: readonly Printed[]): Outcome {
  const text = item.text.replace(CONDITION, "");
  const whole = CASE_BY_PHRASE.has(plain(text)) ? [text] : divided(text, /,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/i);
  // "Policy start date and term" asks for the policy term. Only a question or a fact with exactly this name counts.
  const first = /^\S+/.exec(whole[0] ?? "")?.[0] ?? "";
  const isNamed = (name: string) => printed.some(({ item: fact, label }) => fact === null && plain(label) === plain(name));
  const parts = whole.map((part, index) => (index > 0 && /^\S+$/.test(part) && isNamed(`${first} ${part}`) ? `${first} ${part}` : part));
  const outcome = outcomeOf(together(parts.map((part) => ({ part, found: findPart(part, item, layout, printed, covers, build) }))));
  if (outcome.state === "built" && outcome.isCertain) return outcome;
  // A section of the specification has the name of the item, and the document has each question of that section.
  const listed = item.questions.map((question) => printed.filter(({ item: fact, label }) => fact === null && plain(label) === plain(question)));
  return listed.length > 0 && listed.every((rows) => rows.some(({ isOff }) => !isOff)) ? outcomeOf(foundIn(listed.flat())) : outcome;
}

// The parts of an item as one. A part that is off or that has no match is missing when another part is on.
function together(all: readonly { part: string; found: Found | null }[]): Found | null {
  const found = all.flatMap(({ found: one }) => (one === null ? [] : [one]));
  if (found.length === 0) return null;
  const on = found.filter(({ isOff }) => !isOff);
  const shown = on.length > 0 ? on : found;
  return {
    by: [...new Set(shown.flatMap(({ by }) => by))],
    parts: [...new Set(shown.flatMap(({ parts }) => parts))],
    isOff: on.length === 0,
    isCertain: found.every(({ isCertain }) => isCertain),
    missing: all.flatMap(({ part, found: one }) => (one === null || one.isOff ? [part] : one.missing)),
    also: [...new Set(shown.flatMap(({ also }) => also))],
  };
}

// The words that say which standard excesses.
const excessWords = (text: string) => wordsOf(text).filter((word) => !WEAK.has(word) && !["standard", "excesse", "excess", "for", "any"].includes(word));

// The standard excesses, or those of the covers that the text names.
function excessOutcome({ text }: DocumentRequest, layout: DocumentLayout): Outcome {
  const words = excessWords(text);
  const written = writtenOutcome(STANDARD_EXCESSES, layout);
  if (words.length > 0) return outcomeOf(foundIn(excessRows(layout).filter(({ label }) => hasWords(label, words)), false));
  return written === NO_MATCH ? outcomeOf(foundIn(excessRows(layout))) : written;
}

const ENDORSEMENT_WORDS = new Set(wordsOf("all any each every the of on for and endorsement endorsements policy property level applicable"));
// The endorsements of the policy and those of each property are two blocks. A property table with no key column has no block.
function endorsementOutcome({ text }: DocumentRequest, { sections }: DocumentLayout): Outcome {
  const keys = sectionKeys(sections);
  const blocks = sections.flatMap(({ heading, blocks: own, isOff = false }, index) => own.flatMap((block) => (block.kind === "rows" ? [] : [{ block, key: blockKey(keys[index] ?? "", block), label: heading, isOff: isOff || (block.isOff ?? false) }])));
  const words = wordsOf(text);
  const ofRows = words.some((word) => ["property", "each", "location", "premise", "vehicle"].includes(word)) || /\bproperties\b/i.test(text);
  const ofPolicy = !ofRows || words.includes("policy") || words.includes("all");
  const wanted = [
    ...(ofPolicy ? [{ part: "The endorsements of the policy", found: foundIn(blocks.filter(({ block }) => block.kind === "case" && block.item === "policy-endorsements")) }] : []),
    ...(ofRows ? [{ part: "The endorsements of each property", found: foundIn(blocks.filter(({ block }) => block.kind === "each" && block.withEndorsements === true)) }] : []),
  ];
  const found = together(wanted);
  return outcomeOf(found === null ? null : { ...found, isCertain: words.every((word) => ENDORSEMENT_WORDS.has(word)) });
}

// The subject of the text that a person must write for the item, or null when it asks for no such text.
export function subjectOf({ kind, text }: DocumentRequest): string | null {
  switch (kind) {
    case "reliance":
      return RELIANCE_SUBJECT;
    case "limit":
      return LIMITS;
    case "special-excess":
      return SPECIAL_EXCESSES;
    case "standard-excess":
      return excessWords(text).length === 0 ? STANDARD_EXCESSES : null;
    case "notice":
      return text;
    default:
      return null;
  }
}

function stateOf(item: DocumentRequest, layout: DocumentLayout, covers: readonly string[], build: readonly Printed[]): Outcome {
  switch (item.kind) {
    case "production":
      return { state: "not-built", reason: "rules", by: [], isCertain: true, missing: [], parts: [], also: [] };
    case "detail":
      return { state: "needs-decision", reason: "not-used", by: [], isCertain: true, missing: [], parts: [], also: [] };
    case "reliance":
    case "limit":
    case "special-excess":
    case "notice":
      return writtenOutcome(subjectOf(item) ?? item.text, layout);
    case "standard-excess":
      return excessOutcome(item, layout);
    case "excess": {
      const { cover, excess } = excessOf(item.unit);
      return outcomeOf(foundIn(excessRows(layout).filter(({ label, text }) => label === cover && text === excess)));
    }
    case "endorsements":
      return endorsementOutcome(item, layout);
    default:
      return matchedOutcome(item, layout, printedOf(layout), covers, build);
  }
}

function excessRows({ sections }: DocumentLayout) {
  const keys = sectionKeys(sections);
  return sections.flatMap(({ blocks, isOff: sectionOff = false }, index) => blocks.flatMap((block) => (block.kind === "rows" ? block.rows : []))
    .flatMap((row) => (row.value.kind === "text" ? [{ key: rowKey(keys[index] ?? "", row), label: row.label, text: row.value.text, isOff: sectionOff || (row.isOff ?? false) }] : [])));
}

export function requestStates(items: readonly DocumentRequest[], documents: Readonly<Record<DocumentKind, DocumentLayout>>): RequestedItem[] {
  const { covers } = scheduleNeeds(items);
  // The Statement of Fact has each question that a document can print.
  const build = printedOf(documents.statement);
  return items.map((item) => ({ ...item, ...stateOf(item, documents[item.document], covers, build) }));
}

// uncertain counts the items that are built by a match that is not certain. built counts them too.
export type RequestCounts = { total: number; built: number; uncertain: number; needsDecision: number; notBuilt: number };
export function requestCounts(items: readonly RequestedItem[]): RequestCounts {
  const count = (state: RequestState) => items.filter((item) => item.state === state).length;
  return { total: items.length, built: count("built"), uncertain: items.filter(({ state, isCertain }) => state === "built" && !isCertain).length, needsDecision: count("needs-decision"), notBuilt: count("not-built") };
}
