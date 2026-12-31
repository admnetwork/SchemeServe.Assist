import type { QuestionSet } from "../../question-set/types";
import type { SpecSection } from "../spec-sections";
import type { TargetStatus } from "../../case/statuses";
import type { SpecUnit } from "../rules/units";
import { answerKey, blockKey, pointingText, rowKey, sectionKeys, type Block, type DocumentLayout, type Row, type Section } from "./layout";
import { proposedLimits, type Proposal } from "./limits";
import { DEFAULT_STATUSES, readTimes, sortedStatuses, type DocumentTimes, type RuleCaseType } from "./production";
import { LIMITS, policySchedule, PROPERTY_SECTION, SCHEDULE_SECTIONS } from "./policy-schedule";
import { readRequests, requestCounts, requestStates, scheduleNeeds, subjectOf, WEAK, type DocumentKind, type DocumentRequest, type RequestCounts, type RequestedItem } from "./requested";
import { NO_PROMPTS, statementOfFact, type LeftOutQuestion, type PromptNames } from "./statement-of-fact";
import { hasWords, wordsOf } from "./words";

// The choices of a person for the two documents, and the documents that they give. Assist gives a default, and the person can change it.
// The choices hold keys and texts only, so the defaults can change below them. A choice for a part that is gone has no effect.

// off, labels: by the key of a part. off has false for a part that the person switches on.
// statuses, recordType: when SchemeServe makes the document.
// texts: the wording of a notice, by its subject. added: the questions that the person adds to a section, by the key of the question.
export type DocumentChoices = {
  title?: string;
  isOut?: boolean;
  statuses?: readonly TargetStatus[];
  recordType?: RuleCaseType;
  off: Readonly<Record<string, boolean>>;
  labels: Readonly<Record<string, string>>;
  texts: Readonly<Record<string, string>>;
  added: readonly { section: string; question: string }[];
};
// use, questions, and text stay when another one changes or when the item is out, so the person loses nothing.
// - accept: the match of Assist is correct. - pick: the questions answer the item. - write: the text answers it.
export type ItemChoice = { use?: "accept" | "pick" | "write"; questions?: readonly string[]; text?: string; isOut?: boolean };
export type ReviewChoices = { documents: Readonly<Record<DocumentKind, DocumentChoices>>; items: Readonly<Record<string, ItemChoice>> };

const NO_CHANGE: DocumentChoices = { off: {}, labels: {}, texts: {}, added: [] };
export const NO_CHOICES: ReviewChoices = { documents: { statement: NO_CHANGE, schedule: NO_CHANGE }, items: {} };

export function choiceCount({ documents, items }: ReviewChoices): number {
  const own = Object.values(documents).map(({ title, isOut, statuses, recordType, off, labels, texts, added }) => [title, statuses, recordType].filter((one) => one !== undefined).length + (isOut ? 1 : 0) + [off, labels, texts, added].reduce((sum, one) => sum + Object.keys(one).length, 0));
  return own.reduce((sum, one) => sum + one, 0) + Object.values(items).filter(({ use, text, isOut }) => use !== undefined || text !== undefined || isOut === true).length;
}

// A question that a document can print. table is the multi-page of a column. page is the title of its page.
export type DocumentQuestion = { key: string; label: string; page: string; table: { name: string; heading: string } | null; block: Row | Extract<Block, { kind: "table" }> };

export type DocumentDefaults = {
  statement: DocumentLayout;
  schedule: DocumentLayout;
  // The sections of the schedule that the build cannot fill.
  empty: readonly string[];
  leftOut: readonly LeftOutQuestion[];
  requests: readonly DocumentRequest[];
  mentions: readonly SpecUnit[];
  intros: readonly SpecUnit[];
  questions: readonly DocumentQuestion[];
  times: Readonly<Record<DocumentKind, DocumentTimes>>;
  limits: Proposal | null;
};

// The times that the specification gives, or the default of Assist. "Never at quote" has the word of a status and means the opposite, so a
// text that is not clear gives the default, and the person decides.
function timesOf(kind: DocumentKind, requests: readonly DocumentRequest[]): DocumentTimes {
  const read = requests.filter((item) => item.document === kind && item.kind === "production").map(({ text }) => readTimes(text));
  return { statuses: read.length === 0 || read.some(({ isClear }) => !isClear) ? DEFAULT_STATUSES[kind] : sortedStatuses(read.flatMap(({ statuses }) => statuses)), recordType: "All" };
}

