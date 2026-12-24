import { checkMapping, isNumberControl } from "../ingest/check-mapping";
import type { Destination, Disposition, Fact } from "../ingest/facts";
import { foldedAnswers, questionsInPlay, type InPlayQuestion } from "../ingest/in-play";
import { controlOf, requiredParts, rowParts } from "../ingest/manual-rows";
import { upper } from "../ingest/rule-match";
import { isPlaceholder, quoteScope, setBehaviour, type QuestionBehaviour, type QuoteScope, type ScopedQuestion } from "../ingest/set-behaviour";
import { compositeSuffixes, isMultiRow, parseControlType } from "../question-set/control-types";
import type { Question, QuestionSet } from "../question-set/types";
import { choiceOptionsOf, quoteAnswers, ratingFigureNames, rowName, type QuoteAnswer } from "../quote/quote-answers";
import { hasRealPhone } from "./people";
import { between, seededRandom, type Scenario } from "./scenario";
import { checkFixed, DATE_TYPES, holds, isDate, LOOKUP_TYPES, makeValue, NO_ANSWER_TYPES, pageRules, ruleText, UNFILLED_TEXT, validatorRules, type UnfilledReason, type ValueContext, type ValueRequest } from "./values";

// The answers of a scenario: a valid value for each question in play. Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Synthetic submissions", points 1 and 2.
// The answers decide which questions are in play. So code fills the questions in play, works them out again, and
// repeats until nothing changes. The value of a question depends on the seed and its name only, so the order of the
// passes does not change it.

export type AnswerOptions = {
  // The options of each data lookup that the browser read, by lookup id.
  lookups?: ReadonlyMap<string, readonly string[]>;
  // The scheme's PostcodeRegex setting, when it has one.
  postcodeRegex?: string;
  // The limit of the passes. A chain of triggers needs one pass for each link.
  maxPasses?: number;
};

export const MAX_PASSES = 200;

// A question with no answer, and why. UNFILLED_TEXT holds the text of each reason. detail names the pattern, the rule,
// the lookup id, or the question type.
export type Unfilled = { name: string; required: boolean; reason: UnfilledReason; detail: string | null };

// unknown-question: the set has no such question for the quote type. not-in-play: the other answers hide the question.
export type FixedIssue = { name: string; problem: "unknown-question" | "not-in-play" | "not-valid"; detail: string | null };

// A rule of a page validator that the final answers do not obey. not-read: code cannot evaluate the rule, and detail says
// why. name is the answer name that Core checks.
export type ValidatorFailure = { name: string; problem: "fails" | "not-read"; rule: string; detail: string | null };

// A fixed answer that goes out as the person gave it, and that the person must see. real-phone: it holds a phone number
// that can belong to a real person.
export type FixedNote = { name: string; note: "real-phone" };

// What Core does with the answers. invalid: Core refuses them, or a fixed answer did not go out. unknown: only a rule or a
// state that code cannot evaluate is left.
export type Verdict = "valid" | "invalid" | "unknown";

// Each fault is in one list only: unfilled, fixedIssues, failures, or changing.
export type GeneratedAnswers = {
  verdict: Verdict;
  // The answers as a quote request sends them, in the order of the set. A question that is not in play has none.
  answers: QuoteAnswer[];
  // The optional answers that stay empty on purpose, such as a tick box with no tick.
  blank: string[];
  unfilled: Unfilled[];
  fixedIssues: FixedIssue[];
  fixedNotes: FixedNote[];
  failures: ValidatorFailure[];
  // False when the questions in play did not settle. Then changing names the questions that come in and out of play, and
  // they have no answer.
  stable: boolean;
  stop: "loop" | "pass-limit" | null;
  passes: number;
  changing: string[];
};

type Part = { name: string; value: string | null; required: boolean; copies: string[]; fixed: boolean; unfilled: Unfilled | null };

const DATE_LIMIT_TYPES: readonly (string | null)[] = ["DatePicker", "InceptionDate", "ExpiryDate"];

// The words of a question for the choice of a made-up value: its text without HTML, and its form name in words.
function wordsOf(text: string | null, formName: string): string {
  const name = formName.replace(/_/g, " ").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
  return `${(text ?? "").replace(/<[^>]*>/g, " ")} ${name}`;
}

