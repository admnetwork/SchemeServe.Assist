import type { DisplayTriggerAction, Question, QuestionSet, Rule } from "../question-set/types";
import { lastOfEach } from "../last-of-each";
import { matchAnswer, upper as fold } from "./rule-match";
import { pageInScope, quoteScope, type QuoteScope, type QuoteType, type ScopedQuestion } from "./set-behaviour";

// questionsInPlay works out which questions Core's check asks for, from the answers so far. It follows Core line by
// line. Source: ../SchemeServe.Core.
// VD is SchemeServe.QuoteApi/DAL/ValidationData.cs: the triggers that Core builds for the quote type.
// IVS is SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs: the visibility that Core works out. The
// IVS lines are those of Core at 8274e3ec7.
// RES is SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs: the match of one rule.
//
// Core has two states for a question: visible or not. Here a third state, "unknown", stands for a rule that code
// cannot evaluate. It goes through each AND and OR as in three-valued logic, so a known result never rests on a guess.
//
// ResetIfHidden (IVS:270-276) writes a default into QuoteRequest. The rules read FullRequest, which Core reads again
// from the blob as a separate object (SchemeServe.QuoteApi/BLL/ValidationService.cs:157,
// SchemeServe.QuoteApi/DAL/QuoteBlobService.cs:168). Only when the blob has no request does FullRequest become the
// same object as QuoteRequest (ValidationService.cs:159-162). :validate-all saves the request to the blob before it
// validates (ValidationService.cs:120-129), so that fallback does not occur there. So the reset does not change a rule
// result on that route, and it is left out.
//
// Row 0. Core names it "_Row#0" (TableChild.cs:5) since 892c59cc9, 8ad3bdf92, and 46427ee66 (2026-11-30 to
// 2026-12-08). Core gives each multi-page the row "_Row#0", and checks it, also when no answer names it. Core never reads
// "_Row#0" of a table: a rule outside the table reads the later rows only, or the name with no row when there is no
// later row (IVS:71-129, RES:33-83). POST /quote writes that row all the same. So the cells of row 0 of a table stay in
// the result, each with the triggers of its own row, or a caller would remove the answers of the person. They stand in
// for the name with no row, which no answer of a quote can fill (docs/core-issues/r24-empty-table-lookup-column-fails.md).
// An older Core names the row "_Row0", and this code does not follow it.
//
// A load error makes Core refuse the whole set before it works out any trigger. Then each question is unknown.
//
// Task 9s: on request, each question in play that a Show trigger brings into play gets its reason (shownBy). Code
// evaluates the triggers once more on the final state, as IVS does, and keeps each condition that is true. A reason is
// given only when code is certain: no reason after a load error or a loop, for a question that is only possibly in
// play, or for a state that a Hide trigger takes part in.

export type { QuoteType } from "./set-behaviour";

// The state of a question or a page in Core: visible, hidden, or not known.
export type InPlayState = boolean | "unknown";
type Tri = InPlayState;

function and(a: Tri, b: Tri): Tri {
  if (a === false || b === false) return false;
  return a === true && b === true ? true : "unknown";
}

function or(a: Tri, b: Tri): Tri {
  if (a === true || b === true) return true;
  return a === false && b === false ? false : "unknown";
}

// The value of "if gate then value else false".
function gated(gate: Tri, value: Tri): Tri {
  if (gate === true) return value;
  if (gate === false) return false;
  return value === false ? false : "unknown";
}

// A rule after VD:787-853.
type CoreRule = {
  source: Rule;
  testQuestionName: string;
  // VD:847-850.
  testQuestionField: string | null;
  parentQuestionName: string | null;
  testIsMultiRow: boolean;
};

// A trigger after VD:867-911. A question trigger has the page name "", and a page trigger has no parent.
type CoreTrigger = {
  kind: "question" | "page";
  action: DisplayTriggerAction;
  target: string;
  pageName: string;
  parentQuestionName: string;
  targetIsMultiRow: boolean;
  rules: CoreRule[];
};

