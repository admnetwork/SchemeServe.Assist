import { readReference, type Reference } from "../formula/parse";
import { hasMoneyAmount } from "../ingest/conversions";
import { CALCULATION_PAGE_NAMES } from "../question-set/calculation-page";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet, Rule as TriggerRule, TableColumn } from "../question-set/types";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import { ratingFigureNames } from "../quote/quote-answers";
import type { Rule, RuleAction, RuleCondition } from "../rules/types";
import type { InternalReason } from "./types";

// Which rules and triggers show a figure of the price, so that the figure does not go to another insurer (slice 13 Task 30,
// review R1). A type or a name that has no decision here is "unknown", and the fact is then internal.

// What a question holds.
// - figure: a figure of the price by its page, its group, or its type, or the amount of a charge.
// - named: only its name has a money word, such as premium or fee. "Is a fee charged for this activity" is one too, so a test of
//   it counts only when the test can show a figure (showsFigure).
// - priced: the answer changes the price, because the question has a charge, or its name has the word load or discount. A rule that
//   sets it sets the price. A rule that only tests it, such as "refer when there are more than 3 rows", shows no figure.
// - amount: an amount of money or a percentage that a person gives, such as a sum insured.
// - plain: each other answer.
type Holds = "figure" | "named" | "priced" | "amount" | "plain";
type Reason = Extract<InternalReason, "commercial" | "unknown">;

const RANK: Readonly<Record<Holds, number>> = { plain: 0, amount: 1, priced: 2, named: 3, figure: 4 };

// The words of a name, such as Minimum and Premium in MinimumPremium. A set can keep a figure in a Text question, so the type
// alone does not find it.
// Only a whole word counts, so Corporate and RateableValue have no such word.
const FIGURE_WORDS: ReadonlySet<string> = new Set(["premium", "premiums", "rate", "rates", "fee", "fees", "commission", "commissions", "tax", "taxes", "ipt"]);
// These are also normal words of a risk, such as LoadBearingWalls and LoadingBay.
const PRICED_WORDS: ReadonlySet<string> = new Set(["load", "loads", "loading", "loadings", "discount", "discounts"]);
const hasWord = (name: string, words: ReadonlySet<string>): boolean => name.split(/[^A-Za-z]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).some((word) => words.has(word.toLowerCase()));

const AMOUNT_TYPES: ReadonlySet<string> = new Set(["Money", "Percentage", "PercentageOfCover"]);
// A type that is not in the list of Core (question-set/control-types.ts), so ratingFigureNames does not have it.
const FIGURE_TYPES: ReadonlySet<string> = new Set(["TableLoad", "TableDiscount"]);