function questionsOf({ sections }: DocumentLayout): DocumentQuestion[] {
  return sections.flatMap(({ heading: page, blocks }) => blocks.flatMap((block): DocumentQuestion[] => {
    if (block.kind === "table") return [{ key: block.name, label: block.heading, page, table: null, block }];
    if (block.kind !== "rows" && block.kind !== "each") return [];
    const table = block.kind === "each" ? { name: block.table, heading: block.heading } : null;
    return block.rows.flatMap((row) => (row.value.kind === "answer" ? [{ key: answerKey(row.value.table, row.value.name), label: row.label, page, table, block: { label: row.label, value: row.value } }] : []));
  }));
}

export function documentDefaults(set: QuestionSet, sections: readonly SpecSection[], prompts: PromptNames = NO_PROMPTS): DocumentDefaults {
  const { items: requests, mentions, intros } = readRequests(sections);
  const { layout: statement, leftOut } = statementOfFact(set, { prompts });
  const needs = scheduleNeeds(requests);
  const { layout: schedule, empty } = policySchedule(set, needs, prompts);
  return { statement, schedule, empty, leftOut, requests, mentions, intros, questions: questionsOf(statement), times: { statement: timesOf("statement", requests), schedule: timesOf("schedule", requests) }, limits: proposedLimits(sections, needs.covers) };
}

// A part of a document that the person can change. label is the text of Assist, and shown is the text in the document.
// isAutoOff is the state with no switch of the person: the default of Assist, or an item that the person left out. A sentence is a fixed
// text of Assist, and it has no label.
type PartState = { key: string; shown: string; isOff: boolean; isOffByDefault: boolean; isAutoOff: boolean };
export type DocumentRow = PartState & { kind: "row" | "table" | "endorsements" | "sentence"; label: string; onAdjustment: boolean; isPrompt: boolean; prompts: readonly string[] };
export type DocumentPart = PartState & { heading: string; rows: DocumentRow[] };
export type ReviewedDocument = { layout: DocumentLayout; isOut: boolean; times: DocumentTimes; parts: DocumentPart[]; empty: string[] };
// A text that a person must write. asks has the items of the specification that ask for it. text is null while there is none.
// proposal is a text that the person can use. It is not in the document before that.
export type Wording = { document: DocumentKind; key: string; subject: string; section: string; text: string | null; isOff: boolean; asks: RequestedItem[]; proposal: Proposal | null };
export type DocumentsReview = { documents: Record<DocumentKind, ReviewedDocument>; items: RequestedItem[]; counts: RequestCounts; wordings: Wording[]; questions: readonly DocumentQuestion[]; leftOut: readonly LeftOutQuestion[]; mentions: readonly SpecUnit[]; intros: readonly SpecUnit[] };

const NEW_SECTION = "Other information";
const given = (text: string | undefined) => (text === undefined || text.trim() === "" ? undefined : text.trim());

const hasQuestion = ({ blocks }: Section, key: string) => blocks.some((block) => (block.kind === "table" ? block.name === key : (block.kind === "rows" || (block.kind === "each" && !block.withEndorsements)) && block.rows.some(({ value }) => value.kind === "answer" && answerKey(value.table, value.name) === key)));

// The section, which can be new. A section of the schedule keeps its place in the order.
function withSection(sections: readonly Section[], heading: string, change: (section: Section) => Section): Section[] {
  const at = sections.findIndex((section) => section.heading === heading);
  if (at >= 0) return sections.map((section, index) => (index === at ? change(section) : section));
  const order = SCHEDULE_SECTIONS.indexOf(heading);
  const next = order < 0 ? -1 : sections.findIndex((section) => SCHEDULE_SECTIONS.indexOf(section.heading) > order);
  const place = next < 0 ? sections.length : next;
  return [...sections.slice(0, place), change({ heading, blocks: [] }), ...sections.slice(place)];
}

function addRow({ blocks, ...section }: Section, row: Row): Section {
  const at = blocks.findIndex(({ kind }) => kind === "rows");
  return { ...section, blocks: at < 0 ? [...blocks, { kind: "rows", rows: [row] }] : blocks.map((block, index) => (index === at && block.kind === "rows" ? { ...block, rows: [...block.rows, row] } : block)) };
}

