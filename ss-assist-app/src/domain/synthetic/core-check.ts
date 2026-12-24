import { isNumberControl } from "../ingest/check-mapping";
import { foldedAnswers, questionsInPlay } from "../ingest/in-play";
import { requiredParts } from "../ingest/manual-rows";
import { upper, type Match } from "../ingest/rule-match";
import { quoteScope, type QuoteScope, type QuoteType, type ScopedQuestion } from "../ingest/set-behaviour";
import { compositeSuffixes, parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionPage, QuestionSet, Rule } from "../question-set/types";
import type { QuoteAnswer } from "../quote/quote-answers";
import { dateLimit, holds, LOOKUP_TYPES, lookupMatch, pageRules, ruleText, UNFILLED_TEXT, type ValueContext } from "./values";

// The check that Core makes on the answers of a request, from the defaults and the answers that go out. It does not know
// how the generator made the answers, so it finds a fault that the generator did not see.
// Source: ../SchemeServe.Core at 8274e3ec7. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs. IVS is
// SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs. RES is
// SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs.

export type CoreFault = {
  // The answer name that Core checks. A column of a table with no row has no row in its name.
  name: string;
  // The question of the name, without the row: a form name of the set, or the name itself.
  formName: string;
  // The row, or null.
  row: string | null;
  // type: a check that comes from the question type. page: a rule of a page validator.
  source: "type" | "page";
  // not-read: code cannot tell if the check passes.
  problem: "fails" | "not-read";
  rule: string;
  detail: string | null;
};

const YES: Match = { known: true, value: true };
const NO: Match = { known: true, value: false };
const DATE_LIMITED: readonly (ControlType | null)[] = ["DatePicker", "ExpiryDate", "InceptionDate"];

// The default postcode form (VD:27), which Core compiles with IgnoreCase (VD:386).
const DEFAULT_POSTCODE = "^(([a-z]{1,2}[0-9][0-9a-z]{0,1} {0,1}[0-9][a-z]{2})|(bfpo [0-9]{1,3}|eire|ire|ireland))$";

const typeRule = (testType: Rule["testType"], testValueType: Rule["testValueType"]): Rule => ({
  testQuestionName: null,
  warningText: null,
  testValue: "",
  testParameter: "",
  testParameterColumnIndex: 1,
  testType,
  testValueType,
  actionType: "Validation",
});

// A question that no trigger targets, on each page. It is in play when the page is visible.
const probeName = (index: number) => `AssistPage${index}`;

