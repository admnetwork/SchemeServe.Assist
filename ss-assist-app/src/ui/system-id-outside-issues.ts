import { oldSystemId, type ChangeSystemId } from "../domain/change/one-change";
import { planRatingNames, ratingChangeKey, type RatingPlan } from "../domain/change/rating-names";
import { planRuleTestValues, type RuleTestValuePlan } from "../domain/change/rule-test-values";
import { planTextTokens, tokenContexts, type TextPlace, type TextTokenPlan } from "../domain/change/text-tokens";
import {
  findSystemIdReferences,
  OUTSIDE_PLACES,
  REMOVED_BY_TASK,
  isRuleTestValueField,
  type BlockingPlace,
  type OutsidePlace,
  type OutsideReads,
  type PlaceNotRead,
  type SystemIdReference,
} from "../domain/change/system-id-references";
import type { Issue } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";

// The issues of the references outside the question set for a system id change, slice 15 Task 3. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 3. The proposal shows the references by place, with a count.
// In this phase, each reference outside the set blocks the save, and so does each place that Assist could not read.
// Each blocking issue names the slice 15 task that removes it.
// The document templates are different (Task 11). Assist does not write templates, so a reference in a template never
// blocks. A warning tells the person to change each token by hand, with its new name. A template that Assist could not
// read also gives a warning, for the same reason: the person checks that template by hand.
// The rules are different too (Task 6). The rules step changes each test value, so a reference in a test value does not
// block. The proposal lists each change with the values before and after from the record. Core cannot change a rule
// parameter yet (Core issue R2, item 4), so a reference in a rule parameter blocks, and so does a test value that Assist
// cannot change with certainty.
// The ratings are different too (Task 8). The ratings step posts each rating again with the new system ids, so a
// reference in a rating does not block. A rating that Assist cannot rebuild exactly from the read blocks, and so does a
// draft rating, because Assist does not post draft ratings.
// The endorsements and the email templates are different too (Task 9). Their steps change each token in place, so a
// token that Assist can change does not block. The proposal lists each token with a short part of the record around it,
// before and after. A token that Assist cannot change in place blocks.

const PLACE_LABEL: Readonly<Record<OutsidePlace, string>> = {
  rules: "Rules",
  ratings: "Ratings",
  endorsements: "Endorsements",
  "email-templates": "Email templates",
  "document-templates": "Document templates",
};

const RECORD_LABEL: Readonly<Record<OutsidePlace, string>> = {
  rules: "Rule",
  ratings: "Rating",
  endorsements: "Endorsement",
  "email-templates": "Email template",
  "document-templates": "Document template",
};

