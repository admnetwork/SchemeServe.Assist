import type { AnswerField, CaseItem } from "./tokens";

// The layout of a document of a scheme (docs/specs/idea/build-documents-from-specification.md). It holds words and names only, and
// no HTML and no token. write.ts makes the file from it, and the preview draws the same data.

export type RowValue = ({ kind: "answer" } & AnswerField) | { kind: "case"; item: CaseItem };
export type Row = { label: string; value: RowValue };

// - rows: a table of labels and values.
// - each: such a table for each row of a multi-page. The heading gets the number of the row.
// - table: a table question. SchemeServe prints it with its headings.
// - text: a notice. needsWording is true when text is only the subject, and a person must write the wording.
export type Block =
  | { kind: "rows"; rows: Row[] }
  | { kind: "each"; table: string; heading: string; rows: Row[] }
  | { kind: "table"; name: string }
  | { kind: "text"; text: string; needsWording: boolean };

export type Section = { heading: string; blocks: Block[] };
export type DocumentLayout = { title: string; sections: Section[] };
