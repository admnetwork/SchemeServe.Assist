import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import type { Rule, RuleParameter } from "../rules/types";
import {
  findSystemIdReferences,
  REMOVED_BY_TASK,
  templateFileTexts,
  type OutsideReads,
  type PlaceRead,
  type SystemIdReference,
} from "./system-id-references";

// The reference finder of slice 15 Task 3. Spec: docs/specs/doing/slice-15-system-id-change.md, "References".
// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 3 and the "Tokens" decision. All names are synthetic.

// Page 1: a Text question Alpha, a Text question Alpha_Notes, a MultiPage Premises with the columns Address and Floor,
// a DvlaLookup Vehicle, and a Text question Bravo.
function referenceSet(): QuestionSet {
  return setWithPages([
    question("Alpha", "Text"),
    question("Alpha_Notes", "Text"),
    question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]),
    question("Vehicle", "DvlaLookup"),
    question("Bravo", "Text"),
  ]);
}

function read<T>(records: readonly T[]): PlaceRead<T> {
  return { status: "read", records };
}

function noReads(): OutsideReads {
  return {
    rules: read([]),
    ratings: read([]),
    endorsements: read([]),
    emailTemplates: read([]),
    documentTemplates: read([]),
  };
}

function parameter(name: string, value: string, id = 1): RuleParameter {
  return { parameterValueId: id, name, value };
}

function rule(ruleId: number, conditions: RuleParameter[][], actions: RuleParameter[][] = [], testValue: string | null = null): Rule {
  return {
    ruleId,
    schemeId: 1,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: null,
    caseRecordStatus: null,
    masterAccountId: 7,
    conditions: conditions.map((parameters, index) => ({
      conditionId: ruleId * 10 + index,
      conditionTypeId: 1,
      conditionTypeName: "Get Answer",
      operator: { known: true, name: "Equal_To" },
      testValue,
      parameters,
    })),
    actions: actions.map((parameters, index) => ({ actionId: ruleId * 10 + index, actionTypeId: 2, actionTypeName: "Set Answer", parameters })),
  };
}

function endorsement(endorsementLibId: number, body: string, title: string | null = "Synthetic clause") {
  return { endorsementLibId, title, body };
}

function texts(references: readonly SystemIdReference[]): string[] {
  return references.map((reference) => reference.text);
}

function find(systemIds: readonly string[], reads: Partial<OutsideReads>, set = referenceSet()) {
  return findSystemIdReferences(set, systemIds, { ...noReads(), ...reads });
}

describe("findSystemIdReferences: rules", () => {
  it("finds the name parameters of a condition and an action, with no regard to case", () => {
    const rules = [rule(30, [[parameter("QuestionName", "Alpha")], [parameter("QuestionName1", "alpha"), parameter("QuestionName2", "Bravo")]], [[parameter("QuestionName", "Alpha")]])];
    const result = find(["Alpha"], { rules: read(rules) });
    expect(result.references).toEqual([
      { place: "rules", recordId: 30, field: "condition 300, QuestionName", systemId: "Alpha", text: "Alpha" },
      { place: "rules", recordId: 30, field: "condition 301, QuestionName1", systemId: "Alpha", text: "alpha" },
      { place: "rules", recordId: 30, field: "action 300, QuestionName", systemId: "Alpha", text: "Alpha" },
    ]);
  });

  it("finds a column by QuestionName and ColumnName", () => {
    const rules = [rule(31, [[parameter("QuestionName", "Premises"), parameter("ColumnName", "Floor")], [parameter("QuestionName", "Premises"), parameter("ColumnName", "Address")]])];
    const result = find(["Premises_Floor"], { rules: read(rules) });
    expect(result.references).toEqual([{ place: "rules", recordId: 31, field: "condition 310, ColumnName", systemId: "Premises_Floor", text: "Floor" }]);
  });

  it("finds a plain name in a test value and in a parameter that holds no name", () => {
    const rules = [rule(33, [[parameter("Value", "Alpha")]], [], "alpha")];
    const result = find(["Alpha"], { rules: read(rules) });
    expect(result.references.map(({ field, text }) => [field, text])).toEqual([
      ["condition 330, Value", "Alpha"],
      ["condition 330, test value", "alpha"],
    ]);
  });

  it("finds the tokens of a formula and of a test value, and ignores a fill-in token", () => {
    const rules = [rule(32, [[parameter("FormulaOne", "[Alpha_Value] + [Premises_Row#0_Floor] > [Amount]")]], [], "##[Alpha_Value]##")];
    const result = find(["Alpha", "Premises_Floor"], { rules: read(rules) });
    expect(result.references.map(({ field, systemId, text }) => [field, systemId, text])).toEqual([
      ["condition 320, FormulaOne", "Alpha", "[Alpha_Value]"],
      ["condition 320, FormulaOne", "Premises_Floor", "[Premises_Row#0_Floor]"],
      ["condition 320, test value", "Alpha", "[Alpha_Value]"],
    ]);
  });
});