class Generator {
  private readonly scope: QuoteScope;
  private readonly behaviours: ReadonlyMap<string, QuestionBehaviour>;
  private readonly scoped: ReadonlyMap<string, ScopedQuestion>;
  private readonly context: ValueContext;
  // The defaults as the body of a quote sends them. A trigger reads the default of a question that has no answer.
  readonly defaults: Record<string, string>;
  private readonly defaultOf: ReadonlyMap<string, string>;
  // One empty cell for each row, so that questionsInPlay gives the questions of each row.
  readonly rowCells: Record<string, string> = {};
  // The table of each folded column name.
  private readonly tables: ReadonlyMap<string, string>;
  // The counts of rows that the scenario gives, by the name of the table.
  private readonly counts = new Map<string, number>();
  // The names of the scenario that are not a table with columns.
  private readonly unknownCounts: string[] = [];
  readonly fixed = new Map<string, { name: string; value: string }>();
  private readonly fixedRefused = new Map<string, string | null>();
  // The values that checkMapping refused, by folded answer name.
  private readonly refused = new Map<string, Set<string>>();
  private readonly made = new Map<string, Part[]>();

  constructor(
    private readonly set: QuestionSet,
    private readonly scenario: Scenario,
    private readonly options: AnswerOptions,
  ) {
    if (!isDate(scenario.today)) throw new Error("The date of a scenario must be a real yyyy-MM-dd date.");
    this.scope = quoteScope(set, scenario.quoteType);
    this.scoped = new Map(this.scope.questions.map((scoped) => [scoped.name, scoped]));
    this.behaviours = new Map(setBehaviour(set, scenario.quoteType).pages.flatMap((page) => page.questions.map((question) => [question.name, question] as const)));
    for (const [name, value] of Object.entries(scenario.fixed ?? {})) this.fixed.set(upper(rowName(name)), { name, value });
    this.context = {
      seed: `${scenario.seed}|${scenario.schemeId}`,
      today: scenario.today,
      now: new Date(`${scenario.today}T00:00:00Z`),
      lookups: options.lookups ?? new Map(),
      rules: validatorRules(this.scope),
      inception: () => this.inception(),
    };
    this.tables = new Map([...this.scope.columnParents].map(([name, parent]) => [upper(name), parent.formName ?? ""]));
    const body = this.defaultBody();
    this.defaults = Object.fromEntries(body.map((answer) => [answer.questionName, answer.value]));
    this.defaultOf = new Map(body.map((answer) => [upper(answer.questionName.replace(/_Row#0$/, "")), answer.value]));
    this.addRowCells();
  }

  get now(): Date {
    return this.context.now;
  }

  // The defaults that :initialise gives (VD:244-290), through the same function as the body of a quote.
  private defaultBody(): QuoteAnswer[] {
    const raw: QuoteAnswer[] = [];
    for (const scoped of this.scope.questions) {
      const value = this.behaviours.get(scoped.name)?.default?.value;
      if (value === undefined) continue;
      const suffixes = compositeSuffixes(scoped.controlType);
      const row = scoped.parent === null ? "" : "_Row#0";
      for (const suffix of suffixes.length === 0 ? [""] : suffixes.map((item) => `_${item}`)) raw.push({ questionName: `${scoped.name}${suffix}${row}`, value });
    }
    return quoteAnswers(raw, new Map(), { today: this.scenario.today, ratingFigures: ratingFigureNames(this.set), choiceOptions: choiceOptionsOf(this.set, this.options.lookups) });
  }

  private addRowCells(): void {
    for (const [name, count] of Object.entries(this.scenario.rows ?? {})) {
      const table = [...this.scope.multiRow.keys()].find((parent) => upper(parent) === upper(name));
      if (table === undefined) this.unknownCounts.push(name);
      else this.counts.set(table, count);
    }
    for (const [parent, type] of this.scope.multiRow) {
      const column = this.scope.questions.find((scoped) => scoped.parent === parent && !this.hasRowName(scoped.name));
      if (column === undefined) continue;
      const given = this.counts.get(parent);
      // The count of the scenario stays as it is. shortTables reports a count that is too low.
      const count = given ?? this.rowCount(parent, type);
      const fixedRows = [...this.fixed.keys()].flatMap((name) => {
        const match = /_ROW#(\d+)$/.exec(name);
        return match !== null && name.startsWith(upper(`${parent}_`)) ? [Number(match[1]) + 1] : [];
      });
      for (let row = 0; row < (given ?? Math.max(count, ...fixedRows)); row += 1) this.rowCells[`${column.name}_Row#${row}`] = "";
    }
  }

  // Core does not find row 0 of a table when it checks the answers. So a table with one row fails the check of a
  // required column, and a table here gets two rows or more (docs/core-issues/r24-empty-table-lookup-column-fails.md).
  private rowCount(parent: string, type: string): number {
    const random = seededRandom(`${this.context.seed}|rows|${upper(parent)}`);
    if (parseControlType(type) !== "MultiPage") return between(random, 2, 3);
    const limit = this.scoped.get(parent)?.question.maxPageLimit ?? 0;
    return between(random, 1, limit > 0 ? Math.min(limit, 2) : 2);
  }

  // The defaults that take part in the triggers. A table with no rows has none.
  get activeDefaults(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.defaults).filter(([name]) => (this.counts.get(this.tableOf(name) ?? "") ?? 1) > 0));
  }

  // The table that owns a cell name, or undefined. The longest column name wins, because the name of one table can start
  // with the name of another.
  private tableOf(cell: string): string | undefined {
    for (let name = upper(cell.replace(/_Row#\d+$/i, "")); ; name = name.slice(0, name.lastIndexOf("_"))) {
      const parent = this.tables.get(name);
      if (parent !== undefined || !name.includes("_")) return parent;
    }
  }

  // True for a question whose answers Core reads as rows of a table. Core cuts an answer name at its first "_Row".
  // It adds the rest as a row of each table whose name starts the answer name (IVS:96-129). So an answer "M_RowQ_Row#1"
  // adds the row "_RowQ_Row#1", and each pass here then gives longer names. No such question gets an answer.
  hasRowName(formName: string): boolean {
    if (!formName.includes("_Row") || (!this.scope.columnParents.has(formName) && formName.endsWith("_RowCount"))) return false;
    return [...this.scope.multiRow.keys()].some((parent) => upper(formName).startsWith(upper(`${parent}_`)));
  }

  // False for a column with no row, and for a row past the count of the scenario.
  hasRow(question: InPlayQuestion): boolean {
    if (question.parent === null) return true;
    const count = this.counts.get(question.parent);
    const row = /^_Row#(\d+)$/.exec(question.row ?? "");
    return row !== null && (count === undefined || Number(row[1]) < count);
  }

  // Core checks the bare name of each column when a table has no row after row 0 (IVS:50-129). It always checks row 0 of
  // a multi-page. So a required column and a lookup column fail there. questions gives the questions in play
  // for the answers that Core reads.
  private bareQuestions(answers: readonly QuoteAnswer[]): { short: Map<string, { count: number; needed: number }>; questions: InPlayQuestion[]; unknown: InPlayQuestion[] } {
    const short = new Map<string, { count: number; needed: number }>();
    for (const [parent, count] of this.counts) {
      const needed = parseControlType(this.scope.multiRow.get(parent)!) === "MultiPage" ? 1 : 2;
      if (count >= needed) continue;
      short.set(parent, { count, needed });
    }
    if (short.size === 0) return { short, questions: [], unknown: [] };
    const kept = [...Object.entries(this.defaults), ...answers.map((answer) => [answer.questionName, answer.value] as const)].filter(([name]) => short.get(this.tableOf(name) ?? "")?.needed !== 2);
    const { questions, unknown } = questionsInPlay(this.set, foldedAnswers(kept), this.scenario.quoteType, { now: this.now });
    const isShort = (question: InPlayQuestion) => question.parent !== null && short.has(question.parent) && !this.hasRowName(question.formName);
    return { short, questions: questions.filter(isShort), unknown: unknown.filter(isShort) };
  }

  // reported holds the answer names that the entries of unfilled stand for.
  // extra holds the questions in play in a row past the count of the scenario. Core gives a table each row of an answer
  // whose name starts with the name of the table. So the rows of T_X are also rows of T.
  shortTables(answers: readonly QuoteAnswer[], extra: readonly InPlayQuestion[]): { unfilled: Unfilled[]; questions: InPlayQuestion[]; unknown: InPlayQuestion[]; reported: string[] } {
    const { short, questions, unknown } = this.bareQuestions(answers);
    const reported: string[] = [];
    const unfilled = [...short].flatMap(([parent, { count, needed }]): Unfilled[] => {
      const fails = (question: InPlayQuestion) => question.parent === parent && needsAnswer(question) && (needed === 2 || !this.defaultOf.has(upper(question.formName)));
      const certain = questions.filter(fails);
      const columns = certain.length > 0 ? certain : unknown.filter(fails);
      reported.push(...columns.map((question) => question.name));
      const names = [...new Set(columns.map((question) => question.formName))];
      return names.length === 0 ? [] : [{ name: parent, required: true, reason: certain.length > 0 ? "too-few-rows" : "in-play-unknown", detail: `${count} of ${needed}: ${names.join(", ")}` }];
    });
    for (const [parent, count] of this.counts) {
      const columns = extra.filter((question) => question.parent === parent && needsAnswer(question));
      if (short.has(parent) || columns.length === 0) continue;
      const needed = Math.max(...columns.map((question) => Number(/\d+$/.exec(question.row ?? "")?.[0] ?? 0) + 1));
      reported.push(...columns.map((question) => question.name));
      unfilled.push({ name: parent, required: true, reason: "too-few-rows", detail: `${count} of ${needed}: ${[...new Set(columns.map((question) => question.formName))].join(", ")}` });
    }
    return { unfilled, questions, unknown, reported };
  }

  // Run each rule of the page validators on the final answers, as IVS:50-69 and IVS:380-459 do. A page rule carries no
  // page name (VD:793-853). So the state of the page hides a question only when a rule of the question type ran first.
  failures(answers: readonly QuoteAnswer[], inPlay: readonly InPlayQuestion[], unknown: readonly InPlayQuestion[], changing: readonly string[]): ValidatorFailure[] {
    const values = new Map([...Object.entries(this.activeDefaults), ...answers.map((answer) => [answer.questionName, answer.value] as const)].map(([name, value]) => [upper(name), value]));
    const visible = new Set(inPlay.map((question) => question.name));
    const notSure = new Set([...unknown.map((question) => question.name).filter((name) => !visible.has(name)), ...changing]);
    const targets = new Set(this.scope.pages.flatMap((page) => page.questionTriggers.map((trigger) => trigger.targetQuestion)));
    const suffixesOf = (name: string): string[] => {
      const parent = this.scope.columnParents.get(name)?.formName;
      if (parent === undefined || parent === null) return [""];
      const isMultiPage = parseControlType(this.scope.multiRow.get(parent)!) === "MultiPage";
      const rows = answers.flatMap(({ questionName }) => (upper(questionName).startsWith(upper(`${parent}_`)) ? (/_Row#\d+$/.exec(questionName) ?? []) : []));
      const found = [...new Set([...(isMultiPage ? ["_Row#0"] : []), ...rows.filter((row) => row !== "_Row#0")])];
      return found.length === 0 ? [""] : found;
    };
    return pageRules(this.scope).flatMap(({ name, rule }) =>
      suffixesOf(name).flatMap((suffix): ValidatorFailure[] => {
        const answerName = `${name}${suffix}`;
        if (!notSure.has(answerName) && !visible.has(answerName) && this.hidesRule(name, visible, targets)) return [];
        const match = holds(rule, values.get(upper(answerName)) ?? "", this.context);
        if (match.known && match.value) return [];
        if (notSure.has(answerName)) return [{ name: answerName, problem: "not-read", rule: ruleText(rule), detail: UNFILLED_TEXT["in-play-unknown"] }];
        return [{ name: answerName, problem: match.known ? "fails" : "not-read", rule: ruleText(rule), detail: match.known ? null : match.reason }];
      }),
    );
  }

  // True when Core does not run a page rule on a question that is not in play. Core knows no state for a name that is
  // not a question, such as one part of an address, so it runs the rule.
  private hidesRule(name: string, visible: ReadonlySet<string>, targets: ReadonlySet<string | null>): boolean {
    const scoped = this.scoped.get(name);
    if (scoped !== undefined) {
      if (targets.has(name) || scoped.parent !== null) return true;
      const type = parseControlType(scoped.controlType);
      return scoped.required || (type !== null && (type === "DropDown" || type === "Radio" || isNumberControl(type) || DATE_TYPES.includes(type) || LOOKUP_TYPES.includes(type)));
    }
    const owner = this.scope.questions.find((item) => item.parent === null && compositeSuffixes(item.controlType).some((suffix) => name === `${item.name}_${suffix}`));
    if (owner === undefined || visible.has(owner.name)) return false;
    const part = name.slice(owner.name.length + 1);
    return part === "Email" || part === "Postcode" || (owner.required && requiredParts(parseControlType(owner.controlType), false).includes(part));
  }

  // The start date of the cover: the answer of the start date question, or the date of the scenario.
  private inception(): string {
    const scoped = this.scope.questions.find((item) => item.parent === null && parseControlType(item.controlType) === "InceptionDate");
    const value = scoped === undefined ? undefined : this.partsOf({ name: scoped.name, formName: scoped.name, row: null, pageId: scoped.pageId, parent: null, controlType: scoped.controlType, required: scoped.required })[0]?.value;
    return value !== undefined && value !== null && isDate(value) ? value : this.scenario.today;
  }

  private request(question: InPlayQuestion, part: { name: string; part: string | null; required: boolean }): ValueRequest {
    const scoped = this.scoped.get(question.formName)!;
    const behaviour = this.behaviours.get(question.formName);
    const type = parseControlType(question.controlType);
    const source: Partial<Question> = (scoped.column ?? scoped.question) as Partial<Question>;
    const control = controlOf(type, behaviour);
    let options = control.kind === "options" ? control.options : null;
    if ((type === "DropDown" || type === "Radio") && options === null) options = [];
    if (part.part !== null) options = part.part === "Title" && options !== null && options.length > 0 ? options.filter((option) => !isPlaceholder(option)) : null;
    const isClient = question.controlType?.startsWith("Client.") ?? false;
    const main = isClient || (question.row === null && type !== "Standard.ContactName" && type !== "Address" && type !== "AddressNoPostCode");
    return {
      name: part.name,
      baseName: question.row === null ? part.name : part.name.slice(0, -question.row.length),
      part: part.part,
      type,
      required: part.required,
      readOnly: source.readOnly === true,
      words: wordsOf(source.text ?? null, scoped.column?.formName ?? question.formName),
      text: source.text ?? null,
      options,
      lookupId: source.fileLookup || null,
      maxLength: source.maxWordLength ?? 0,
      // Core reads the limits of the table for a column (VD:535-600). The form reads the limits of the column.
      limits: DATE_LIMIT_TYPES.includes(type) ? [scoped.question, ...(scoped.column === null ? [] : [scoped.column])] : [],
      fallback: part.part === null ? (this.defaultOf.get(upper(question.formName)) ?? null) : null,
      // "First name 2" and "Surname 2" name the second person.
      personKey: main ? `main${isClient ? "" : (/\d+$/.exec(question.formName)?.[0] ?? "")}` : question.row === null ? upper(question.name) : upper(`${question.parent ?? ""}${question.row}`),
    };
  }

  // The answer names of a question in play, each with its value or the reason that it has none.
  partsOf(question: InPlayQuestion): Part[] {
    const known = this.made.get(question.name);
    if (known !== undefined) return known;
    const type = parseControlType(question.controlType);
    const control = controlOf(type, this.behaviours.get(question.formName));
    const isColumn = question.parent !== null;
    const names: { name: string; part: string | null; required: boolean; copies?: string[]; extra?: true }[] = rowParts({ formName: question.formName, name: question.name, row: question.row, type, required: question.required, isColumn }, control);
    // The other parts of a composite, such as the make of a vehicle. The generator gives them no value.
    const listed = new Set(names.flatMap((part) => [part.name, ...(part.copies ?? [])]));
    for (const suffix of compositeSuffixes(question.controlType)) {
      const name = `${question.formName}_${suffix}${question.row ?? ""}`;
      if (!listed.has(name)) names.push({ name, part: suffix, required: false, extra: true });
    }
    const parts = names.flatMap((item): Part[] => {
      const request = this.request(question, item);
      const fixed = this.fixed.get(upper(item.name));
      const base = { name: item.name, required: item.required, copies: item.copies ?? [], fixed: fixed !== undefined };
      const fail = (reason: UnfilledReason, detail: string | null): Part => ({ ...base, value: null, unfilled: { name: question.name, required: question.required, reason, detail } });
      if (fixed !== undefined) {
        if (this.fixedRefused.has(upper(item.name))) return [fail("fixed-answer", this.fixedRefused.get(upper(item.name))!)];
        const checked = checkFixed(request, fixed.value, this.context);
        if (checked.ok) return [{ ...base, value: checked.value, unfilled: null }];
        const detail = checked.reason === "lookup-not-read" ? UNFILLED_TEXT["lookup-not-read"] : checked.detail;
        this.fixedRefused.set(upper(item.name), detail);
        return [fail("fixed-answer", detail)];
      }
      if (type !== null && NO_ANSWER_TYPES.includes(type) && !question.required) return [];
      if (item.extra === true) return [];
      // Nobody needs a second address line, unless a validator does. Core reads such a rule on a column with no row, so a
      // value in the row does not help.
      if (item.part === "AddressLine2" && (isColumn || !this.needsValue(item.name))) return [];
      const made = makeValue(request, this.context, this.refused.get(upper(item.name)));
      return [made.ok ? { ...base, value: made.value, unfilled: null } : fail(made.reason, made.detail)];
    });
    this.made.set(question.name, parts);
    return parts;
  }

  private needsValue(name: string): boolean {
    return (this.context.rules.get(upper(name)) ?? []).some((rule) => {
      const match = holds(rule, "", this.context);
      return match.known && !match.value;
    });
  }

  // A question whose state code cannot tell takes only a fixed answer.
  isFixed(question: InPlayQuestion): boolean {
    return this.partsOf(question).some((part) => part.fixed);
  }

  // Record a value that the present validation refused. The next round tries another one.
  refuse({ question, name, value, detail }: Refused): void {
    // The copy of an email has the value of its part, so the part gets the next value.
    const key = upper(this.partsOf(question).find((part) => part.copies.includes(name))?.name ?? name);
    if (this.fixed.has(key)) this.fixedRefused.set(key, detail);
    else this.refused.set(key, (this.refused.get(key) ?? new Set()).add(value));
    // The end date of the cover reads the start date. Each other question stands alone.
    if (parseControlType(question.controlType) === "InceptionDate") this.made.clear();
    else this.made.delete(question.name);
  }

  // The fixed answers that did not go into the answers.
  fixedIssues(used: ReadonlySet<string>): FixedIssue[] {
    const names = new Set(
      this.scope.questions
        .filter((scoped) => !isMultiRow(scoped.controlType))
        .flatMap((scoped) => [scoped.name, ...compositeSuffixes(scoped.controlType).map((suffix) => `${scoped.name}_${suffix}`)].map((name) => `${upper(name)}${scoped.parent === null ? "" : "_ROW"}`)),
    );
    const counts = this.unknownCounts.map((name): FixedIssue => ({ name, problem: "unknown-question", detail: "The count of rows names no table." }));
    const issues = [...this.fixed].flatMap(([key, { name }]): FixedIssue[] => {
      if (!names.has(key.replace(/_ROW#\d+$/, "_ROW"))) return [{ name, problem: "unknown-question", detail: null }];
      if (this.fixedRefused.has(key)) return [{ name, problem: "not-valid", detail: this.fixedRefused.get(key)! }];
      if (used.has(key)) return [];
      const row = Number(/\d+$/.exec(key)?.[0] ?? 0);
      const table = this.tableOf(key);
      const count = table === undefined ? undefined : this.counts.get(table);
      return [{ name, problem: "not-in-play", detail: count === undefined || row < count ? null : `The scenario gives ${count} for the count of rows of ${table}.` }];
    });
    return [...issues, ...counts];
  }

  destination(question: InPlayQuestion, name: string): Destination {
    const base = question.row === null ? name : name.slice(0, -question.row.length);
    const part = base === question.formName ? undefined : base.slice(question.formName.length + 1);
    if (question.parent === null) return part === undefined ? { kind: "question", name: question.formName } : { kind: "part", name: question.formName, part };
    const cell = { kind: "cell" as const, table: question.parent, column: question.formName.slice(question.parent.length + 1), row: Number(/\d+$/.exec(question.row ?? "")?.[0] ?? 0) };
    return part === undefined ? cell : { ...cell, part };
  }
}

// True for a question that Core refuses when it has no answer.
// An empty lookup answer fails also when the question is optional (docs/core-issues/r24-empty-table-lookup-column-fails.md).
function needsAnswer(question: InPlayQuestion): boolean {
  const type = parseControlType(question.controlType);
  return question.required || (type !== null && LOOKUP_TYPES.includes(type));
}

type Settled = {
  questions: InPlayQuestion[];
  unknown: InPlayQuestion[];
  // The questions of both lists that Core reads as rows of a table. They get no answer.
  rowNames: { questions: InPlayQuestion[]; unknown: InPlayQuestion[] };
  // The questions in play in a row that the scenario does not give.
  extra: InPlayQuestion[];
  stable: boolean;
  stop: GeneratedAnswers["stop"];
  passes: number;
  changing: string[];
};

type Refused = { question: InPlayQuestion; name: string; value: string; detail: string };

const partValues = (parts: readonly Part[]): QuoteAnswer[] => parts.flatMap((part) => (part.value === null ? [] : [part.name, ...part.copies].map((questionName) => ({ questionName, value: part.value! }))));

// Fill the questions in play, work them out again, and repeat until two passes agree.
function settle(set: QuestionSet, scenario: Scenario, generator: Generator, maxPasses: number): Settled {
  let filled: InPlayQuestion[] = [];
  let previous: Set<string> | null = null;
  const states: { key: string; names: Set<string> }[] = [];
  const defaults = generator.activeDefaults;
  for (let passes = 1; ; passes += 1) {
    const given = filled.flatMap((question) => partValues(generator.partsOf(question)).map((answer) => [answer.questionName, answer.value] as const));
    const found = questionsInPlay(set, foldedAnswers(generator.rowCells, defaults, given), scenario.quoteType, { now: generator.now });
    const hasRowName = (question: InPlayQuestion) => generator.hasRowName(question.formName);
    const isUsable = (question: InPlayQuestion) => !hasRowName(question) && generator.hasRow(question);
    const questions = found.questions.filter(isUsable);
    const unknown = found.unknown.filter(isUsable);
    const rowNames = { questions: found.questions.filter(hasRowName), unknown: found.unknown.filter(hasRowName) };
    const extra = found.questions.filter((question) => !hasRowName(question) && question.row !== null && !generator.hasRow(question));
    filled = [...questions, ...unknown.filter((question) => generator.isFixed(question))];
    const names = new Set(filled.map((question) => question.name));
    const key = JSON.stringify([[...names], unknown.map((question) => question.name)]);
    if (states.at(-1)?.key === key) return { questions: filled, unknown, rowNames, extra, stable: true, stop: null, passes, changing: [] };
    const first = states.findIndex((state) => state.key === key);
    if (first < 0 && passes < maxPasses) {
      states.push({ key, names });
      previous = names;
      continue;
    }
    // A state that comes back means that the passes never agree. Only a question of each state of the loop is certain.
    const loop = first >= 0 ? states.slice(first).map((state) => state.names) : [previous ?? new Set<string>(), names];
    const all = new Set(loop.flatMap((state) => [...state]));
    const changing = [...all].filter((name) => !loop.every((state) => state.has(name)));
    const left = new Set(changing);
    return { questions: filled.filter((question) => !left.has(question.name)), unknown, rowNames, extra, stable: false, stop: first >= 0 ? "loop" : "pass-limit", passes, changing };
  }
}

// The answers that the present validation of the ingestion refuses. Each answer becomes a fact with its own value as
// the quote, so checkMapping runs its option, number, date, and postcode checks on it.
// checkMapping searches all the questions for each answer. So code checks a few questions at a time, on a set that holds
// only those questions. That set has no triggers, because settle already gave the questions in play.
const CHECK_SIZE = 20;

function refusedAnswers(set: QuestionSet, scenario: Scenario, generator: Generator, questions: readonly InPlayQuestion[], options: AnswerOptions): Refused[] {
  const groups = set.questionPages.flatMap((page) => {
    const own = questions.filter((question) => question.pageId === (page.questionPageId ?? ""));
    return Array.from({ length: Math.ceil(own.length / CHECK_SIZE) }, (_, index) => ({ page, own: own.slice(index * CHECK_SIZE, (index + 1) * CHECK_SIZE) }));
  });
  return groups.flatMap(({ page, own }) => {
    const sent = own.flatMap((question) => partValues(generator.partsOf(question)).map((answer) => ({ ...answer, question }))).filter((answer) => answer.value.trim() !== "");
    if (sent.length === 0) return [];
    const facts = sent.map(({ questionName, value }, index): Fact => ({ id: `f${index}`, topic: "Synthetic", label: questionName, value, source: "submission", quote: value }));
    const dispositions = sent.map(({ question, questionName, value }, index): Disposition => ({ factId: `f${index}`, state: "mapped", destination: generator.destination(question, questionName), value }));
    const submission = [...new Set(sent.map((answer) => answer.value))].join("\n");
    const names = new Set(own.flatMap((question) => [question.formName, question.parent ?? question.formName]));
    const pageQuestions = page.questions
      .filter((question) => names.has(question.formName ?? ""))
      .map((question) => ({ ...question, columns: question.columns.filter((column) => names.has(`${question.formName}_${column.formName ?? ""}`)) }));
    const part = { ...set, questionPages: [{ ...page, questions: pageQuestions, questionTriggers: [] }], pageTriggers: [] };
    const { issues } = checkMapping({ facts, dispositions }, submission, part, scenario.quoteType, { lookups: options.lookups, postcodeRegex: options.postcodeRegex, now: generator.now });
    return issues.flatMap((issue) => {
      if (issue.factId === null || !issue.blocking) return [];
      const { questionName, value } = sent[Number(issue.factId.slice(1))]!;
      return [{ question: sent[Number(issue.factId.slice(1))]!.question, name: questionName, value, detail: issue.message }];
    });
  });
}

export function generateAnswers(set: QuestionSet, scenario: Scenario, options: AnswerOptions = {}): GeneratedAnswers {
  const generator = new Generator(set, scenario, options);
  const maxPasses = options.maxPasses ?? MAX_PASSES;
  let settled = settle(set, scenario, generator, maxPasses);
  // Each round refuses one more value of a finite list, so the loop ends.
  // checkMapping takes most of the time, so each round checks only the questions that changed. The final set gets one
  // full check.
  const checked = new Map<string, string>();
  for (;;) {
    const keyOf = (question: InPlayQuestion) => JSON.stringify(partValues(generator.partsOf(question)));
    const changed = settled.questions.filter((question) => checked.get(question.name) !== keyOf(question));
    let refused = refusedAnswers(set, scenario, generator, changed, options);
    if (refused.length === 0 && changed.length < settled.questions.length) refused = refusedAnswers(set, scenario, generator, settled.questions, options);
    if (refused.length === 0) break;
    for (const question of changed) checked.set(question.name, keyOf(question));
    for (const item of refused) generator.refuse(item);
    settled = settle(set, scenario, generator, maxPasses);
  }

  const defaults = new Set(Object.keys(generator.defaults).map(upper));
  const answers: QuoteAnswer[] = [];
  const blank: string[] = [];
  const unfilled: Unfilled[] = [];
  const fixedNotes: FixedNote[] = [];
  const used = new Set<string>();
  // The answer names of the faults that unfilled, fixedIssues, and changing give. A validator that fails on one of them is
  // the same fault.
  const reported = new Set<string>(settled.changing.map(upper));
  const report = (names: readonly string[]) => names.forEach((name) => reported.add(upper(name)));
  let refuses = !settled.stable;
  let isUnknown = false;
  for (const question of settled.questions) {
    const parts = generator.partsOf(question);
    for (const part of parts) {
      if (part.unfilled !== null) report([question.name, part.name, ...part.copies]);
      if (!part.fixed || part.value === null) continue;
      used.add(upper(part.name));
      if (hasRealPhone(part.value)) fixedNotes.push({ name: part.name, note: "real-phone" });
    }
    // fixedIssues names a fixed answer that is not valid.
    const missing = parts.find((part) => part.unfilled !== null && part.unfilled.reason !== "fixed-answer")?.unfilled;
    if (missing) {
      unfilled.push(missing);
      if (needsAnswer(question)) refuses = true;
    }
    for (const answer of partValues(parts)) {
      // Core puts back a default for a question with no answer, so an empty answer goes out over a default.
      if (answer.value !== "" || defaults.has(upper(answer.questionName))) answers.push(answer);
    }
    blank.push(...parts.filter((part) => part.value === "").map((part) => part.name));
  }
  const placed = new Set(settled.questions.map((question) => question.name));
  for (const question of settled.unknown) {
    const type = parseControlType(question.controlType);
    if (placed.has(question.name) || reported.has(upper(question.name)) || (type !== null && NO_ANSWER_TYPES.includes(type) && !question.required)) continue;
    unfilled.push({ name: question.name, required: question.required, reason: "in-play-unknown", detail: null });
    report([question.name]);
    isUnknown = true;
  }
  const { rowNames } = settled;
  const named = new Set<string>();
  for (const question of [...rowNames.questions, ...rowNames.unknown]) {
    report([question.name]);
    if (named.has(question.formName)) continue;
    named.add(question.formName);
    unfilled.push({ name: question.formName, required: question.required, reason: "row-name", detail: null });
    // The default of a question outside the table also adds a wrong row.
    if (needsAnswer(question) || (question.parent === null && defaults.has(upper(question.formName)))) refuses = true;
  }
  const short = generator.shortTables(answers, settled.extra);
  const { changing } = settled;
  unfilled.push(...short.unfilled.filter((item) => item.reason !== "in-play-unknown" || !changing.includes(item.name)));
  report(short.reported);
  if (short.unfilled.some((item) => item.reason === "too-few-rows")) refuses = true;
  else if (short.unfilled.length > 0) isUnknown = true;

  const inPlay = [...settled.questions, ...rowNames.questions, ...short.questions, ...settled.extra];
  const failures = generator.failures(answers, inPlay, [...settled.unknown, ...rowNames.unknown, ...short.unknown], settled.changing);
  if (failures.some((failure) => failure.problem === "fails")) refuses = true;
  else if (failures.length > 0) isUnknown = true;
  // The set or the loop is the cause when such a fixed answer does not go out, and another list names it.
  const fixedIssues = generator.fixedIssues(used).filter(({ name, problem }) => {
    const answerName = upper(rowName(name));
    return problem !== "not-in-play" || !(reported.has(answerName) || [...named].some((formName) => answerName.replace(/_ROW#\d+$/, "") === upper(formName)));
  });
  if (fixedIssues.length > 0) refuses = true;
  return {
    verdict: refuses ? "invalid" : isUnknown ? "unknown" : "valid",
    answers,
    blank,
    unfilled,
    fixedIssues,
    fixedNotes,
    failures: failures.filter((failure) => !reported.has(upper(failure.name))),
    stable: settled.stable,
    stop: settled.stop,
    passes: settled.passes,
    changing: settled.changing,
  };
}