export type InPlayIssue =
  | {
      kind: "unevaluable-rule";
      trigger: "question" | "page";
      // The target question or page of the trigger.
      target: string;
      testQuestionName: string | null;
      testType: Rule["testType"];
      testValueType: Rule["testValueType"];
      reason: string;
    }
  // Core throws "Infinite loop detected in QuestionTriggers" (IVS:160-166), so its check fails.
  | { kind: "trigger-loop" }
  // The load errors below make Core refuse the whole set.
  // A page trigger names a page that the set does not have, or no page. Core throws at VD:164-166.
  | { kind: "missing-trigger-page"; pageName: string | null }
  // A question trigger of the page has no target. ContainsKey(null) throws at VD:198.
  | { kind: "null-trigger-target"; pageId: string }
  // A trigger rule has no test question. TryGetValue(null) throws at VD:794-795.
  | { kind: "rule-without-test-question"; trigger: "question" | "page"; target: string };

// One condition of a trigger that is true for the answers: the answer name that the rule read, with the row suffix
// of the cell, and the value that it read. An empty value means no answer.
export type InPlayCondition = { name: string; value: string };

// One branch of the reason of a question in play. "question": one Show trigger of the question, or of its multi-row
// parent, whose rules are all true. "page": the Show triggers of its page, which all hold. Any one branch is enough.
export type InPlayReason = { via: "question" | "page"; conditions: InPlayCondition[] };

export type InPlayQuestion = {
  // The answer name: the form name, or "<parent>_<column>", with the row suffix.
  name: string;
  // The name without the row suffix.
  formName: string;
  // The row suffix, such as "_Row#1", or null.
  row: string | null;
  pageId: string;
  parent: string | null;
  controlType: string | null;
  required: boolean;
  // Present only when the caller asks for the reasons, and code is certain that a Show trigger brings the question
  // into play. A question with no trigger has none. The branches are in the order of the triggers, and the conditions
  // of a branch in the order of the rules.
  shownBy?: InPlayReason[];
};

export type InPlayResult = {
  // The questions that Core's check asks for.
  questions: InPlayQuestion[];
  // The questions whose state rests on a rule that code cannot evaluate. Each such rule is in issues.
  unknown: InPlayQuestion[];
  issues: InPlayIssue[];
};

export type InPlayOptions = {
  // The time that the date tokens "[Now]" and "today" stand for (RES:20, RES:339-343).
  now?: Date;
  // True: give the reason of each question in play that a Show trigger brings into play (Task 9s).
  reasons?: boolean;
};

// The text of TABLE_ROW_HTML_SUFFIX and TABLE_ROW_COUNT_SUFFIX, and of TABLE_ROW_SUFFIX with the index 0.
// SchemeServe.QuoteApi/Models/SchemeServeObjects/TableChild.cs:5-10.
const ROW = "_Row";
const ROW_ZERO = "_Row#0";
const ROW_COUNT = "_RowCount";

// VD:787-853.
function convertRule(rule: Rule, scope: QuoteScope, targetParent: Question | undefined): CoreRule | undefined {
  // TryGetValue(null) throws, so Core refuses a rule with no test question.
  if (rule.testQuestionName === null) return undefined;
  let testQuestionName = rule.testQuestionName;
  let testParent = scope.columnParents.get(testQuestionName);
  if (testParent === undefined) {
    // VD:799-806: the first column name that ends with "_<name>" takes the name of its parent as a prefix.
    for (const [name, parent] of scope.columnParents) {
      if (name.endsWith(`_${testQuestionName}`)) {
        testParent = parent;
        testQuestionName = `${parent.formName ?? ""}_${testQuestionName}`;
        break;
      }
    }
  }
  const testIsMultiRow = testParent !== undefined;
  return {
    source: rule,
    testQuestionName,
    testQuestionField: rule.testValueType === "Field" ? rule.testValue : null,
    parentQuestionName: (testIsMultiRow ? testParent?.formName : targetParent?.formName) ?? null,
    testIsMultiRow,
  };
}

type Built = {
  questionTriggers: Map<string, CoreTrigger[]>;
  pageTriggers: Map<string, CoreTrigger[]>;
  issues: InPlayIssue[];
};

function unconvertedIssue(trigger: "question" | "page", target: string): InPlayIssue {
  return { kind: "rule-without-test-question", trigger, target };
}

