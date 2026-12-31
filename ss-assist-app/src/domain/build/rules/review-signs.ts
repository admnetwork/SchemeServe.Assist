import { questionTextIndex } from "../../rules/question-text";
import type { RuleOperator } from "../../rules/types";
import { columnTotalName, ruleSummary, type QuestionTexts, type Words } from "../../rules/words";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl } from "../spec-conditions";
import { PAGE_LINES } from "../spec-quote";
import type { SpecSection } from "../spec-sections";
import type { Suggestion } from "../spec-suggest";
import { ruleItems, type RuleSource } from "./record";
import type { CheckedResult, RuleTest } from "./result";
import type { ReviewItem } from "./review";
import { shownWhen, type ShownWhen } from "./shown-when";

// The words and the signs of the items of the review (slice 18 Task 8a). A sign tells the person what to look at. It never changes the
// state of an item.

// The texts of the questions, and the name of each column for a total. A rule names the column of a total by its place only.
export function ruleTexts(set: QuestionSet, toPlain: (html: string) => string): QuestionTexts {
  const names = new Map(questionTextIndex(set, toPlain));
  for (const { formName: table, columns } of set.questionPages.flatMap(({ questions }) => questions)) {
    columns.forEach(({ formName }, index) => {
      if (table !== null && formName !== null) names.set(columnTotalName(table, String(index)), names.get(`${table}_${formName}`) ?? formName);
    });
  }
  return names;
}

// The conditions that read a column. A rule applies when one row matches.
const ON_ROWS = ["Get Table Column (by name)", "Get Multipage Child (by name)"];

// One text for each rule of the result, or null when words.ts has no words for it. A warning is no rule yet, so its conditions borrow
// the words of a rule. A trigger can name no endorsement, and the person chooses one from its conditions.
export function resultWords(source: RuleSource, set: QuestionSet, names: QuestionTexts): (Words | null)[] {
  const isWarning = source.result.kind === "warning";
  const hasNoName = source.result.kind === "endorsement-trigger" && source.result.endorsement === null;
  const result: CheckedResult = isWarning ? { ...source.result, kind: "decline" } : hasNoName ? { ...source.result, endorsement: "?" } : source.result;
  // The words do not have the level.
  const rules = ruleItems([{ ...source, result }], { set, authorityLevel: 1 }).flatMap((item) => item.rules);
  return rules.map(({ rule }) => {
    const words = ruleSummary(rule, names);
    // The first three words are "Adds endorsement", the identifier, and "when".
    const named: Words | null = words !== null && hasNoName ? [{ kind: "text", text: "Adds an endorsement when " }, ...words.slice(3)] : words;
    // One matching row is sufficient (docs/rule-engine.md).
    if (named !== null && !isWarning && rule.conditions.some(({ conditionTypeName }) => ON_ROWS.includes(conditionTypeName ?? ""))) return [...named, { kind: "text", text: ", in one or more rows" }];
    return named !== null && isWarning ? [{ kind: "text", text: "Shows a warning" }, ...named.slice(1)] : named;
  });
}

const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
const NUMBER = /^-?\d+(\.\d+)?$/;
// SchemeServe compares two numbers as numbers, and a text with no case (docs/rule-engine.md).
const same = (a: string, b: string) => (NUMBER.test(a.trim()) && NUMBER.test(b.trim()) ? Number(a) === Number(b) : a.trim().toLowerCase() === b.trim().toLowerCase());

type Condition = { name: string; test: string; answer: string };
const OPPOSITE: Readonly<Record<string, string>> = { is: "is-not", "is-not": "is", "more-than": "at-most", "less-than": "at-least" };

