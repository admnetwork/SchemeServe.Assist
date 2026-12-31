import type { QuestionSet, Rule } from "../../question-set/types";

// The questions that show only for some answers, for the match call (slice 18 Task 6). A hidden question can keep an old answer, so a
// rule on it also needs the condition that shows it. The words of the tests are those of a result, so the model can copy a condition. A result
// cannot have a pattern, an empty answer, or another test such as CONTAINS. Such a condition has the test "cannot-write", and its answer
// has the test and the value of the set. The prompt then asks the model to name it in "untested".

// name is a form name, "<table>_<column>", or the id of a page. One true list of anyOf is sufficient.
export type ShownWhen = { name: string; action: "show" | "hide"; anyOf: { question: string; test: string; answer: string }[][] };

const TEST_WORDS: Readonly<Partial<Record<Rule["testType"], string>>> = { EQUAL: "is", NOT_EQUAL: "is-not", GREATER_THAN: "more-than", LESS_THAN: "less-than" };
// The pattern of one answer, as spec-conditions.ts writes it.
const ONE_ANSWER = /^\^((?:\\[\\^$.*+?()[\]{}|]|[^\\^$.*+?()[\]{}|])+)\$$/;

function conditionOf({ testQuestionName, testType, testValue }: Rule) {
  const answer = testValue ?? "";
  const one = testType === "REGEX" ? ONE_ANSWER.exec(answer)?.[1]?.replace(/\\(.)/g, "$1") : undefined;
  // A tick box holds "checked" (spec-conditions.ts).
  const question = testQuestionName ?? "";
  const test = one === undefined ? TEST_WORDS[testType] : "is";
  if (test === undefined || answer.trim() === "") return { question, test: "cannot-write", answer: `${testType} "${answer}"` };
  return { question, test, answer: answer === "checked" ? "ticked" : (one ?? answer) };
}

// A trigger with "less than" also tests that the answer is not empty (spec-conditions.ts). A result with "less-than" gets the same test from
// code (result.ts), so the model does not have to write it.
const isImplied = ({ testQuestionName, testType, testValue }: Rule, rules: readonly Rule[]) =>
  testType === "NOT_EQUAL" && testValue === "" && rules.some((other) => other.testType === "LESS_THAN" && other.testQuestionName === testQuestionName);

export function shownWhen(set: QuestionSet): ShownWhen[] {
  const pages = set.questionPages.filter(({ isPostQuote }) => !isPostQuote);
  const triggers = [
    ...pages.flatMap(({ questionTriggers }) => questionTriggers.map(({ targetQuestion, ...trigger }) => ({ ...trigger, name: targetQuestion }))),
    ...set.pageTriggers.filter(({ pageName }) => pages.some(({ questionPageId }) => questionPageId === pageName)).map(({ pageName, ...trigger }) => ({ ...trigger, name: pageName })),
  ];
  const found = new Map<string, ShownWhen>();
  for (const { name, action, rules } of triggers) {
    if (name === null || name.trim() === "" || rules.length === 0) continue;
    const key = `${action} ${name}`;
    const item = found.get(key) ?? { name, action: action === "Hide" ? "hide" : "show", anyOf: [] };
    found.set(key, { ...item, anyOf: [...item.anyOf, rules.filter((rule) => !isImplied(rule, rules)).map(conditionOf)] });
  }
  return [...found.values()];
}