function addQuestion(section: Section, { key, table, block }: DocumentQuestion): Section {
  if (hasQuestion(section, key)) return section;
  if ("kind" in block) return { ...section, blocks: [...section.blocks, block] };
  if (table === null) return addRow(section, block);
  const at = section.blocks.findIndex((one) => one.kind === "each" && one.table === table.name && !one.withEndorsements);
  if (at < 0) return { ...section, blocks: [...section.blocks, { kind: "each", table: table.name, heading: table.heading, rows: [block] }] };
  return { ...section, blocks: section.blocks.map((one, index) => (index === at && one.kind === "each" ? { ...one, rows: [...one.rows, block] } : one)) };
}

// The section for a question or a text that answers an item.
function sectionFor({ document, kind, group }: DocumentRequest, table: string | null, sections: readonly Section[]): string {
  if (table !== null) {
    const own = sections.find(({ blocks }) => blocks.some((block) => block.kind === "each" && block.table === table && !block.withEndorsements));
    if (own !== undefined || document === "schedule") return own?.heading ?? "Property schedule";
  }
  if (document === "schedule") {
    if (kind === "excess" || kind === "standard-excess" || kind === "special-excess") return "Excesses";
    if (kind === "cover") return "Cover summary";
  }
  const words = wordsOf(group ?? "").filter((word) => !WEAK.has(word));
  const headings = document === "schedule" ? SCHEDULE_SECTIONS : sections.map(({ heading }) => heading);
  return headings.find((heading) => hasWords(heading, words)) ?? NEW_SECTION;
}

const isPicked = ({ use, questions = [], isOut }: ItemChoice) => !isOut && use === "pick" && questions.length > 0;
const writtenOf = ({ use, text, isOut }: ItemChoice) => (!isOut && use === "write" ? given(text) : undefined);
const writtenRow = (item: DocumentRequest, text: string): Row => ({ label: item.kind === "excess" ? (item.unit.cells[0] ?? item.text) : item.text, value: { kind: "text", text } });

// The questions that the person picked for the items of a document. A picked question prints, also when its default is off.
const pickedFor = (kind: DocumentKind, { requests }: DocumentDefaults, { items }: ReviewChoices): ReadonlySet<string> => new Set(requests.filter(({ id, document }) => document === kind && isPicked(items[id] ?? {})).flatMap(({ id }) => items[id]?.questions ?? []));

// The document with the questions, the texts, and the switches of the person. The labels are still those of Assist, because the items
// match by them.
function shapeOf(kind: DocumentKind, defaults: DocumentDefaults, { documents, items }: ReviewChoices, autoOff: ReadonlySet<string>): Section[] {
  const { off, texts, added } = documents[kind];
  const questions = new Map(defaults.questions.map((question) => [question.key, question]));
  let sections: Section[] = defaults[kind].sections;
  for (const { section, question } of added) {
    const own = questions.get(question);
    if (own !== undefined) sections = withSection(sections, section, (one) => addQuestion(one, own));
  }
  for (const item of defaults.requests.filter(({ document }) => document === kind)) {
    const choice = items[item.id] ?? {};
    const text = writtenOf(choice);
    if (text !== undefined) sections = withSection(sections, sectionFor(item, null, sections), (one) => addRow(one, writtenRow(item, text)));
    if (!isPicked(choice)) continue;
    for (const own of (choice.questions ?? []).flatMap((key) => questions.get(key) ?? [])) {
      if (!sections.some((section) => hasQuestion(section, own.key))) sections = withSection(sections, sectionFor(item, own.table?.name ?? null, sections), (one) => addQuestion(one, own));
    }
  }
  const keys = sectionKeys(sections);
  const picked = pickedFor(kind, defaults, { documents, items });
  const isDefaultOff = ({ value, isOff }: Row) => isOff && !(value.kind === "answer" && picked.has(answerKey(value.table, value.name)));
  const isOffAt = (key: string, own?: boolean) => off[key] ?? (autoOff.has(key) || own);
  return sections.map((section, index): Section => {
    const key = keys[index] ?? "";
    const rowsOf = (rows: readonly Row[]) => rows.map((row): Row => ({ ...row, isOff: isOffAt(rowKey(key, row), isDefaultOff(row)) }));
    return {
      ...section,
      isOff: isOffAt(key, section.isOff),
      blocks: section.blocks.map((block): Block => {
        if (block.kind === "rows") return { ...block, rows: rowsOf(block.rows) };
        const isOff = isOffAt(blockKey(key, block), block.isOff);
        if (block.kind === "each") return { ...block, isOff, rows: block.withEndorsements ? block.rows : rowsOf(block.rows) };
        if (block.kind !== "text") return { ...block, isOff };
        const text = block.subject === undefined ? undefined : given(texts[block.subject]);
        return { ...block, isOff, ...(text === undefined ? {} : { text, needsWording: false }) };
      }),
    };
  });
}