export const OUTSIDE_TEXT = {
  noRead: "Assist did not read the places outside the question set.",
  summaryTitle: (count: number) => `References outside the question set: ${count}`,
  referencesTitle: (place: OutsidePlace, count: number) => `${PLACE_LABEL[place]}: ${references(count)} to an old system id`,
  referencesLead: (place: Exclude<BlockingPlace, "rules">) =>
    REMOVED_BY_TASK[place] === undefined
      ? "Assist cannot change these references, so it cannot save this change."
      : `Assist does not change these references yet, so it cannot save this change. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
  notReadTitle: (place: OutsidePlace) => `${PLACE_LABEL[place]}: Assist could not check the references to the old system id`,
  notReadTail: (place: BlockingPlace) =>
    REMOVED_BY_TASK[place] === undefined
      ? "Assist cannot save this change until it can check this place."
      : `Assist cannot save this change until it can check this place. Slice 15 Task ${REMOVED_BY_TASK[place]} removes this block.`,
  ruleTestValuesTitle: (count: number) => `Rules: ${count} ${count === 1 ? "test value" : "test values"} to change`,
  ruleTestValuesLead: (step: number) =>
    `Step ${step} changes each test value below. Then Assist reads each rule back. ` +
    "The rules use the new system ids as soon as Assist writes them. Quotes use the new system ids only after Publish.",
  ruleTestValueLine: (ruleId: number, conditionId: number, before: string, after: string) => `Rule ${ruleId}, condition ${conditionId}, test value: ${before} to ${after}`,
  ruleParametersTitle: (count: number) => `Rules: ${count} ${count === 1 ? "reference in a rule parameter" : "references in rule parameters"}`,
  ruleParametersLead: "Core cannot change a rule parameter yet (Core issue R2). Change the rule by hand, or wait for R2.",
  ruleProblemsTitle: (count: number) => `Rules: Assist cannot change ${count} ${count === 1 ? "test value" : "test values"}`,
  ruleProblemsLead: "Assist cannot find one new system id for each test value below. Change the rule by hand.",
  ruleProblemLine: (ruleId: number, conditionId: number, text: string) => `Rule ${ruleId}, condition ${conditionId}, test value: ${text}`,
  textTokensTitle: (place: TextPlace, count: number) => `${PLACE_LABEL[place]}: ${count} ${count === 1 ? "token" : "tokens"} to change`,
  textTokensLead: (place: TextPlace, step: number) =>
    `Step ${step} changes each token below. Then Assist reads each ${RECORD_LABEL[place].toLowerCase()} back. ` +
    "Assist changes the token text only. The text around each token stays the same. " +
    "Each line shows a short part of the record around the token, before and after the change.",
  textTokenLine: (place: TextPlace, recordId: number, field: string, n: number, before: string, after: string) =>
    `${RECORD_LABEL[place]} ${recordId}, ${field}, token ${n}: ${before} to ${after}`,
  textProblemsTitle: (place: TextPlace, count: number) => `${PLACE_LABEL[place]}: Assist cannot change ${count} ${count === 1 ? "token" : "tokens"}`,
  textProblemsLead: "Assist cannot change the tokens below in place. Change the record by hand, then send the request again.",
  systemTemplateLine: (recordId: number, field: string, text: string) =>
    `Email template ${recordId}, ${field}: ${text}. This is a default template of SchemeServe. ` +
    "For a change, SchemeServe makes a new template of the account and does not change this template.",
  textProblemLine: (place: TextPlace, recordId: number, field: string, text: string) => `${RECORD_LABEL[place]} ${recordId}, ${field}: ${text}`,
  ratingChangesTitle: (count: number) => `Ratings: ${count} ${count === 1 ? "rating" : "ratings"} to change`,
  ratingChangesLead: (step: number) =>
    `Step ${step} posts each rating below again with the new system ids. SchemeServe gives the new rating a new id and deletes the old rating. ` +
    "Then Assist reads each new rating back. Quotes use the new system ids only after Publish.",
  ratingChangeLine: (ratingId: number, place: string, before: string, after: string) => `Rating ${ratingId}, ${place}: ${before} to ${after}`,
  ratingProblemsTitle: (count: number) => `Ratings: Assist cannot change the system ids in ${count} ${count === 1 ? "rating" : "ratings"}`,
  ratingProblemsLead: "Assist cannot rebuild each rating below exactly from the read. Change the system ids in these ratings by hand.",
  ratingProblemLine: (ratingId: number, draft: boolean, reasons: readonly string[]) => `${draft ? "Draft rating" : "Rating"} ${ratingId}: ${reasons.join(" ")}`,
  templatesLead: "Assist does not change document templates. Change each token below by hand. This warning does not stop the save.",
  templatesNotReadLead: "Assist could not read these templates. Check each template by hand for a token with an old system id. This warning does not stop the save.",
  templateListNotReadLead:
    "Assist could not read the list of document templates. Check each template of the scheme by hand. This warning does not stop the save.",
  renames: (pairs: readonly string[]) => `Old system id to new system id: ${pairs.join(", ")}.`,
  changeToken: (token: string, newToken: string, template: string) => `Change the token ${token} to ${newToken} in ${template} by hand.`,
  changeTokenNoName: (token: string, systemIds: string, template: string) =>
    `Change the token ${token} in ${template} by hand. The new system id is ${systemIds}.`,
} as const;

function references(count: number): string {
  return `${count} ${count === 1 ? "reference" : "references"}`;
}

// One line for each record: each name or token that it holds, with its field and its system id.
function referenceLines(references: readonly SystemIdReference[]): string[] {
  const byRecord = new Map<number, SystemIdReference[]>();
  for (const reference of references) byRecord.set(reference.recordId, [...(byRecord.get(reference.recordId) ?? []), reference]);
  return [...byRecord].map(([recordId, own]) => {
    const names = own.map((reference) => `${reference.text} in ${reference.field} (system id ${reference.systemId})`);
    return `${RECORD_LABEL[own[0].place]} ${recordId}: ${names.join(", ")}`;
  });
}

function notReadReads(reason: string): OutsideReads {
  const notRead = { status: "not-read", reason } as const;
  return { rules: notRead, ratings: notRead, endorsements: notRead, emailTemplates: notRead, documentTemplates: notRead };
}

// "the template "<name>" (document template <id>)", or "the document template <id>" when the template has no name.
function templateLabel(recordId: number, name: string | null | undefined): string {
  return name ? `the template "${name}" (document template ${recordId})` : `the document template ${recordId}`;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The final system id of each change of the group, as in checkChangeSystemIds (one-change.ts). A column change gets the
// new name of its question when another change of the group changes that question.
function finalSystemIds(changes: readonly ChangeSystemId[]): Map<ChangeSystemId, string> {
  const questionNames = new Map<string, string>();
  for (const change of changes) if (change.column === undefined && !questionNames.has(change.formName)) questionNames.set(change.formName, change.newName);
  const questionName = (formName: string) => questionNames.get(formName) ?? formName;
  return new Map(changes.map((change) => [change, change.column === undefined ? change.newName : `${questionName(change.formName)}_${change.newName}`]));
}

// The token with its final name, or undefined when Assist cannot make it. The changes are the changes that the token
// names. A column token <Question>_<Column> or a row cell token <Question>_Row#n_<Column> gets the new question name and
// the new column name together. A token that starts with the old question name gets the new question name. The match
// ignores case, as the finder does.
function newToken(token: string, changes: readonly ChangeSystemId[], all: readonly ChangeSystemId[]): string | undefined {
  const name = token.slice(1, -1);
  const questionName = (formName: string) => all.find((change) => change.column === undefined && change.formName === formName)?.newName ?? formName;
  for (const change of changes) {
    if (change.column === undefined) continue;
    const cell = new RegExp(`^${escaped(change.formName)}(_Row#\\d+)?_${escaped(change.column)}(_.*)?$`, "i").exec(name);
    if (cell) return `[${questionName(change.formName)}${cell[1] ?? ""}_${change.newName}${cell[2] ?? ""}]`;
  }
  for (const change of changes) {
    if (change.column !== undefined) continue;
    if (name.toUpperCase().startsWith(change.formName.toUpperCase())) return `[${change.newName}${name.slice(change.formName.length)}]`;
  }
  return undefined;
}