describe("findSystemIdReferences: the name forms of the spec", () => {
  const FORMS = [
    "[Premises]",
    "[Premises_Address]",
    "[Premises_RowCount]",
    "[Premises_DeletedRowCount]",
    "[Premises_Address_Row#3]",
    "[Premises_Row#1_Floor]",
    "[Premises_Value]",
    "[Premises_Cover]",
    "[Premises_Fee_Rate]",
    "[Premises_Fee_Result]",
    "[Premises_RISKGROUP_ID_12_SubTotal]",
    "[Premises_RISKGROUP_ID_12_Total_Row#2]",
  ];

  it("finds each derived name of a question with columns", () => {
    const result = find(["Premises"], { endorsements: read([endorsement(5, `<p>${FORMS.join("</p><p>")}</p>`)]) });
    expect(texts(result.references)).toEqual(FORMS);
    expect(new Set(result.references.map((reference) => reference.systemId))).toEqual(new Set(["Premises"]));
  });

  it("finds a composite part name", () => {
    const result = find(["Vehicle"], { endorsements: read([endorsement(6, "<p>Make: [Vehicle_Make]</p>")]) });
    expect(texts(result.references)).toEqual(["[Vehicle_Make]"]);
  });

  it("finds only the names of a changed column", () => {
    const body = "[Premises_Floor] [Premises_Row#0_Floor] [Premises_Floor_Row#1] [Premises_Address] [Premises_RowCount] [Premises]";
    const result = find(["Premises_Floor"], { endorsements: read([endorsement(7, body)]) });
    expect(texts(result.references)).toEqual(["[Premises_Floor]", "[Premises_Row#0_Floor]", "[Premises_Floor_Row#1]"]);
  });

  it("does not take the name of another item of the set as a reference", () => {
    const result = find(["Alpha"], { endorsements: read([endorsement(8, "[Alpha_Notes] [Alpha_Notes_Value] [Alpha]")]) });
    expect(texts(result.references)).toEqual(["[Alpha]"]);
  });
});

describe("findSystemIdReferences: text tokens", () => {
  it("ignores a fill-in token", () => {
    const result = find(["Alpha"], { endorsements: read([endorsement(9, "<p>Limit [Amount] for [Alpha Value]</p>", "Clause [Excess]")]) });
    expect(result.references).toEqual([]);
  });

  it("finds a token in another case in an endorsement, an email template, and a document template", () => {
    const result = find(["Alpha"], {
      endorsements: read([endorsement(18, "<p>[alpha]</p>")]),
      emailTemplates: read([{ emailTemplateId: 19, subject: "[ALPHA_VALUE]", body: null, bodyJson: null }]),
      documentTemplates: read([{ documentTemplateId: 20, name: "Schedule", texts: [{ part: "word/document.xml", text: "[Alpha_value]" }] }]),
    });
    expect(result.references.map(({ place, text }) => [place, text])).toEqual([
      ["endorsements", "[alpha]"],
      ["email-templates", "[ALPHA_VALUE]"],
      ["document-templates", "[Alpha_value]"],
    ]);
  });

  it("finds a token that HTML tags split or that HTML entities write", () => {
    const result = find(["Alpha"], {
      endorsements: read([endorsement(21, "<p>[Al<strong>pha</strong>]</p>")]),
      emailTemplates: read([{ emailTemplateId: 22, subject: null, body: "<p>&#91;Alpha&#93; and &lsqb;Alpha_Value&rsqb; and &#x5B;Alpha_Cover&#x5D;</p>", bodyJson: null }]),
    });
    expect(result.references.map(({ recordId, text }) => [recordId, text])).toEqual([
      [21, "[Alpha]"],
      [22, "[Alpha]"],
      [22, "[Alpha_Value]"],
      [22, "[Alpha_Cover]"],
    ]);
  });

  it("finds a token in the title and the body of an endorsement", () => {
    const result = find(["Alpha"], { endorsements: read([endorsement(10, "<b>[Alpha_Value]</b>", "Clause for [Alpha]")]) });
    expect(result.references.map(({ field, text }) => [field, text])).toEqual([
      ["title", "[Alpha]"],
      ["body", "[Alpha_Value]"],
    ]);
  });

  it("finds a token in the subject, the body, and the body JSON of an email template", () => {
    const template = { emailTemplateId: 11, subject: "Quote for [Alpha]", body: "<p>[Alpha_Value]</p>", bodyJson: '{"text":"[Bravo]"}' };
    const result = find(["Alpha", "Bravo"], { emailTemplates: read([template]) });
    expect(result.references.map(({ place, recordId, field, text }) => [place, recordId, field, text])).toEqual([
      ["email-templates", 11, "subject", "[Alpha]"],
      ["email-templates", 11, "body", "[Alpha_Value]"],
      ["email-templates", 11, "body JSON", "[Bravo]"],
    ]);
  });
});

