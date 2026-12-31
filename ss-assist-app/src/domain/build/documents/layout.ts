import type { AnswerField, CaseItem } from "./tokens";

// The layout of a document of a scheme (docs/specs/idea/build-documents-from-specification.md). It holds words and names only, and
// no HTML and no token. write.ts makes the file from it, and the preview draws the same data.
//
// Assist gives a default, and the person can change it. A part with isOff is not in the file, and the review can switch it on.

export type RowValue = ({ kind: "answer" } & AnswerField) | { kind: "case"; item: CaseItem } | { kind: "text"; text: string };
// onAdjustment is true for a row or a text that prints on an adjustment only.
// isPrompt is true for the question of a warning. It asks the broker to check something, so it is off by default.
export type Row = { label: string; value: RowValue; isOff?: boolean; onAdjustment?: boolean; isPrompt?: boolean };

// - rows: a table of labels and values.
// - each: such a table for each row of a multi-page. The heading gets the number of the row. withEndorsements adds the endorsements
//   of the row, and needs a key column.
// - table: a table question. SchemeServe prints its columns with their headings, but not the text of the question. So heading has it.
//   prompts has the texts of its columns that ask the broker to check something. The table prints as a whole, so they print too.
// - case: a part that SchemeServe writes, such as the endorsements.
// - text: a notice. needsWording is true when text is only the subject, and a person must write the wording. subject stays when the
//   person writes the wording, so that Assist can still find the notice. pointsTo has the keys of the questions that the text is about.
//   When the document shows none of them, the text is out too. The text names the
//   section of these questions, so it changes with the name of the section.
export type Block =
  | { kind: "rows"; rows: Row[] }
  | { kind: "each"; table: string; heading: string; rows: Row[]; withEndorsements?: boolean; isOff?: boolean }
  | { kind: "table"; name: string; heading: string; isOff?: boolean; prompts?: readonly string[] }
  | { kind: "case"; item: CaseItem; isOff?: boolean }
  | { kind: "text"; text: string; needsWording: boolean; subject?: string; isOff?: boolean; onAdjustment?: boolean; pointsTo?: readonly string[] };

export type Section = { heading: string; blocks: Block[]; isOff?: boolean };
export type DocumentLayout = { title: string; sections: Section[] };

// The parts that are on. A section with nothing in it, or only a note for an adjustment, is out too. The file and the preview both use this.
export function shownLayout({ title, sections }: DocumentLayout): DocumentLayout {
  const shown = (block: Block): Block[] => {
    if (block.kind !== "rows" && block.isOff) return [];
    if (block.kind !== "rows" && block.kind !== "each") return [block];
    const rows = block.rows.filter(({ isOff }) => !isOff);
    return rows.length > 0 || (block.kind === "each" && block.withEndorsements) ? [{ ...block, rows }] : [];
  };
  const on = sections.filter(({ isOff }) => !isOff).map((section) => ({ ...section, blocks: section.blocks.flatMap(shown) }));
  const answers = new Set(on.flatMap(({ blocks }) => blocks).flatMap((block) => (block.kind === "each" && !block.withEndorsements ? block.rows : [])).flatMap(({ value }) => (value.kind === "answer" ? [answerKey(value.table, value.name)] : [])));
  const hasTarget = (block: Block) => block.kind !== "text" || block.pointsTo === undefined || block.pointsTo.some((key) => answers.has(key));
  return { title, sections: on.map((section) => ({ ...section, blocks: section.blocks.filter(hasTarget) })).filter(({ blocks }) => blocks.some((block) => block.kind !== "text" || !block.onAdjustment)) };
}

// The text of a block that points to a section, with the name that the section has now.
export const pointingText = (heading: string): string => `The covers of each item are in: ${heading}.`;

// A notice with no wording yet.
export const toWrite = (subject: string): Block => ({ kind: "text", text: subject, needsWording: true, subject });

// The key of each part, so that a choice of the person and a match of an item can name it. The label of Assist gives the key, and not the
// label of the person.
export const answerKey = (table: string | null, name: string) => (table === null ? name : `${table}.${name}`);
// Two pages can have one title, so the key of a section has its number among them.
export function sectionKeys(sections: readonly Section[]): string[] {
  const seen = new Map<string, number>();
  return sections.map(({ heading }) => {
    const count = (seen.get(heading) ?? 0) + 1;
    seen.set(heading, count);
    return `${heading}#${count}`;
  });
}
export function rowKey(section: string, { label, value }: Row): string {
  return `${section}/${value.kind === "answer" ? answerKey(value.table, value.name) : value.kind === "case" ? value.item : `${label}: ${value.text}`}`;
}
export function blockKey(section: string, block: Exclude<Block, { kind: "rows" }>): string {
  if (block.kind === "text") return `text:${block.subject ?? block.text}`;
  return `${section}/${block.kind === "table" ? block.name : block.kind === "case" ? block.item : `${block.withEndorsements ? "endorsements" : "table"}:${block.table}`}`;
}
