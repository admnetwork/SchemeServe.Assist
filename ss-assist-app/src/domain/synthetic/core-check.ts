import { isNumberControl, postcodeForm } from "../ingest/check-mapping";
import { coreReading, foldedAnswers, type CoreReading, type InPlayState } from "../ingest/in-play";
import { requiredParts } from "../ingest/manual-rows";
import { upper, type Match } from "../ingest/rule-match";
import type { QuoteType, ScopedQuestion } from "../ingest/set-behaviour";
import { compositeSuffixes, DATE_QUESTION_TYPES, parseControlType } from "../question-set/control-types";
import type { QuestionSet, Rule } from "../question-set/types";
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
  // type: a check that comes from the question type. page: a rule of a page validator. trigger: the triggers stop Core, and
  // name is a question or a page of these triggers.
  source: "type" | "page" | "trigger";
  // not-read: code cannot tell if the check passes.
  problem: "fails" | "not-read";
  rule: string;
  detail: string | null;
};

const YES: Match = { known: true, value: true };
const NO: Match = { known: true, value: false };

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

type Check = { label: string; match: Match };

class CoreCheck {
  private readonly scoped: ReadonlyMap<string, ScopedQuestion>;
  private readonly values: ReadonlyMap<string, string>;

  constructor(
    private readonly core: CoreReading,
    answers: Readonly<Record<string, string>>,
    private readonly context: ValueContext,
    private readonly postcodeRegex: string | undefined,
  ) {
    this.scoped = new Map(core.scope.questions.map((item) => [item.name, item]));
    this.values = new Map(Object.entries(answers).map(([name, value]) => [upper(name), value]));
  }

  private value(name: string): string {
    return this.values.get(upper(name)) ?? "";
  }

  // The rows that Core reads. "" stands for the name with no row.
  private rowsOf(table: string | null): string[] {
    return table === null ? [""] : this.core.rowsOf(table).map((row) => row ?? "");
  }

  // The checks that Core adds for the type of a question (VD:98-160), by the part that each check reads.
  private typeChecks(item: ScopedQuestion, row: string): { part: string; state: InPlayState; checks: Check[] }[] {
    const type = parseControlType(item.controlType);
    const source = item.column ?? item.question;
    const at = (part: string) => this.value(`${item.name}${part}${row}`);
    // A type with no parts in the rule of Core takes the name with no part (VD:685-724). That is so for an email column too.
    const parts = requiredParts(type, item.parent !== null).map((part) => `_${part}`);
    const required = !item.required ? [] : parts.length === 0 ? [""] : parts;
    const found = new Map<string, Check[]>();
    const add = (part: string, label: string, match: Match) => found.set(part, [...(found.get(part) ?? []), { label, match }]);
    for (const part of required) add(part, "required", at(part) === "" ? NO : YES);
    const value = at("");
    if (isNumberControl(type)) add("", "number", holds(typeRule("DATATYPE", "Decimal"), value, this.context));
    else if (type !== null && DATE_QUESTION_TYPES.includes(type)) {
      add("", "date", holds(typeRule("DATATYPE", "Date"), value, this.context));
      // Core reads the limits of the table for a column (VD:560-638).
      add("", "date limit", dateLimit(value, item.question, this.context.today));
    } else if (type === "DropDown" || type === "Radio") {
      // Core joins the options with "|" (VD:345-373).
      const options = (source.options ?? []).flatMap((option) => (option.value ?? "").split("|"));
      add("", "option", value === "" || options.some((option) => upper(option) === upper(value)) ? YES : NO);
    } else if (type !== null && LOOKUP_TYPES.includes(type)) add("", "lookup", lookupMatch(source.fileLookup ?? "", value, this.context));
    else if (type === "Client.Email" || type === "Client.EmailAndPassword") {
      // The confirmation of a column has no row in its name (VD:480-488, VD:515-524). So Core refuses each email there.
      const confirm = (part: string) => (item.parent === null ? at(part) : this.value(`${item.name}${part}`));
      add("_Email", "email", holds(typeRule("EMAIL", "String"), at("_Email"), this.context));
      add("_Email", "confirm email", upper(at("_Email")) === upper(confirm("_ConfirmEmail")) ? YES : NO);
      if (type === "Client.EmailAndPassword") add("_Password", "confirm password", upper(at("_Password")) === upper(confirm("_ConfirmPassword")) ? YES : NO);
    } else if (type === "Address" || type === "Client.Address") add("_Postcode", "postcode", this.postcode(at("_Postcode")));
    // The state of the exact name comes first. A required rule also names its question, so the state of the question counts.
    // Any other check on a part reads the state around the question, also when a trigger hides the question (IVS:390-414).
    return [...found].map(([part, checks]) => {
      const question = required.includes(part) ? this.core.stateOf(`${item.name}${row}`) : undefined;
      return { part, checks, state: this.core.stateOf(`${item.name}${part}${row}`) ?? question ?? this.core.stateAround(item) };
    });
  }

