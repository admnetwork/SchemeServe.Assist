import { checkMapping } from "../ingest/check-mapping";
import type { Destination, Disposition, Fact } from "../ingest/facts";
import { foldedAnswers, questionsInPlay, type InPlayQuestion } from "../ingest/in-play";
import { controlOf, rowParts } from "../ingest/manual-rows";
import { upper } from "../ingest/rule-match";
import { isPlaceholder, quoteScope, setBehaviour, type QuestionBehaviour, type QuoteScope, type ScopedQuestion } from "../ingest/set-behaviour";
import { compositeSuffixes, isMultiRow, parseControlType } from "../question-set/control-types";
import type { Question, QuestionSet } from "../question-set/types";
import { choiceOptionsOf, quoteAnswers, ratingFigureNames, rowName, type QuoteAnswer } from "../quote/quote-answers";
import { between, seededRandom, type Scenario } from "./scenario";
import { checkFixed, isDate, makeValue, NO_ANSWER_TYPES, UNFILLED_TEXT, validatorRules, type UnfilledReason, type ValueContext, type ValueRequest } from "./values";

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

export type GeneratedAnswers = {
  // The answers as a quote request sends them, in the order of the set. A question that is not in play has none.
  answers: QuoteAnswer[];
  // The optional answers that stay empty on purpose, such as a tick box with no tick.
  blank: string[];
  unfilled: Unfilled[];
  fixedIssues: FixedIssue[];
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
    const counts = new Map(Object.entries(this.scenario.rows ?? {}).map(([name, count]) => [upper(name), count]));
    for (const [parent, type] of this.scope.multiRow) {
      const column = this.scope.questions.find((scoped) => scoped.parent === parent);
      if (column === undefined) continue;
      const count = counts.get(upper(parent)) ?? this.rowCount(parent, type);
      const fixedRows = [...this.fixed.keys()].flatMap((name) => {
        const match = /_ROW#(\d+)$/.exec(name);
        return match !== null && name.startsWith(upper(`${parent}_`)) ? [Number(match[1]) + 1] : [];
      });
      for (let row = 0; row < Math.max(count, ...fixedRows); row += 1) this.rowCells[`${column.name}_Row#${row}`] = "";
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
      if (item.extra === true || item.part === "AddressLine2") return [];
      const made = makeValue(request, this.context, this.refused.get(upper(item.name)));
      return [made.ok ? { ...base, value: made.value, unfilled: null } : fail(made.reason, made.detail)];
    });
    this.made.set(question.name, parts);
    return parts;
  }

  // A question whose state code cannot tell takes only a fixed answer.
  isFixed(question: InPlayQuestion): boolean {
    return this.partsOf(question).some((part) => part.fixed);
  }

  // Record a value that the present validation refused. The next round tries another one.
  refuse(name: string, value: string, detail: string): void {
    const key = upper(name);
    if (this.fixed.has(key)) this.fixedRefused.set(key, detail);
    else this.refused.set(key, (this.refused.get(key) ?? new Set()).add(value));
    this.made.clear();
  }

  // The fixed answers that did not go into the answers.
  fixedIssues(used: ReadonlySet<string>): FixedIssue[] {
    const names = new Set(
      this.scope.questions
        .filter((scoped) => !isMultiRow(scoped.controlType))
        .flatMap((scoped) => [scoped.name, ...compositeSuffixes(scoped.controlType).map((suffix) => `${scoped.name}_${suffix}`)].map((name) => `${upper(name)}${scoped.parent === null ? "" : "_ROW"}`)),
    );
    return [...this.fixed].flatMap(([key, { name }]): FixedIssue[] => {
      if (!names.has(key.replace(/_ROW#\d+$/, "_ROW"))) return [{ name, problem: "unknown-question", detail: null }];
      if (this.fixedRefused.has(key)) return [{ name, problem: "not-valid", detail: this.fixedRefused.get(key)! }];
      return used.has(key) ? [] : [{ name, problem: "not-in-play", detail: null }];
    });
  }

  destination(question: InPlayQuestion, name: string): Destination {
    const base = question.row === null ? name : name.slice(0, -question.row.length);
    const part = base === question.formName ? undefined : base.slice(question.formName.length + 1);
    if (question.parent === null) return part === undefined ? { kind: "question", name: question.formName } : { kind: "part", name: question.formName, part };
    const cell = { kind: "cell" as const, table: question.parent, column: question.formName.slice(question.parent.length + 1), row: Number(/\d+$/.exec(question.row ?? "")?.[0] ?? 0) };
    return part === undefined ? cell : { ...cell, part };
  }
}

type Settled = {
  questions: InPlayQuestion[];
  unknown: InPlayQuestion[];
  stable: boolean;
  stop: GeneratedAnswers["stop"];
  passes: number;
  changing: string[];
};

const partValues = (parts: readonly Part[]): QuoteAnswer[] => parts.flatMap((part) => (part.value === null ? [] : [part.name, ...part.copies].map((questionName) => ({ questionName, value: part.value! }))));

// Fill the questions in play, work them out again, and repeat until two passes agree.
function settle(set: QuestionSet, scenario: Scenario, generator: Generator, maxPasses: number): Settled {
  let filled: InPlayQuestion[] = [];
  let previous: Set<string> | null = null;
  const states: { key: string; names: Set<string> }[] = [];
  for (let passes = 1; ; passes += 1) {
    const given = filled.flatMap((question) => partValues(generator.partsOf(question)).map((answer) => [answer.questionName, answer.value] as const));
    const { questions, unknown } = questionsInPlay(set, foldedAnswers(generator.rowCells, generator.defaults, given), scenario.quoteType, { now: generator.now });
    filled = [...questions, ...unknown.filter((question) => generator.isFixed(question))];
    const names = new Set(filled.map((question) => question.name));
    const key = JSON.stringify([[...names], unknown.map((question) => question.name)]);
    if (states.at(-1)?.key === key) return { questions: filled, unknown, stable: true, stop: null, passes, changing: [] };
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
    return { questions: filled.filter((question) => !left.has(question.name)), unknown, stable: false, stop: first >= 0 ? "loop" : "pass-limit", passes, changing };
  }
}

// The answers that the present validation of the ingestion refuses. Each answer becomes a fact with its own value as
// the quote, so checkMapping runs its option, number, date, and postcode checks on it.
// checkMapping searches all the questions for each answer. So code checks one page at a time, with no triggers: the
// loop of settle already gave the questions in play.
function refusedAnswers(set: QuestionSet, scenario: Scenario, generator: Generator, questions: readonly InPlayQuestion[], options: AnswerOptions): { name: string; value: string; detail: string }[] {
  return set.questionPages.flatMap((page) => {
    const own = questions.filter((question) => question.pageId === (page.questionPageId ?? ""));
    const sent = own.flatMap((question) => partValues(generator.partsOf(question)).map((answer) => ({ ...answer, question }))).filter((answer) => answer.value.trim() !== "");
    if (sent.length === 0) return [];
    const facts = sent.map(({ questionName, value }, index): Fact => ({ id: `f${index}`, topic: "Synthetic", label: questionName, value, source: "submission", quote: value }));
    const dispositions = sent.map(({ question, questionName, value }, index): Disposition => ({ factId: `f${index}`, state: "mapped", destination: generator.destination(question, questionName), value }));
    const submission = [...new Set(sent.map((answer) => answer.value))].join("\n");
    const pageOnly = { ...set, questionPages: [{ ...page, questionTriggers: [] }], pageTriggers: [] };
    const { issues } = checkMapping({ facts, dispositions }, submission, pageOnly, scenario.quoteType, { lookups: options.lookups, postcodeRegex: options.postcodeRegex, now: generator.now });
    return issues.flatMap((issue) => {
      if (issue.factId === null || !issue.blocking) return [];
      const { questionName, value } = sent[Number(issue.factId.slice(1))]!;
      return [{ name: questionName, value, detail: issue.message }];
    });
  });
}

export function generateAnswers(set: QuestionSet, scenario: Scenario, options: AnswerOptions = {}): GeneratedAnswers {
  const generator = new Generator(set, scenario, options);
  const maxPasses = options.maxPasses ?? MAX_PASSES;
  let settled = settle(set, scenario, generator, maxPasses);
  // Each round refuses one more value of a finite list, so the loop ends.
  for (;;) {
    const refused = refusedAnswers(set, scenario, generator, settled.questions, options);
    if (refused.length === 0) break;
    for (const { name, value, detail } of refused) generator.refuse(name, value, detail);
    settled = settle(set, scenario, generator, maxPasses);
  }

  const defaults = new Set(Object.keys(generator.defaults).map(upper));
  const answers: QuoteAnswer[] = [];
  const blank: string[] = [];
  const unfilled: Unfilled[] = [];
  const used = new Set<string>();
  for (const question of settled.questions) {
    const parts = generator.partsOf(question);
    for (const part of parts) if (part.fixed && part.value !== null) used.add(upper(part.name));
    const missing = parts.find((part) => part.unfilled !== null)?.unfilled;
    if (missing) unfilled.push(missing);
    for (const answer of partValues(parts)) {
      // Core puts back a default for a question with no answer, so an empty answer goes out over a default.
      if (answer.value !== "" || defaults.has(upper(answer.questionName))) answers.push(answer);
    }
    blank.push(...parts.filter((part) => part.value === "").map((part) => part.name));
  }
  const placed = new Set(settled.questions.map((question) => question.name));
  for (const question of settled.unknown) {
    const type = parseControlType(question.controlType);
    if (placed.has(question.name) || (type !== null && NO_ANSWER_TYPES.includes(type) && !question.required)) continue;
    unfilled.push({ name: question.name, required: question.required, reason: "in-play-unknown", detail: null });
  }
  return { answers, blank, unfilled, fixedIssues: generator.fixedIssues(used), stable: settled.stable, stop: settled.stop, passes: settled.passes, changing: settled.changing };
}
