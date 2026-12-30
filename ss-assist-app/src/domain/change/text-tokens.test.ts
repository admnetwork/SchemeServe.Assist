import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import type { ChangeSystemId, OneChange } from "./one-change";
import { findSystemIdReferences, type EmailTemplateRecord, type EndorsementRecord, type OutsideReads } from "./system-id-references";
import { planTextTokens, tokenContexts, type TextFieldEdit, type TextTokenPlan } from "./text-tokens";

// The tokens of the endorsements and the email templates in a system id change, slice 15 Task 9. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 9. Assist changes the token text only. The text around each
// token stays the same, byte for byte. All names are synthetic.

// Page 1: a Text question Shop, a MultiPage Premises with the columns Address and Floor, and a Text question Bravo.
function textSet(): QuestionSet {
  return setWithPages([
    question("Shop", "Text"),
    question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]),
    question("Bravo", "Text"),
  ]);
}

function change(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, newName, ...(columnName === undefined ? {} : { column: columnName }) };
}

function oldId(item: ChangeSystemId): string {
  return item.column === undefined ? item.formName : `${item.formName}_${item.column}`;
}

function endorsement(endorsementLibId: number, title: string | null, body: string | null): EndorsementRecord {
  return { endorsementLibId, title, body };
}

function emailTemplate(emailTemplateId: number, subject: string | null, body: string | null, bodyJson: string | null = null): EmailTemplateRecord {
  return { emailTemplateId, subject, body, bodyJson };
}

// Apply the changes as one group, find the references, and plan the tokens.
function plan(changes: ChangeSystemId[], endorsements: EndorsementRecord[], emailTemplates: EmailTemplateRecord[] = [], set = textSet()): TextTokenPlan {
  const group: OneChange = { op: "change-system-ids", items: changes.map((item, index) => ({ item: index + 1, change: item })) };
  const applied = applyChange(set, group);
  if (!applied.ok) throw new Error(`The group does not apply: ${JSON.stringify(applied.problems)}`);
  const reads: OutsideReads = {
    rules: { status: "read", records: [] },
    ratings: { status: "read", records: [] },
    endorsements: { status: "read", records: endorsements },
    emailTemplates: { status: "read", records: emailTemplates },
    documentTemplates: { status: "read", records: [] },
  };
  const found = findSystemIdReferences(set, changes.map(oldId), reads);
  return planTextTokens(set, applied.set, reads, found.references);
}