// The parts of a section that have a switch. A notice is not here, because the decisions have it.
function rowsOf(key: string, { blocks }: Section): (Omit<DocumentRow, keyof PartState> & { key: string; isOff: boolean })[] {
  return blocks.flatMap((block): ReturnType<typeof rowsOf> => {
    if (block.kind === "rows" || (block.kind === "each" && !block.withEndorsements)) {
      return block.rows.map((row) => ({ key: rowKey(key, row), kind: "row", label: row.label, isOff: row.isOff ?? false, onAdjustment: row.onAdjustment ?? false, isPrompt: row.isPrompt ?? false, prompts: [] }));
    }
    const common = { key: blockKey(key, block), isOff: block.isOff ?? false, onAdjustment: false, isPrompt: false, prompts: [] };
    if (block.kind === "each") return [{ ...common, kind: "endorsements", label: `Endorsements of each row: ${block.heading}` }];
    if (block.kind === "table") return [{ ...common, kind: "table", label: block.heading, prompts: block.prompts ?? [] }];
    if (block.kind === "case") return block.item === "policy-endorsements" ? [{ ...common, kind: "endorsements", label: "Endorsements of the policy" }] : [];
    return block.subject === undefined ? [{ ...common, kind: "sentence", label: block.text, onAdjustment: block.onAdjustment ?? false }] : [];
  });
}

// The line that points to the property schedule, with the name that the person gave to that section.
const pointing = (labels: DocumentChoices["labels"]) => pointingText(given(labels[`${PROPERTY_SECTION}#1`]) ?? PROPERTY_SECTION);
const POINTING = pointingText(PROPERTY_SECTION);

function partsOf(sections: readonly Section[], defaults: DocumentLayout, labels: DocumentChoices["labels"], autoOff: ReadonlySet<string>, picked: ReadonlySet<string> = new Set()): DocumentPart[] {
  const keys = sectionKeys(sections);
  const defaultKeys = sectionKeys(defaults.sections);
  const offByDefault = new Set(defaults.sections.flatMap((section, index) => {
    const key = defaultKeys[index] ?? "";
    return [...(section.isOff ? [key] : []), ...rowsOf(key, section).filter(({ isOff }) => isOff).map((row) => row.key)];
  }));
  const stateOf = (key: string, own: string, isOff = false): PartState => ({ key, shown: given(labels[key]) ?? own, isOff, isOffByDefault: offByDefault.has(key), isAutoOff: autoOff.has(key) || (offByDefault.has(key) && !picked.has(key.slice(key.lastIndexOf("/") + 1))) });
  return sections.map((section, index) => {
    const key = keys[index] ?? "";
    return { ...stateOf(key, section.heading, section.isOff), heading: section.heading, rows: rowsOf(key, section).map((row) => (row.kind === "sentence" && row.label === POINTING ? { ...row, label: pointing(labels) } : row)).map((row) => ({ ...row, ...stateOf(row.key, row.label, row.isOff) })) };
  });
}

function renamed(title: string, sections: readonly Section[], labels: DocumentChoices["labels"]): DocumentLayout {
  const keys = sectionKeys(sections);
  return {
    title,
    sections: sections.map((section, index) => {
      const key = keys[index] ?? "";
      const named = (rows: readonly Row[]) => rows.map((row) => ({ ...row, label: given(labels[rowKey(key, row)]) ?? row.label }));
      return { ...section, heading: given(labels[key]) ?? section.heading, blocks: section.blocks.map((block): Block => {
        if (block.kind === "rows" || block.kind === "each") return { ...block, rows: named(block.rows) };
        if (block.kind === "text" && block.pointsTo !== undefined) return { ...block, text: pointing(labels) };
        return block.kind === "table" ? { ...block, heading: given(labels[blockKey(key, block)]) ?? block.heading } : block;
      }) };
    }),
  };
}

