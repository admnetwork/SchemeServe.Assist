import { WORDING_NEEDED } from "../../bundle/wording-needed";
import { shownLayout, type Block, type DocumentLayout, type Row, type RowValue } from "./layout";
import { answerToken, caseToken, eachRow, escapeText, ONLY_ON_ADJUSTMENT, rowEndorsements, rowNumber, showUnless, wholeTable } from "./tokens";

// The file of a document template: a QSD file, which is HTML text with tokens. It is a part of a page. SchemeServe adds the page and its
// style sheet (HtmlWrapper.cs in SchemeServe.HtmlToPdfApi). Each style is on its element, as in the templates of real schemes.

// The mark of a notice that has no wording. It prints in the document, so that nobody sends the document by mistake. The import finds each
// place by it (bundle/template-text.ts).
export { WORDING_NEEDED };

const FONT = "font-family:Arial,sans-serif";
const CELL = "border:1px solid #cccccc;padding:4px;vertical-align:top;font-size:9pt";

function valueToken(value: RowValue): { print: string; emptyWhen: string | null } {
  if (value.kind === "text") return { print: escapeText(value.text), emptyWhen: null };
  if (value.kind === "case") return { print: caseToken(value.item), emptyWhen: null };
  const token = answerToken(value);
  // The code that makes the layout leaves out each question with no token.
  if (!token.ok) throw new Error("The layout holds a question that no document can print.");
  return token;
}

function rowHtml({ label, value, onAdjustment }: Row): string {
  const { print, emptyWhen } = valueToken(value);
  const hide = onAdjustment ? `;${ONLY_ON_ADJUSTMENT}` : emptyWhen === null ? "" : `;${showUnless(emptyWhen)}`;
  return `<tr style="page-break-inside:avoid${hide}"><td style="${CELL};width:45%">${escapeText(label)}</td><td style="${CELL}">${print}</td></tr>`;
}

const tableHtml = (rows: readonly Row[]) => ['<table style="width:100%;border-collapse:collapse">', ...rows.map(rowHtml), "</table>"].join("\n");

const headingHtml = (html: string) => `<h3 style="font-size:10pt">${html}</h3>`;

function blockHtml(block: Block): string {
  switch (block.kind) {
    case "rows":
      return tableHtml(block.rows);
    case "each":
      return eachRow(block.table, `${headingHtml(`${escapeText(block.heading)} ${rowNumber(block.table)}`)}\n${tableHtml(block.rows)}${block.withEndorsements ? `\n${rowEndorsements(block.table)}` : ""}`);
    case "table":
      return `${headingHtml(escapeText(block.heading))}\n${wholeTable(block.name)}`;
    case "case":
      return caseToken(block.item);
    case "text":
      return `<p style="font-size:9pt${block.onAdjustment ? `;${ONLY_ON_ADJUSTMENT}` : ""}">${block.needsWording ? `<strong>${WORDING_NEEDED}: ${escapeText(block.text)}</strong>` : escapeText(block.text)}</p>`;
  }
}

export function writeDocument(layout: DocumentLayout): string {
  const { title, sections } = shownLayout(layout);
  const parts = sections.flatMap(({ heading, blocks }) => [`<h2 style="font-size:12pt">${escapeText(heading)}</h2>`, ...blocks.map(blockHtml)]);
  return [`<div style="${FONT}">`, `<h1 style="font-size:16pt">${escapeText(title)}</h1>`, ...parts, "</div>", ""].join("\n");
}