describe("planTextTokens", () => {
  it("changes a token in an endorsement body, and the HTML around it stays the same, byte for byte", () => {
    const body = '<p class="x">Cover for <b>[Shop]</b> &amp; [Amount].</p>\r\n<p>[Shop_Value]</p>';
    const result = plan([change("Shop", "Trading")], [endorsement(41, "Clause", body)]);
    expect(result.problems).toEqual([]);
    expect(result.edits).toEqual([
      {
        place: "endorsements",
        recordId: 41,
        fields: [
          {
            field: "body",
            before: body,
            after: '<p class="x">Cover for <b>[Trading]</b> &amp; [Amount].</p>\r\n<p>[Trading_Value]</p>',
            tokens: [
              { at: 26, before: "[Shop]", after: "[Trading]" },
              { at: 61, before: "[Shop_Value]", after: "[Trading_Value]" },
            ],
          },
        ],
      },
    ]);
    // Each byte outside the tokens is the same.
    const field = result.edits[0].fields[0];
    const outside = (text: string, tokens: string[]) => tokens.reduce((rest, token) => rest.replace(token, "\u0000"), text);
    expect(outside(field.after, ["[Trading]", "[Trading_Value]"])).toBe(outside(field.before, ["[Shop]", "[Shop_Value]"]));
  });

  it("matches a token with no case, gives it the new system id, and keeps the suffix as the record has it", () => {
    const result = plan([change("Shop", "Trading")], [endorsement(41, "Clause [shop_value]", "<p>[SHOP]</p>")]);
    expect(result.problems).toEqual([]);
    expect(result.edits[0].fields).toEqual([
      { field: "title", before: "Clause [shop_value]", after: "Clause [Trading_value]", tokens: [{ at: 7, before: "[shop_value]", after: "[Trading_value]" }] },
      { field: "body", before: "<p>[SHOP]</p>", after: "<p>[Trading]</p>", tokens: [{ at: 3, before: "[SHOP]", after: "[Trading]" }] },
    ]);
  });

  it("does not change a fill-in token or a record with no reference", () => {
    const result = plan([change("Shop", "Trading")], [endorsement(41, "Clause", "<p>[Amount] [Bravo]</p>")]);
    expect(result).toEqual({ edits: [], problems: [] });
  });

  it("changes the subject and the body of an email template", () => {
    const result = plan([change("Shop", "Trading")], [], [emailTemplate(61, "Quote for [Shop]", "<p>Dear [Bravo], [Shop_Value]</p>")]);
    expect(result.problems).toEqual([]);
    expect(result.edits).toEqual([
      {
        place: "email-templates",
        recordId: 61,
        fields: [
          { field: "subject", before: "Quote for [Shop]", after: "Quote for [Trading]", tokens: [{ at: 10, before: "[Shop]", after: "[Trading]" }] },
          { field: "body", before: "<p>Dear [Bravo], [Shop_Value]</p>", after: "<p>Dear [Bravo], [Trading_Value]</p>", tokens: [{ at: 17, before: "[Shop_Value]", after: "[Trading_Value]" }] },
        ],
      },
    ]);
  });

  it("gives a column token the new question name and the new column name of the group", () => {
    const result = plan([change("Premises", "Site"), change("Premises", "Storey", "Floor")], [endorsement(41, null, "<p>[Premises_Floor] [Premises_Row#2_Floor] [Premises_RowCount]</p>")]);
    expect(result.problems).toEqual([]);
    expect(result.edits[0].fields[0].after).toBe("<p>[Site_Storey] [Site_Row#2_Storey] [Site_RowCount]</p>");
  });

  it("changes both tokens of a swap", () => {
    const result = plan([change("Shop", "Bravo"), change("Bravo", "Shop")], [endorsement(41, null, "<p>[Shop] [Bravo]</p>")]);
    expect(result.problems).toEqual([]);
    expect(result.edits[0].fields[0].after).toBe("<p>[Bravo] [Shop]</p>");
  });

  it("blocks a token that a tag splits, because Assist cannot change it in place", () => {
    const result = plan([change("Shop", "Trading")], [endorsement(41, null, "<p>[Sh<b>op</b>] and [Shop_Value]</p>")]);
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([{ place: "endorsements", recordId: 41, field: "body", text: "[Shop]" }]);
  });

  it("blocks a token that an entity writes", () => {
    const result = plan([change("Shop", "Trading")], [endorsement(41, null, "<p>&#91;Shop]</p>")]);
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([{ place: "endorsements", recordId: 41, field: "body", text: "[Shop]" }]);
  });

  it("blocks a token in the body JSON of an email template, because Assist does not write the body JSON", () => {
    const result = plan([change("Shop", "Trading")], [], [emailTemplate(61, "Quote", "<p>[Shop]</p>", '{"html":"<p>[Shop]</p>"}')]);
    expect(result.problems).toEqual([{ place: "email-templates", recordId: 61, field: "body JSON", text: "[Shop]" }]);
    expect(result.edits).toEqual([]);
  });

  it("blocks each token of a default email template of SchemeServe, because a change makes a new template", () => {
    const template: EmailTemplateRecord = { ...emailTemplate(61, "Quote [Shop]", "<p>[Shop]</p>"), systemTemplate: true };
    const result = plan([change("Shop", "Trading")], [], [template]);
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([
      { place: "email-templates", recordId: 61, field: "subject", text: "[Shop]", systemTemplate: true },
      { place: "email-templates", recordId: 61, field: "body", text: "[Shop]", systemTemplate: true },
    ]);
  });

  it("blocks a token that can get two new names", () => {
    const set = textSet();
    set.questionPages[0].questions.push(question("SHOP", "Text"));
    const result = plan([change("Shop", "Trading"), change("SHOP", "Market")], [endorsement(41, null, "<p>[shop]</p>")], [], set);
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([{ place: "endorsements", recordId: 41, field: "body", text: "[shop]" }]);
  });
});

describe("tokenContexts", () => {
  it("gives a short part of the record around each token, from the text before and from the text after", () => {
    const before = `${"a".repeat(50)}<b>[Shop]</b>${"z".repeat(50)}`;
    const after = `${"a".repeat(50)}<b>[Trading]</b>${"z".repeat(50)}`;
    const field: TextFieldEdit = { field: "body", before, after, tokens: [{ at: 53, before: "[Shop]", after: "[Trading]" }] };
    expect(tokenContexts(field)).toEqual([
      { before: `...${"a".repeat(27)}<b>[Shop]</b>${"z".repeat(26)}...`, after: `...${"a".repeat(27)}<b>[Trading]</b>${"z".repeat(26)}...` },
    ]);
  });

  it("gives the whole text when it is short, with each changed token in the text after", () => {
    const field: TextFieldEdit = {
      field: "body",
      before: "<p>[Shop] [Shop_Value]</p>",
      after: "<p>[Trading] [Trading_Value]</p>",
      tokens: [
        { at: 3, before: "[Shop]", after: "[Trading]" },
        { at: 10, before: "[Shop_Value]", after: "[Trading_Value]" },
      ],
    };
    expect(tokenContexts(field)).toEqual([
      { before: "<p>[Shop] [Shop_Value]</p>", after: "<p>[Trading] [Trading_Value]</p>" },
      { before: "<p>[Shop] [Shop_Value]</p>", after: "<p>[Trading] [Trading_Value]</p>" },
    ]);
  });
});