function renameLine(changes: readonly ChangeSystemId[], finals: ReadonlyMap<ChangeSystemId, string>): string {
  return OUTSIDE_TEXT.renames(changes.map((change) => `${oldSystemId(change)} to ${finals.get(change)}`));
}

// One line for each token of each template, with its final name. A token that two parts of a template hold, or that
// names two changes of the group, gives one line.
function templateLines(references: readonly SystemIdReference[], names: ReadonlyMap<number, string | null>, changes: readonly ChangeSystemId[]): string[] {
  const finals = finalSystemIds(changes);
  const tokens = new Map<string, { recordId: number; text: string; systemIds: Set<string> }>();
  for (const reference of references) {
    const key = JSON.stringify([reference.recordId, reference.text]);
    const token = tokens.get(key) ?? { recordId: reference.recordId, text: reference.text, systemIds: new Set<string>() };
    token.systemIds.add(reference.systemId);
    tokens.set(key, token);
  }
  return [...tokens.values()].map(({ recordId, text, systemIds }) => {
    const named = changes.filter((change) => systemIds.has(oldSystemId(change)));
    const template = templateLabel(recordId, names.get(recordId));
    const token = newToken(text, named, changes);
    if (token !== undefined) return OUTSIDE_TEXT.changeToken(text, token, template);
    return OUTSIDE_TEXT.changeTokenNoName(text, named.map((change) => finals.get(change)).join(" and "), template);
  });
}

