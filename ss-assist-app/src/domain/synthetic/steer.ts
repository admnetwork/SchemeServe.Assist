import { isNumberControl } from "../ingest/check-mapping";
import { matchAnswer, upper } from "../ingest/rule-match";
import { isPlaceholder } from "../ingest/set-behaviour";
import { compositeSuffixes, DATE_QUESTION_TYPES, isMultiRow, parseControlType, storedParts, TEXT_COMPOSITES } from "../question-set/control-types";
import type { QuestionSet, Rule as SetRule } from "../question-set/types";
import type { QuoteAnswer } from "../quote/quote-answers";
import { caseFacts, type WorkingFacts } from "../rule-test/facts";
import { decideRule, type RuleTestInputs } from "../rule-test/run";
import type { Rule, RuleCondition } from "../rules/types";
import { syntheticCase } from "./case";
import { heldParts } from "./held-values";
import { formulaOf, literalsOf, readsOneName, walk } from "./literals";
import { PASSWORD_PARTS } from "./passwords";
import { pick, seededRandom, shuffled, type Random, type Scenario } from "./scenario";
import { addDays, isDate, LOOKUP_TYPES } from "./values";

// The values that make a rule fire, or stop it. Code tries values that the question set offers and values near the test
// values of the rule. The evaluators of the rule test decide each condition, so there is no second reading of a rule.

// The answers and the counts of rows that the search sets, in the form of Scenario.fixed and Scenario.rows.
// hidden names the questions and the tables that these answers take out of play.
export type Steering = { fixed: ReadonlyMap<string, string>; rows: ReadonlyMap<string, number>; hidden?: ReadonlySet<string> };

export const NO_STEERING: Steering = { fixed: new Map(), rows: new Map() };

export const joinSteering = (a: Steering, b: Steering): Steering => ({
  fixed: new Map([...a.fixed, ...b.fixed]),
  rows: new Map([...a.rows, ...b.rows]),
  ...(a.hidden || b.hidden ? { hidden: new Set([...(a.hidden ?? []), ...(b.hidden ?? [])]) } : {}),
});

// The condition that no value changes to the wanted result, with the results that the plan already has.
// otherId is the rule of an earlier goal that every such value breaks.
export type Stuck = { ruleId: number; conditionId: number | null; otherId?: number };
// A plan that only stops rules leaves out a rule that it cannot stop, and stuck names it. So one such rule does not hold up the
// others. A plan for a rule that must fire needs each goal.
export type Plan = { ok: true; steering: Steering; stuck: Stuck[] } | { ok: false; stuck: Stuck };

export type Goal = { rule: Rule; want: "fires" | "does not fire" };

type Field = { name: string; required: boolean; controlType: string | null; options: string[]; lookup: string | null; table: string | null; page: string };

// One thing that a condition reads and that the search can change: an answer, a column in each row, or a count of rows.
type Variable = { kind: "answer"; field: Field; names: string[] } | { kind: "rows"; table: string };

const LOOKUP_SAMPLE = 25;
const PAIR_SAMPLE = 14;
const MAX_ROWS = 20;

const isNumberText = (text: string): boolean => /^-?\d+(?:\.\d+)?$/.test(text);

const nearNumbers = (literals: readonly string[]): string[] =>
  literals.filter(isNumberText).map(Number).flatMap((value) => [value, value + 1, value - 1, value * 2, value / 2].map((item) => Math.round(item * 100) / 100)).filter((item) => item >= 0).map(String);

// Give the control back when it is time. The answer is false when the search must stop. Null means that it is not time yet,
// so a loop does not wait for nothing.
export type Rest = () => Promise<boolean> | null;

export class Steer {
  // The facts of the last answers, by the changes. A plan reads the same facts for each rule that must keep its outcome.
  private factsOf: { answers: readonly QuoteAnswer[]; bySteering: WeakMap<Steering, WorkingFacts> } | null = null;
  private readonly fields = new Map<string, Field>();
  private readonly held = new WeakMap<Rule, readonly RuleCondition[]>();
  private readonly banned = new Map<string, Set<string>>();
  // The questions that the search could not bring into play.
  private readonly closed = new Set<string>();
  private readonly pinned: ReadonlySet<string>;
  private readonly pinnedRows: ReadonlySet<string>;