// True when a case that passes the test also passes the condition. False when code cannot prove it, so the sign can show too often.
function proves(operator: RuleOperator, testValue: string, { test, answer }: Condition): boolean {
  const isEqual = operator === "Equal_To";
  if (test === "is") return isEqual && same(testValue, answer);
  if (test === "is-not") return (isEqual && !same(testValue, answer)) || (operator === "Not_Equal_To" && same(testValue, answer));
  const [value, limit] = [Number(testValue), Number(answer)];
  if (testValue === "" || Number.isNaN(value) || Number.isNaN(limit)) return false;
  const isLow = isEqual || operator === "Greater_Than" || operator === "Greater_Than_Or_EqualTo";
  const isHigh = isEqual || operator === "Less_Than" || operator === "Less_Than_Or_Equal_To";
  if (test === "more-than") return isLow && (value > limit || (value === limit && operator === "Greater_Than"));
  if (test === "at-least") return isLow && value >= limit;
  if (test === "less-than") return isHigh && (value < limit || (value === limit && operator === "Less_Than"));
  return test === "at-most" && isHigh && value <= limit;
}

// Finds the questions of a result that SchemeServe can hide while the rule still applies, because a hidden question can keep an old answer.
export function hiddenFinder(set: QuestionSet, names: QuestionTexts): (result: CheckedResult) => { name: string; text: string }[] {
  const controls = controlsOf(set);
  const shown = shownWhen(set);
  const holds = (tests: readonly RuleTest[], { question, test, answer }: ShownWhen["anyOf"][number][number], isOpposite: boolean) => {
    const name = findControl(controls, question)?.name ?? question;
    // A tick box holds "checked" (spec-conditions.ts).
    const condition = { name, test: isOpposite ? (OPPOSITE[test] ?? test) : test, answer: answer === "ticked" ? "checked" : answer };
    return tests.some((one) => one.measure === "answer" && nameOf(one) === name && proves(one.operator, one.testValue, condition));
  };
  const isShown = (tests: readonly RuleTest[], { action, anyOf }: ShownWhen) =>
    action === "show" ? anyOf.some((list) => list.every((one) => holds(tests, one, false))) : anyOf.every((list) => list.some((one) => holds(tests, one, true)));
  return ({ rules }) => {
    const hidden = rules.flatMap((tests) =>
      [...new Set(tests.map(nameOf))].filter((name) => {
        const control = controls.find((one) => one.name === name);
        const places = [name, control?.table?.formName, control?.page.questionPageId];
        return shown.some((trigger) => places.includes(trigger.name) && !isShown(tests, trigger));
      }),
    );
    return [...new Set(hidden)].map((name) => ({ name, text: names.get(name) ?? name }));
  };
}

const MONTH = "(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)";
// "1-5" can be a subtraction or a date, and "Grade II*" has the sign of a multiplication. A hyphen between two words has no mark, because
// many options have one.
const FORMULA = new RegExp(`[*^+=<>]|\\d\\s*[-/]\\s*\\d|\\d[ -]${MONTH}\\b|\\b${MONTH}[ -]\\d`, "i");

// The options of a result that SchemeServe can read as a formula or a date, because it works out a test value before it compares it
// (docs/rule-engine.md). No source has the grammar, so the person looks at such a rule in the first build.
export function formulaOptions({ rules }: CheckedResult): string[] {
  return [...new Set(rules.flat().map(({ testValue }) => testValue))].filter((value) => !NUMBER.test(value) && FORMULA.test(value));
}

export type PicturePage = { page: number; start: number; end: number };

// The pages of a section that the model read from a picture. The line "Page N" alone is no text. PictureNote in SpecPictures.tsx has the
// same test.
export function pagesOfSection({ start, end, text }: SpecSection, pictures: readonly PicturePage[]): number[] {
  return pictures.filter((one) => /\S/.test(text.slice(Math.max(one.start - start, 0), Math.max(Math.min(one.end, end) - start, 0)).replace(PAGE_LINES, ""))).map(({ page }) => page);
}

// The ids of the suggested questions (spec-suggest.ts) with a rule in a unit of the item. One question can be for
// many rules.
export function suggestionsFor({ sources }: Pick<ReviewItem, "sources">, suggestions: readonly Pick<Suggestion, "id" | "at" | "more">[]): string[] {
  const isIn = ({ at }: Pick<Suggestion, "at">) => sources.some(({ unit }) => unit.start <= at && at < unit.end);
  return suggestions.filter((one) => isIn(one) || (one.more ?? []).some(isIn)).map(({ id }) => id);
}