function templateNames(outside: OutsideReads | undefined): Map<number, string | null> {
  const read = outside?.documentTemplates;
  return new Map(read?.status === "read" ? read.records.map((record) => [record.documentTemplateId, record.name]) : []);
}

function notReadLine(place: OutsidePlace, item: PlaceNotRead): string {
  if (item.recordId === undefined) return item.reason;
  if (place === "document-templates") return `${capitalized(templateLabel(item.recordId, item.name))}: ${item.reason}`;
  return `${RECORD_LABEL[place]} ${item.recordId}: ${item.reason}`;
}

// Each old system id and its final system id, in the order of the changes, for the write plan.
export function systemIdRenames(changes: readonly ChangeSystemId[]): { from: string; to: string }[] {
  const finals = finalSystemIds(changes);
  return changes.map((change) => ({ from: oldSystemId(change), to: finals.get(change) ?? change.newName }));
}

// The plan of the rule test values of the changes. set is the set before the changes and after the set after all of
// them. With no rules read, the plan is empty, and the not-read issue blocks the save.
export function ruleTestValuePlan(set: QuestionSet, after: QuestionSet, changes: readonly ChangeSystemId[], outside: OutsideReads | undefined): RuleTestValuePlan {
  if (outside === undefined || outside.rules.status !== "read") return { edits: [], problems: [] };
  const found = findSystemIdReferences(set, changes.map(oldSystemId), outside);
  return planRuleTestValues(set, after, outside.rules.records, found.references);
}

// The plan of the ratings of the changes (slice 15 Task 8). set is the set before the changes and after the set after
// all of them. With no ratings read, the plan is empty, and the not-read issue blocks the save.
export function ratingNamePlan(set: QuestionSet, after: QuestionSet, changes: readonly ChangeSystemId[], outside: OutsideReads | undefined): RatingPlan {
  if (outside === undefined || outside.ratings.status !== "read") return { edits: [], problems: [] };
  const found = findSystemIdReferences(set, changes.map(oldSystemId), outside);
  return planRatingNames(set, after, outside.ratings.records, found.references);
}

// The issues of the ratings: the ratings that the ratings step changes, and the ratings that Assist cannot change.
// step is the number of the ratings step in the write plan, when the plan has one.
function ratingIssues(plan: RatingPlan, step: number | undefined): Issue[] {
  const issues: Issue[] = [];
  if (plan.edits.length > 0 && step !== undefined) {
    const lines = plan.edits.flatMap((edit) =>
      edit.changes.map((change) => {
        const place = ratingChangeKey(edit.ratingId, change).split(" / ").slice(1).join(", ");
        return OUTSIDE_TEXT.ratingChangeLine(edit.ratingId, place, change.before, change.after);
      }),
    );
    issues.push({
      id: "scheme-edit:system-id-outside:ratings",
      title: OUTSIDE_TEXT.ratingChangesTitle(plan.edits.length),
      reason: [OUTSIDE_TEXT.ratingChangesLead(step), ...lines].join("\n"),
      blocking: false,
    });
  }
  if (plan.problems.length > 0) {
    issues.push({
      id: "scheme-edit:system-id-outside:ratings-limits",
      title: OUTSIDE_TEXT.ratingProblemsTitle(plan.problems.length),
      reason: [OUTSIDE_TEXT.ratingProblemsLead, ...plan.problems.map((problem) => OUTSIDE_TEXT.ratingProblemLine(problem.ratingId, problem.draft, problem.reasons))].join("\n"),
      blocking: true,
    });
  }
  return issues;
}

