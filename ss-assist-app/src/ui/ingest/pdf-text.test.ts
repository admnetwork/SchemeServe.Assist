import { describe, expect, it } from "vitest";
import { FIXTURE, longPdf, presentationPdf, smallFormPdf } from "../../../test/pdf-fixture";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { readPdf, readPdfPages, TEXT_OPS, type PdfJsLib } from "./pdf-text";

// Slice 5 Task 18b: the browser reads a PDF with pdf.js. The tests run the legacy build of pdf.js in Node, on the
// synthetic presentation of test/pdf-fixture.ts. The text is a transcript (Nic, 2026-11-27): the lines in reading
// order, in layout mode, with each box as "[x]" or "[ ]" where it stands. The tests fold each run of spaces to one space,
// as quoteMatcher does.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;

async function presentation() {
  const result = await readPdf(new Blob([presentationPdf()]), legacy);
  if (!result.ok) throw new Error(`the fixture did not read: ${result.reason}`);
  return result;
}

function lines(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/\s+/g, " ").trim());
}

function mark(ticked: boolean): string {
  return ticked ? "[x]" : "[ ]";
}

describe("readPdf on the synthetic presentation", () => {
  it("writes each tick box in place, on the line of its option", async () => {
    const all = lines((await presentation()).text);
    for (const [option, ticked] of FIXTURE.declarations) {
      if (option.startsWith("Been declared")) continue;
      expect(all, option).toContain(`${option} ${mark(ticked)}`);
    }
    // The wrapped option has its box on its first line, which also holds a line of the label.
    const first = all.findIndex((line) => line.endsWith("Been declared bankrupt or insolvent, or been the [ ]"));
    expect(all[first]).toBe("apply to any proposer or Been declared bankrupt or insolvent, or been the [ ]");
    expect(all[first + 1]).toBe("partner: subject of a winding up order");
    for (const [option, ticked] of FIXTURE.risks) {
      if (option === "Fire alarm") expect(all).toContain(`${FIXTURE.riskLabel} Fire alarm ${mark(ticked)}`);
      else expect(all, option).toContain(`${option} ${mark(ticked)}`);
    }
  });

  it("keeps each label apart from its value by its column", async () => {
    const all = lines((await presentation()).text);
    expect(all).toContain(`Full Client Name ${FIXTURE.clientName}`);
    expect(all).toContain(`Contact Ref ${FIXTURE.contactRef}`);
    expect(all).toContain(`Company name: ${FIXTURE.companyName}`);
    expect(all).toContain(`Year business established (yyyy): ${FIXTURE.established}`);
    expect(all).toContain(`Number of employees: ${FIXTURE.employees}`);
    const [street, road, town, county, postcode] = FIXTURE.address;
    const at = all.indexOf(`${street}`);
    expect(all.slice(at, at + 5)).toEqual([`${street}`, `${road}`, `Address ${town}`, `${county}`, `${postcode}`]);
  });

  it("writes the lines of a wrapped label and its value in reading order", async () => {
    const all = lines((await presentation()).text);
    const at = all.indexOf("Turnover (next twelve months)");
    expect(all.slice(at, at + 3)).toEqual(["Turnover (next twelve months)", `${FIXTURE.turnover}`, "(£):"]);
    expect(all).toContain(FIXTURE.declarationLabel[0]);
  });

  it("writes each line of the table with its cells apart", async () => {
    const all = lines((await presentation()).text);
    const at = all.indexOf("Claim Reserve Recovery");
    expect(all.slice(at, at + 3)).toEqual(["Claim Reserve Recovery", "Date Cause Description Paid (£) Total (£)", "settled? (£) (£)"]);
    expect(all).toContain("14 Mar 2022 cellar, stock Yes 3,180.00 - - 3,180.00");
    expect(all).toContain("02 Oct 2023 Theft No - 1,250.00 - 1,250.00");
  });

  it("keeps the headings as plain text, with a marker line before each page", async () => {
    const all = lines((await presentation()).text);
    for (const heading of ["Client Details and General Information", "Insured Details", "Stock", FIXTURE.claimsHeading, "Declaration"]) {
      expect(all).toContain(heading);
    }
    expect(all.some((line) => line.startsWith("## "))).toBe(false);
    const markers = all.filter((line) => /^Page \d+$/.test(line));
    expect(markers).toEqual(["Page 1", "Page 2", "Page 3", "Page 4", "Page 5", "Page 6", "Page 7"]);
    expect(all[0]).toBe("Page 1");
  });

  it("marks a page with no text and a page with an unknown box glyph as not read, with a reason", async () => {
    const { text, unread } = await presentation();
    expect(unread).toEqual([
      { page: 4, reason: "no-text", detail: "The page has no text layer." },
      { page: 5, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+F071 in Wingdings-Regular." },
    ]);
    // The text of page 5 is not read.
    expect(text).not.toContain("Any other cover required");
    const all = lines(text);
    expect(all[all.indexOf("Page 4") + 1]).toBe("(Not read. The page has no text layer.)");
  });

  it("writes a Yes and No column table as its own lines, with each box in its column", async () => {
    const all = lines((await presentation()).text);
    expect(all).toContain("Yes No");
    for (const [question, answer] of FIXTURE.yesNo) expect(all).toContain(`${question} ${mark(answer === "Yes")} ${mark(answer === "No")}`);
  });

  it("writes inline boxes before their words: [x] Yes [ ] No", async () => {
    const all = lines((await presentation()).text);
    for (const [question, answer] of FIXTURE.inline) expect(all).toContain(`${question} ${mark(answer === "Yes")} Yes ${mark(answer === "No")} No`);
  });

  it("gets the operator list only of a page with text, for its font names", async () => {
    let operatorLists = 0;
    const counting = async (): Promise<PdfJsLib> => {
      const lib = await legacy();
      return {
        getDocument: (params) => {
          const task = lib.getDocument(params);
          const promise = task.promise.then((document) => ({
            numPages: document.numPages,
            getPage: async (number: number) => {
              const page = await document.getPage(number);
              return Object.assign(Object.create(page) as typeof page, {
                getOperatorList: () => {
                  operatorLists += 1;
                  return page.getOperatorList();
                },
                getTextContent: () => page.getTextContent(),
                cleanup: () => page.cleanup(),
              });
            },
          }));
          return { promise, destroy: () => task.destroy() };
        },
      };
    };
    const result = await readPdf(new Blob([presentationPdf()]), counting);
    expect(result.ok).toBe(true);
    // Seven pages, and page 4 has no text.
    expect(operatorLists).toBe(6);
  });

  it("keeps the full transform of each item, so that rotated or skewed text marks its page not read (probes 12, 12b, 12c)", async () => {
    const fonts: Record<string, string> = { f1: "Calibri", f2: "Arial-BoldMT", f3: "DejaVuSans" };
    const fake = (items: unknown[]): PdfJsLib => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getOperatorList: async () => ({}),
            getTextContent: async () => ({ items }),
            getAnnotations: async () => [],
            view: [0, 0, 612, 792],
            rotate: 0,
            commonObjs: { has: (id: string) => id in fonts, get: (id: string) => ({ name: fonts[id] }) },
            cleanup: () => undefined,
          }),
        }),
        destroy: async () => undefined,
      }),
    });
    const at = (str: string, transform: number[], fontName = "f1") => ({ str, transform, width: str.length * 5, height: 10, fontName });
    const upright = (x: number, y: number) => [10, 0, 0, 10, x, y];
    const turned = (x: number, y: number) => [0, 10, -10, 0, x, y];
    const layouts = [
      [at("Alarm", turned(100, 100), "f2"), at("\u2612", turned(100, 200), "f3"), at("Yes", turned(100, 212))],
      [at("Alarm", upright(40, 700), "f2"), at("\u2610", turned(200, 700), "f3"), at("Yes", upright(212, 700))],
      [at("Alarm", upright(40, 700), "f2"), at("\u2612", upright(200, 700), "f3"), at("Confidential draft", turned(210, 700))],
    ];
    for (const items of layouts) {
      const pages = await readPdfPages(fake(items), new Uint8Array());
      expect(pages[0]?.items.map((item) => item.transform)).toEqual(items.map((item) => item.transform));
      const result = await readPdf(new Blob(["%PDF"]), async () => fake(items));
      expect(result).toEqual({ ok: false, reason: "not-convertible", unread: [{ page: 1, reason: "rotated-text", detail: "The page has rotated or skewed text." }] });
    }
  });

  it("reads a page with /Rotate 90 and upright content in its true order", async () => {
    const result = await readPdf(new Blob([smallFormPdf({ rotate: 90 })]), legacy);
    if (!result.ok) throw new Error(result.reason);
    expect(lines(result.text)).toEqual(["Page 1", "Smoke alarms fitted [x] Yes"]);
  });

  it("marks a page with content rotated in the content stream as not read", async () => {
    const result = await readPdf(new Blob([smallFormPdf({ turned: true })]), legacy);
    expect(result).toEqual({ ok: false, reason: "not-convertible", unread: [{ page: 1, reason: "rotated-text", detail: "The page has rotated or skewed text." }] });
  });

  it("refuses a text over the limit, and never cuts it", async () => {
    const result = await readPdf(new Blob([longPdf(SUBMISSION_MAX_CHARACTERS)]), legacy);
    expect(result).toEqual({ ok: false, reason: "too-long" });
  });

  it("refuses a file that is not a PDF", async () => {
    const result = await readPdf(new Blob(["not a pdf"]), legacy);
    expect(result).toEqual({ ok: false, reason: "not-convertible" });
  });

  it("refuses a PDF with no page read, and keeps the list of pages not read for the vision fallback", async () => {
    const { pdfOf } = await import("../../../test/pdf-fixture");
    const result = await readPdf(new Blob([pdfOf([[], []])]), legacy);
    expect(result).toEqual({
      ok: false,
      reason: "not-convertible",
      unread: [
        { page: 1, reason: "no-text", detail: "The page has no text layer." },
        { page: 2, reason: "no-text", detail: "The page has no text layer." },
      ],
    });
  });

  it("gives its own reason when the PDF reader does not load", async () => {
    const result = await readPdf(new Blob([presentationPdf()]), () => Promise.reject(new Error("chunk load failed")));
    expect(result).toEqual({ ok: false, reason: "reader-unavailable" });
  });
});

