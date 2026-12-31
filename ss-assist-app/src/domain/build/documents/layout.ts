import type { AnswerField, CaseItem } from "./tokens";

// The layout of a document of a scheme (docs/specs/idea/build-documents-from-specification.md). It holds words and names only, and
// no HTML and no token. write.ts makes the file from it, and the preview draws the same data.
//
// Assist gives a default, and the person can change it. A part with isOff is not in the file, and the review can switch it on.

export type RowValue = ({ kind: "answer" } & AnswerField) | { kind: "case"; item: CaseItem } | { kind: "text"; text: string };
// onAdjustment is true for a row or a text that prints on an adjustment only.
export type Row = { label: string; value: RowValue; isOff?: boolean; onAdjustment?: boolean };

// - rows: a table of labels and values.
// - each: such a table for each row of a multi-page. The heading gets the number of the row. withEndorsements adds the endorsements
//   of the row, and needs a key column.
// - table: a table question. SchemeServe prints its columns with their headings, but not the text of the question. So heading has it.
// - case: a part that SchemeServe writes, such as the endorsements.
// - text: a notice. needsWording is true when text is only the subject, and a person must write the wording. subject stays when the
//   person writes the wording, so that Assist can still find the notice.
export type Block =
  | { kind: "rows"; rows: Row[] }
  | { kind: "each"; table: string; heading: string; rows: Row[]; withEndorsements?: boolean }
  | { kind: "table"; name: string; heading: string }
  | { kind: "case"; item: CaseItem }
  | { kind: "text"; text: string; needsWording: boolean; subject?: string; isOff?: boolean; onAdjustment?: boolean };

export type Section = { heading: string; blocks: Block[]; isOff?: boolean };
export type DocumentLayout = { title: string; sections: Section[] };

// The parts that are on. A section with nothing in it, or only a note for an adjustment, is out too. The file and the preview both use this.
export function shownLayout({ title, sections }: DocumentLayout): DocumentLayout {
  const shown = (block: Block): Block[] => {
    if (block.kind === "text") return block.isOff ? [] : [block];
    if (block.kind !== "rows" && block.kind !== "each") return [block];
    const rows = block.rows.filter(({ isOff }) => !isOff);
    return rows.length > 0 || (block.kind === "each" && block.withEndorsements) ? [{ ...block, rows }] : [];
  };
  return { title, sections: sections.filter(({ isOff }) => !isOff).map((section) => ({ ...section, blocks: section.blocks.flatMap(shown) })).filter(({ blocks }) => blocks.some((block) => block.kind !== "text" || !block.onAdjustment)) };
}

// A notice with no wording yet.
export const toWrite = (subject: string): Block => ({ kind: "text", text: subject, needsWording: true, subject });