function withProbes(set: QuestionSet): QuestionSet {
  const probe = (page: QuestionPage, index: number): QuestionPage => {
    const model = page.questions[0];
    if (model === undefined) return page;
    const question = { ...model, formName: probeName(index), controlType: "Text", required: false, columns: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    return { ...page, questions: [...page.questions, question] };
  };
  return { ...set, questionPages: set.questionPages.map(probe) };
}

type State = boolean | "unknown";
type Check = { label: string; match: Match };

class CoreCheck {
  private readonly scope: QuoteScope;
  private readonly scoped: ReadonlyMap<string, ScopedQuestion>;
  private readonly values: ReadonlyMap<string, string>;
  private readonly targets: ReadonlySet<string | null>;
  private readonly visible: ReadonlySet<string>;
  private readonly notSure: ReadonlySet<string>;
  private readonly rows = new Map<string, string[]>();

  constructor(
    private readonly set: QuestionSet,
    quoteType: QuoteType,
    answers: Readonly<Record<string, string>>,
    tableOf: (name: string) => string | undefined,
    private readonly context: ValueContext,
    private readonly postcodeRegex: string | undefined,
  ) {
    this.scope = quoteScope(set, quoteType);
    this.scoped = new Map(this.scope.questions.map((item) => [item.name, item]));
    this.values = new Map(Object.entries(answers).map(([name, value]) => [upper(name), value]));
    this.targets = new Set(this.scope.pages.flatMap((page) => page.questionTriggers.map((trigger) => trigger.targetQuestion)));
    for (const [parent, type] of this.scope.multiRow) this.rows.set(parent, this.rowsOf(parent, type, Object.keys(answers)));
    // questionsInPlay gives row 0 of a table, because the quote writes it. Core gives that row no state, and checks the names
    // with no row when the table has no later row. But a rule can still read a value of row 0. Names match with no regard
    // to case, and only "_Row" starts a row. So "_ROW#0" keeps the value and gives no row.
    const isTableRowZero = (name: string) => /_Row#0$/.test(name) && parseControlType(this.scope.multiRow.get(tableOf(name) ?? "") ?? null) === "TableControl";
    const read = Object.fromEntries(Object.entries(answers).map(([name, value]) => [isTableRowZero(name) ? upper(name) : name, value]));
    const { questions, unknown } = questionsInPlay(withProbes(set), read, quoteType, { now: context.now });
    this.visible = new Set(questions.map((question) => question.name));
    this.notSure = new Set(unknown.map((question) => question.name));
  }

  // GetMultiRowIndexes (IVS:71-129). A table with no row gives "", the name with no row.
  private rowsOf(parent: string, type: string, names: readonly string[]): string[] {
    const found = new Set(parseControlType(type) === "MultiPage" ? ["_Row#0"] : []);
    for (const name of names) {
      const at = name.indexOf("_Row");
      if (at < 0 || name.includes("_Row#0") || name.endsWith("_RowCount")) continue;
      if (upper(name).startsWith(upper(`${parent}_`))) found.add(name.slice(at));
    }
    return found.size === 0 ? [""] : [...found];
  }

  private value(name: string): string {
    return this.values.get(upper(name)) ?? "";
  }

  private stateOf(name: string): State {
    return this.visible.has(name) ? true : this.notSure.has(name) ? "unknown" : false;
  }

  // The state of a name that has no trigger of its own: the state of the table, or else the state of the page (IVS:390-414).
  private stateAround(item: ScopedQuestion): State {
    if (item.parent !== null && this.targets.has(item.parent)) return this.stateOf(item.parent);
    return this.stateOf(probeName(this.set.questionPages.findIndex((page) => (page.questionPageId ?? "") === item.pageId)));
  }

  // The checks that Core adds for the type of a question (VD:98-160), by the part that each check reads.
  private typeChecks(item: ScopedQuestion, row: string): { part: string; state: State; checks: Check[] }[] {
    const type = parseControlType(item.controlType);
    const source = item.column ?? item.question;
    const at = (part: string) => this.value(`${item.name}${part}${row}`);
    const required = !item.required ? [] : compositeSuffixes(item.controlType).length === 0 && type !== "Client.EmailAndPassword" ? [""] : requiredParts(type, item.parent !== null).map((part) => `_${part}`);
    const found = new Map<string, Check[]>();
    const add = (part: string, label: string, match: Match) => found.set(part, [...(found.get(part) ?? []), { label, match }]);
    for (const part of required) add(part, "required", at(part) === "" ? NO : YES);
    const value = at("");
    if (isNumberControl(type)) add("", "number", holds(typeRule("DATATYPE", "Decimal"), value, this.context));
    else if (DATE_LIMITED.includes(type)) {
      add("", "date", holds(typeRule("DATATYPE", "Date"), value, this.context));
      // Core reads the limits of the table for a column (VD:560-638).
      add("", "date limit", dateLimit(value, item.question, this.context.today));
    } else if (type === "DropDown" || type === "Radio") {
      // Core joins the options with "|" (VD:345-373).
      const options = (source.options ?? []).flatMap((option) => (option.value ?? "").split("|"));
      add("", "option", value === "" || options.some((option) => upper(option) === upper(value)) ? YES : NO);
    } else if (type !== null && LOOKUP_TYPES.includes(type)) add("", "lookup", lookupMatch(source.fileLookup ?? "", value, this.context));
    else if (type === "Client.Email" || type === "Client.EmailAndPassword") {
      add("_Email", "email", holds(typeRule("EMAIL", "String"), at("_Email"), this.context));
      add("_Email", "confirm email", upper(at("_Email")) === upper(at("_ConfirmEmail")) ? YES : NO);
      if (type === "Client.EmailAndPassword") add("_Password", "confirm password", upper(at("_Password")) === upper(at("_ConfirmPassword")) ? YES : NO);
    } else if (type === "Address" || type === "Client.Address") add("_Postcode", "postcode", this.postcode(at("_Postcode")));
    // A required rule names its question, so the state of the question counts. Any other check on a part reads the state
    // around the question, also when a trigger hides the question.
    return [...found].map(([part, checks]) => ({ part, checks, state: part === "" || required.includes(part) ? this.stateOf(`${item.name}${row}`) : this.stateAround(item) }));
  }

  private postcode(value: string): Match {
    if (value === "") return YES;
    try {
      return new RegExp(this.postcodeRegex ?? DEFAULT_POSTCODE, "i").test(value) ? YES : NO;
    } catch {
      return { known: false, reason: "Code cannot read the postcode form of the scheme." };
    }
  }

  // The state of the name of a page rule. A page rule carries no page name (VD:793-853). So the page hides the name only
  // when a check of the question type gave it a state first.
  private ruleState(name: string, row: string, typeStates: ReadonlyMap<string, State>): State {
    const known = typeStates.get(`${name}${row}`);
    if (known !== undefined) return known;
    const item = this.scoped.get(name);
    if (this.targets.has(name)) return item === undefined ? "unknown" : this.stateOf(`${name}${row}`);
    return item !== undefined && item.parent !== null && this.targets.has(item.parent) ? this.stateOf(item.parent) : true;
  }

  faults(): CoreFault[] {
    const faults: CoreFault[] = [];
    const typeStates = new Map<string, State>();
    const failed = new Set<string>();
    const add = (fault: Omit<CoreFault, "problem" | "detail">, state: State, match: Match) => {
      // Core keeps the first error of a name.
      if (state === false || (match.known && match.value) || failed.has(fault.name)) return;
      const isSure = state === true && match.known;
      if (isSure) failed.add(fault.name);
      faults.push({ ...fault, problem: isSure ? "fails" : "not-read", detail: isSure ? null : match.known ? UNFILLED_TEXT["in-play-unknown"] : match.reason });
    };
    for (const item of this.scope.questions) {
      for (const row of item.parent === null ? [""] : this.rows.get(item.parent)!) {
        for (const { part, state, checks } of this.typeChecks(item, row)) {
          const name = `${item.name}${part}${row}`;
          typeStates.set(name, state);
          for (const { label, match } of checks) add({ name, formName: item.name, row: row || null, source: "type", rule: label }, state, match);
        }
      }
    }
    for (const { name, rule } of pageRules(this.scope)) {
      const parent = this.scope.columnParents.get(name)?.formName;
      for (const row of parent === undefined || parent === null ? [""] : this.rows.get(parent)!) {
        const owner = this.scoped.has(name) ? name : (this.scope.questions.find((item) => compositeSuffixes(item.controlType).some((suffix) => name === `${item.name}_${suffix}`))?.name ?? name);
        add({ name: `${name}${row}`, formName: owner, row: row || null, source: "page", rule: ruleText(rule) }, this.ruleState(name, row, typeStates), holds(rule, this.value(`${name}${row}`), this.context));
      }
    }
    return faults;
  }
}

// The faults of the answers. defaults holds the defaults that :initialise saved, and Core keeps each one that no answer
// replaces.
export function coreFaults(
  set: QuestionSet,
  quoteType: QuoteType,
  defaults: Readonly<Record<string, string>>,
  answers: readonly QuoteAnswer[],
  tableOf: (name: string) => string | undefined,
  context: ValueContext,
  postcodeRegex?: string,
): CoreFault[] {
  const sent = answers.map((answer) => [answer.questionName, answer.value] as const);
  return new CoreCheck(set, quoteType, foldedAnswers(defaults, sent), tableOf, context, postcodeRegex).faults();
}