// Slice 5 Task 18d: the values of the AcroForm fields of a page. pdf.js gives them only from page.getAnnotations(), not
// in the text of the page. The pages, the fields, and the values below are synthetic. No real form is in a fixture.
describe("readPdf with form fields", () => {
  type FakePage = { items: unknown[]; annotations?: unknown[]; rotate?: number; view?: number[] };
  const FONTS: Record<string, string> = { f1: "Helvetica" };
  const fakeLib = (pages: FakePage[], intents: (string | undefined)[] = []): PdfJsLib => ({
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: pages.length,
        getPage: async (number: number) => {
          const page = pages[number - 1]!;
          return {
            getOperatorList: async () => ({}),
            getTextContent: async () => ({ items: page.items }),
            getAnnotations: async (params?: { intent?: string }) => {
              intents.push(params?.intent);
              return page.annotations ?? [];
            },
            view: page.view ?? [0, 0, 612, 792],
            rotate: page.rotate ?? 0,
            commonObjs: { has: (id: string) => id in FONTS, get: (id: string) => ({ name: FONTS[id] }) },
            cleanup: () => undefined,
          };
        },
      }),
      destroy: async () => undefined,
    }),
  });
  const text = (str: string, x: number, y: number) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10, fontName: "f1" });
  const widget = (fields: Record<string, unknown>) => ({ annotationType: 20, subtype: "Widget", rotation: 0, hidden: false, ...fields });
  const textField = (value: string, rect: number[], more: Record<string, unknown> = {}) => widget({ fieldType: "Tx", fieldValue: value, rect, ...more });
  const checkBox = (value: string, rect: number[]) => widget({ fieldType: "Btn", checkBox: true, radioButton: false, pushButton: false, fieldValue: value, exportValue: "Yes", rect });
  const radio = (value: string, buttonValue: string, rect: number[]) =>
    widget({ fieldType: "Btn", checkBox: false, radioButton: true, pushButton: false, fieldValue: value, buttonValue, rect });
  const read = async (pages: FakePage[]) => {
    const result = await readPdf(new Blob(["%PDF"]), async () => fakeLib(pages));
    if (!result.ok) throw new Error(`the fake did not read: ${result.reason}`);
    return result;
  };

  it("writes a text field value beside its label, and asks pdf.js for the annotations of the display", async () => {
    const intents: (string | undefined)[] = [];
    const pages = [{ items: [text("Name of firm", 40, 700)], annotations: [textField("Synthetic Design Studio", [150, 698, 400, 714])] }];
    const result = await readPdf(new Blob(["%PDF"]), async () => fakeLib(pages, intents));
    if (!result.ok) throw new Error(result.reason);
    expect(lines(result.text)).toEqual(["Page 1", "Name of firm Synthetic Design Studio"]);
    expect(result.unread).toEqual([]);
    expect(intents).toEqual(["display"]);
  });

  it("writes a choice field by its display value", async () => {
    const field = widget({ fieldType: "Ch", combo: true, fieldValue: ["ARB"], options: [{ exportValue: "ARB", displayValue: "Synthetic Register" }], rect: [150, 698, 400, 714] });
    const result = await read([{ items: [text("Body", 40, 700)], annotations: [field] }]);
    expect(lines(result.text)).toEqual(["Page 1", "Body Synthetic Register"]);
  });

  it("writes a check box as ticked or empty at its place", async () => {
    const result = await read([
      {
        items: [text("Alarm fitted", 40, 701), text("Sprinklers fitted", 40, 661)],
        annotations: [checkBox("Yes", [300, 700, 310, 710]), checkBox("Off", [300, 660, 310, 670])],
      },
    ]);
    expect(lines(result.text)).toEqual(["Page 1", "Alarm fitted [x]", "Sprinklers fitted [ ]"]);
  });

  it("writes a radio group with the button of the group value ticked", async () => {
    const result = await read([
      {
        items: [text("Any claims", 40, 620), text("Yes", 222, 620), text("No", 282, 620)],
        annotations: [radio("No", "Yes", [200, 619, 210, 629]), radio("No", "No", [260, 619, 270, 629])],
      },
    ]);
    expect(lines(result.text)).toEqual(["Page 1", "Any claims [ ] Yes [x] No"]);
  });

  it("writes each line of a multi-line value as its own line, one under the other", async () => {
    const result = await read([
      { items: [text("Details", 40, 587), text("Next heading", 40, 520)], annotations: [textField("First line\r\nSecond line\nThird line", [150, 540, 400, 600], { multiLine: true })] },
    ]);
    expect(lines(result.text)).toEqual(["Page 1", "Details First line", "Second line", "Third line", "Next heading"]);
  });

  // pdf.js centres a single line in its rectangle, and starts multiple lines at the top, with the font size of /DA.
  it("places a value where pdf.js draws it, with the font size of the field", async () => {
    const da = (fontSize: number) => ({ defaultAppearanceData: { fontSize } });
    const result = await read([
      {
        items: [text("Name of firm", 40, 708.4), text("Description of work", 40, 652), text("Next heading", 40, 600)],
        annotations: [textField("Synthetic Studio", [150, 700, 400, 723], da(9)), textField("Line one\nLine two", [150, 610, 400, 662], { multiLine: true, ...da(9) })],
      },
    ]);
    expect(lines(result.text)).toEqual(["Page 1", "Name of firm Synthetic Studio", "Description of work Line one", "Line two", "Next heading"]);
  });

  it("marks a page as not read when the lines of a multi-line value do not fit in the field", async () => {
    const value = Array.from({ length: 8 }, (_, index) => `Line ${index + 1}`).join("\n");
    const result = await readPdf(new Blob(["%PDF"]), async () =>
      fakeLib([{ items: [text("Details", 40, 587)], annotations: [textField(value, [150, 560, 400, 600], { multiLine: true, defaultAppearanceData: { fontSize: 9 } })] }]),
    );
    expect(result).toMatchObject({ ok: false, unread: [{ page: 1, reason: "form-field" }] });
  });

  it("gives nothing for an empty field, a signature field, a push button, and a hidden field", async () => {
    const result = await read([
      {
        items: [text("Signed", 40, 700)],
        annotations: [
          textField("", [150, 698, 400, 714]),
          textField("   ", [150, 678, 400, 694]),
          widget({ fieldType: "Sig", fieldValue: null, rect: [150, 650, 400, 670] }),
          widget({ fieldType: "Btn", checkBox: false, radioButton: false, pushButton: true, fieldValue: null, rect: [150, 620, 200, 640] }),
          textField("Hidden value", [150, 600, 400, 614], { hidden: true }),
          widget({ subtype: "Link", annotationType: 2, rect: [150, 580, 400, 594] }),
        ],
      },
    ]);
    expect(lines(result.text)).toEqual(["Page 1", "Signed"]);
    expect(result.formFieldValues).toBe(0);
  });

  it("writes a value as text only, through the same character checks as page text", async () => {
    const markup = await read([{ items: [text("Notes", 40, 700)], annotations: [textField("<b>bold</b> & [link](x)", [150, 698, 400, 714])] }]);
    expect(lines(markup.text)).toEqual(["Page 1", "Notes <b>bold</b> & [link](x)"]);
    const result = await readPdf(new Blob(["%PDF"]), async () => fakeLib([{ items: [text("Notes", 40, 700)], annotations: [textField("□ maybe", [150, 698, 400, 714])] }]));
    expect(result).toMatchObject({ ok: false, unread: [{ page: 1, reason: "unknown-glyph" }] });
  });

  it("marks a page as not read when code cannot place a field value", async () => {
    const label = [text("Name of firm", 40, 700)];
    const cases: FakePage[] = [
      { items: label, annotations: [textField("Synthetic", [150, 698, 400, 714], { rotation: 90 })] },
      { items: label, annotations: [textField("Synthetic", [150, 698, 150, 714])] },
      { items: label, annotations: [textField("Synthetic", [150, 698, 400, 698])] },
      { items: label, annotations: [textField("Synthetic", [500, 698, 700, 714])] },
      { items: label, annotations: [textField("Synthetic", [150, 698, 400, 714])], rotate: 90 },
      { items: label, annotations: [checkBox("Yes", [300, -20, 310, -10])] },
      { items: label, annotations: [textField("Synthetic", [150, Number.NaN, 400, 714])] },
    ];
    for (const page of cases) {
      const result = await readPdf(new Blob(["%PDF"]), async () => fakeLib([page]));
      expect(result).toEqual({
        ok: false,
        reason: "not-convertible",
        unread: [{ page: 1, reason: "form-field", detail: "The page has a form field value that Assist cannot place." }],
      });
    }
  });

  it("does not refuse a page for a field with no value that code cannot place", async () => {
    const result = await read([{ items: [text("Name of firm", 40, 700)], annotations: [textField("", [150, 698, 400, 714], { rotation: 90 }), widget({ fieldType: "Sig", fieldValue: null, rect: [0, 0, 0, 0] })] }]);
    expect(lines(result.text)).toEqual(["Page 1", "Name of firm"]);
  });

  it("counts the field values of the pages read only", async () => {
    const result = await read([
      {
        items: [text("Name of firm", 40, 700), text("Alarm fitted", 40, 661), text("Sprinklers fitted", 40, 621)],
        annotations: [textField("Synthetic Design Studio", [150, 698, 400, 714]), checkBox("Yes", [300, 660, 310, 670]), checkBox("Off", [300, 620, 310, 630])],
      },
      { items: [text("Name of firm", 40, 700)], annotations: [textField("Synthetic", [150, 698, 400, 714], { rotation: 90 })] },
    ]);
    expect(result.formFieldValues).toBe(2);
    expect(result.unread.map((page) => page.reason)).toEqual(["form-field"]);
  });

  it("keeps a page with field values and no text layer as not read, so that no value stands without its label", async () => {
    const result = await read([
      { items: [text("Name of firm", 40, 700)], annotations: [textField("Synthetic Design Studio", [150, 698, 400, 714])] },
      { items: [], annotations: [textField("Synthetic value", [150, 698, 400, 714])] },
    ]);
    expect(result.unread).toEqual([{ page: 2, reason: "no-text", detail: "The page has no text layer." }]);
    expect(result.text).not.toContain("Synthetic value");
    expect(result.formFieldValues).toBe(1);
  });

  // Review of Task 18d. The fields, the values, and the labels are synthetic.
  describe("review fixes", () => {
    const refused = async (page: FakePage) => {
      const result = await readPdf(new Blob(["%PDF"]), async () => fakeLib([page]));
      expect(result).toEqual({ ok: false, reason: "not-convertible", unread: [{ page: 1, reason: "form-field", detail: "The page has a form field value that Assist cannot place." }] });
    };
    const label = [text("Limits", 40, 700)];

    it("C1 keeps a space between the values of two widgets that touch", async () => {
      const result = await read([
        { items: label, annotations: [textField("150000", [100, 698, 200, 714], { textAlignment: 2 }), textField("175000", [200, 698, 300, 714], { textAlignment: 0 })] },
      ]);
      expect(lines(result.text)).toEqual(["Page 1", "Limits 150000 175000"]);
    });

    it("C1 refuses the page when the values of two widgets overlap", async () => {
      await refused({ items: label, annotations: [textField("150000", [100, 698, 200, 714], { textAlignment: 2 }), textField("175000", [180, 698, 300, 714], { textAlignment: 0 })] });
    });

    it("R1 refuses the page when a value joins no printed line", async () => {
      await refused({ items: [text("Claims", 40, 712), text("Losses", 40, 700)], annotations: [textField("Synthetic", [150, 700, 300, 714])] });
    });

    // Second review: a value under its label, as on a form with the label above the field.
    it("R1 reads a value that stands under the printed line that owns it", async () => {
      const result = await read([
        { items: [text("Address of the firm", 40, 715), text("Next question", 40, 680)], annotations: [textField("Synthetic Street", [40, 700, 300, 712], { textContent: ["Synthetic Street"], textPosition: [2, 3], defaultAppearanceData: { fontSize: 10, fontName: "Helv" } })] },
      ]);
      expect(lines(result.text)).toEqual(["Page 1", "Address of the firm", "Synthetic Street", "Next question"]);
    });

    it("R2 places a value at the text position of its appearance when its text is the value", async () => {
      const result = await read([
        { items: [text("Name of firm", 40, 703.5)], annotations: [textField("Synthetic Studio", [150, 698, 400, 722], { defaultAppearanceData: { fontSize: 9, fontName: "Helv" }, textContent: ["Synthetic  Studio"], textPosition: [2, 5.5] })] },
      ]);
      expect(lines(result.text)).toEqual(["Page 1", "Name of firm Synthetic Studio"]);
    });

    // Second review: the appearance text is what the page shows, so Assist writes it, also when a Format action made it.
    it("R2 writes the appearance text when it differs from the value, also with a Format action", async () => {
      const actions = new Map([["Format", ["AFNumber_Format(2, 0, 0, 0, \"\", true);"]]]);
      const result = await read([
        { items: [text("Limit", 40, 700), text("Excess", 40, 670)], annotations: [
          textField("150000", [150, 696, 400, 714], { textContent: ["150,000.00"], textPosition: [2, 4], actions }),
          textField("0.15", [150, 666, 400, 684], { textContent: ["15%"], textPosition: [2, 4], actions: { Keystroke: ["AFPercent_Keystroke(0, 0);"] } }),
        ] },
      ]);
      expect(lines(result.text)).toEqual(["Page 1", "Limit 150,000.00", "Excess 15%"]);
      expect(result.formFieldValues).toBe(2);
    });

    it("R2 refuses the page when the appearance text has no finite position", async () => {
      await refused({ items: label, annotations: [textField("150000", [150, 698, 400, 714], { textContent: ["150,000.00"] })] });
      await refused({ items: label, annotations: [textField("150000", [150, 698, 400, 714], { textContent: ["150,000.00"], textPosition: [2, Number.NaN] })] });
    });

    it("R2 refuses the page when the field has a Format or Keystroke action and no appearance text", async () => {
      await refused({ items: label, annotations: [textField("150000", [150, 698, 400, 714], { actions: new Map([["Format", ["AFNumber_Format(2, 0, 0, 0, \"\", true);"]]]) })] });
      await refused({ items: label, annotations: [textField("150000", [150, 698, 400, 714], { actions: { Keystroke: ["AFNumber_Keystroke(2);"] } })] });
    });

    it("R3 refuses the page when the font of the value is a symbol font", async () => {
      for (const fontName of ["ZaDb", "ZapfDingbats", "Symbol", "Wingdings"]) {
        await refused({ items: label, annotations: [textField("4", [150, 698, 400, 714], { defaultAppearanceData: { fontSize: 9, fontName } })] });
      }
    });

    it("R4 places a value by the alignment of its field", async () => {
      const result = await read([{ items: [text("Sum", 40, 700)], annotations: [textField("1000", [150, 698, 400, 714], { textAlignment: 2 })] }]);
      const line = result.text.split("\n")[1]!;
      expect(line.trim().replace(/\s+/g, " ")).toBe("Sum 1000");
      expect(line.indexOf("1000")).toBeGreaterThan(60);
    });

    it("R4 refuses the page when the field covers printed text on the line of its value", async () => {
      await refused({ items: [text("Sum", 40, 700), text("£", 155, 700)], annotations: [textField("1000", [150, 698, 400, 714])] });
    });

    it("R5 removes each line break of a value in a field that is not multi-line", async () => {
      const result = await read([{ items: label, annotations: [textField("Line\nTwo\r\nThree", [150, 698, 400, 714])] }]);
      expect(lines(result.text)).toEqual(["Page 1", "Limits LineTwoThree"]);
    });

    it("O1 refuses a radio group with a value and not exactly one ticked button", async () => {
      const items = [text("Any claims", 40, 620), text("Yes", 222, 620), text("No", 282, 620)];
      const group = (fieldValue: string, values: [string, string]) => [
        radio(fieldValue, values[0], [200, 619, 210, 629]),
        radio(fieldValue, values[1], [260, 619, 270, 629]),
      ].map((field) => ({ ...field, fieldName: "Claims" }));
      await refused({ items, annotations: group("Maybe", ["Yes", "No"]) });
      await refused({ items, annotations: group("No", ["No", "No"]) });
      const off = await read([{ items, annotations: group("Off", ["Yes", "No"]) }]);
      expect(lines(off.text)).toEqual(["Page 1", "Any claims [ ] Yes [ ] No"]);
    });

    it("O2 removes control characters and bidi controls from a value", async () => {
      const result = await read([{ items: label, annotations: [textField("Syn\u0007the\u0085tic‮ Studio⁦", [150, 698, 400, 714])] }]);
      expect(lines(result.text)).toEqual(["Page 1", "Limits Synthetic Studio"]);
    });

    it("O3 refuses a list box, and reads a combo box", async () => {
      const field = (combo: boolean) => widget({ fieldType: "Ch", combo, fieldValue: ["A"], options: [{ exportValue: "A", displayValue: "Synthetic" }], rect: [150, 698, 400, 714] });
      await refused({ items: label, annotations: [field(false)] });
      expect(lines((await read([{ items: label, annotations: [field(true)] }])).text)).toEqual(["Page 1", "Limits Synthetic"]);
    });

    it("O4 sizes an automatic multi-line value by the rule of pdf.js", async () => {
      const pages = await readPdfPages(fakeLib([{ items: [text("Details", 40, 588)], annotations: [textField("One\nTwo\nThree", [150, 540, 400, 600], { multiLine: true })] }]), new Uint8Array());
      const values = pages[0]!.items.filter((item) => item.font === "Assist form field");
      // pdf.js: (60 - 2) / max(round(58 / 16.2), 3) / 1.35.
      for (const item of values) expect(item.height).toBeCloseTo(58 / 4 / 1.35, 2);
      expect(values.map((item) => item.y)).toEqual([600 - 1 - 58 / 4 / 1.35, 600 - 1 - 58 / 4 / 1.35 - 58 / 4, 600 - 1 - 58 / 4 / 1.35 - 2 * (58 / 4)].map((y) => expect.closeTo(y, 2)));
    });

    it("writes a value that is a ballot box glyph as a tick box, as page text", async () => {
      const result = await read([{ items: [text("Alarm", 40, 700)], annotations: [textField("☒", [150, 698, 400, 714])] }]);
      expect(lines(result.text)).toEqual(["Page 1", "Alarm [x]"]);
    });
  });
});

