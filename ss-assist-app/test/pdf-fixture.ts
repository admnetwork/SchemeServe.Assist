// A synthetic broker presentation as a PDF, made in code (slice 5 Task 18b). Nic approved it on 2026-11-27.
// It copies the layout of a real presentation, with made-up values only:
// - bold labels at x 42.5 and values at x 198.9 or 303, with a wrapped label and a multi-line address value
// - two tick lists with a "Yes" column, one of them across a page break
// - a claims table of 2 rows with wrapped cells and right-aligned numbers
// - section headings and a subtitle
// - a page with no text, and a page with a box glyph that the glyph map does not know
// The tick boxes use the fonts and the codes of the real file: Wingdings-Regular code 0x6F for an empty box, and
// Wingdings2,Bold code 0x54 for a ticked box. Each font has a ToUnicode map to the code points that pdf.js gave for the
// real file (U+F06F and U+F054). No font is embedded. pdf.js uses its own metrics for Calibri.

type Font = "F1" | "F2" | "F3" | "F4";

// The fonts of the page resources: Calibri, Calibri-Bold, Wingdings-Regular, and Wingdings2,Bold.
const REGULAR: Font = "F1";
const BOLD: Font = "F2";
const WINGDINGS: Font = "F3";
const WINGDINGS2: Font = "F4";

const EMPTY_BOX = 0x6f;
const TICKED_BOX = 0x54;
// Wingdings code 0x71 is a box shape that the glyph map does not know.
const UNKNOWN_BOX = 0x71;

// matrix is the a, b, c, d of the text matrix, for rotated text. The default is upright.
type Draw = { font: Font; size: number; x: number; y: number; text: string; matrix?: [number, number, number, number] };

// The advance widths of Helvetica, in 1/1000 of the font size, for the characters of the right-aligned numbers.
// pdf.js measures Calibri with the metrics of a standard font, so the right edges agree to within a point.
const NUMBER_WIDTHS: Record<string, number> = { ",": 278, ".": 278, "-": 333, " ": 278 };

function numberWidth(text: string, size: number): number {
  let width = 0;
  for (const char of text) width += NUMBER_WIDTHS[char] ?? 556;
  return (width * size) / 1000;
}

// A PDF string literal. ( ) and \ are escaped. A character over 0x7e is written as an octal escape of its code, which
// is the same byte in WinAnsiEncoding for the characters used here (the pound sign is 0xA3).
function literal(text: string): string {
  let out = "(";
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (char === "(" || char === ")" || char === "\\") out += `\\${char}`;
    else if (code > 0x7e) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += char;
  }
  return `${out})`;
}

function hex(code: number): string {
  return `<${code.toString(16).padStart(2, "0").toUpperCase()}>`;
}

function contentStream(draws: readonly Draw[]): string {
  return draws
    .map((draw) => {
      const shown = draw.font === WINGDINGS || draw.font === WINGDINGS2 ? hex(draw.text.charCodeAt(0)) : literal(draw.text);
      const [a, b, c, d] = draw.matrix ?? [1, 0, 0, 1];
      return `BT /${draw.font} ${draw.size} Tf ${a} ${b} ${c} ${d} ${draw.x.toFixed(2)} ${draw.y.toFixed(2)} Tm ${shown} Tj ET`;
    })
    .join("\n");
}

function toUnicode(pairs: readonly [number, number][]): string {
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange <00> <FF> endcodespacerange",
    `${pairs.length} beginbfchar`,
    ...pairs.map(([code, unicode]) => `${hex(code)} <${unicode.toString(16).toUpperCase().padStart(4, "0")}>`),
    "endbfchar",
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

function latin1Bytes(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index) & 0xff;
  return bytes;
}