  constructor(
    private readonly set: QuestionSet,
    private readonly scenario: Scenario,
    private readonly inputs: RuleTestInputs,
    private readonly lookups: ReadonlyMap<string, readonly string[]>,
  ) {
    // The answers and the counts that the person fixed never change.
    this.pinned = new Set(Object.keys(scenario.fixed ?? {}).map(upper));
    this.pinnedRows = new Set(Object.keys(scenario.rows ?? {}).map(upper));
    for (const page of set.questionPages) {
      const add = (field: Omit<Field, "page">) => {
        if (!this.fields.has(upper(field.name))) this.fields.set(upper(field.name), { ...field, page: page.questionPageId ?? "" });
      };
      for (const question of page.questions) {
        if (question.formName === null) continue;
        const sources = isMultiRow(question.controlType)
          ? question.columns.flatMap((column) => (column.formName === null ? [] : [{ item: column, name: `${question.formName}_${column.formName}`, table: question.formName }]))
          : [{ item: question, name: question.formName, table: null }];
        for (const { item, name, table } of sources) {
          const options = (item.options ?? []).flatMap(({ value }) => (value === null || value === "" || isPlaceholder(value) ? [] : [value]));
          add({ name, required: item.required, controlType: item.controlType, options, lookup: item.fileLookup ?? null, table });
          // The rule test does not read a password, so a change of one does not help.
          for (const suffix of storedParts(item.controlType).filter((part) => !PASSWORD_PARTS.some((other) => other === part))) add({ name: `${name}_${suffix}`, required: false, controlType: null, options: [], lookup: null, table });
        }
      }
    }
  }

  private heldOf(rule: Rule): readonly RuleCondition[] {
    const known = this.held.get(rule);
    if (known !== undefined) return known;
    const { conditions } = heldParts(rule);
    this.held.set(rule, conditions);
    return conditions;
  }

  // The test values near which the search looks for a value of the variable. They come only from the conditions of the
  // rule that read the same question, so the value of one question does not go into another one. A condition that can hold
  // a password gives its values only when it reads one question.
  private literalsFor(rule: Rule, variable: Variable, answers: readonly QuoteAnswer[]): string[] {
    const idOf = (item: Variable) => (item.kind === "rows" ? `rows ${upper(item.table)}` : upper(item.field.name));
    const id = idOf(variable);
    const held = this.heldOf(rule);
    return rule.conditions.flatMap((condition) => {
      const isRead = this.variablesOf(condition, answers).some((item) => idOf(item) === id);
      return isRead && (!held.includes(condition) || readsOneName(condition)) ? literalsOf(condition) : [];
    });
  }

  // The question set refused the value, so no later plan uses it.
  ban(name: string, value: string): void {
    this.banned.set(upper(name), (this.banned.get(upper(name)) ?? new Set()).add(value));
  }

  // Code knows no answers that bring the question into play, so no later plan uses it.
  close(name: string): void {
    this.closed.add(upper(name));
  }