// Slice 5 Task 18e: invisible text. getTextContent of pdf.js gives text in render mode 3 (invisible) like visible text.
// The read marks an item invisible when the operator list of the page draws its font only in render mode 3 or 7. The
// operator lists below are synthetic.
describe("readPdfPages with invisible text", () => {
  const FONTS: Record<string, string> = { f1: "Helvetica", f2: "Hidden-Font" };
  const fakeLib = (fnArray: number[], argsArray: unknown[][], items: unknown[]): PdfJsLib => ({
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getOperatorList: async () => ({ fnArray, argsArray }),
          getTextContent: async () => ({ items }),
          getAnnotations: async () => [],
          view: [0, 0, 612, 792],
          rotate: 0,
          commonObjs: { has: (id: string) => id in FONTS, get: (id: string) => ({ name: FONTS[id] }) },
          cleanup: () => undefined,
        }),
      }),
      destroy: async () => undefined,
    }),
  });
  const text = (str: string, fontName: string) => ({ str, transform: [10, 0, 0, 10, 40, 700], width: str.length * 5, height: 10, fontName });
  const O = TEXT_OPS;
  const invisibleOf = async (fnArray: number[], argsArray: unknown[][]) => {
    const pages = await readPdfPages(fakeLib(fnArray, argsArray, [text("Shown", "f1"), text("Hidden", "f2")]), new Uint8Array());
    return pages[0]!.items.map((item) => item.invisible === true);
  };

  it("uses the operator numbers of pdf.js", async () => {
    const lib = (await legacy()) as unknown as { OPS: Record<string, number> };
    for (const [name, value] of Object.entries(TEXT_OPS)) expect(lib.OPS[name]).toBe(value);
  });

  it("marks the items of a font that the page draws only in render mode 3 or 7", async () => {
    const show = (font: string, mode: number): [number[], unknown[][]] => [[O.setFont, O.setTextRenderingMode, O.showText], [[font, 10], [mode], [[]]]];
    for (const mode of [3, 7]) {
      const [a, b] = [show("f1", 0), show("f2", mode)];
      expect(await invisibleOf([...a[0], ...b[0]], [...a[1], ...b[1]])).toEqual([false, true]);
    }
  });

  it("does not mark a font that the page draws also in a visible mode", async () => {
    const fn = [O.setFont, O.setTextRenderingMode, O.showText, O.setTextRenderingMode, O.showSpacedText];
    expect(await invisibleOf(fn, [["f2", 10], [3], [[]], [0], [[]]])).toEqual([false, false]);
  });

  it("restores the render mode after save and restore, and after a form XObject", async () => {
    const fn = [O.save, O.setTextRenderingMode, O.restore, O.setFont, O.showText, O.paintFormXObjectBegin, O.setTextRenderingMode, O.paintFormXObjectEnd, O.showText];
    expect(await invisibleOf(fn, [[], [3], [], ["f2", 10], [[]], [], [3], [], [[]]])).toEqual([false, false]);
  });

  it("does not count the text of an annotation appearance, which the page text does not hold", async () => {
    const fn = [O.setFont, O.setTextRenderingMode, O.showText, O.beginAnnotation, O.setTextRenderingMode, O.showText, O.endAnnotation];
    expect(await invisibleOf(fn, [["f2", 10], [3], [[]], [], [0], [[]], []])).toEqual([false, true]);
  });

  it("marks no item when the operator list has another form", async () => {
    const pages = await readPdfPages(fakeLib(undefined as never, undefined as never, [text("Hidden", "f2")]), new Uint8Array());
    expect(pages[0]!.items.map((item) => item.invisible === true)).toEqual([false]);
  });
});
