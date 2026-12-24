import { escapeMarkdown } from "../bundle/summary";
import { writeDocx, type DocxBlock, type DocxText } from "../office/docx";
import { localDate } from "../quote/quote-answers";
import type { SectionBlock, WritingStyle } from "./presentation";
import { isProven, proveSection, type SectionProof } from "./proof";
import type { SubmissionItem } from "./submission-items";

// The document of a made-up presentation (slice 13 Task 38). One list of blocks gives the page, the Markdown, and the DOCX,
// so the three have the same text. The proof runs on the same sections that go into the document.

export const SYNTHETIC_MARK = "Synthetic: made-up test data. Not a real risk, person, or company.";

// The mark of a document, or a section, that has an answer of the person. Such an answer can be a real value.
export const TYPED_MARK = "Synthetic: made-up test data, with answers that a person typed. A typed answer can be real.";

export const markOf = ({ typed }: Pick<Presentation, "typed">): string => (typed.length > 0 ? TYPED_MARK : SYNTHETIC_MARK);

export const FAILED_TEXT = "This document failed the check of Assist.";

// blocks is null when the section has no text: the call failed, or the person stopped the work.
export type WrittenSection = { title: string; items: readonly SubmissionItem[]; blocks: SectionBlock[] | null };

export type Presentation = {
  schemeId: number;
  // The number of the answer set in its request.
  setNumber: number;
  style: WritingStyle;
  created: Date;
  sections: readonly WrittenSection[];
  // The answers that the person typed. Code writes them.
  typed: readonly SubmissionItem[];
  // How many answers the document leaves out, because they can hold a secret.
  withheld: number;
};

const TYPED_TITLE = "Answers that a person typed";

const typedSection = (typed: readonly SubmissionItem[]): WrittenSection => ({
  title: TYPED_TITLE,
  items: typed,
  blocks: [...new Set(typed.map(({ row }) => (row === null ? "" : `${row.table} ${row.number}`)))].map((title) => ({
    kind: "list",
    title: title || null,
    statements: typed.filter(({ row }) => (row === null ? "" : `${row.table} ${row.number}`) === title).map(({ id, label, values }) => ({ text: `${label}: ${values.join(", ")}`, ids: [id] })),
  })),
});

const sectionsOf = ({ sections, typed }: Pick<Presentation, "sections" | "typed">) => (typed.length > 0 ? [...sections, typedSection(typed)] : [...sections]);

type Proven = Pick<Presentation, "sections" | "typed">;

// The proof of a document. It is made one time, and it goes with the document. A document never changes.
const proven = new WeakMap<Proven, SectionProof[]>();

function keep(document: Proven, proofs: readonly SectionProof[]): SectionProof[] {
  const against = new Set(proofs.flatMap(({ extras }) => extras.map(({ id }) => id)));
  const made = proofs.map(({ answers, extras }): SectionProof => ({ extras, answers: answers.map(({ id, state }) => ({ id, state: state === "held" && against.has(id) ? "against" : state })) }));
  proven.set(document, made);
  return made;
}

function* sectionProofs(document: Proven): Generator<SectionProof> {
  const sections = sectionsOf(document);
  const all = sections.flatMap(({ items }) => items);
  for (const { blocks, items } of sections) yield proveSection(blocks ?? [], items, all);
}

// The proof of the whole document, one for each section, and one more for the answers that the person typed. A text of one
// section can go against an answer of another section.
export const provePresentation = (document: Proven): SectionProof[] => proven.get(document) ?? keep(document, [...sectionProofs(document)]);

// The same proof with a pause after each section, so that a page can paint and take a click. A later provePresentation of the
// document gives this result.
export async function proveInSteps(document: Proven, pause: () => Promise<void>): Promise<SectionProof[]> {
  const proofs: SectionProof[] = [];
  for (const proof of sectionProofs(document)) {
    proofs.push(proof);
    await pause();
  }
  return keep(document, proofs);
}

export const isWhole = (document: Pick<Presentation, "sections" | "typed">): boolean => provePresentation(document).every(isProven);

const LONG_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

// A page of the DOCX holds at most 20 columns of text. More than this many are hard to read.
const MAX_COLUMNS = 12;

function tablesOf({ head, rows }: Extract<SectionBlock, { kind: "table" }>): DocxBlock[] {
  return Array.from({ length: Math.ceil(head.length / MAX_COLUMNS) }, (_, index) => {
    const part = <T>(cells: readonly T[]) => cells.slice(index * MAX_COLUMNS, (index + 1) * MAX_COLUMNS);
    return { kind: "table", head: part(head), rows: rows.map((row) => part(row).map(({ text }) => text)) };
  });
}

function blocksOf(block: SectionBlock): DocxBlock[] {
  const title: DocxBlock[] = block.title === null ? [] : [{ kind: "heading", level: 3, text: block.title }];
  if (block.kind === "table") return [...title, ...tablesOf(block)];
  const texts = block.statements.map(({ text }) => text);
  return [...title, block.kind === "list" ? { kind: "list", ordered: false, items: texts } : { kind: "paragraph", text: texts.map((text) => (/[.!?:;]$/.test(text) ? text : `${text}.`)).join(" ") }];
}