// The issues of the rules: the test values that the rules step changes, the references in rule parameters (Core issue
// R2), and the test values that Assist cannot change.
// rulesStep is the number of the rules step in the write plan, when the plan has one.
function ruleIssues(own: readonly SystemIdReference[], ruleTests: RuleTestValuePlan, rulesStep: number | undefined): Issue[] {
  const issues: Issue[] = [];
  const { edits, problems } = ruleTests;
  if (edits.length > 0 && rulesStep !== undefined) {
    issues.push({
      id: "scheme-edit:system-id-outside:rules",
      title: OUTSIDE_TEXT.ruleTestValuesTitle(edits.length),
      reason: [OUTSIDE_TEXT.ruleTestValuesLead(rulesStep), ...edits.map((edit) => OUTSIDE_TEXT.ruleTestValueLine(edit.ruleId, edit.conditionId, edit.before, edit.after))].join("\n"),
      blocking: false,
    });
  }
  const parameters = own.filter((reference) => !isRuleTestValueField(reference.field));
  if (parameters.length > 0) {
    issues.push({
      id: "scheme-edit:system-id-outside:rules-parameters",
      title: OUTSIDE_TEXT.ruleParametersTitle(parameters.length),
      reason: [OUTSIDE_TEXT.ruleParametersLead, ...referenceLines(parameters)].join("\n"),
      blocking: true,
    });
  }
  if (problems.length > 0) {
    issues.push({
      id: "scheme-edit:system-id-outside:rules-test-values",
      title: OUTSIDE_TEXT.ruleProblemsTitle(problems.length),
      reason: [OUTSIDE_TEXT.ruleProblemsLead, ...problems.map((problem) => OUTSIDE_TEXT.ruleProblemLine(problem.ruleId, problem.conditionId, problem.text))].join("\n"),
      blocking: true,
    });
  }
  return issues;
}

// The plan of the endorsement and email template tokens of the changes. set is the set before the changes and after the
// set after all of them. With no place read, the plan is empty, and the not-read issue blocks the save.
export function textTokenPlan(set: QuestionSet, after: QuestionSet, changes: readonly ChangeSystemId[], outside: OutsideReads | undefined): TextTokenPlan {
  if (outside === undefined) return { edits: [], problems: [] };
  const found = findSystemIdReferences(set, changes.map(oldSystemId), outside);
  return planTextTokens(set, after, outside, found.references);
}

// The text steps of the plan and their numbers in the write plan.
export type TextTokens = { plan: TextTokenPlan; steps: Partial<Record<TextPlace, number>> };

// The issues of the endorsements or the email templates: the tokens that the step changes, and the tokens that Assist
// cannot change. A reference that is in neither list needs no change.
function textIssues(place: TextPlace, text: TextTokens): Issue[] {
  const issues: Issue[] = [];
  const edits = text.plan.edits.filter((edit) => edit.place === place);
  const step = text.steps[place];
  const lines = edits.flatMap((edit) =>
    edit.fields.flatMap((field) => tokenContexts(field).map((context, index) => OUTSIDE_TEXT.textTokenLine(place, edit.recordId, field.field, index + 1, context.before, context.after))),
  );
  if (lines.length > 0 && step !== undefined) {
    issues.push({ id: `scheme-edit:system-id-outside:${place}`, title: OUTSIDE_TEXT.textTokensTitle(place, lines.length), reason: [OUTSIDE_TEXT.textTokensLead(place, step), ...lines].join("\n"), blocking: false });
  }
  const problems = text.plan.problems.filter((problem) => problem.place === place);
  if (problems.length > 0) {
    issues.push({
      id: `scheme-edit:system-id-outside:${place}-problems`,
      title: OUTSIDE_TEXT.textProblemsTitle(place, problems.length),
      reason: [OUTSIDE_TEXT.textProblemsLead, ...problems.map((problem) =>
          problem.systemTemplate ? OUTSIDE_TEXT.systemTemplateLine(problem.recordId, problem.field, problem.text) : OUTSIDE_TEXT.textProblemLine(place, problem.recordId, problem.field, problem.text),
        )].join("\n"),
      blocking: true,
    });
  }
  return issues;
}