// SchemeServe finds a question with no regard to case (question-set/row-facts.ts). A cell of a row has the number of its row.
const keyOf = (name: string): string => name.trim().replace(/_Row#?\d+(?=_|$)/i, "").toLowerCase();

export type FigureIndex = Readonly<{
  // False when Assist did not read a set. A question can then be a figure in that set.
  isWhole: boolean;
  // What the question or the column with the name holds. Undefined when the name is not in a set.
  of: (name: string) => Holds | undefined;
  // The same for a question with all its columns.
  ofTable: (name: string) => Holds | undefined;
  // The same for a name that can also be the name of a column alone.
  ofCell: (name: string) => Holds | undefined;
}>;

// The sets that decide. null is a set that Assist did not read. A name that is a figure in one set is a figure.
export function figureIndex(sets: readonly (QuestionSet | null)[]): FigureIndex {
  const names = new Map<string, Holds>();
  const tables = new Map<string, Holds>();
  const cells = new Map<string, Holds>();
  const add = (map: Map<string, Holds>, name: string, holds: Holds) => {
    const before = map.get(keyOf(name));
    if (before === undefined || RANK[holds] > RANK[before]) map.set(keyOf(name), holds);
  };
  for (const name of CALCULATION_PAGE_NAMES) add(names, name, "figure");
  for (const set of sets) {
    if (set === null) continue;
    const ratingFigures = ratingFigureNames(set);
    const holdsOf = ({ controlType, group }: Pick<TableColumn, "controlType" | "group">, name: string, own: string | null): Holds => {
      if (group === "Calculation" || FIGURE_TYPES.has(controlType ?? "") || ratingFigures.has(name.toLowerCase())) return "figure";
      if (hasWord(own ?? "", FIGURE_WORDS)) return "named";
      if (hasWord(own ?? "", PRICED_WORDS)) return "priced";
      return AMOUNT_TYPES.has(controlType ?? "") ? "amount" : "plain";
    };
    for (const { name, kind, owner, pageIndex, questionIndex, columnIndex } of buildNameIndex(set).entries) {
      const page = set.questionPages[pageIndex];
      const question = page.questions[questionIndex];
      const column = columnIndex === null ? null : question.columns[columnIndex];
      const hasCharge = question.charges.length + question.modifiers.length > 0;
      const control = column ?? question;
      const alone = page.isCalculationPage ? "figure" : holdsOf(control, kind === "composite" ? (owner ?? name) : name, control.formName);
      const holds = hasCharge && RANK[alone] < RANK.priced ? "priced" : alone;
      add(names, name, holds);
      add(tables, question.formName ?? name, holds);
      if (kind === "column" && column?.formName) add(cells, column.formName, holds);
    }
    for (const { charges, modifiers } of set.questionPages.flatMap(({ questions }) => questions)) {
      for (const { formName } of [...charges, ...modifiers]) if (formName) add(names, formName, "figure");
    }
    for (const { formName } of set.riskGroups.flatMap(({ modifiers }) => modifiers)) if (formName) add(names, formName, "figure");
  }
  const worst = (name: string, ...maps: ReadonlyMap<string, Holds>[]): Holds | undefined => maps.flatMap((map) => map.get(keyOf(name)) ?? []).sort((a, b) => RANK[b] - RANK[a])[0];
  return { isWhole: !sets.includes(null), of: (name) => worst(name, names), ofTable: (name) => worst(name, names, tables), ofCell: (name) => worst(name, names, cells) };
}

// unknown is the stronger reason: Task 34 can show a commercial fact to its own insurer, and never an unknown one.
export const strongest = (reasons: readonly (Reason | undefined)[]): Reason | undefined => (reasons.includes("unknown") ? "unknown" : reasons.find((reason) => reason !== undefined));

// The reason for a test of a question that holds this. The amount that a person gives stays, because a rule such as "refer when the sum insured is
// over 50,000" is not a price.
// shows is true when the test can show a figure.
function forTest(holds: Holds | undefined, { isWhole }: FigureIndex, shows: boolean): Reason | undefined {
  if (holds === "figure" || (holds === "named" && shows)) return "commercial";
  return holds === undefined || !isWhole ? "unknown" : undefined;
}

// True when a test value can show a figure. It has a digit, or a mark that is not in normal text, such as [ or %. The name of a
// question also counts. "Yes", "Yes, No", and an empty value show no figure.
const showsFigure = (value: string | null, figures: FigureIndex): boolean => value !== null && value.trim() !== "" && (!/^[\p{L}\p{M}\s.,;:'’"()&/!?-]*$/u.test(value) || figures.ofCell(value) !== undefined);

// The operators whose value code cannot read: the value is in a file or in the sanctions data, or it is a pattern.
const UNREAD_OPERATORS: ReadonlySet<string> = new Set(["In_File", "Not_In_File", "In_Sanctions_Data", "Regular_Expression"]);
const UNREAD_TESTS: ReadonlySet<string> = new Set(["REGEX", "NOT_REGEX", "LOOKUP_EQUAL", "LOOKUP_NOT_EQUAL", "IN_LOOKUP", "NOT_IN_LOOKUP"]);
const operatorOf = ({ operator }: RuleCondition): string => (operator.known ? operator.name : operator.text);
const conditionShows = (item: RuleCondition, figures: FigureIndex): boolean => UNREAD_OPERATORS.has(operatorOf(item)) || showsFigure(item.testValue, figures);

// A reference is in a formula, so the test can show a figure.
function forReference(reference: Reference, figures: FigureIndex): Reason | undefined {
  switch (reference.kind) {
    case "answer":
    case "bare":
      return forTest(figures.of(reference.name), figures, true);
    case "row":
      return forTest(figures.of(`${reference.name}_${reference.column}`), figures, true);
    case "matrix":
      return reference.value === "Cover" ? forTest(figures.of(reference.name), figures, true) : "commercial";
    case "record":
      return hasWord(reference.field, FIGURE_WORDS) ? "commercial" : undefined;
    default:
      return undefined;
  }
}

// The reason for the references of a text, such as [StockValue_Value]. [Record] alone is the object of HasEndorsement.
function forReferences(text: string, figures: FigureIndex): Reason | undefined {
  return strongest(
    [...text.matchAll(/\[([^\]]*)\]/g)].map(([, name]) => {
      if (name === "Record") return undefined;
      try {
        return forReference(readReference(name, 0), figures);
      } catch {
        // readReference refuses a name that is not in the formula subset.
        return "unknown";
      }
    }),
  );
}

const parameterOf = ({ parameters }: RuleAction | RuleCondition, name: string): string => parameters.find((item) => item.name === name && item.value?.trim())?.value ?? "";

// The types of condition that have a decision. Each other type is unknown.
const CONDITIONS: ReadonlyMap<string, (condition: RuleCondition, figures: FigureIndex) => Reason | undefined> = new Map([
  ["Always Run", () => undefined],
  ["Get Answer", (item, figures) => forTest(figures.of(parameterOf(item, "QuestionName")), figures, conditionShows(item, figures))],
  // The value is a number of rows, so it is no figure of the question.
  ["Table Row Count", (item, figures) => forTest(figures.of(parameterOf(item, "QuestionName")), figures, false)],
  ...["Get Multipage Child (by name)", "Get Table Column (by name)"].map((type) => [type, (item: RuleCondition, figures: FigureIndex) => forTest(figures.of(`${parameterOf(item, "QuestionName")}_${parameterOf(item, "ColumnName")}`), figures, conditionShows(item, figures))] as const),
  // The base of the column index is not known, so each column of the table counts. The digit of the index does not count.
  ...["Get Table Column", "Get Multipage"].map((type) => [type, (item: RuleCondition, figures: FigureIndex) => forTest(figures.ofTable(parameterOf(item, "QuestionName")), figures, conditionShows(item, figures))] as const),
  ["Formula", (item, figures) => forReferences(parameterOf(item, "FormulaOne"), figures)],
]);

const conditionReason = (item: RuleCondition, figures: FigureIndex): Reason | undefined => {
  const decide = CONDITIONS.get(item.conditionTypeName ?? "");
  // The brackets of a pattern are no reference.
  const value = operatorOf(item) === "Regular_Expression" ? "" : (item.testValue ?? "");
  return decide ? strongest([decide(item, figures), forReferences(value, figures)]) : "unknown";
};

// A value that SchemeServe works out: a reference, a function, or a sum. A date has the marks of a sum, and it is not one.
const isFormula = (value: string): boolean => /\[[^\]]*\]|^\s*=|[*+]|\b(?:IF|MIN|MAX|FLOOR)\s*\(|\d\s*\/\s*[\d.]/i.test(value) && !/^\s*\d{1,4}\/\d{1,2}\/\d{1,4}\s*$/.test(value);

// The reason for a value that an action puts in a question.
function forSet(question: string, value: string, figures: FigureIndex): Reason | undefined {
  if (isFormula(value)) return "commercial";
  const holds = figures.of(question);
  if (holds === "figure" || holds === "named" || holds === "priced") return "commercial";
  if (holds === undefined || !figures.isWhole) return "unknown";
  // An amount in another question: code cannot tell a price from a limit. 0 is no amount.
  const isAmount = holds === "amount" && /\d/.test(value) && Number(value) !== 0;
  return isAmount || hasMoneyAmount(value) ? "unknown" : undefined;
}

const COMMERCIAL = (): Reason => "commercial";
const PLAIN = (): undefined => undefined;

// The types of action that have a decision. Each other type is unknown. facts.test.ts names each type that Assist knows.
const ACTIONS: ReadonlyMap<string, (action: RuleAction, figures: FigureIndex) => Reason | undefined> = new Map([
  ...["Set Rate", "Set Fee", "Set Risk Group Commission", "Set Risk Group Insurer Commission", "Set Minimum Net Premium", "Set Risk Group Minimum Net Premium"].map((type) => [type, COMMERCIAL] as const),
  ...["Refer", "Decline", "Include Endorsement", "Remove Endorsement", "Generate Document"].map((type) => [type, PLAIN] as const),
  ["Set Answer", (item: RuleAction, figures: FigureIndex) => forSet(parameterOf(item, "QuestionName"), parameterOf(item, "AnswerValue"), figures)] as const,
  ["Set Cover", (item: RuleAction, figures: FigureIndex) => forSet(parameterOf(item, "QuestionName"), parameterOf(item, "Cover"), figures)] as const,
]);

// The reason that a rule is internal. hasWords is false for a condition or an action that code has no words for. Its meaning is
// not known, unless its type always sets a price.
export function ruleReason({ conditions, actions }: Rule, hasWords: (item: RuleCondition | RuleAction) => boolean, figures: FigureIndex): Reason | undefined {
  return strongest([
    ...conditions.map((item) => (hasWords(item) ? conditionReason(item, figures) : "unknown")),
    ...actions.map((item) => {
      const decide = ACTIONS.get(item.actionTypeName ?? "");
      return decide === undefined || (decide !== COMMERCIAL && !hasWords(item)) ? "unknown" : decide(item, figures);
    }),
  ]);
}

// The reason that a trigger is internal. The rule of a hidden trigger has a mark of the Mono editor and no value.
export function triggerReason(rules: readonly TriggerRule[], figures: FigureIndex): Reason | undefined {
  return strongest(
    rules.map(({ testQuestionName, testParameterColumnIndex, testParameter, testType, testValue, testValueType }) => {
      if (testValue === HIDDEN_TRIGGER_VALUE) return undefined;
      const tested = testQuestionName === null ? undefined : testParameterColumnIndex ? figures.ofTable(testQuestionName) : figures.ofCell(testQuestionName);
      // The parameter is the name of a data lookup (QuoteApi/DAL/ValidationData.cs:823).
      const shows = UNREAD_TESTS.has(testType) || testValueType === "Field" || testValueType === "Lookup" || showsFigure(testValue, figures) || showsFigure(testParameter, figures);
      return strongest([forTest(tested, figures, shows), testValueType === "Field" && testValue ? forTest(figures.ofCell(testValue), figures, true) : undefined]);
    }),
  );
}
