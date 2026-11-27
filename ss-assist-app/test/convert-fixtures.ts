import { strToU8, zipSync } from "fflate";

// Tiny synthetic PDF and DOCX files for the convert tests (slice 5 Task 18). Code makes each file. Each holds synthetic
// text only. The fake binding does not parse them. They give the route and the drop real bytes of each kind.

export const SYNTHETIC_LINE = "Synthetic proposal for property owners insurance. Buildings sum insured: 100,000.";

// A one-page PDF 1.4 with one text line. The xref offsets are not exact, because no reader in the tests parses it.
export function syntheticPdf(): Uint8Array<ArrayBuffer> {
  const stream = `BT /F1 12 Tf 72 720 Td (${SYNTHETIC_LINE}) Tj ET`;
  const text = [
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${stream.length} >> stream`,
    stream,
    "endstream endobj",
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n");
  return new Uint8Array(strToU8(text));
}

// A DOCX: a zip with the content types, the package relation, and one document part with one paragraph.
export function syntheticDocx(): Uint8Array<ArrayBuffer> {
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
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body><w:p><w:r><w:t>${SYNTHETIC_LINE}</w:t></w:r></w:p></w:body></w:document>`,
    ),
  }));
}

// A fake of the toMarkdown method of the Workers AI binding. Each call takes the next scripted step and records the
// document that it got. A reply step returns its value. An error step throws its value.
export type FakeMarkdownCall = { name: string; type: string; bytes: Uint8Array; options: unknown };

export type FakeMarkdownStep = { reply: unknown } | { error: unknown };

export class FakeMarkdown {
  readonly calls: FakeMarkdownCall[] = [];
  private readonly steps: FakeMarkdownStep[];

  constructor(steps: FakeMarkdownStep[]) {
    this.steps = [...steps];
  }

  async run(): Promise<unknown> {
    throw new Error("FakeMarkdown: run() is not scripted.");
  }

  async toMarkdown(document: { name: string; blob: Blob }, options?: unknown): Promise<unknown> {
    const bytes = new Uint8Array(await document.blob.arrayBuffer());
    this.calls.push({ name: document.name, type: document.blob.type, bytes, options: structuredClone(options) });
    const step = this.steps.shift();
    if (step === undefined) throw new Error("FakeMarkdown: no scripted step is left.");
    if ("error" in step) throw step.error;
    return step.reply;
  }
}

// The ConversionResponse of a file that converted, as @cloudflare/workers-types gives it.
export function markdownReply(data: string, name = "submission.pdf", mimeType = "application/pdf") {
  return { id: "conversion-1", name, mimeType, format: "markdown", tokens: 20, data };
}

// The ConversionResponse of a file that did not convert.
export function markdownError(name = "submission.pdf", error = "Conversion failed.") {
  return { id: "conversion-1", name, mimeType: "application/pdf", format: "error", error };
}

// The data of each kind in the shape that env.AI.toMarkdown() gave on 2026-11-27, for four synthetic files made in
// code (a text PDF, a PDF of one image with no text layer, a text DOCX, and a DOCX of one image). The structure is
// copied. The text is synthetic. See the shape note in src/worker/routes/convert.ts.

// A PDF with pdf.metadata false: the file-name heading, "## Contents", and "### Page N" before the text of each page.
export function pdfData(pages: readonly string[]): string {
  return `# submission.pdf\n## Contents\n${pages.map((page, index) => `### Page ${index + 1}\n${page}\n\n`).join("")}`;
}

// A PDF with the default options: the same, with a "## Metadata" list after the file-name heading.
export function pdfDataWithMetadata(pages: readonly string[]): string {
  const metadata = "## Metadata\n- PDFFormatVersion=1.4\n- IsLinearized=false\n- IsAcroFormPresent=false\n- IsXFAPresent=false\n- IsCollectionPresent=false\n- IsSignaturesPresent=false\n\n\n\n";
  return pdfData(pages).replace("## Contents\n", `${metadata}## Contents\n`);
}

// A DOCX: the file-name heading, a blank line, and the text. An image gives "![]()".
export function docxData(text: string): string {
  return `# submission.docx\n\n${text}`;
}

// The data of a file with no text layer, as captured.
export const NO_TEXT_DATA = {
  pdf: "# submission.pdf\n## Contents\n### Page 1\n\n\n",
  pdfWithMetadata: pdfDataWithMetadata([""]),
  docx: "# submission.docx\n\n![]()",
} as const;
