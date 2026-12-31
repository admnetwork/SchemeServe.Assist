import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { col, q } from "../../../../test/property-owners-set";
import { checkFile } from "./check";
import type { DocumentLayout } from "./layout";
import { WORDING_NEEDED, writeDocument } from "./write";

// The QSD writer and the check of its file. All values are synthetic.

const set = {
  ...validSet(),
  questionPages: [{ ...validSet().questionPages[0]!, questions: [q("Roof", "DropDown"), q("Name", "Text"), q("Val", "Money"), q("Start", "DatePicker"), q("Home", "Address"), q("Kennels", "MultiPage", { columns: [col("Site", "Address"), col("Value", "Money")] }), q("Claims", "TableControl", { columns: [col("Amount", "Money")] })] }],
};
const layout: DocumentLayout = {
  title: "Statement & facts",
  sections: [
    { heading: "Kennel [A]", blocks: [{ kind: "rows", rows: [{ label: "Roof ##", value: { kind: "answer", table: null, name: "Roof", controlType: "DropDown" } }, { label: "Broker", value: { kind: "case", item: "broker" } }] }] },
    { heading: "Each kennel", blocks: [{ kind: "each", table: "Kennels", heading: "Kennel", rows: [{ label: "Value", value: { kind: "answer", table: "Kennels", name: "Value", controlType: "Money" } }] }] },
    { heading: "Claims", blocks: [{ kind: "table", name: "Claims", heading: "Claims <5> years" }] },
    { heading: "Notice", blocks: [{ kind: "text", text: "Tell the insurer.", needsWording: false }, { kind: "text", text: "Duty", needsWording: true }] },
  ],
};
const file = writeDocument(layout);
const kinds = (html: string) => checkFile(html, set).map(({ kind }) => kind);