// The keys of the parts that the left-out items matched, and that no other item needs.
function leftParts(items: readonly RequestedItem[], choices: ReviewChoices["items"], kind: DocumentKind): ReadonlySet<string> {
  const own = items.filter(({ document }) => document === kind);
  const isLeft = ({ id }: RequestedItem) => choices[id]?.isOut === true;
  const needed = own.filter((item) => !isLeft(item) && item.state !== "not-built").flatMap(({ parts }) => parts);
  return new Set(own.filter(isLeft).flatMap(({ parts }) => parts).filter((key) => !needed.some((other) => other === key || other.startsWith(`${key}/`))));
}

const chosenTimes = (kind: DocumentKind, { times }: DocumentDefaults, { documents }: ReviewChoices): DocumentTimes => ({ statuses: documents[kind].statuses ?? times[kind].statuses, recordType: documents[kind].recordType ?? times[kind].recordType });

// The item that says when SchemeServe makes the document. A rule for one type of case only is less than the specification asks for. The
// person decides about a text that is not clear: the button in its row, or a change of the times.
function producedState(item: RequestedItem, defaults: DocumentDefaults, choices: ReviewChoices): RequestedItem {
  const { statuses, recordType } = chosenTimes(item.document, defaults, choices);
  const read = readTimes(item.text);
  const own = choices.documents[item.document];
  const isChosen = own.statuses !== undefined || own.recordType !== undefined || choices.items[item.id]?.use === "accept";
  const by = [...statuses];
  if (!read.isClear && !isChosen) return { ...item, by, state: "needs-decision", reason: "times", isCertain: true };
  const isMade = statuses.length > 0 && (!read.isClear || (recordType === "All" && read.statuses.every((status) => statuses.includes(status))));
  return { ...item, by, ...(isMade ? { state: "built", reason: null } : { state: "not-built", reason: "rules" }), isCertain: true };
}

function itemsOf(defaults: DocumentDefaults, choices: ReviewChoices, shapes: Readonly<Record<DocumentKind, Section[]>>): RequestedItem[] {
  const parts = { statement: partsOf(shapes.statement, defaults.statement, choices.documents.statement.labels, new Set()), schedule: partsOf(shapes.schedule, defaults.schedule, choices.documents.schedule.labels, new Set()) };
  const questions = new Set(defaults.questions.map(({ key }) => key));
  const all = (kind: DocumentKind) => parts[kind].flatMap((part) => [{ ...part, label: part.heading }, ...part.rows.map((row) => ({ ...row, isOff: row.isOff || part.isOff }))]);
  const known = { statement: all("statement"), schedule: all("schedule") };

  const stateOf = (item: RequestedItem): RequestedItem => {
    const choice = choices.items[item.id] ?? {};
    const own = known[item.document];
    // The labels of the document, with the changes of the person, in the order of the keys.
    const named = (keys: readonly string[]) => [...new Set(keys.flatMap((key) => own.filter((one) => one.key === key).map(({ shown }) => shown)))];
    const answered = (keys: readonly string[], by: string[]): RequestedItem => {
      const on = own.filter(({ key, isOff }) => !isOff && keys.includes(key));
      return { ...item, parts: [...keys], by, isCertain: true, missing: [], ...(on.length === 0 ? { state: "not-built", reason: "off" } : { state: "built", reason: null }) };
    };
    if (choices.documents[item.document].isOut) return { ...item, state: "not-built", reason: "left-out", isCertain: true, by: [], missing: [] };
    if (item.kind === "production") return producedState(item, defaults, choices);
    if (choice.isOut) return { ...item, state: "not-built", reason: "left-out", isCertain: true, missing: [], by: named(own.filter(({ key, isOff }) => !isOff && item.parts.includes(key)).map(({ key }) => key)) };
    const text = writtenOf(choice);
    if (text !== undefined) return answered(own.filter(({ key }) => key.endsWith(rowKey("", writtenRow(item, text)))).map(({ key }) => key), ["Your text"]);
    const picked = isPicked(choice) ? (choice.questions ?? []).filter((key) => questions.has(key)) : [];
    if (picked.length > 0) {
      const places = picked.map((question) => own.filter(({ key }) => key.endsWith(`/${question}`)));
      const keys = places.flat().map(({ key }) => key);
      const missing = places.filter((place) => place.every(({ isOff }) => isOff)).flatMap((place) => place[0]?.shown ?? []);
      const state = answered(keys, named(missing.length === picked.length ? keys : places.flat().filter(({ isOff }) => !isOff).map(({ key }) => key)));
      return missing.length > 0 && state.state === "built" ? { ...state, state: "needs-decision", reason: "part-only", isCertain: false, missing } : state;
    }
    const shown = named(item.parts);
    const by = shown.length > 0 ? shown : item.by;
    if (choice.use === "accept" && item.state !== "not-built" && item.by.length > 0) return { ...item, by, state: "built", reason: null, isCertain: true };
    return { ...item, by };
  };
  const layoutOf = (kind: DocumentKind): DocumentLayout => ({ title: defaults[kind].title, sections: shapes[kind] });
  return requestStates(defaults.requests, { statement: layoutOf("statement"), schedule: layoutOf("schedule") }).map(stateOf);
}

