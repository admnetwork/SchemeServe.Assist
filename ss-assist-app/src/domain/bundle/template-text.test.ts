import { describe, expect, it } from "vitest";
import { renamedInTemplate, templateWordings } from "./template-text";
import { templateRecord } from "./templates";

// The texts of a QSD template that the import must name. Synthetic values only.

const template = (html: string, type = "QSD") =>
  templateRecord({ documentTemplateId: 1, record: { name: "Schedule", type }, file: { fileExtension: type.toLowerCase(), bytes: new TextEncoder().encode(html) } });

describe("templateWordings", () => {
  it("names each place with no wording, with its section, as a person reads it", () => {
    const html = '<h2 style="a">Notices &amp; terms</h2><p><strong>Wording needed: claims &#91;24 h&#93;</strong></p><p>Done.</p><h2>Limits</h2><p><strong>Wording needed: Limits</strong></p>';
    expect(templateWordings(template(html))).toEqual([{ section: "Notices & terms", subject: "claims [24 h]" }, { section: "Limits", subject: "Limits" }]);
  });

  it("gives none for a complete file, another type, and another record", () => {
    expect(templateWordings(template("<h2>Notices</h2><p>Tell us.</p>"))).toEqual([]);
    expect(templateWordings(template("Wording needed: x", "DOCX"))).toEqual([]);
    expect(templateWordings({ unit: { kind: "rule", sourceId: 1 }, sourceIds: [], body: {} })).toEqual([]);
  });
});

describe("renamedInTemplate", () => {
  it("names each question that gets another name and that the file prints", () => {
    const file = template("[Name_Value] [GroupBy Field=\"Prop\"] x [/GroupBy] [Surname_Value]");
    expect(renamedInTemplate(file, { Name: "Name2", Prop: "Prop2", Other: "Other2", Sur: "Sur2" })).toEqual(["Name", "Prop"]);
  });

  it.each(["[Limit]", "[limit]", '##[Policy_Limit_Cover].ToString("N2")##', "[Underwriting.Memorandum.Limit]", "[GroupBy Field='Limit']", "[Limit_RowNumber]", "##[Limit_DateValue]##"])("finds the name in %s", (html) => {
    expect(renamedInTemplate(template(html), { Limit: "LimitNew" })).toEqual(["Limit"]);
  });

  it.each(["[Limit_Old]", "[Policy_Limit_Old_Cover]", "[LimitValue]", "Limit", "[Old_Limit]"])("does not find it in %s", (html) => {
    expect(renamedInTemplate(template(html), { Limit: "LimitNew" })).toEqual([]);
  });
});