describe("findSystemIdReferences: ratings", () => {
  it("finds a name in the parameter and the name of an item, and a placeholder in a formula", () => {
    const ratings = [
      {
        ratingId: 12,
        draft: false,
        items: [
          { name: "QuestionAnswer", parameter: "Alpha|Yes", value: "1" },
          { name: "Formula", parameter: null, value: "[alpha_Value] * 2" },
          { name: "SetRateFromLookup", parameter: "Bravo|Synthetic rates[Rate]", value: "x" },
          { name: "Answer:Alpha", parameter: null, value: "Yes" },
        ],
      },
      { ratingId: 13, draft: true, items: [{ name: "TableFormula", parameter: null, value: "[Premises_Row#0_Floor]" }] },
    ];
    const result = find(["Alpha", "Premises_Floor"], { ratings: read(ratings) });
    expect(result.references.map(({ recordId, field, systemId, text }) => [recordId, field, systemId, text])).toEqual([
      [12, "item 1 (QuestionAnswer), parameter", "Alpha", "Alpha"],
      [12, "item 2 (Formula), value", "Alpha", "[alpha_Value]"],
      [12, "item 4 (Answer:Alpha), name", "Alpha", "Alpha"],
      [13, "draft, item 1 (TableFormula), value", "Premises_Floor", "[Premises_Row#0_Floor]"],
    ]);
  });

  // Slice 15 Task 8: a lookup action names the question to set in its value, before the first "|"
  // (RatingsApi/BLL/RatingsService.cs:502-516).
  it("finds the question to set in the value of a lookup action", () => {
    const ratings = [
      {
        ratingId: 14,
        draft: false,
        items: [
          { name: "SetRateFromLookup", parameter: "Bravo|Synthetic rates", value: "alpha|Rate" },
          { name: "SetNextValueFromLookupAndDelete", parameter: "Synthetic list", value: "Alpha" },
          { name: "SetValue", parameter: "Bravo", value: "Alpha" },
        ],
      },
    ];
    const result = find(["Alpha"], { ratings: read(ratings) });
    expect(result.references.map(({ recordId, field, text }) => [recordId, field, text])).toEqual([
      [14, "item 1 (SetRateFromLookup), value", "alpha"],
      [14, "item 2 (SetNextValueFromLookupAndDelete), value", "Alpha"],
    ]);
  });

});

describe("findSystemIdReferences: document templates", () => {
  it("reads the text of a DOCX file, also a token that Word split across text runs", () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>[Alp</w:t></w:r><w:r><w:t xml:space="preserve">ha_Value] and [Amount]</w:t></w:r></w:p></w:body></w:document>';
    const file = templateFileTexts("docx", zipSync({ "word/document.xml": strToU8(xml), "word/media/image1.png": new Uint8Array([1, 2]) }));
    if (!file.ok) throw new Error("The file did not read.");
    const result = find(["Alpha"], { documentTemplates: read([{ documentTemplateId: 16, name: "Schedule", texts: file.texts }]) });
    expect(result.references).toEqual([{ place: "document-templates", recordId: 16, field: "word/document.xml", systemId: "Alpha", text: "[Alpha_Value]" }]);
  });

  it("finds a token in a field instruction of a DOCX file", () => {
    const xml = '<w:document><w:body><w:p><w:fldSimple w:instr=" MERGEFIELD [Alpha_Value] "><w:r><w:t>x</w:t></w:r></w:fldSimple></w:p></w:body></w:document>';
    const file = templateFileTexts("docx", zipSync({ "word/document.xml": strToU8(xml) }));
    if (!file.ok) throw new Error("The file did not read.");
    const result = find(["Alpha"], { documentTemplates: read([{ documentTemplateId: 23, name: "Schedule", texts: file.texts }]) });
    expect(result.references.map(({ text }) => text)).toEqual(["[Alpha_Value]"]);
  });

  it("reads the text of a QSD file and refuses a file that it cannot read", () => {
    expect(templateFileTexts("qsd", strToU8("Total [Alpha_Value]"))).toEqual({ ok: true, texts: [{ part: "", text: "Total [Alpha_Value]" }] });
    expect(templateFileTexts("pdf", new Uint8Array([1]))).toMatchObject({ ok: false });
    expect(templateFileTexts("docx", new Uint8Array([1, 2, 3]))).toMatchObject({ ok: false });
  });
});

describe("findSystemIdReferences: places that Assist did not read", () => {
  it("gives each place and each record that Assist did not read", () => {
    const result = find(["Alpha"], {
      rules: { status: "not-read", reason: "SchemeServe returned status 500." },
      documentTemplates: { status: "read", records: [], notRead: [{ recordId: 17, name: "Certificate", reason: "The file is a PDF." }] },
    });
    expect(result.notRead).toEqual([
      { place: "rules", reason: "SchemeServe returned status 500." },
      { place: "document-templates", recordId: 17, name: "Certificate", reason: "The file is a PDF." },
    ]);
  });

  it("counts the records that Assist read in each place", () => {
    const result = find(["Alpha"], { endorsements: read([endorsement(1, "x"), endorsement(2, "[Alpha]")]), rules: { status: "not-read", reason: "x" } });
    expect(result.records).toEqual({ rules: null, ratings: 0, endorsements: 2, "email-templates": 0, "document-templates": 0 });
  });
});

describe("REMOVED_BY_TASK", () => {
  it("names the slice 15 task that removes the block of each place that blocks", () => {
    expect(Object.entries(REMOVED_BY_TASK)).toEqual([]);
  });
});