export function reviewDocuments(defaults: DocumentDefaults, choices: ReviewChoices): DocumentsReview {
  const shapesWith = (off: Readonly<Record<DocumentKind, ReadonlySet<string>>>) => ({ statement: shapeOf("statement", defaults, choices, off.statement), schedule: shapeOf("schedule", defaults, choices, off.schedule) });
  const NONE = { statement: new Set<string>(), schedule: new Set<string>() };
  const whole = shapesWith(NONE);
  const isAnyOut = Object.values(choices.items).some(({ isOut }) => isOut === true);
  const before = itemsOf(defaults, choices, whole);
  const autoOff = isAnyOut ? { statement: leftParts(before, choices.items, "statement"), schedule: leftParts(before, choices.items, "schedule") } : NONE;
  const shapes = isAnyOut ? shapesWith(autoOff) : whole;
  const items = isAnyOut ? itemsOf(defaults, choices, shapes) : before;

  const documentOf = (kind: DocumentKind): ReviewedDocument => {
    const { title, isOut = false, labels } = choices.documents[kind];
    const headings = new Set(shapes[kind].map(({ heading }) => heading));
    return { layout: renamed(given(title) ?? defaults[kind].title, shapes[kind], labels), isOut, times: chosenTimes(kind, defaults, choices), parts: partsOf(shapes[kind], defaults[kind], labels, autoOff[kind], pickedFor(kind, defaults, choices)), empty: kind === "statement" ? [] : defaults.empty.filter((heading) => !headings.has(heading)) };
  };
  const wordings = (["statement", "schedule"] as const).filter((kind) => !choices.documents[kind].isOut).flatMap((document) =>
    shapes[document].filter(({ isOff }) => !isOff).flatMap(({ heading, blocks }) => blocks.flatMap((block): Wording[] => {
      if (block.kind !== "text" || block.subject === undefined) return [];
      const { subject } = block;
      return [{ document, key: blockKey("", block), subject, section: heading, text: block.needsWording ? null : block.text, isOff: block.isOff ?? false, asks: items.filter((item) => item.document === document && subjectOf(item) === subject), proposal: subject === LIMITS ? defaults.limits : null }];
    })),
  );
  return { documents: { statement: documentOf("statement"), schedule: documentOf("schedule") }, items, counts: requestCounts(items), wordings, questions: defaults.questions, leftOut: defaults.leftOut, mentions: defaults.mentions, intros: defaults.intros };
}

// What the person can still do for the documents. decisions: the items that need a decision. texts: the texts that a person must write. A text
// is no decision, because the document prints "Wording needed" in its place. The review and the hand over use the same lists.
export function openWork({ items, wordings, documents }: Pick<DocumentsReview, "items" | "wordings" | "documents">): { decisions: RequestedItem[]; texts: Wording[] } {
  return {
    decisions: items.filter((item) => item.state === "needs-decision" && subjectOf(item) === null && !documents[item.document].isOut),
    texts: wordings.filter(({ text, isOff }) => text === null && !isOff),
  };
}

// The questions that share a word with the item, the best first. "Unoccupancy" and "unoccupied" share the start of a word.
export function likelyQuestions({ text, kind }: DocumentRequest, questions: readonly DocumentQuestion[]): DocumentQuestion[] {
  const words = wordsOf(text).filter((word) => !WEAK.has(word));
  const START = 5;
  const isLike = (a: string, b: string) => a === b || (a.length >= START && a.slice(0, START) === b.slice(0, START));
  const scored = questions.map((question) => {
    const own = wordsOf(question.label);
    return { question, score: words.filter((word) => own.some((other) => isLike(word, other))).length + (kind === "field" && question.table !== null ? 0.5 : 0) };
  });
  return scored.filter(({ score }) => score >= 1).sort((a, b) => b.score - a.score).slice(0, 5).map(({ question }) => question);
}
