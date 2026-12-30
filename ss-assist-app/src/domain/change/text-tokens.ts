import type { QuestionSet } from "../question-set/types";
import { systemIdNameMap } from "./rule-test-values";
import { findSystemIdReferences, textTokenPositions, type OutsideReads, type SystemIdReference } from "./system-id-references";

// The tokens of the endorsements and the email templates in a system id change, slice 15 Task 9. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 9 and the "Tokens" decision. Spec:
// docs/specs/doing/slice-15-system-id-change.md, "References", row "Email templates and endorsements".
// Assist changes the endorsement title and body, and the email template subject and body. For each field, the finder
// gives each token "[<name>]" of the text as it is, with its position (textTokenPositions). Each token gets the final
// name of the group from systemIdNameMap, as the rule test values do. The match ignores case.
// Assist changes the token text only, at its position. Each other byte of the text stays the same, so the HTML around a
// token stays as it is. Assist never parses or writes the HTML again.
// A record is a problem, and the proposal blocks it, when:
// - a token can get two new names, or
// - the finder still finds an old system id in the text after Assist takes out each token that it changes. Such a token
//   is split by a tag or written with an entity, so Assist cannot change it in place, or
// - an email template names an old system id in its body JSON. Assist does not write the body JSON, so the template
//   editor could give the old name back, or
// - the record is a default email template of SchemeServe. A change of it makes a new template of the account and does
//   not change this template (EmailsApi/BLL/EmailTemplatesService.cs:99-104).
// A record with a problem gets no change. Pure functions. No request, no model.

export type TextPlace = "endorsements" | "email-templates";
export type TextField = "title" | "body" | "subject";
// One token change: its position in the text before, and the token before and after.
export type TokenEdit = { at: number; before: string; after: string };
// One changed field, with the whole text before (from the record) and after.
export type TextFieldEdit = { field: TextField; before: string; after: string; tokens: TokenEdit[] };
export type TextRecordEdit = { place: TextPlace; recordId: number; fields: TextFieldEdit[] };
// text is the token as the finder found it. systemTemplate is true for a token of a default email template of
// SchemeServe.
export type TextTokenProblem = { place: TextPlace; recordId: number; field: string; text: string; systemTemplate?: true };
export type TextTokenPlan = { edits: TextRecordEdit[]; problems: TextTokenProblem[] };

// The fields that Assist writes, in their order in the record. The finder names the email template body JSON
// "body JSON", and Assist does not write it.
const WRITTEN: Readonly<Record<TextPlace, readonly TextField[]>> = {
  endorsements: ["title", "body"],
  "email-templates": ["subject", "body"],
};

