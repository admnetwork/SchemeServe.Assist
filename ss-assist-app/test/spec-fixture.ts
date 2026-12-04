import { strToU8, zipSync } from "fflate";
import { pdfOf } from "./pdf-fixture";

// A synthetic scheme specification (slice 11 Task 19), made in code. It holds made-up text only.
// The same content gives each form of the read: plain Markdown text, a DOCX, the Markdown that the convert route gives
// for a DOCX, and a PDF of two pages. The title line has no number. A numbered list under 2.2 is not a heading.

type Block = { heading?: string; level?: number; lines: string[]; list?: string[] };

export const SPEC_TITLE = "Synthetic Shop Scheme Specification";

const BLOCKS: Block[] = [
  { heading: SPEC_TITLE, level: 1, lines: ["A made-up specification for the tests of the specification read."] },
  { heading: "1. Purpose", level: 2, lines: ["This specification describes a made-up shop scheme.", "It is synthetic."] },
  { heading: "2. Scheme Overview", level: 2, lines: ["The scheme covers small shops in one territory."] },
  { heading: "2.1 Policy Details", level: 3, lines: ["The policy term is 12 months."] },
  {
    heading: "2.2 Property Schedule",
    level: 3,
    lines: ["The schedule asks these questions:"],
    list: ["1. Address of the premises", "2. Year built"],
  },
  { heading: "3. Cover Selection", level: 2, lines: ["Buildings cover is optional.", "Contents cover is optional."] },
  { heading: "4. Claims History", level: 2, lines: ["Give the claims of the last 5 years."] },
];

// The titles that the read must give for each form.
export const SPEC_TITLES = ["Start", "1. Purpose", "2. Scheme Overview", "2.1 Policy Details", "2.2 Property Schedule", "3. Cover Selection", "4. Claims History"];

// The specification as Markdown text, as a person can write it in a .txt or .md file.
export function specMarkdown(): string {
  return BLOCKS.map((block) => {
    const parts = [`${"#".repeat(block.level ?? 1)} ${block.heading}`, block.lines.join("\n")];
    if (block.list !== undefined) parts.push(block.list.join("\n"));
    return parts.join("\n\n");
  }).join("\n\n") + "\n";
}

// The forms of a converted DOCX that the read accepts. The convert route gives "# submission.docx", a blank line, and the
// text (captured on 2026-11-27 for a DOCX of one plain paragraph). The form of a Word heading in that text was not
// captured. So the tests cover three forms: a Markdown heading, a bold paragraph, and a plain paragraph.
export function specDocxData(form: "atx" | "bold" | "plain"): string {
  const body = BLOCKS.map((block) => {
    const heading = form === "atx" ? `${"#".repeat(block.level ?? 1)} ${block.heading}` : form === "bold" ? `**${block.heading}**` : block.heading;
    const parts = [heading, ...block.lines];
    if (block.list !== undefined) parts.push(...block.list);
    return parts.join("\n\n");
  }).join("\n\n");
  return `# submission.docx\n\n${body}`;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// The specification as a DOCX: each heading is a paragraph in the style Heading1, Heading2, or Heading3. The fake
// convert binding does not parse it. It gives the route real DOCX bytes.
export function specDocx(): Uint8Array<ArrayBuffer> {
  const paragraph = (text: string, style?: string) =>
    `<w:p>${style === undefined ? "" : `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  const body = BLOCKS.flatMap((block) => [paragraph(block.heading ?? "", `Heading${block.level ?? 1}`), ...block.lines.map((line) => paragraph(line)), ...(block.list ?? []).map((line) => paragraph(line))]).join("");
  return new Uint8Array(zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ),
  }));
}

type Draw = Parameters<typeof pdfOf>[0][number][number];

const LEFT = 56;
const LIST_LEFT = 74;
const TOP = 780;

// The specification as a PDF of two pages. Headings are bold at 14 points, the text is regular at 10 points, and the
// list is indented. Section 3 starts on page 2. Each page has a page number at its foot, in the left margin.
export function specPdf(): Uint8Array<ArrayBuffer> {
  const pages: Draw[][] = [[], []];
  let page = 0;
  let y = TOP;
  for (const block of BLOCKS) {
    if (block.heading === "3. Cover Selection") {
      page = 1;
      y = TOP;
    }
    pages[page]!.push({ font: "F2", size: block.level === 1 ? 16 : 14, x: LEFT, y, text: block.heading ?? "" });
    y -= 22;
    for (const line of block.lines) {
      pages[page]!.push({ font: "F1", size: 10, x: LEFT, y, text: line });
      y -= 14;
    }
    for (const line of block.list ?? []) {
      pages[page]!.push({ font: "F1", size: 10, x: LIST_LEFT, y, text: line });
      y -= 14;
    }
    y -= 10;
  }
  pages.forEach((draws, index) => draws.push({ font: "F1", size: 9, x: LEFT, y: 40, text: String(index + 1) }));
  return pdfOf(pages);
}
