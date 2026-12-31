import type { QuestionSet } from "../../question-set/types";
import type { SpecSection } from "../spec-sections";
import type { SpecUnit } from "../rules/units";
import { shownLayout, type Block, type DocumentLayout, type Row, type Section } from "./layout";
import { policySchedule, SCHEDULE_SECTIONS } from "./policy-schedule";
import { readRequests, requestCounts, requestStates, scheduleNeeds, subjectOf, WEAK, type DocumentKind, type DocumentRequest, type RequestCounts, type RequestedItem } from "./requested";
import { statementOfFact, type LeftOutQuestion } from "./statement-of-fact";
import { hasWords, wordsOf } from "./words";

// The choices of a person for the two documents, and the documents that they give. Assist gives a default, and the person can change it.
// The choices hold keys and texts only, so the defaults can change below them. A choice for a part that is gone has no effect.

// off, labels: by the key of a part. off has false for a part that the person switches on.
// texts: the wording of a notice, by its subject. added: the questions that the person adds to a section, by the key of the question.
export type DocumentChoices = {
  title?: string;
  isOut?: boolean;
  off: Readonly<Record<string, boolean>>;
  labels: Readonly<Record<string, string>>;
  texts: Readonly<Record<string, string>>;
  added: readonly { section: string; question: string }[];
};
// questions and text stay when use changes, so the person loses nothing.
// - accept: the match of Assist is correct. - pick: the questions answer the item. - write: the text answers it.
export type ItemChoice = { use?: "accept" | "pick" | "write" | "leave-out"; questions?: readonly string[]; text?: string };
export type ReviewChoices = { documents: Readonly<Record<DocumentKind, DocumentChoices>>; items: Readonly<Record<string, ItemChoice>> };

const NO_CHANGE: DocumentChoices = { off: {}, labels: {}, texts: {}, added: [] };
export const NO_CHOICES: ReviewChoices = { documents: { statement: NO_CHANGE, schedule: NO_CHANGE }, items: {} };

export function choiceCount({ documents, items }: ReviewChoices): number {
  const own = Object.values(documents).map(({ title, isOut, off, labels, texts, added }) => (title === undefined ? 0 : 1) + (isOut ? 1 : 0) + [off, labels, texts, added].reduce((sum, one) => sum + Object.keys(one).length, 0));
  return own.reduce((sum, one) => sum + one, 0) + Object.values(items).filter(({ use, text }) => use !== undefined || text !== undefined).length;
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
  questions: readonly DocumentQuestion[];
};

const answerKey = (table: string | null, name: string) => (table === null ? name : `${table}.${name}`);

function questionsOf({ sections }: DocumentLayout): DocumentQuestion[] {
  return sections.flatMap(({ heading: page, blocks }) => blocks.flatMap((block): DocumentQuestion[] => {
    if (block.kind === "table") return [{ key: block.name, label: block.heading, page, table: null, block }];
    if (block.kind !== "rows" && block.kind !== "each") return [];
    const table = block.kind === "each" ? { name: block.table, heading: block.heading } : null;
    return block.rows.flatMap((row) => (row.value.kind === "answer" ? [{ key: answerKey(row.value.table, row.value.name), label: row.label, page, table, block: row }] : []));
  }));
}

export function documentDefaults(set: QuestionSet, sections: readonly SpecSection[]): DocumentDefaults {
  const { items: requests, mentions } = readRequests(sections);
  const { layout: statement, leftOut } = statementOfFact(set);
  const { layout: schedule, empty } = policySchedule(set, scheduleNeeds(requests));
  return { statement, schedule, empty, leftOut, requests, mentions, questions: questionsOf(statement) };
}