  // A closed question that another answer brought into play is open again.
  private isClosed(field: Field, answers: readonly QuoteAnswer[]): boolean {
    return this.closed.has(upper(field.name)) && !answers.some(({ questionName }) => upper(questionName.replace(/_Row#\d+$/, "")) === upper(field.name));
  }

  private rowNames(field: Field, answers: readonly QuoteAnswer[]): string[] {
    if (field.table === null) return [field.name];
    const prefix = upper(`${field.table}_`);
    const rows = answers.flatMap(({ questionName }) => (upper(questionName).startsWith(prefix) ? [Number(/_Row#(\d+)$/i.exec(questionName)?.[1] ?? -1)] : []));
    // Core needs a row after row 0 of a table (answers.ts, shortTables).
    return Array.from({ length: Math.max(2, ...rows.map((row) => row + 1)) }, (_, row) => `${field.name}_Row#${row}`);
  }

  // The rule engine reads a name with exact case, so a name in another case is not a variable.
  private answerVariable(name: string, answers: readonly QuoteAnswer[]): Variable[] {
    const [, base, row] = /^(.*?)(_Row#\d+)?$/.exec(name)!;
    const field = this.fields.get(upper(base!));
    if (field === undefined || field.name !== base || (field.table === null) !== (row === undefined) || this.isClosed(field, answers)) return [];
    const names = row === undefined ? this.rowNames(field, answers) : [name];
    return names.some((item) => this.pinned.has(upper(item))) ? [] : [{ kind: "answer", field, names }];
  }

  private rowsVariable(table: string): Variable[] {
    return this.pinnedRows.has(upper(table)) ? [] : [{ kind: "rows", table }];
  }

  // The total of a column changes with the cells of the column.
  private totalVariable(name: string, answers: readonly QuoteAnswer[]): Variable[] {
    const column = /^(.+)_Total$/.exec(name)?.[1];
    return column === undefined || this.fields.has(upper(name)) ? [] : this.columnVariable(this.fields.get(upper(column)), answers);
  }

  private columnVariable(field: Field | undefined, answers: readonly QuoteAnswer[]): Variable[] {
    if (field === undefined || field.table === null || this.isClosed(field, answers)) return [];
    const names = this.rowNames(field, answers);
    return names.some((item) => this.pinned.has(upper(item))) ? [] : [{ kind: "answer", field, names }];
  }

  private variablesOf(condition: RuleCondition, answers: readonly QuoteAnswer[]): Variable[] {
    const value = (name: string) => condition.parameters.find((parameter) => parameter.name === name)?.value?.trim() ?? "";
    const question = value("QuestionName");
    const column = (child: string | undefined): Variable[] => (child === undefined ? [] : this.columnVariable(this.fields.get(upper(`${question}_${child}`)), answers));
    switch (condition.conditionTypeName) {
      case "Get Answer":
        return this.answerVariable(question, answers);
      case "Get Multipage Child (by name)":
      case "Get Table Column (by name)":
        return column(value("ColumnName"));
      case "Get Table Column":
      case "Get Multipage":
        return column(this.inputs.columns?.(question)?.[Number(value("ColumnIndex"))]);
      case "Table Row Count":
        return this.rowsVariable(question);
      case "Formula": {
        const names = new Set<string>();
        const tables = new Set<string>();
        const tree = formulaOf(condition);
        if (tree) {
          walk(tree, (node) => {
            if (node.kind !== "reference") return;
            const { reference } = node;
            if (reference.kind === "answer" || reference.kind === "bare") names.add(reference.name);
            if (reference.kind === "row-count") tables.add(reference.name);
            if (reference.kind === "row" && (reference.column === "Value" || reference.column === "DateValue")) names.add(`${reference.name}_Row#${reference.row}`);
          });
        }
        return [...[...names].flatMap((name) => [...this.answerVariable(name, answers), ...this.totalVariable(name, answers)]), ...[...tables].flatMap((table) => this.rowsVariable(table))];
      }
      default:
        return [];
    }
  }

  // Some values for a question, in the order of the random numbers. The generator checks each one against the question set.
  private valuesFor(field: Field, literals: readonly string[], random: Random, answers: readonly QuoteAnswer[]): string[] {
    const type = parseControlType(field.controlType);
    const near = (options: readonly string[]) => options.filter((option) => literals.some((literal) => upper(option).includes(upper(literal))));
    let values: string[];
    const parts = compositeSuffixes(field.controlType);
    if (parts.length > 0 || type === "Client.EmailAndPassword") {
      // The text of a composite question is the text of its parts. A question with an email or a password gets no such text.
      const text = (part: string) => answers.find(({ questionName }) => upper(questionName) === upper(`${field.name}_${part}`))?.value ?? "";
      values = type !== null && TEXT_COMPOSITES.includes(type) && field.table === null ? [parts.map(text).filter((item) => item !== "").join(" ")] : [];
    } else if (field.options.length > 0) values = field.options;
    else if (type !== null && LOOKUP_TYPES.includes(type)) {
      const options = this.lookups.get(field.lookup ?? "") ?? [];
      const sample = options.length <= LOOKUP_SAMPLE ? options : Array.from({ length: LOOKUP_SAMPLE }, () => pick(random, options));
      values = [...shuffled(random, near(options)).slice(0, LOOKUP_SAMPLE), ...sample];
    } else if (isNumberControl(field.controlType)) values = [...nearNumbers(literals), "0", "1", "100", "10000", "10000000"];
    else if (type !== null && DATE_QUESTION_TYPES.includes(type)) {
      const dates = [this.scenario.today, ...literals.map((item) => item.slice(0, 10))].filter(isDate);
      values = dates.flatMap((date) => [0, 1, -1, 30, -30, 366, -366, 3660, -3660, 9000, -9000].map((days) => addDays(date, days)));
    } else if (type === "CheckBox") values = ["checked"];
    else values = [...literals, ...nearNumbers(literals), "Other"];
    const refused = this.banned.get(upper(field.name));
    return shuffled(random, [...new Set(field.required ? values : [...values, ""])]).filter((value) => !refused?.has(value));
  }

  private changesOf(variable: Variable, literals: readonly string[], random: Random, answers: readonly QuoteAnswer[]): Steering[] {
    if (variable.kind === "answer") return this.valuesFor(variable.field, literals, random, answers).map((value) => ({ fixed: new Map(variable.names.map((name) => [name, value])), rows: new Map() }));
    const refused = this.banned.get(upper(variable.table));
    const counts = [...new Set(["2", "3", ...literals.filter(isNumberText).flatMap((item) => [Number(item), Number(item) + 1, Number(item) - 1].map(String))])];
    return counts.filter((count) => /^\d+$/.test(count) && Number(count) >= 1 && Number(count) <= MAX_ROWS && !refused?.has(count)).map((count) => ({ fixed: new Map(), rows: new Map([[variable.table, Number(count)]]) }));
  }

  // The answers with the changes, as the case of the rule test reads them.
  // The conditions only read the facts, so one copy serves them all.
  private facts(answers: readonly QuoteAnswer[], steering: Steering): WorkingFacts {
    if (this.factsOf?.answers !== answers) this.factsOf = { answers, bySteering: new WeakMap() };
    const known = this.factsOf.bySteering.get(steering);
    if (known !== undefined) return known;
    const made = this.makeFacts(answers, steering);
    this.factsOf.bySteering.set(steering, made);
    return made;
  }

  private makeFacts(answers: readonly QuoteAnswer[], steering: Steering): WorkingFacts {
    let changed = new Map(answers.map((answer) => [upper(answer.questionName), answer]));
    for (const [table, count] of steering.rows) {
      const prefix = upper(`${table}_`);
      changed = new Map([...changed].filter(([name]) => !name.startsWith(prefix) || Number(/_ROW#(\d+)$/.exec(name)?.[1] ?? -1) < count));
      // One empty cell makes the last row, so that the case has the count.
      const last = `${table}_Steer_Row#${count - 1}`;
      changed.set(upper(last), { questionName: last, value: "" });
    }
    const hidden = [...(steering.hidden ?? [])].map(upper);
    if (hidden.length > 0) changed = new Map([...changed].filter(([name]) => !hidden.some((item) => name === item || name.startsWith(`${item}_`))));
    for (const [questionName, value] of steering.fixed) changed.set(upper(questionName), { questionName, value });
    return caseFacts(syntheticCase(this.set, [...changed.values()], this.scenario, this.inputs.status), this.inputs);
  }

  private decide(goal: Goal, answers: readonly QuoteAnswer[], steering: Steering) {
    const { agentAnswers, columns, hasKeyColumn } = this.inputs;
    return decideRule(goal.rule, this.facts(answers, steering), { answers: agentAnswers, columns, hasKeyColumn });
  }

  private outcomes(goal: Goal, answers: readonly QuoteAnswer[], steering: Steering) {
    return this.decide(goal, answers, steering).conditions.map(({ outcome }) => outcome);
  }

  private holds(goal: Goal, answers: readonly QuoteAnswer[], steering: Steering): boolean {
    const { kind } = this.decide(goal, answers, steering).outcome;
    return goal.want === "fires" ? kind === "fired" : kind === "did not fire";
  }

  // A change that gives the condition the wanted value and keeps what already holds. Null when code knows none.
  private async change(goal: Goal, index: number, want: "true" | "false", answers: readonly QuoteAnswer[], steering: Steering, random: Random, keeps: (next: Steering) => boolean, rest: Rest): Promise<Steering | null> {
    const condition = goal.rule.conditions[index]!;
    const variables = shuffled(random, this.variablesOf(condition, answers));
    const isGood = (next: Steering) => this.outcomes(goal, answers, next)[index]?.kind === want && keeps(next);
    const changes = variables.map((variable) => this.changesOf(variable, this.literalsFor(goal.rule, variable, answers), random, answers));
    // An answer that takes the question out of play also changes what the rule reads. It comes last, because it changes more.
    changes.push(variables.flatMap((variable) => this.hide(variable, answers, random)));
    // After a stop, the caller ends the search and does not read the result.
    const mustStop = async () => {
      const wait = rest();
      return wait !== null && !(await wait);
    };
    for (const change of changes.flat()) {
      if (await mustStop()) return null;
      const next = joinSteering(steering, change);
      if (isGood(next)) return next;
    }
    for (let first = 0; first < changes.length; first += 1) {
      for (let second = first + 1; second < changes.length; second += 1) {
        for (const a of changes[first]!.slice(0, PAIR_SAMPLE)) {
          for (const b of changes[second]!.slice(0, PAIR_SAMPLE)) {
            if (await mustStop()) return null;
            const next = joinSteering(joinSteering(steering, a), b);
            if (isGood(next)) return next;
          }
        }
      }
    }
    return null;
  }

  // Changes that reach each goal on these answers. An earlier rule can change an answer before the rule reads
  // it, and a changed answer can hide a question. So the caller runs the generator and the rule test on the result.
  async plan(goals: readonly Goal[], answers: readonly QuoteAnswer[], seed: string, rest: Rest = () => null): Promise<Plan> {
    const random = seededRandom(`${seed}|plan`);
    let steering = NO_STEERING;
    const done: Goal[] = [];
    const left: Stuck[] = [];
    const isPartial = goals.every(({ want }) => want === "does not fire");
    for (const goal of goals) {
      const stuck = (index?: number): Stuck => ({ ruleId: goal.rule.ruleId, conditionId: index === undefined ? null : goal.rule.conditions[index]!.conditionId, ...(otherId === undefined ? {} : { otherId }) });
      const keepsDone = (next: Steering) => {
        const broken = done.find((other) => !this.holds(other, answers, next));
        if (broken !== undefined) otherId = broken.rule.ruleId;
        return broken === undefined;
      };
      let otherId: number | undefined;
      if (goal.want === "fires") {
        const kept: number[] = [];
        for (const [index] of goal.rule.conditions.entries()) {
          if (this.outcomes(goal, answers, steering)[index]?.kind !== "true") {
            const next = await this.change(goal, index, "true", answers, steering, random, (change) => {
              const outcomes = this.outcomes(goal, answers, change);
              return kept.every((other) => outcomes[other]?.kind === "true") && keepsDone(change);
            }, rest);
            if (next === null) return { ok: false, stuck: stuck(index) };
            steering = next;
            otherId = undefined;
          }
          kept.push(index);
        }
      }
      if (!this.holds(goal, answers, steering)) {
        // Each condition can be true while no row of a table matches all of them. A change gives each row of a column one value,
        // so one change can make a row match. The rule must then hold, not only the condition.
        const want = goal.want === "fires" ? "true" : "false";
        const keeps = goal.want === "fires" ? (next: Steering) => this.holds(goal, answers, next) && keepsDone(next) : keepsDone;
        const indexes = shuffled(random, goal.rule.conditions.map((_, index) => index));
        let found: Steering | null = null;
        for (const index of indexes) found ??= await this.change(goal, index, want, answers, steering, random, keeps, rest);
        if (found === null) {
          if (!isPartial) return { ok: false, stuck: stuck() };
          left.push(stuck());
          continue;
        }
        steering = found;
      }
      done.push(goal);
    }
    return { ok: true, steering, stuck: left };
  }

  private triggersOf(names: readonly string[], page: string) {
    const targets = new Set(names.map(upper));
    return [
      ...this.set.questionPages.flatMap((item) => item.questionTriggers.filter(({ targetQuestion }) => targets.has(upper(targetQuestion ?? "")))),
      ...this.set.pageTriggers.filter(({ pageName }) => upper(pageName ?? "") === upper(page)),
    ];
  }

  // Changes that take a question or a table out of play: no trigger shows it, or one trigger hides it.
  private hide(variable: Variable, answers: readonly QuoteAnswer[], random: Random): Steering[] {
    const name = variable.kind === "rows" ? variable.table : (variable.field.table ?? variable.field.name);
    const page = this.set.questionPages.find(({ questions }) => questions.some(({ formName }) => upper(formName ?? "") === upper(name)))?.questionPageId ?? "";
    const triggers = this.triggersOf([name], page);
    const shows = triggers.filter(({ action }) => action === "Show").map(({ rules }) => this.oneFalse(rules, answers, random));
    const hides = triggers.filter(({ action }) => action === "Hide").map(({ rules }) => this.allTrue(rules, answers, random));
    const noShow = shows.length > 0 && shows.every((item) => item !== null) ? [shows.reduce<Steering>((all, item) => joinSteering(all, item!), NO_STEERING)] : [];
    return [...noShow, ...hides.filter((item) => item !== null)].filter(({ fixed }) => fixed.size > 0).map((item) => ({ ...item, hidden: new Set([name]) }));
  }

  // Changes that bring a question into play: the answers that make a trigger show it, or that stop a trigger that hides it.
  // Null when code knows none.
  open(answerName: string, answers: readonly QuoteAnswer[], seed: string): Steering | null {
    const random = seededRandom(`${seed}|open|${answerName}`);
    const field = this.fields.get(upper(answerName.replace(/_Row#\d+$/, "")));
    if (field === undefined) return null;
    const triggers = this.triggersOf([field.name, field.table ?? field.name, field.name.replace(/_[^_]+$/, "")], field.page);
    let steering = NO_STEERING;
    for (const action of ["Show", "Hide"] as const) {
      const own = shuffled(random, triggers.filter((trigger) => trigger.action === action));
      const made = own.map(({ rules }) => (action === "Show" ? this.allTrue(rules, answers, random) : this.oneFalse(rules, answers, random)));
      // One trigger that shows the question is enough. Each trigger that hides it must stop.
      const used = action === "Show" ? made.filter((item) => item !== null).slice(0, 1) : made;
      if (own.length > 0 && used.length === 0) return null;
      for (const item of used) {
        if (item === null) return null;
        steering = joinSteering(steering, item);
      }
    }
    return steering.fixed.size === 0 ? null : steering;
  }

  private match(rule: SetRule, want: boolean, answers: readonly QuoteAnswer[], random: Random): Steering | null {
    const field = this.fields.get(upper(rule.testQuestionName ?? ""));
    if (field === undefined || this.isClosed(field, answers)) return null;
    const names = this.rowNames(field, answers);
    const isGood = (value: string) => {
      const match = matchAnswer(rule, value, this.inputs.now);
      return match.known && match.value === want;
    };
    const current = names.map((name) => answers.find(({ questionName }) => upper(questionName) === upper(name))?.value);
    if (current.every((value) => value !== undefined && isGood(value))) return NO_STEERING;
    if (names.some((name) => this.pinned.has(upper(name)))) return null;
    const literals = (rule.testValue ?? "").split("|").map((item) => item.replace(/^[\^(]+|[$)]+$/g, "").trim()).filter((item) => item !== "");
    const value = this.valuesFor(field, literals, random, answers).find((item) => item !== "" && isGood(item));
    return value === undefined ? null : { fixed: new Map(names.map((name) => [name, value])), rows: new Map() };
  }

  private allTrue(rules: readonly SetRule[], answers: readonly QuoteAnswer[], random: Random): Steering | null {
    let steering = NO_STEERING;
    for (const rule of rules) {
      const next = this.match(rule, true, answers, random);
      if (next === null) return null;
      steering = joinSteering(steering, next);
    }
    return steering;
  }

  private oneFalse(rules: readonly SetRule[], answers: readonly QuoteAnswer[], random: Random): Steering | null {
    for (const rule of shuffled(random, rules)) {
      const next = this.match(rule, false, answers, random);
      if (next !== null) return next;
    }
    return null;
  }
}