describe("writeDocument", () => {
  it("writes part of a page, because SchemeServe adds the page and its styles", () => {
    expect(file).not.toMatch(/<html|<!doctype|<body/i);
    expect(file).toContain("Statement &amp; facts</h1>");
    expect(file).toContain("Kennel &#91;A&#93;</h2>");
    expect(file).toContain("Roof &#35;&#35;</td>");
  });

  it("hides the row of an empty answer, and shows a row of the case always", () => {
    const rowOf = (token: string) => file.split("\n").find((line) => line.includes(`>${token}<`));
    expect(rowOf("##[Roof_Value]##")).toContain("display:##IF([Roof_Value]='','none','')##");
    expect(rowOf("##[Agent.Name]##")).not.toContain("display:");
  });

  it("puts the block around a complete table, because the editor of SchemeServe moves a marker between rows", () => {
    expect(file).toMatch(/\[GroupBy Field="Kennels"\]\n<h3[^\n]*Kennel ##\[Kennels_RowNumber\]##<\/h3>\n<table[\s\S]*?<\/table>\n\[\/GroupBy\]/);
  });

  it("puts the text of the question above a table, because SchemeServe prints the columns only", () => {
    expect(file).toMatch(/<h3[^>]*>Claims &lt;5&gt; years<\/h3>\n\[Claims\]/);
  });

  it("hides the heading of a block and a notice from the token engine and from HTML", () => {
    const evil = '<b>[SchemeName]</b> ## "x"';
    const html = writeDocument({ title: evil, sections: [{ heading: evil, blocks: [{ kind: "each", table: "Kennels", heading: evil, rows: [{ label: "Row", value: { kind: "text", text: "a" } }] }, { kind: "table", name: "Claims", heading: evil }, { kind: "text", text: evil, needsWording: true }, { kind: "text", text: evil, needsWording: false }] }] });
    expect(html.split("&lt;b&gt;&#91;SchemeName&#93;&lt;/b&gt; &#35;&#35; &quot;x&quot;")).toHaveLength(7);
    expect(html).not.toContain("<b>");
    expect(checkFile(html, set)).toEqual([]);
  });

  it("prints the mark on a notice that has no wording", () => {
    expect(file.split(WORDING_NEEDED)).toHaveLength(2);
    expect(file).toContain(`${WORDING_NEEDED}: Duty`);
  });
});

describe("the parts of the schedule", () => {
  const write = (...blocks: DocumentLayout["sections"][number]["blocks"]) => writeDocument({ title: "T", sections: [{ heading: "H", blocks }] });

  it("leaves out a section and a row that are off", () => {
    const off = writeDocument({ title: "T", sections: [{ heading: "Gone", isOff: true, blocks: [] }, { heading: "Here", blocks: [{ kind: "rows", rows: [{ label: "Lost", isOff: true, value: { kind: "text", text: "a" } }, { label: "Kept", value: { kind: "text", text: "GBP [250]" } }] }] }] });
    expect(off).not.toMatch(/Gone|Lost/);
    expect(off).toContain("GBP &#91;250&#93;</td>");
  });

  it("shows a row and a text of an adjustment only on an adjustment", () => {
    const html = write({ kind: "rows", rows: [{ label: "Date", onAdjustment: true, value: { kind: "case", item: "effective" } }] }, { kind: "text", text: "The change", needsWording: false, onAdjustment: true });
    expect(html.split("display:##IF([Record.Type]='Adjustment','','none')##")).toHaveLength(3);
    expect(checkFile(html, set)).toEqual([]);
  });

  it("prints the endorsements of a row inside its block", () => {
    const keyed = { ...set, questionPages: [{ ...set.questionPages[0]!, questions: [q("Kennels", "MultiPage", { columns: [col("Site", "Address", { key: true })] })] }] };
    const html = write({ kind: "each", table: "Kennels", heading: "Kennel", rows: [], withEndorsements: true });
    expect(html).toMatch(/\[GroupBy Field="Kennels"\][\s\S]*\[Underwriting\.Memorandum\.Kennels\][\s\S]*\[\/GroupBy\]/);
    expect(checkFile(html, keyed)).toEqual([]);
    // SchemeServe prints nothing for a table with no key column.
    const noKey = { ...set, questionPages: [{ ...set.questionPages[0]!, questions: [q("Kennels", "MultiPage", { columns: [col("Site", "Address", { key: false })] })] }] };
    expect(checkFile(html, noKey)).toEqual([{ kind: "wrong-form", source: "[Underwriting.Memorandum.Kennels]" }]);
    expect(kinds("[Underwriting.Memorandum.Kennels]")).toEqual(["not-in-block"]);
  });
});

describe("checkFile", () => {
  it("accepts the file of the writer", () => {
    expect(checkFile(file, set)).toEqual([]);
  });

  it.each([
    ["a question that is not in the set", "<p>##[Rooff_Value]##</p>", "unknown-name"],
    ["a plain token that is not in the set", "<p>[Rooff]</p>", "unknown-name"],
    ["text with no protection", "<p>Cover [optional]</p>", "unknown-name"],
    ["a column outside its block", '<p>##[Policy_Kennels_Value_Cover].ToString("C2")##</p>', "not-in-block"],
    ["a column in the block of another table", '[GroupBy Field="Claims"]##[Kennels_Value_Cover].ToString("C2")##[/GroupBy]', "not-in-block"],
    ["a block of a question that is no table", '[GroupBy Field="Roof"]<p></p>[/GroupBy]', "block-table"],
    ["a money form on a choice", '<p>##[Roof_Cover].ToString("C2")##</p>', "wrong-form"],
    ["a date form on a text", '<p>##[Name_DateValue].ToString("dd MMMM yyyy")##</p>', "wrong-form"],
    ["an address with no part", '[GroupBy Field="Kennels"]##[Kennels_Site_Value]##[/GroupBy]', "wrong-form"],
    ["a table in a formula", "<p>##[Claims_Value]##</p>", "wrong-form"],
    ["a formula with no end", "<p>##[Roof_Value]</p>", "open-formula"],
    ["a token on two lines", "<p>[Na\nme]</p>", "unknown-name"],
    ["a row number outside its block", "<p>##[Kennels_RowNumber]##</p>", "not-in-block"],
    ["a row number in another block", '[GroupBy Field="Claims"]##[Kennels_RowNumber]##[/GroupBy]', "not-in-block"],
    ["a value of the whole policy that is not money", "<p>##[Policy_Roof_Value]##</p>", "unknown-name"],
    ["a money format on a choice", '<p>##[Roof_Value].ToString("C2")##</p>', "wrong-form"],
    ["an unknown format", '<p>##[Policy_Val_Cover].ToString("garbage")##</p>', "wrong-form"],
    ["a date format on money", '<p>##[Policy_Val_Cover].ToString("dd MMMM yyyy")##</p>', "wrong-form"],
    ["a money format on a date", '<p>##[Start_DateValue].ToString("C2")##</p>', "wrong-form"],
    ["a date with no format", "<p>##[Start_DateValue]##</p>", "wrong-form"],
    ["money with no format", "<p>##[Policy_Val_Cover]##</p>", "wrong-form"],
    ["money as text", "<p>##[Val_Value]##</p>", "wrong-form"],
    ["a date as text", "<p>##[Start_Value]##</p>", "wrong-form"],
    ["a condition on a money value", "<p>##IF([Val_Cover]='','none','')##</p>", "wrong-form"],
    ["a condition that hides nothing", `<p style="display:##IF([Roof_Value]='','non','')##"></p>`, "wrong-form"],
    ["a condition that is the wrong way round", `<p style="display:##IF([Roof_Value]='','','none')##"></p>`, "wrong-form"],
    ["a plain token in a formula", "<p>##[Roof]##</p>", "wrong-form"],
    ["a plain token of a choice", "<p>[Roof]</p>", "wrong-form"],
    ["a money form of a part of an address", '<p>##[Home_County_Cover].ToString("C2")##</p>', "wrong-form"],
    ["a part of an address with no form", "<p>[Home_County]</p>", "wrong-form"],
    ["a whole address", "<p>[Home]</p>", "wrong-form"],
    ["a table as money", '<p>##[Claims_Cover].ToString("C2")##</p>', "wrong-form"],
    ["a fact of the case in the wrong form", "<p>##[SchemeName]##</p>", "wrong-form"],
    ["an object with no formula", "<p>[Agent.Name]</p>", "wrong-form"],
    ["the premium with no format", "<p>##[TotalPremium_Result]##</p>", "wrong-form"],
    ["a row number with a format", '[GroupBy Field="Kennels"]##[Kennels_RowNumber].ToString("C2")##[/GroupBy]', "wrong-form"],
  ])("refuses %s", (_, html, kind) => {
    expect(kinds(html)).toContain(kind);
  });

  it("names the token in the fault", () => {
    expect(checkFile("<p>##[Rooff_Value]##</p>", set)).toEqual([{ kind: "unknown-name", source: "[Rooff_Value]" }]);
  });

  it("leaves out a text that is off, and a section with nothing in it", () => {
    const text = { kind: "text", text: "Notice", needsWording: false, isOff: true } as const;
    const row = { label: "Row", value: { kind: "text", text: "Value" }, isOff: true } as const;
    const file = writeDocument({ title: "T", sections: [{ heading: "Notices", blocks: [text] }, { heading: "Rows", blocks: [{ kind: "rows", rows: [row] }] }, { heading: "Block", blocks: [{ kind: "each", table: "Prop", heading: "Property", rows: [row] }] }] });
    expect(file).not.toMatch(/<h[23]|<table|GroupBy/);
  });
});