// A part of a document that the person can change. label is the text of Assist, and shown is the text in the document.
export type DocumentRow = { key: string; label: string; shown: string; isOff: boolean; isOffByDefault: boolean; inTable: string | null };
export type DocumentPart = { key: string; heading: string; shown: string; isOff: boolean; isOffByDefault: boolean; rows: DocumentRow[] };
export type ReviewedDocument = { layout: DocumentLayout; isOut: boolean; parts: DocumentPart[]; empty: string[] };
// A text that a person must write. asks has the items of the specification that ask for it. text is null while there is none.
export type Wording = { document: DocumentKind; key: string; subject: string; section: string; text: string | null; isOff: boolean; asks: RequestedItem[] };
export type DocumentsReview = { documents: Record<DocumentKind, ReviewedDocument>; items: RequestedItem[]; counts: RequestCounts; wordings: Wording[]; questions: readonly DocumentQuestion[]; leftOut: readonly LeftOutQuestion[]; mentions: readonly SpecUnit[] };

const NEW_SECTION = "Other information";
const given = (text: string | undefined) => (text === undefined || text.trim() === "" ? undefined : text.trim());

// Two pages can have one title, so the key of a section has its number among them.
function sectionKeys(sections: readonly Section[]): string[] {
  const seen = new Map<string, number>();
  return sections.map(({ heading }) => {
    const count = (seen.get(heading) ?? 0) + 1;
    seen.set(heading, count);
    return `${heading}#${count}`;
  });
}
function rowKey(section: string, { label, value }: Row): string {
  return `${section}/${value.kind === "answer" ? answerKey(value.table, value.name) : value.kind === "case" ? value.item : `${label}: ${value.text}`}`;
}
const textKey = (block: Extract<Block, { kind: "text" }>) => `text:${block.subject ?? block.text}`;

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

const isPicked = ({ use, questions = [] }: ItemChoice) => use === "pick" && questions.length > 0;
const writtenOf = ({ use, text }: ItemChoice) => (use === "write" ? given(text) : undefined);

// The document with the questions, the texts, and the switches of the person. The labels are still those of Assist, because the items
// match by them.
function shapeOf(kind: DocumentKind, defaults: DocumentDefaults, { documents, items }: ReviewChoices): Section[] {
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
    if (text !== undefined) sections = withSection(sections, sectionFor(item, null, sections), (one) => addRow(one, { label: item.kind === "excess" ? (item.unit.cells[0] ?? item.text) : item.text, value: { kind: "text", text } }));
    if (!isPicked(choice)) continue;
    for (const own of (choice.questions ?? []).flatMap((key) => questions.get(key) ?? [])) {
      if (!sections.some((section) => hasQuestion(section, own.key))) sections = withSection(sections, sectionFor(item, own.table?.name ?? null, sections), (one) => addQuestion(one, own));
    }
  }
  const keys = sectionKeys(sections);
  return sections.map((section, index): Section => {
    const key = keys[index] ?? "";
    const rowsOf = (rows: readonly Row[]) => rows.map((row): Row => ({ ...row, isOff: off[rowKey(key, row)] ?? row.isOff }));
    return {
      ...section,
      isOff: off[key] ?? section.isOff,
      blocks: section.blocks.map((block): Block => {
        if (block.kind === "rows") return { ...block, rows: rowsOf(block.rows) };
        if (block.kind === "each") return { ...block, rows: rowsOf(block.rows) };
        if (block.kind !== "text") return block;
        const text = block.subject === undefined ? undefined : given(texts[block.subject]);
        return { ...block, isOff: off[textKey(block)] ?? block.isOff, ...(text === undefined ? {} : { text, needsWording: false }) };
      }),
    };
  });
}

function partsOf(sections: readonly Section[], defaults: DocumentLayout, labels: DocumentChoices["labels"]): DocumentPart[] {
  const keys = sectionKeys(sections);
  const defaultKeys = sectionKeys(defaults.sections);
  const offByDefault = new Set(defaults.sections.flatMap(({ isOff, blocks }, index) => {
    const key = defaultKeys[index] ?? "";
    return [...(isOff ? [key] : []), ...blocks.flatMap((block) => (block.kind === "rows" || block.kind === "each" ? block.rows.filter((row) => row.isOff).map((row) => rowKey(key, row)) : []))];
  }));
  const common = (key: string, own: string, isOff = false) => ({ key, shown: given(labels[key]) ?? own, isOff, isOffByDefault: offByDefault.has(key) });
  return sections.map(({ heading, blocks, isOff }, index) => {
    const key = keys[index] ?? "";
    // The key column of the block of the endorsements is no choice: SchemeServe finds the row by it.
    const rows = blocks.flatMap((block) => (block.kind === "rows" || (block.kind === "each" && !block.withEndorsements) ? block.rows.map((row) => ({ ...common(rowKey(key, row), row.label, row.isOff), label: row.label, inTable: block.kind === "each" ? block.heading : null })) : []));
    return { ...common(key, heading, isOff), heading, rows };
  });
}