// A PDF 1.4 file of the given pages, with exact xref offsets. Each page is 595 by 842 points. rotate gives the /Rotate
// of each page, by index.
export function pdfOf(pages: readonly (readonly Draw[])[], rotate: readonly number[] = []): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const stream = (dict: string, data: string) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;

  const catalog = add("");
  const pagesId = add("");
  const regular = add("<< /Type /Font /Subtype /TrueType /BaseFont /Calibri /Encoding /WinAnsiEncoding >>");
  const bold = add("<< /Type /Font /Subtype /TrueType /BaseFont /Calibri-Bold /Encoding /WinAnsiEncoding >>");
  const wingdingsMap = add(stream("", toUnicode([[EMPTY_BOX, 0xf06f], [UNKNOWN_BOX, 0xf071]])));
  const wingdingsDescriptor = add(
    "<< /Type /FontDescriptor /FontName /Wingdings-Regular /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>",
  );
  const wingdings = add(
    `<< /Type /Font /Subtype /TrueType /BaseFont /Wingdings-Regular /FirstChar ${EMPTY_BOX} /LastChar ${UNKNOWN_BOX} /Widths [890 890 890] /FontDescriptor ${wingdingsDescriptor} 0 R /ToUnicode ${wingdingsMap} 0 R >>`,
  );
  const wingdings2Map = add(stream("", toUnicode([[TICKED_BOX, 0xf054]])));
  const wingdings2Descriptor = add(
    "<< /Type /FontDescriptor /FontName /Wingdings2,Bold /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 120 >>",
  );
  const wingdings2 = add(
    `<< /Type /Font /Subtype /TrueType /BaseFont /Wingdings2,Bold /FirstChar ${TICKED_BOX} /LastChar ${TICKED_BOX} /Widths [890] /FontDescriptor ${wingdings2Descriptor} 0 R /ToUnicode ${wingdings2Map} 0 R >>`,
  );
  const resources = `<< /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R /F3 ${wingdings} 0 R /F4 ${wingdings2} 0 R >> >>`;

  const kids: number[] = [];
  pages.forEach((draws, index) => {
    const content = add(stream("", contentStream(draws)));
    const turn = rotate[index] === undefined ? "" : ` /Rotate ${rotate[index]}`;
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842]${turn} /Resources ${resources} /Contents ${content} 0 R >>`));
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let file = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(file.length);
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return latin1Bytes(file);
}

// The drawing helpers of the presentation layout.
const LABEL_X = 42.5;
const VALUE_X = 198.9;
const WIDE_VALUE_X = 303;
const BOX_X = 522.2;
const YES_X = 520.4;
const LINE = 12.2;
// An inline row "box Yes box No": the offset of a word after its box, and of the second box. A box glyph is narrower than
// "[x]", so the word stands 20 points after its box, as in a real form, and the transcript keeps each column.
const INLINE_WORD = 20;
const INLINE_BOX = 42;

const label = (text: string, y: number, size = 10): Draw => ({ font: BOLD, size, x: LABEL_X, y, text });
const value = (text: string, y: number, x = VALUE_X, size = 10): Draw => ({ font: REGULAR, size, x, y, text });
const heading = (text: string, y: number, size = 14): Draw => ({ font: BOLD, size, x: LABEL_X, y, text });
// A box sits 0.3 points under the baseline of its option, as in the real file.
const box = (ticked: boolean, y: number): Draw => ({
  font: ticked ? WINGDINGS2 : WINGDINGS,
  size: 12,
  x: BOX_X,
  y: y - 0.3,
  text: String.fromCharCode(ticked ? TICKED_BOX : EMPTY_BOX),
});
const yes = (y: number): Draw => ({ font: BOLD, size: 10, x: YES_X, y, text: "Yes" });
// A number whose right edge is at right.
const number = (text: string, right: number, y: number, font: Font = REGULAR): Draw => ({ font, size: 10, x: right - numberWidth(text, 10), y, text });

// The made-up values of the presentation. Tests read them to check the text.
export const FIXTURE = {
  clientName: "Synthetic Widget Co Ltd",
  address: ["Unit 4 Example Park", "Sample Road", "Testbury", "Mockshire", "ZZ1 1ZZ"],
  contactRef: "SYN-000123",
  companyName: "Synthetic Widget Co Ltd",
  established: "2011",
  turnover: "250,000",
  employees: "14",
  declarationLabel: ["Select any of the following that", "apply to any proposer or", "partner:"],
  declarations: [
    ["None", false],
    ["Been declared bankrupt or insolvent, or been the subject of a winding up order", false],
    ["Had a proposal refused or declined", false],
    ["Had an insurance cancelled", false],
    ["Had special terms imposed", true],
  ] as [string, boolean][],
  riskLabel: "Risk management features",
  risks: [
    ["None", false],
    ["CCTV", true],
    ["Fire alarm", true],
    ["Intruder alarm", false],
    ["Sprinklers", false],
  ] as [string, boolean][],
  yesNo: [
    ["Any claims in the last five years?", "No"],
    ["Is the building listed?", "Yes"],
    ["Any flat roofs?", "No"],
  ] as [string, "Yes" | "No"][],
  inline: [
    ["Smoke alarms fitted", "Yes"],
    ["Burglar alarm fitted", "No"],
  ] as [string, "Yes" | "No"][],
  claimsHeading: "Claims History [2 Claims]",
  claimsHeader: ["Date", "Cause", "Description", "Claim settled?", "Paid (£)", "Reserve (£)", "Recovery (£)", "Total (£)"],
  claims: [
    ["14 Mar 2022", "Escape of water", "Burst pipe in the cellar, stock damaged", "Yes", "3,180.00", "-", "-", "3,180.00"],
    ["02 Oct 2023", "Theft", "Break-in via rear door, till taken", "No", "-", "1,250.00", "-", "1,250.00"],
  ],
} as const;

// Page 1: client details, insured details, and the first tick list, which runs on to page 2.
function pageOne(): Draw[] {
  const [first, second, third] = FIXTURE.declarations;
  return [
    heading("Client Details and General Information", 760, 16),
    label("Full Client Name", 720),
    value(FIXTURE.clientName, 720),
    // The address: five value lines, with the label at the middle line.
    ...FIXTURE.address.map((line, index) => value(line, 690 - index * LINE)),
    label("Address", 690 - 2 * LINE),
    label("Contact Ref", 610),
    value(FIXTURE.contactRef, 610),
    heading("Insured Details", 575),
    label("Company name:", 550),
    value(FIXTURE.companyName, 550),
    label("Year business established (yyyy):", 529),
    value(FIXTURE.established, 529),
    // A wrapped label: two lines, with the value between them.
    label("Turnover (next twelve months)", 505),
    label("(£):", 505 - LINE),
    value(FIXTURE.turnover, 505 - LINE / 2),
    // The first tick list. The label wraps over three lines beside the options.
    yes(470),
    value(first[0], 452),
    box(first[1], 452),
    label("Select any of the following that", 441.4),
    value("Been declared bankrupt or insolvent, or been the", 432.2),
    label("apply to any proposer or", 429.2),
    value("subject of a winding up order", 420),
    // The box of the wrapped option is on its first line. A box on a line with no text makes the page not read.
    box(second[1], 432.2),
    label("partner:", 417),
    value(third[0], 399.4),
    box(third[1], 399.4),
  ];
}

// Page 2: the rest of the first tick list at the top, then the second tick list in the wide value column.
function pageTwo(): Draw[] {
  const [, , , fourth, fifth] = FIXTURE.declarations;
  const risks = FIXTURE.risks.map(([text, ticked], index): Draw[] => [value(text, 640 - index * 20.7, WIDE_VALUE_X), box(ticked, 640 - index * 20.7)]);
  return [
    value(fourth[0], 760),
    box(fourth[1], 760),
    value(fifth[0], 739.3),
    box(fifth[1], 739.3),
    yes(660),
    ...risks.flat(),
    label(FIXTURE.riskLabel, 640 - 2 * 20.7),
    label("Number of employees:", 520),
    value(FIXTURE.employees, 520, WIDE_VALUE_X),
    // A subtitle: larger, not bold.
    { font: REGULAR, size: 12, x: LABEL_X, y: 490, text: "Stock" },
    label("Sum insured (£)", 465),
    value("40,000", 465, WIDE_VALUE_X),
  ];
}

// Page 3: the claims table. Header cells and body cells wrap. The money columns are right-aligned.
function pageThree(): Draw[] {
  const left = [42.5, 111.9, 205.2, 292.1];
  const right = [385.3, 441.7, 496.5, 552.8];
  const header: Draw[] = [
    heading(FIXTURE.claimsHeading, 760),
    { font: BOLD, size: 10, x: left[0], y: 723.6, text: "Date" },
    { font: BOLD, size: 10, x: left[1], y: 723.6, text: "Cause" },
    { font: BOLD, size: 10, x: left[2], y: 723.6, text: "Description" },
    { font: BOLD, size: 10, x: left[3], y: 729.7, text: "Claim" },
    { font: BOLD, size: 10, x: left[3], y: 717.4, text: "settled?" },
    number("Paid (£)", right[0], 723.6, BOLD),
    number("Reserve", right[1], 729.7, BOLD),
    number("(£)", right[1], 717.4, BOLD),
    number("Recovery", right[2], 729.7, BOLD),
    number("(£)", right[2], 717.4, BOLD),
    number("Total (£)", right[3], 723.6, BOLD),
  ];
  // As in the real file, the first row starts 19.5 points under the header, and the second row 19 points under the
  // first.
  const rowOne = 686;
  const rowTwo = rowOne - 2 * LINE - 19 + LINE / 2;
  const rows: Draw[] = [
    value("14 Mar 2022", rowOne, left[0]),
    value("Escape of", rowOne + LINE / 2, left[1]),
    value("water", rowOne - LINE / 2, left[1]),
    value("Burst pipe in the", rowOne + LINE, left[2]),
    value("cellar, stock", rowOne, left[2]),
    value("damaged", rowOne - LINE, left[2]),
    value("Yes", rowOne, left[3]),
    number("3,180.00", right[0], rowOne),
    number("-", right[1], rowOne),
    number("-", right[2], rowOne),
    number("3,180.00", right[3], rowOne),
    value("02 Oct 2023", rowTwo, left[0]),
    value("Theft", rowTwo, left[1]),
    value("Break-in via rear", rowTwo + LINE / 2, left[2]),
    value("door, till taken", rowTwo - LINE / 2, left[2]),
    value("No", rowTwo, left[3]),
    number("-", right[0], rowTwo),
    number("1,250.00", right[1], rowTwo),
    number("-", right[2], rowTwo),
    number("1,250.00", right[3], rowTwo),
  ];
  return [...header, ...rows, heading("Declaration", 500), value("The proposer confirms the facts above.", 480, LABEL_X)];
}

// Page 5: a box that the glyph map does not know, beside an option.
function pageFive(): Draw[] {
  return [
    heading("Extra questions", 760),
    label("Any other cover required?", 720),
    value("Yes", 720),
    { font: WINGDINGS, size: 12, x: BOX_X, y: 719.7, text: String.fromCharCode(UNKNOWN_BOX) },
  ];
}

// Page 6: separate Yes and No box columns, as UK proposal forms often have. Each row has one tick.
function pageSix(): Draw[] {
  const yesX = 480.4;
  const noX = YES_X;
  const rows = FIXTURE.yesNo.map(([question, answer], index): Draw[] => {
    const y = 720 - index * 20.7;
    return [
      label(question, y),
      { ...box(answer === "Yes", y), x: yesX + 1.8 },
      { ...box(answer === "No", y), x: noX + 1.8 },
    ];
  });
  return [
    heading("Further questions", 760),
    { font: BOLD, size: 10, x: yesX, y: 740, text: "Yes" },
    { font: BOLD, size: 10, x: noX + 2.6, y: 740, text: "No" },
    ...rows.flat(),
  ];
}

// Page 7: each box inline, before its own word: "box Yes box No", with word spaces between them.
function pageSeven(): Draw[] {
  return FIXTURE.inline.flatMap(([question, answer], index): Draw[] => {
    const y = 760 - index * 21;
    return [
      label(question, y),
      { ...box(answer === "Yes", y), x: VALUE_X },
      value("Yes", y, VALUE_X + INLINE_WORD),
      { ...box(answer === "No", y), x: VALUE_X + INLINE_BOX },
      value("No", y, VALUE_X + INLINE_BOX + INLINE_WORD),
    ];
  });
}

// The presentation: pages 1 to 3 with text, page 4 with no text, page 5 with the unknown box, page 6 with Yes and No
// columns, and page 7 with inline boxes.
export function presentationPdf(): Uint8Array<ArrayBuffer> {
  return pdfOf([pageOne(), pageTwo(), pageThree(), [], pageFive(), pageSix(), pageSeven()]);
}

// A PDF whose text has more than limit characters. Each page has 150 lines of the same made-up words in 4 point text.
// Each line fits in the page, because pdf.js gives no text outside the page.
export function longPdf(limit: number): Uint8Array<ArrayBuffer> {
  const line = "synthetic filler words ".repeat(10).trim();
  const page = Array.from({ length: 150 }, (_, index) => value(line, 800 - index * 5, LABEL_X, 4));
  const count = Math.ceil(limit / (150 * line.length)) + 1;
  return pdfOf(Array.from({ length: count }, () => page));
}

// The E3 transcript case s7 (eval/e3/submissions/s7-pdf-transcript-proposal.md): one page of a synthetic proposal form,
// with a Yes and No column table and inline "box Yes box No" rows. eval/e3/transcript.test.ts checks that the
// submission file is the transcript of this PDF.
export const E3_PROPOSAL = {
  rows: [
    ["Proposer", "Hallowmere Estates Ltd"],
    ["Period of insurance", "1 March 2027 to 28 February 2028"],
  ] as [string, string][],
  inline: [
    ["Rollover agreement", "No"],
    ["Intruder alarm", "Yes"],
    ["CCTV", "No"],
  ] as [string, "Yes" | "No"][],
  columns: [
    ["Any losses in the last 5 years", "No"],
    ["Listed building", "No"],
    ["Any flat roof of felt on timber", "Yes"],
    ["Proposal refused or declined", "No"],
  ] as [string, "Yes" | "No"][],
} as const;

export function e3ProposalPdf(): Uint8Array<ArrayBuffer> {
  const inline = (question: string, answer: "Yes" | "No", y: number): Draw[] => [
    label(question, y),
    { ...box(answer === "Yes", y), x: VALUE_X },
    value("Yes", y, VALUE_X + INLINE_WORD),
    { ...box(answer === "No", y), x: VALUE_X + INLINE_BOX },
    value("No", y, VALUE_X + INLINE_BOX + INLINE_WORD),
  ];
  const draws: Draw[] = [
    heading("Proposal Form: Property Owners", 780),
    value("Synthetic test case. Every name, figure and date is made up.", 762, LABEL_X),
    ...E3_PROPOSAL.rows.flatMap(([question, answer], index) => [label(question, 735 - index * 18), value(answer, 735 - index * 18)]),
    ...inline(E3_PROPOSAL.inline[0][0], E3_PROPOSAL.inline[0][1], 699),
    heading("Declarations", 670, 12),
    label("Statement", 650),
    { font: BOLD, size: 10, x: 480.4, y: 650, text: "Yes" },
    { font: BOLD, size: 10, x: YES_X + 2.6, y: 650, text: "No" },
    ...E3_PROPOSAL.columns.flatMap(([question, answer], index): Draw[] => {
      const y = 632 - index * 18;
      return [value(question, y, LABEL_X), { ...box(answer === "Yes", y), x: 482.2 }, { ...box(answer === "No", y), x: BOX_X }];
    }),
    heading("Security", 540, 12),
    ...E3_PROPOSAL.inline.slice(1).flatMap(([question, answer], index) => inline(question, answer, 520 - index * 18)),
  ];
  return pdfOf([draws]);
}

// A short form for the rotation tests: a label, an inline ticked box, and its word. turned draws each item rotated
// 90 degrees in the content stream, as a landscape page that a tool turned.
export function smallFormPdf(options: { rotate?: number; turned?: boolean } = {}): Uint8Array<ArrayBuffer> {
  const matrix: [number, number, number, number] | undefined = options.turned ? [0, 1, -1, 0] : undefined;
  const at = (draw: Draw): Draw => (matrix === undefined ? draw : { ...draw, matrix });
  const draws = [label("Smoke alarms fitted", 700), { ...box(true, 700), x: VALUE_X }, value("Yes", 700, VALUE_X + INLINE_WORD)].map(at);
  return pdfOf([draws], options.rotate === undefined ? [] : [options.rotate]);
}