// VD:162-216.
function buildTriggers(set: QuestionSet, scope: QuoteScope, quoteType: QuoteType): Built {
  const issues: InPlayIssue[] = [];
  const pageTriggers = new Map<string, CoreTrigger[]>();
  for (const trigger of set.pageTriggers) {
    const pageName = trigger.pageName;
    const target = set.questionPages.find((page) => pageName !== null && page.questionPageId !== null && fold(page.questionPageId) === fold(pageName));
    if (pageName === null || target === undefined) {
      issues.push({ kind: "missing-trigger-page", pageName });
      continue;
    }
    if (!pageInScope(target, quoteType)) continue;
    const rules: CoreRule[] = [];
    for (const rule of trigger.rules) {
      const converted = convertRule(rule, scope, undefined);
      if (converted === undefined) issues.push(unconvertedIssue("page", pageName));
      else rules.push(converted);
    }
    const list = pageTriggers.get(pageName) ?? [];
    list.push({ kind: "page", action: trigger.action, target: pageName, pageName, parentQuestionName: "", targetIsMultiRow: false, rules });
    pageTriggers.set(pageName, list);
  }
  const questionTriggers = new Map<string, CoreTrigger[]>();
  for (const page of scope.pages) {
    for (const trigger of page.questionTriggers) {
      const target = trigger.targetQuestion;
      if (target === null) {
        issues.push({ kind: "null-trigger-target", pageId: page.questionPageId ?? "" });
        continue;
      }
      const parent = scope.columnParents.get(target);
      const rules: CoreRule[] = [];
      for (const rule of trigger.rules) {
        const converted = convertRule(rule, scope, parent);
        if (converted === undefined) issues.push(unconvertedIssue("question", target));
        else rules.push(converted);
      }
      const list = questionTriggers.get(target) ?? [];
      list.push({
        kind: "question",
        action: trigger.action,
        target,
        pageName: "",
        parentQuestionName: parent?.formName ?? "",
        targetIsMultiRow: parent !== undefined,
        rules,
      });
      questionTriggers.set(target, list);
    }
  }
  return { questionTriggers, pageTriggers, issues };
}

// read holds the row suffixes that Core reads, by multi-row question. tableRowZero holds the tables with an answer in
// "_Row#0", which Core does not read, and the tables with no row, whose first row a quote needs.
type RowIndexes = { read: Map<string, string[]>; tableRowZero: Set<string> };

// The multi-row question that owns a cell name with no row suffix, or undefined. The name is a column name, or a part of
// a composite column. The longest column name wins, because the name of one question can start with the name of another.
// A column that the quote type does not show counts too, because POST /quote writes its row all the same
// (CaseRecordCreationService.cs:1340-1364). parents holds each folded column name, so that a set with hundreds of
// columns needs no search for each cell.
function cellOwner(parents: ReadonlyMap<string, Question>, cell: string): Question | undefined {
  let name = fold(cell);
  for (;;) {
    const parent = parents.get(name);
    if (parent !== undefined) return parent;
    const at = name.lastIndexOf("_");
    if (at === -1) return undefined;
    name = name.slice(0, at);
  }
}

// IVS:71-129. Each multi-page has "_Row#0". Each answer name with a row suffix adds its suffix to its multi-row question.
// The suffix is the text from the first "_Row" to the end. A name with "_Row#0" in it adds nothing.
function multiRowIndexes(scope: QuoteScope, answerNames: readonly string[]): RowIndexes {
  const read = new Map<string, string[]>();
  const tableRowZero = new Set<string>();
  const parents = new Map<string, Question>();
  for (const { name, parent, question } of scope.questions) {
    if (parent !== null || !scope.multiRow.has(name)) continue;
    for (const column of question.columns) {
      const key = fold(`${name}_${column.formName ?? ""}`);
      if (!parents.has(key)) parents.set(key, question);
    }
  }
  for (const [name, type] of scope.multiRow) {
    if (type === "MultiPage") read.set(name, [ROW_ZERO]);
  }
  for (const answerName of answerNames) {
    const at = answerName.indexOf(ROW);
    if (at === -1) continue;
    const suffix = answerName.slice(at);
    if (answerName.includes(ROW_ZERO)) {
      const owner = suffix === ROW_ZERO ? cellOwner(parents, answerName.slice(0, at)) : undefined;
      if (owner !== undefined && owner.controlType !== "MultiPage") tableRowZero.add(owner.formName ?? "");
      continue;
    }
    for (const multiRowName of scope.multiRow.keys()) {
      if (!fold(answerName).startsWith(fold(`${multiRowName}_`)) || answerName.endsWith(ROW_COUNT)) continue;
      const list = read.get(multiRowName);
      if (list === undefined) read.set(multiRowName, [suffix]);
      else if (!list.includes(suffix)) list.push(suffix);
    }
  }
  return { read, tableRowZero };
}