  private postcode(value: string): Match {
    if (value === "") return YES;
    const form = postcodeForm(this.postcodeRegex);
    return form === null ? { known: false, reason: "Code cannot read the postcode form of the scheme." } : form.test(value) ? YES : NO;
  }

  // The state of the name of a page rule. A page rule carries no page name (VD:793-853). So the page hides the name only
  // when a check of the question type gave it a state first. A title column has no check, but its table can hide it.
  private ruleState(name: string, row: string, typeStates: ReadonlyMap<string, InPlayState>): InPlayState {
    const table = this.core.scope.columnParents.get(name)?.formName ?? null;
    return typeStates.get(`${name}${row}`) ?? this.core.stateOf(`${name}${row}`) ?? (table === null ? undefined : this.core.stateOf(table)) ?? true;
  }

  // Core stops with an error before it checks an answer.
  private stop(): CoreFault[] {
    const { loadErrors, loop } = this.core;
    const fault = (name: string, rule: string, detail: string, isCertain = true): CoreFault => {
      const row = /_Row.*$/.exec(name)?.[0] ?? null;
      return { name, formName: row === null ? name : name.slice(0, -row.length), row, source: "trigger", problem: isCertain ? "fails" : "not-read", rule, detail };
    };
    if (loop !== null) return [fault(loop.names[0] ?? "", "trigger loop", `The triggers of ${loop.names.join(", ")} change each other without end.`, loop.isCertain)];
    return loadErrors.map((issue) => {
      switch (issue.kind) {
        case "missing-trigger-page":
          return fault(issue.pageName ?? "", "trigger", "A page trigger names a page that the set does not have.");
        case "null-trigger-target":
          return fault(issue.pageId, "trigger", "A question trigger of the page names no question.");
        default:
          return fault("target" in issue ? issue.target : "", "trigger", "A rule of the trigger names no question.");
      }
    });
  }

  faults(): CoreFault[] {
    const stop = this.stop();
    if (stop.length > 0) return stop;
    const faults: CoreFault[] = [];
    const typeStates = new Map<string, InPlayState>();
    const failed = new Set<string>();
    const add = (fault: Omit<CoreFault, "problem" | "detail">, state: InPlayState, match: Match) => {
      // Core keeps the first error of a name.
      if (state === false || (match.known && match.value) || failed.has(fault.name)) return;
      const isSure = state === true && match.known;
      if (isSure) failed.add(fault.name);
      faults.push({ ...fault, problem: isSure ? "fails" : "not-read", detail: isSure ? null : match.known ? UNFILLED_TEXT["in-play-unknown"] : match.reason });
    };
    for (const item of this.core.scope.questions) {
      for (const row of this.rowsOf(item.parent)) {
        for (const { part, state, checks } of this.typeChecks(item, row)) {
          const name = `${item.name}${part}${row}`;
          typeStates.set(name, state);
          for (const { label, match } of checks) add({ name, formName: item.name, row: row || null, source: "type", rule: label }, state, match);
        }
      }
    }
    for (const { name, rule } of pageRules(this.core.scope)) {
      const parent = this.core.scope.columnParents.get(name)?.formName ?? null;
      for (const row of this.rowsOf(parent)) {
        const owner = this.scoped.has(name) ? name : (this.core.scope.questions.find((item) => compositeSuffixes(item.controlType).some((suffix) => name === `${item.name}_${suffix}`))?.name ?? name);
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
  context: ValueContext,
  postcodeRegex?: string,
): CoreFault[] {
  const sent = answers.map((answer) => [answer.questionName, answer.value] as const);
  const read = foldedAnswers(defaults, sent);
  return new CoreCheck(coreReading(set, read, quoteType, context.now), read, context, postcodeRegex).faults();
}
