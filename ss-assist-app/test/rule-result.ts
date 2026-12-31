import type { RuleResult, RuleResultCondition } from "../src/domain/build/rules/result";
import type { Question, QuestionSet } from "../src/domain/question-set/types";
import { column, question, setWithPages } from "./question-set-builder";

// A synthetic set for the rules of a specification build (slice 18 Task 5): a kennel scheme with a multi-page and a table.

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

const table = (formName: string, controlType: string, keyColumn: string | null): Question =>
  question(formName, controlType, [
    { ...column("Name"), key: keyColumn === "Name" },
    { ...column("Built", "Number"), key: false },
    { ...column("Value", "Money"), key: false },
    { ...column("Roof", "DropDown"), key: false, options: options("Tile", "Thatch", "Turf*") },
    { ...column("HeatedYN", "YesNo"), key: false },
    { ...column("Inspected", "CheckBox"), key: false },
  ]);

export const DECLARATIONS = ["TruthYN", "LicenceYN", "VetYN", "FenceYN", "AlarmYN", "InsuredYN"];

export function kennelRuleSet(): QuestionSet {
  const set = setWithPages(
    [
      { ...question("Region", "DropDown"), options: options("North", "South", "East") },
      question("Dogs", "Number"),
      question("Notes", "TextArea"),
      question("Start", "DatePicker"),
      question("FireCover", "CheckBox"),
      question("Load", "Percentage"),
      question("Fee", "Money"),
      ...DECLARATIONS.map((name) => question(name, "YesNo")),
    ],
    [table("Kennels", "MultiPage", "Name"), table("Claims", "TableControl", "Name"), table("Loose", "TableControl", null)],
    [question("AfterYN", "YesNo")],
  );
  return { ...set, questionPages: set.questionPages.map((page, index) => ({ ...page, isPostQuote: index === 2 })) };
}

export const test = (questionName: string, name: RuleResultCondition["test"], ...answers: string[]): RuleResultCondition => ({ question: questionName, measure: "answer", test: name, answers });

export function ruleResult(anyOf: RuleResultCondition[][], fields: Partial<RuleResult> = {}): RuleResult {
  return { unitId: "unit-1", kind: "refer", anyOf, reason: "The kennel needs a review", authorityLevel: 9, endorsement: null, untested: null, untestedKinds: [], ...fields };
}