// The row suffixes of a column whose trigger code evaluates: the rows that Core reads, and "_Row#0" of a table in
// tableRowZero. Null stands for the name with no row, which Core uses when it reads no row (IVS:192-263).
function rowsOfTrigger(trigger: CoreTrigger, indexes: RowIndexes): (string | null)[] {
  if (!trigger.targetIsMultiRow) return [null];
  const read = indexes.read.get(trigger.parentQuestionName) ?? [null];
  return indexes.tableRowZero.has(trigger.parentQuestionName) ? [ROW_ZERO, ...read] : read;
}

class Visibility {
  // QuestionResponses and PageResponses. Each key keeps its case, as a Dictionary with the default comparer does.
  readonly questions = new Map<string, Tri>();
  readonly pages = new Map<string, Tri>();
  readonly issues: InPlayIssue[] = [];
  private readonly reported = new Set<string>();
  private readonly answers = new Map<string, string>();

  constructor(
    answers: Readonly<Record<string, string>>,
    private readonly indexes: RowIndexes,
    private readonly now: Date,
  ) {
    // Answers.GetValue ignores case (SchemeServe.QuoteApi/Models/Answers.cs:60-63). The first name wins.
    for (const [name, value] of Object.entries(answers)) {
      const key = fold(name);
      if (!this.answers.has(key)) this.answers.set(key, value);
    }
  }

  private report(trigger: CoreTrigger, rule: CoreRule, reason: string): void {
    const key = `${trigger.kind}\u0000${trigger.target}\u0000${trigger.rules.indexOf(rule)}\u0000${reason}`;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    const source = rule.source;
    this.issues.push({
      kind: "unevaluable-rule",
      trigger: trigger.kind,
      target: trigger.target,
      testQuestionName: source.testQuestionName,
      testType: source.testType,
      testValueType: source.testValueType,
      reason,
    });
  }

  // RES:84-188, with the visibility checks of RES:111-127. A trigger rule has no wrapper question.
  // trace, when given, gets the name and the value that the rule read when the result is true.
  private singleRuleMatch(trigger: CoreTrigger, rule: CoreRule, isTarget: boolean, suffix: string | null, trace?: InPlayCondition[]): Tri {
    const name = (rule.testQuestionField ?? rule.testQuestionName) + (suffix ?? "");
    let gate: Tri = true;
    if (!isTarget && this.questions.has(name)) gate = this.questions.get(name) ?? true;
    if (gate === false) return false;
    const answer = this.answers.get(fold(name)) ?? "";
    const match = matchAnswer(rule.source, answer, this.now);
    if (!match.known) this.report(trigger, rule, match.reason);
    const result = gated(gate, match.known ? match.value : "unknown");
    if (result === true) trace?.push({ name, value: answer });
    return result;
  }

  // RES:27-82.
  // For a rule on any row, trace gets the first row that matches, the row that ends the loop.
  private isMatch(trigger: CoreTrigger, rule: CoreRule, isTarget: boolean, suffix: string | null, trace?: InPlayCondition[]): Tri {
    if (rule.testIsMultiRow) {
      if (suffix === null) {
        const suffixes = this.indexes.read.get(rule.parentQuestionName ?? "");
        if (suffixes !== undefined) {
          let any: Tri = false;
          for (const rowSuffix of suffixes) {
            const row: InPlayCondition[] = [];
            any = or(any, this.singleRuleMatch(trigger, rule, isTarget, rowSuffix, row));
            if (any === true) {
              trace?.push(...row);
              return true;
            }
          }
          return any;
        }
      } else {
        return this.singleRuleMatch(trigger, rule, isTarget, suffix, trace);
      }
    }
    return this.singleRuleMatch(trigger, rule, isTarget, null, trace);
  }