// A new name with one of these characters could change the HTML around it, so Assist does not write it.
const UNSAFE = /[\s<>&"'\\[\]]/;

type Texts = { recordId: number; fields: Partial<Record<TextField, string | null>>; systemTemplate?: boolean };

function recordsOf(reads: Pick<OutsideReads, "endorsements" | "emailTemplates">, place: TextPlace): Texts[] {
  if (place === "endorsements") {
    return reads.endorsements.status === "read" ? reads.endorsements.records.map((item) => ({ recordId: item.endorsementLibId, fields: { title: item.title, body: item.body } })) : [];
  }
  return reads.emailTemplates.status === "read" ? reads.emailTemplates.records.map((item) => ({ recordId: item.emailTemplateId, fields: { subject: item.subject, body: item.body }, systemTemplate: item.systemTemplate === true })) : [];
}

// The text with each token at the given positions replaced by "[]". "[]" names nothing.
function masked(text: string, tokens: readonly { at: number; text: string }[]): string {
  let result = "";
  let from = 0;
  for (const token of tokens) {
    result += `${text.slice(from, token.at)}[]`;
    from = token.at + token.text.length;
  }
  return result + text.slice(from);
}

// The references that the finder still finds in a text, as the body of one endorsement.
function referencesIn(set: QuestionSet, systemIds: readonly string[], text: string): SystemIdReference[] {
  const none = { status: "read", records: [] } as const;
  const reads: OutsideReads = { rules: none, ratings: none, endorsements: { status: "read", records: [{ endorsementLibId: 1, title: null, body: text }] }, emailTemplates: none, documentTemplates: none };
  return findSystemIdReferences(set, systemIds, reads).references;
}

// The change of one field, or the tokens that Assist cannot change. before is the set before the changes.
function planField(before: QuestionSet, map: ReturnType<typeof systemIdNameMap>, systemIds: readonly string[], field: TextField, text: string): { edit?: TextFieldEdit; problems: string[] } {
  const tokens = textTokenPositions(before, systemIds, text);
  const problems: string[] = [];
  const edits: TokenEdit[] = [];
  for (const token of tokens) {
    const target = map?.(token.text.slice(1, -1));
    if (typeof target !== "string" || UNSAFE.test(target)) {
      problems.push(token.text);
      continue;
    }
    const after = `[${target}]`;
    if (after !== token.text) edits.push({ at: token.at, before: token.text, after });
  }
  for (const reference of referencesIn(before, systemIds, masked(text, tokens))) problems.push(reference.text);
  if (problems.length > 0) return { problems: [...new Set(problems)] };
  if (edits.length === 0) return { problems: [] };
  let result = "";
  let from = 0;
  for (const edit of edits) {
    result += text.slice(from, edit.at) + edit.after;
    from = edit.at + edit.before.length;
  }
  return { edit: { field, before: text, after: result + text.slice(from), tokens: edits }, problems: [] };
}

// The token changes of each endorsement and email template that the finder found. before is the set before the changes
// and after the set after all of them. references are the finder's references for the old system ids of the group.
export function planTextTokens(
  before: QuestionSet,
  after: QuestionSet,
  reads: Pick<OutsideReads, "endorsements" | "emailTemplates">,
  references: readonly SystemIdReference[],
): TextTokenPlan {
  const map = systemIdNameMap(before, after);
  const plan: TextTokenPlan = { edits: [], problems: [] };
  for (const place of ["endorsements", "email-templates"] as const) {
    const own = references.filter((reference) => reference.place === place);
    const systemIds = [...new Set(own.map((reference) => reference.systemId))];
    for (const record of recordsOf(reads, place)) {
      const mine = own.filter((reference) => reference.recordId === record.recordId);
      if (mine.length === 0) continue;
      if (record.systemTemplate) {
        plan.problems.push(...mine.map((reference): TextTokenProblem => ({ place, recordId: record.recordId, field: reference.field, text: reference.text, systemTemplate: true })));
        continue;
      }
      const fields: TextFieldEdit[] = [];
      const problems: TextTokenProblem[] = [];
      // Each reference in a field that Assist does not write is a problem.
      for (const reference of mine) {
        if (!(WRITTEN[place] as readonly string[]).includes(reference.field)) problems.push({ place, recordId: record.recordId, field: reference.field, text: reference.text });
      }
      for (const field of WRITTEN[place]) {
        const text = record.fields[field];
        if (!text || !mine.some((reference) => reference.field === field)) continue;
        const result = planField(before, map, systemIds, field, text);
        for (const token of result.problems) problems.push({ place, recordId: record.recordId, field, text: token });
        if (result.edit) fields.push(result.edit);
      }
      if (problems.length > 0) plan.problems.push(...problems);
      else if (fields.length > 0) plan.edits.push({ place, recordId: record.recordId, fields });
    }
  }
  return plan;
}

// The count of characters on each side of a token in the proposal.
const CONTEXT = 30;

// The position in the text after that a position in the text before moves to: each token that ends at or before the
// position moves it by the change of its length.
function moved(field: TextFieldEdit, at: number): number {
  return field.tokens.reduce((position, token) => (token.at + token.before.length <= at ? position + token.after.length - token.before.length : position), at);
}

// A short part of the record around each token of a field: from the text before and the same part of the text after.
// A long HTML body is hard to read whole, so the proposal shows these parts. Both come from the record, never from model
// text.
export function tokenContexts(field: TextFieldEdit): { before: string; after: string }[] {
  return field.tokens.map((token) => {
    const start = Math.max(0, token.at - CONTEXT);
    const end = Math.min(field.before.length, token.at + token.before.length + CONTEXT);
    const head = start > 0 ? "..." : "";
    const tail = end < field.before.length ? "..." : "";
    return { before: `${head}${field.before.slice(start, end)}${tail}`, after: `${head}${field.after.slice(moved(field, start), moved(field, end))}${tail}` };
  });
}
