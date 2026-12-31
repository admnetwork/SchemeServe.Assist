import { matchInput, recordMatch, startMatch, type RuleMatch } from "../src/domain/build/rules/match";
import type { GivenResult } from "../src/domain/build/rules/match-reply";
import type { SpecSection } from "../src/domain/build/spec-sections";
import type { QuestionSet, QuestionTrigger } from "../src/domain/question-set/types";
import { given, replyFor } from "./rule-match";
import { kennelRuleSet, test } from "./rule-result";

// Synthetic values for the review of the rules (slice 18 Task 8a).

// The kennel set, where the text of each question is its name in words, such as "The Dogs". The list Size has options that look like a
// formula or a date.
export function reviewSet(...questionTriggers: QuestionTrigger[]): QuestionSet {
  const set = kennelRuleSet();
  const words = <T extends { formName: string | null }>(field: T): T => ({ ...field, text: `The ${field.formName}` });
  const [region] = set.questionPages[0]!.questions;
  const size = { ...region!, formName: "Size", options: ["1-5", "Grade II*", "Semi-detached"].map((value) => ({ key: value, value })) };
  return {
    ...set,
    pageTriggers: [],
    questionPages: set.questionPages.map((page, index) => ({
      ...page,
      questionTriggers: index === 0 ? questionTriggers : [],
      questions: [...page.questions, ...(index === 0 ? [size] : [])].map((question) => ({ ...words(question), columns: question.columns.map(words) })),
    })),
  };
}

// The set as a new scheme has it. Its risk groups name no insurer, so the import has no insurer to map.
export function withoutInsurer(set: QuestionSet): QuestionSet {
  return { ...set, riskGroups: set.riskGroups.map((group) => ({ ...group, defaultInsurer: null })) };
}

export type Replies = Record<string, GivenResult[] | null>;

// Makes each call that the groups need. replies has the results of a unit by the start of its text.
export function runMatch(sections: readonly SpecSection[], replies: Replies, set: QuestionSet, from: RuleMatch = startMatch(sections)): RuleMatch {
  return from.groups.reduce((match, { id }) => {
    let now = match;
    for (let input = matchInput(now, id, set); input !== null; input = matchInput(now, id, set)) now = recordMatch(now, id, { reply: replyFor(input.units, replies) }, set);
    return now;
  }, from);
}

export const refer = (quote: string, name: string, more: Partial<GivenResult> = {}) => given(quote, { anyOf: [[test(name, "is", "Yes")]], reason: quote, ...more });
export const decline = (quote: string, name: string, more: Partial<GivenResult> = {}) => refer(quote, name, { kind: "decline", authorityLevel: null, ...more });
const OTHER = { anyOf: [], reason: null, authorityLevel: null };
export const wording = (quote: string, endorsement: string) => given(quote, { ...OTHER, kind: "endorsement", endorsement });
export const adds = (quote: string, endorsement: string, more: Partial<GivenResult> = {}) => given(quote, { ...OTHER, kind: "endorsement-trigger", anyOf: [[test("AlarmYN", "is", "No")]], endorsement, ...more });

// One list item for each text.
export const listSpec = (...items: string[]) => `## 1. Rules\n\n${items.map((item) => `- ${item}\n`).join("")}`;