  // IVS:325-378.
  // trace, when given, gets the true condition of each rule. It is complete only when every rule is true.
  private calculate(trigger: CoreTrigger, suffix: string | null, trace?: InPlayCondition[]): Tri {
    let gate: Tri = true;
    if (this.pages.has(trigger.pageName)) gate = and(gate, this.pages.get(trigger.pageName) ?? true);
    if (this.questions.has(trigger.parentQuestionName)) gate = and(gate, this.questions.get(trigger.parentQuestionName) ?? true);
    if (gate === false) return false;
    let allMatch: Tri = true;
    for (const rule of trigger.rules) {
      const isTarget =
        rule.testQuestionName === trigger.target ||
        (trigger.targetIsMultiRow && rule.testQuestionName === `${trigger.parentQuestionName}_${trigger.target}`);
      allMatch = and(allMatch, this.isMatch(trigger, rule, isTarget, suffix, trace));
      if (allMatch === false) break;
    }
    const visible: Tri = allMatch === "unknown" ? "unknown" : allMatch ? trigger.action === "Show" : trigger.action === "Hide";
    return gated(gate, visible);
  }

  // IVS:291-316. Each trigger of the page writes the page state in turn.
  evaluatePage(pageName: string, triggers: readonly CoreTrigger[]): boolean {
    if (!this.pages.has(pageName)) this.pages.set(pageName, true);
    const current = this.pages.get(pageName);
    for (const trigger of triggers) this.pages.set(pageName, this.calculate(trigger, null));
    return current !== this.pages.get(pageName);
  }

  // IVS:183-280. A Show trigger adds by OR, a Hide trigger by AND. The first trigger of a name sets its start value.
  evaluateQuestion(triggers: readonly CoreTrigger[]): boolean {
    const current = new Map<string, Tri>();
    const next = new Map<string, Tri>();
    const evaluate = (trigger: CoreTrigger, name: string, suffix: string | null) => {
      if (!this.questions.has(name)) this.questions.set(name, false);
      if (!current.has(name)) current.set(name, this.questions.get(name) ?? false);
      const result = this.calculate(trigger, suffix);
      const before = next.get(name);
      if (before === undefined) next.set(name, result);
      else next.set(name, trigger.action === "Show" ? or(result, before) : and(result, before));
    };
    for (const trigger of triggers) {
      for (const suffix of rowsOfTrigger(trigger, this.indexes)) evaluate(trigger, trigger.target + (suffix ?? ""), suffix);
    }
    let changed = false;
    for (const [name, value] of current) {
      const nextValue = next.get(name) ?? value;
      if (value !== nextValue) {
        this.questions.set(name, nextValue);
        changed = true;
      }
    }
    return changed;
  }

  // The branches of a question state, after the loop. Each trigger that writes the state must be a Show trigger, as
  // the state is then the OR of the triggers (IVS:183-280). Each trigger that is true is a branch. A name that the
  // triggers of more than one target write gets no reason.
  questionReason(name: string, questionTriggers: ReadonlyMap<string, CoreTrigger[]>): InPlayReason[] | undefined {
    let writers: { trigger: CoreTrigger; suffix: string | null }[] | undefined;
    for (const triggers of questionTriggers.values()) {
      const own: { trigger: CoreTrigger; suffix: string | null }[] = [];
      for (const trigger of triggers) {
        for (const suffix of rowsOfTrigger(trigger, this.indexes)) if (trigger.target + (suffix ?? "") === name) own.push({ trigger, suffix });
      }
      if (own.length === 0) continue;
      if (writers !== undefined) return undefined;
      writers = own;
    }
    if (writers === undefined || writers.some(({ trigger }) => trigger.action !== "Show")) return undefined;
    const branches: InPlayReason[] = [];
    for (const { trigger, suffix } of writers) {
      const conditions: InPlayCondition[] = [];
      if (this.calculate(trigger, suffix, conditions) !== true) continue;
      // A true trigger with no rules shows the question always, so no answer is the reason (review O1 of Task 9s).
      if (conditions.length === 0) return undefined;
      branches.push({ via: "question", conditions });
    }
    return branches.length > 0 ? branches : undefined;
  }

  // The branch of a page state, after the loop. Each trigger of the page writes the state in turn, and each reads the
  // state that the trigger before it wrote (IVS:291-316, IVS:325-378). So a page in play needs every trigger to be
  // true, and every trigger must be a Show trigger. The conditions of all triggers form one branch.
  pageReason(triggers: readonly CoreTrigger[] | undefined): InPlayReason[] | undefined {
    if (triggers === undefined || triggers.length === 0 || triggers.some((trigger) => trigger.action !== "Show")) return undefined;
    const conditions: InPlayCondition[] = [];
    for (const trigger of triggers) {
      if (this.calculate(trigger, null, conditions) !== true) return undefined;
    }
    // Page triggers with no rules show the page always (review O1 of Task 9s).
    return conditions.length > 0 ? [{ via: "page", conditions }] : undefined;
  }