// The issues for the system id changes. set is the set before the changes. outside is undefined when Assist did not read
// the places. ruleTests is the plan of the rule test values (rule-test-values.ts), and rulesStep the number of its step
// in the write plan. ratings is the plan of the ratings (rating-names.ts) and the number of its step. text is the plan of
// the endorsement and email template tokens (text-tokens.ts), with the numbers of their steps. Without it, a reference in
// those places blocks. The summary comes first, then for each place its references and what Assist could not read.
export function outsideIssues(
  set: QuestionSet,
  changes: readonly ChangeSystemId[],
  outside: OutsideReads | undefined,
  ruleTests: RuleTestValuePlan,
  rulesStep: number | undefined,
  ratings: { plan: RatingPlan; step: number | undefined },
  text?: TextTokens,
): Issue[] {
  const systemIds = changes.map(oldSystemId);
  const finals = finalSystemIds(changes);
  const found = findSystemIdReferences(set, systemIds, outside ?? notReadReads(OUTSIDE_TEXT.noRead));
  const summary = OUTSIDE_PLACES.map((place) => {
    const read = found.records[place];
    const count = found.references.filter((reference) => reference.place === place).length;
    return read === null ? `${PLACE_LABEL[place]}: not read.` : `${PLACE_LABEL[place]}: ${read} read, ${references(count)}.`;
  });
  const issues: Issue[] = [{ id: "scheme-edit:system-id-outside", title: OUTSIDE_TEXT.summaryTitle(found.references.length), reason: summary.join(" "), blocking: false }];
  for (const place of OUTSIDE_PLACES) {
    const own = found.references.filter((reference) => reference.place === place);
    const unread = found.notRead.filter((item) => item.place === place);
    const unreadLines = unread.map((item) => notReadLine(place, item));
    if (place === "document-templates") {
      if (own.length > 0) {
        const referenced = changes.filter((change) => own.some((reference) => reference.systemId === oldSystemId(change)));
        const lines = templateLines(own, templateNames(outside), changes);
        issues.push({
          id: `scheme-edit:system-id-outside:${place}`,
          title: OUTSIDE_TEXT.referencesTitle(place, lines.length),
          reason: [OUTSIDE_TEXT.templatesLead, renameLine(referenced, finals), ...lines].join("\n"),
          blocking: false,
        });
      }
      if (unread.length > 0) {
        issues.push({
          id: `scheme-edit:system-id-not-read:${place}`,
          title: OUTSIDE_TEXT.notReadTitle(place),
          reason: [unread.some((item) => item.recordId === undefined) ? OUTSIDE_TEXT.templateListNotReadLead : OUTSIDE_TEXT.templatesNotReadLead, renameLine(changes, finals), ...unreadLines].join("\n"),
          blocking: false,
        });
      }
      continue;
    }
    if (place === "rules") issues.push(...ruleIssues(own, ruleTests, rulesStep));
    else if (place === "ratings") issues.push(...ratingIssues(ratings.plan, ratings.step));
    else if ((place === "endorsements" || place === "email-templates") && text !== undefined) issues.push(...textIssues(place, text));
    else if (own.length > 0) {
      issues.push({
        id: `scheme-edit:system-id-outside:${place}`,
        title: OUTSIDE_TEXT.referencesTitle(place, own.length),
        reason: [OUTSIDE_TEXT.referencesLead(place), ...referenceLines(own)].join("\n"),
        blocking: true,
      });
    }
    if (unread.length > 0) {
      issues.push({
        id: `scheme-edit:system-id-not-read:${place}`,
        title: OUTSIDE_TEXT.notReadTitle(place),
        reason: `${unreadLines.join("\n")} ${OUTSIDE_TEXT.notReadTail(place)}`,
        blocking: true,
      });
    }
  }
  return issues;
}