function renamed(title: string, sections: readonly Section[], labels: DocumentChoices["labels"]): DocumentLayout {
  const keys = sectionKeys(sections);
  return {
    title,
    sections: sections.map((section, index) => {
      const key = keys[index] ?? "";
      const rowsOf = (rows: readonly Row[]) => rows.map((row) => ({ ...row, label: given(labels[rowKey(key, row)]) ?? row.label }));
      return { ...section, heading: given(labels[key]) ?? section.heading, blocks: section.blocks.map((block) => (block.kind === "rows" || block.kind === "each" ? { ...block, rows: rowsOf(block.rows) } : block)) };
    }),
  };
}

export function reviewDocuments(defaults: DocumentDefaults, choices: ReviewChoices): DocumentsReview {
  const shapes = { statement: shapeOf("statement", defaults, choices), schedule: shapeOf("schedule", defaults, choices) };
  const layoutOf = (kind: DocumentKind): DocumentLayout => ({ title: defaults[kind].title, sections: shapes[kind] });
  const shown = { statement: shownLayout(layoutOf("statement")).sections, schedule: shownLayout(layoutOf("schedule")).sections };
  const questions = new Map(defaults.questions.map((question) => [question.key, question]));

  const stateOf = (item: RequestedItem): RequestedItem => {
    const choice = choices.items[item.id] ?? {};
    if (choices.documents[item.document].isOut || choice.use === "leave-out") return { ...item, state: "not-built", reason: "left-out", isCertain: true };
    if (writtenOf(choice) !== undefined) return { ...item, state: "built", reason: null, by: ["Your text"], isCertain: true };
    if (choice.use === "accept" && item.state !== "not-built" && item.by.length > 0) return { ...item, state: "built", reason: null, isCertain: true };
    const picked = isPicked(choice) ? (choice.questions ?? []).flatMap((key) => questions.get(key) ?? []) : [];
    if (picked.length === 0) return item;
    const isOn = picked.every(({ key }) => shown[item.document].some((section) => hasQuestion(section, key)));
    return { ...item, by: picked.map(({ label }) => label), isCertain: true, ...(isOn ? { state: "built", reason: null } : { state: "not-built", reason: "off" }) };
  };
  const items = requestStates(defaults.requests, { statement: layoutOf("statement"), schedule: layoutOf("schedule") }).map(stateOf);

  const documentOf = (kind: DocumentKind): ReviewedDocument => {
    const { title, isOut = false, labels } = choices.documents[kind];
    const headings = new Set(shapes[kind].map(({ heading }) => heading));
    return { layout: renamed(given(title) ?? defaults[kind].title, shapes[kind], labels), isOut, parts: partsOf(shapes[kind], defaults[kind], labels), empty: kind === "statement" ? [] : defaults.empty.filter((heading) => !headings.has(heading)) };
  };
  const wordings = (["statement", "schedule"] as const).filter((kind) => !choices.documents[kind].isOut).flatMap((document) =>
    shapes[document].filter(({ isOff }) => !isOff).flatMap(({ heading, blocks }) => blocks.flatMap((block): Wording[] => {
      if (block.kind !== "text" || block.subject === undefined) return [];
      const { subject } = block;
      return [{ document, key: textKey(block), subject, section: heading, text: block.needsWording ? null : block.text, isOff: block.isOff ?? false, asks: items.filter((item) => item.document === document && subjectOf(item) === subject) }];
    })),
  );
  return { documents: { statement: documentOf("statement"), schedule: documentOf("schedule") }, items, counts: requestCounts(items), wordings, questions: defaults.questions, leftOut: defaults.leftOut, mentions: defaults.mentions };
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