  stateKey(): string {
    return JSON.stringify([[...this.questions], [...this.pages]]);
  }
}

// IVS:390-414, the visibility of a question that no trigger names: its page, then its multi-row parent, which wins over
// the page.
function visibilityAround(state: Visibility, scoped: ScopedQuestion): Tri {
  const parent = scoped.parent === null ? undefined : state.questions.get(scoped.parent);
  return parent ?? state.pages.get(scoped.pageId) ?? true;
}

// The visibility of one question that the check validates: its own state, else the state around it.
function visibilityOf(state: Visibility, scoped: ScopedQuestion, suffix: string): Tri {
  return state.questions.get(scoped.name + suffix) ?? visibilityAround(state, scoped);
}

// The reason of a question in play, in the order of visibilityOf: its own state, else its multi-row parent, else its
// page.
function reasonOf(state: Visibility, built: Built, scoped: ScopedQuestion, row: string | null): InPlayReason[] | undefined {
  const name = scoped.name + (row ?? "");
  const own = state.questions.get(name);
  if (own !== undefined) return own === true ? state.questionReason(name, built.questionTriggers) : undefined;
  if (scoped.parent !== null) {
    const parent = state.questions.get(scoped.parent);
    if (parent !== undefined) return parent === true ? state.questionReason(scoped.parent, built.questionTriggers) : undefined;
  }
  if (state.pages.get(scoped.pageId) !== true) return undefined;
  return state.pageReason(built.pageTriggers.get(scoped.pageId));
}

// The row suffixes of a column in the result: each row that Core validates, or the name with no row when Core reads no
// row (IVS:50-69). A table with an answer in "_Row#0", or with no row, gives that row too, in place of the name with no row.
function rowsOf(scoped: ScopedQuestion, indexes: RowIndexes): (string | null)[] {
  if (scoped.parent === null) return [null];
  const read = indexes.read.get(scoped.parent);
  return indexes.tableRowZero.has(scoped.parent) ? [ROW_ZERO, ...(read ?? [])] : (read ?? [null]);
}

type AnswerSource = Readonly<Record<string, string>> | readonly (readonly [string, string])[] | undefined;

// The answers of several sources as one record, each later source over the earlier ones. Core matches an answer name
// with no regard to case (QuoteApi/Models/Answers.cs:43-68), so a later name that differs only in case replaces the
// earlier name, and the record keeps the later spelling. Then a trigger reads the later value.
export function foldedAnswers(...sources: AnswerSource[]): Record<string, string> {
  const entries = sources.flatMap((source) => {
    if (source === undefined) return [];
    return Array.isArray(source) ? (source as readonly (readonly [string, string])[]) : Object.entries(source);
  });
  return Object.fromEntries(lastOfEach(entries.map((entry) => [fold(entry[0]), entry] as const)));
}

type Evaluated = {
  scope: QuoteScope;
  built: Built;
  indexes: RowIndexes;
  state: Visibility;
  // An issue of the build is a load error, so Core works out no trigger.
  loadError: boolean;
  // The names of the questions and pages whose states repeat without end, or null.
  loop: string[] | null;
};

// The names that change between the repeated states.
function changedNames(states: readonly string[]): string[] {
  const first = new Map<string, Tri>();
  const changed = new Set<string>();
  for (const [name, value] of states.flatMap((key) => (JSON.parse(key) as [string, Tri][][]).flat())) {
    if (!first.has(name)) first.set(name, value);
    else if (first.get(name) !== value) changed.add(name);
  }
  return [...changed];
}