export const documentBlocks = (document: Presentation): DocxBlock[] => blocksWith(document, sectionsOf(document), document.typed);

// The proofs are those of the whole document, in the order of sectionsOf.
function blocksWith(document: Presentation, sections: readonly WrittenSection[], typed: Presentation["typed"]): DocxBlock[] {
  const proofs = provePresentation(document).slice(0, sections.length);
  const labels = new Map(sections.flatMap(({ items }) => items.map(({ id, label, row }) => [id, row === null ? label : `${row.table} ${row.number}: ${label}`] as const)));
  const failed = proofs.flatMap(({ answers }) => answers.filter(({ state }) => state !== "held").map(({ id }) => labels.get(id)!));
  const extras = proofs.reduce((sum, proof) => sum + proof.extras.length, 0);
  return [
    { kind: "heading", level: 1, text: "Broker presentation" },
    { kind: "paragraph", text: markOf({ typed }) },
    { kind: "paragraph", text: `Created: ${LONG_DATE.format(document.created)}` },
    ...(failed.length === 0 && extras === 0
      ? []
      : ([{ kind: "paragraph", text: [{ text: FAILED_TEXT, bold: true }, ` ${[...(failed.length > 0 ? ["It does not prove the answers in this list."] : []), ...(extras > 0 ? [`It has ${extras} ${extras === 1 ? "text" : "texts"} that no answer gives.`] : [])].join(" ")}`] }] satisfies DocxBlock[])),
    ...(failed.length === 0 ? [] : ([{ kind: "list", ordered: false, items: failed }] satisfies DocxBlock[])),
    ...(document.withheld === 0 ? [] : ([{ kind: "paragraph", text: `Assist left out ${document.withheld} ${document.withheld === 1 ? "answer" : "answers"} that can hold a password or a key.` }] satisfies DocxBlock[])),
    ...sections.flatMap(({ title, blocks }): DocxBlock[] => [
      { kind: "heading", level: 2, text: title },
      { kind: "paragraph", text: title === TYPED_TITLE ? TYPED_MARK : SYNTHETIC_MARK },
      ...(blocks === null ? ([{ kind: "paragraph", text: "This section has no text." }] satisfies DocxBlock[]) : blocks.flatMap(blocksOf)),
    ]),
  ];
}

export const plainOf = (text: DocxText): string => (typeof text === "string" ? text : text.map((run) => (typeof run === "string" ? run : run.text)).join(""));

// Markdown reads some signs at the start of a line as a list, a head, or a line across the page.
const markdownLine = (text: DocxText) => escapeMarkdown(plainOf(text)).replace(/&/g, "\\&").replace(/^([-+=~])/, "\\$1").replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2");

// The layout of Markdown. line and cell give the text of a line and of a cell of a table.
function layout(blocks: readonly DocxBlock[], line: (text: DocxText) => string, cell: (text: DocxText) => string): string {
  const cells = (row: readonly DocxText[], width: number) => `| ${Array.from({ length: width }, (_, index) => cell(row[index] ?? "")).join(" | ")} |`;
  const parts = blocks.map((block): string => {
    switch (block.kind) {
      case "heading":
        return `${"#".repeat(block.level)} ${line(block.text)}`;
      case "paragraph":
        return line(block.text);
      case "list":
        return block.items.map((item) => `- ${line(item)}`).join("\n");
      case "table":
        return [cells(block.head, block.head.length), `|${" --- |".repeat(block.head.length)}`, ...block.rows.map((row) => cells(row, block.head.length))].join("\n");
      case "pageBreak":
        return "---";
    }
  });
  return `${parts.join("\n\n")}\n`;
}

export const documentMarkdown = (document: Presentation): string => layout(documentBlocks(document), markdownLine, (text) => escapeMarkdown(plainOf(text)).replace(/&/g, "\\&"));

// The text that goes into the ingestion (slice 13 Task 39). It has no escape signs, because a sign in a value makes the quote
// of the model fail. It leaves out the answers that the person typed, because those never go to the model.
export function submissionText(document: Presentation): string {
  const text = (value: DocxText) => plainOf(value).replace(/[\r\n]+/g, " ");
  return layout(blocksWith(document, document.sections, []), text, text);
}

export function documentDocx(document: Presentation): Uint8Array<ArrayBuffer> {
  return writeDocx({ title: "Synthetic broker presentation", date: document.created, header: markOf(document), blocks: documentBlocks(document) });
}

export function documentFileName(document: Presentation, extension: "md" | "docx"): string {
  return `synthetic-submission-${document.schemeId}-set-${document.setNumber}-${localDate(document.created)}${isWhole(document) ? "" : "-failed-check"}.${extension}`;
}