// The state of each trigger target for the answers. withTableRowZero: also work out the cells of "_Row#0" of a table, which
// Core does not read.
function evaluate(set: QuestionSet, answers: Readonly<Record<string, string>>, quoteType: QuoteType, now: Date, withTableRowZero: boolean): Evaluated {
  const scope = quoteScope(set, quoteType);
  const built = buildTriggers(set, scope, quoteType);
  const indexes = multiRowIndexes(scope, Object.keys(answers));
  if (!withTableRowZero) indexes.tableRowZero.clear();
  // A table with no row at all: Core checks the names with no row, but POST /quote drops an answer with such a name, and the
  // row with it (CaseRecordCreationService.cs, AddMultiRowDataFromRequest). So a caller that writes a quote gets the first row.
  else for (const [name, type] of scope.multiRow) if (type !== "MultiPage" && !indexes.read.has(name)) indexes.tableRowZero.add(name);
  const state = new Visibility(answers, indexes, now);
  const loadError = built.issues.length > 0;
  // IVS:131-181. A repeated state means that the triggers loop for ever.
  const seen = new Set<string>();
  while (!loadError) {
    let changed = false;
    for (const [pageName, triggers] of built.pageTriggers) changed = state.evaluatePage(pageName, triggers) || changed;
    if (!changed) {
      for (const triggers of built.questionTriggers.values()) changed = state.evaluateQuestion(triggers) || changed;
    }
    if (!changed) break;
    const key = state.stateKey();
    if (seen.has(key)) {
      const states = [...seen];
      return { scope, built, indexes, state, loadError, loop: changedNames(states.slice(states.indexOf(key))) };
    }
    seen.add(key);
  }
  return { scope, built, indexes, state, loadError, loop: null };
}

// What Core reads from the answers: the rows of each multi-row question, and the state of each name and page. It leaves out
// "_Row#0" of a table, which questionsInPlay gives for the callers that write a quote.
export type CoreReading = {
  scope: QuoteScope;
  // The row suffixes of a multi-row question. Null stands for the name with no row, when Core reads no row.
  rowsOf: (multiRowName: string) => readonly (string | null)[];
  // The state that the triggers give to an exact name, or undefined when no trigger names it.
  stateOf: (name: string) => InPlayState | undefined;
  // The state of a question that no trigger names: the state of its table, else the state of its page.
  stateAround: (scoped: ScopedQuestion) => InPlayState;
  // The load errors of the set. Core then refuses the set.
  loadErrors: InPlayIssue[];
  // The names whose triggers change each other without end, or null. isCertain is false when code cannot evaluate a rule.
  loop: { names: string[]; isCertain: boolean } | null;
};

export function coreReading(set: QuestionSet, answers: Readonly<Record<string, string>>, quoteType: QuoteType, now: Date): CoreReading {
  const { scope, built, indexes, state, loop } = evaluate(set, answers, quoteType, now, false);
  return {
    scope,
    rowsOf: (multiRowName) => indexes.read.get(multiRowName) ?? [null],
    stateOf: (name) => state.questions.get(name),
    stateAround: (scoped) => visibilityAround(state, scoped),
    loadErrors: built.issues,
    loop: loop === null ? null : { names: loop, isCertain: state.issues.length === 0 },
  };
}

// The questions in play for the answers and the quote type, as Core's check works them out at the Quote stage.
export function questionsInPlay(
  set: QuestionSet,
  answers: Readonly<Record<string, string>>,
  quoteType: QuoteType,
  options: InPlayOptions = {},
): InPlayResult {
  const { scope, built, indexes, state, loadError, loop } = evaluate(set, answers, quoteType, options.now ?? new Date(), true);
  const questions: InPlayQuestion[] = [];
  const unknown: InPlayQuestion[] = [];
  for (const scoped of scope.questions) {
    for (const row of rowsOf(scoped, indexes)) {
      const entry: InPlayQuestion = {
        name: scoped.name + (row ?? ""),
        formName: scoped.name,
        row,
        pageId: scoped.pageId,
        parent: scoped.parent,
        controlType: scoped.controlType,
        required: scoped.required,
      };
      const visible = loop !== null || loadError ? "unknown" : visibilityOf(state, scoped, row ?? "");
      if (visible === true && options.reasons === true) {
        const shownBy = reasonOf(state, built, scoped, row);
        if (shownBy !== undefined) entry.shownBy = shownBy;
      }
      if (visible === true) questions.push(entry);
      else if (visible === "unknown") unknown.push(entry);
    }
  }
  if (loadError) return { questions, unknown, issues: built.issues };
  const issues = loop !== null ? [{ kind: "trigger-loop" } as const] : state.issues;
  return { questions, unknown, issues };
}
