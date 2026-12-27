import { counted } from "../chat/index-text";
import type { NoteState } from "../notes/items";
import { writeXlsx, xlsxRowCount, type XlsxCell, type XlsxSheet } from "../office/xlsx-write";
import type { ComparisonType } from "../question-set/types";
import { COMPARISON_TEXT, controlParts, gapLineOf, itemWords, ofKind, PART_TEXT, timeWords, upperFirst, VERSION_TEXT, yesNo, yesOnly, type Part } from "./document";
import { IN_SPEC } from "./facts";
import { codesOf, ROW, testedQuestions, typeWords, type InsurerVersion } from "./insurer";
import { controlLines, insurerFileName, maskedVersion, rulesLeftText } from "./insurer-document";
import { type Fact, type FactOf, type PartName, type SchemeFacts, type TriggerCondition } from "./types";

// The scheme tables as sheets of one Excel file (slice 13 Task 46). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Scheme tables".
// The internal file and the file for one insurer come from the same code. The insurer file reads the facts of insurer.ts, and each column says
// who gets it. So a new column goes to an insurer only when a person writes that here.
// The file for an insurer has the new numbers of insurer.ts in place of the ids of SchemeServe. They have no hole, so no number shows that an
// item stays out.
// Each id, code, and value is a text, the same as in the source. A number is only a count, a priority, or a place in an order.

export const TABLE_SHEETS = ["questions", "triggers", "rules", "parts", "endorsements", "notes"] as const;
export type TableSheet = (typeof TABLE_SHEETS)[number];
export const SHEET_NAME: Readonly<Record<TableSheet, string>> = { questions: "Questions", triggers: "Triggers", rules: "Rules", parts: "Rule parts", endorsements: "Endorsements", notes: "Notes" };
const ABOUT = "About";

// fault says that the facts do not have each item that they count. There is then no file. fileName has its extension.
export type SchemeTables = Readonly<{ sheets: readonly XlsxSheet[]; fault?: string; fileName: string; gapLine?: string }>;

type Who = "all" | "internal" | "insurer";
type Column<Row> = readonly [who: Who, head: string, value: (row: Row) => XlsxCell | null | undefined];

const JOIN = "; ";
const once = (texts: readonly string[]): string => [...new Set(texts)].join(JOIN);
const lines = (texts: readonly string[]): string => texts.join("\n");
const fold = (text: string): string => text.trim().toLowerCase();

// The questions

// The place of a question or a column in the sheet Questions.
type Ref = Readonly<{ question: string; column?: string; text: string }>;
type Refs = ReadonlyMap<string, Ref>;

const columnId = (name: string | null | undefined, index: number, isInsurer: boolean): string => (isInsurer ? String(index + 1) : name || `#${index + 1}`);

function refsOf(facts: readonly Fact[], isInsurer: boolean, given: (fact: FactOf<"question">) => FactOf<"question">["data"] = ({ data }) => data): Map<string, Ref> {
  const refs = new Map<string, Ref>();
  const add = (key: string, ref: Ref) => {
    if (!refs.has(fold(key))) refs.set(fold(key), ref);
  };
  for (const fact of ofKind(facts, "question")) {
    const { name, columns: named = [] } = given(fact);
    const { text, columns = [] } = fact.data;
    const question = fact.source.id;
    if (name) add(name, { question, text: text ?? "" });
    columns.forEach((column, index) => {
      const own = named[index]?.name;
      if (name && own) add(`${name}_${own}`, { question, column: columnId(own, index, isInsurer), text: column.text ?? "" });
    });
  }
  return refs;
}
const refIn = (refs: Refs, name: string): Ref | undefined => refs.get(fold(name)) ?? refs.get(fold(name.replace(ROW, "")));

type ControlRow = Readonly<{ page?: FactOf<"page">["data"]; pageId: string; question: FactOf<"question">; column?: { id: string; text: string }; values: ReadonlyMap<string, string>; more: string }>;
// The labels of controlParts that have a column of their own. Each other label goes in the last column.
const OWN_LABELS: ReadonlySet<string> = new Set(["Type in SchemeServe", "Required", "Read only", "Shows only for", "Options", "Lookup", "Help text", "Information text", "Link text"]);

function questionRows(facts: readonly Fact[], isInsurer: boolean): ControlRow[] {
  const pages = new Map(ofKind(facts, "page").map(({ source, data }) => [source.id, data]));
  return ofKind(facts, "question").flatMap((question) => {
    const { page: pageId, riskGroup: _riskGroup, columns = [], terms, maxPageLimit, maxQuestionsPerPage, ...control } = question.data;
    const row = (parts: readonly Part[], column?: ControlRow["column"]): ControlRow => {
      const texts = parts.flatMap(([label, value]) => (value === undefined || value === null || value === "" ? [] : [[label, String(value)] as const]));
      return { page: pages.get(pageId), pageId, question, column, values: new Map(texts.filter(([label]) => OWN_LABELS.has(label))), more: texts.filter(([label]) => !OWN_LABELS.has(label)).map(([label, value]) => `${label}: ${value}`).join(JOIN) };
    };
    const partsOf = (given: Parameters<typeof controlLines>[0]): readonly Part[] => (isInsurer ? controlLines(given) : controlParts(given));
    return [
      row([...partsOf({ ...control, text: undefined }), ["Policy terms", terms?.join(", ")], ["Maximum number of pages", maxPageLimit], ["Maximum number of questions on a page", maxQuestionsPerPage]]),
      ...columns.map(({ includeHour, ...column }, index) => row([...partsOf(column), ["Includes the hour", yesOnly(includeHour)]], { id: columnId(column.name, index, isInsurer), text: column.text ?? "" })),
    ];
  });
}

const valueOf = (label: string) => ({ values }: ControlRow) => values.get(label);
const typesOf = (types: readonly string[] | undefined): string | undefined => types && (types.map(upperFirst).join(", ") || "No quote type");
const QUESTIONS: readonly Column<ControlRow>[] = [
  ["internal", "Page id", ({ pageId }) => pageId],
  ["insurer", "Page number", ({ pageId }) => pageId],
  ["all", "Page title", ({ page }) => page?.title],
  ["internal", "Kind of page", ({ page }) => page?.kind],
  ["all", "Page after the quote", ({ page }) => yesOnly(page?.isPostQuote)],
  ["all", "Page shows only for", ({ page }) => typesOf(page?.quoteTypes)],
  ["internal", "Question id", ({ question }) => question.source.id],
  ["insurer", "Question number", ({ question }) => question.source.id],
  ["all", "Question", ({ question }) => question.data.text],
  ["internal", "Column id", ({ column }) => column?.id],
  ["insurer", "Column number", ({ column }) => column?.id],
  ["all", "Column", ({ column }) => column?.text],
  ["internal", "Type", valueOf("Type in SchemeServe")],
  ["all", "Required", valueOf("Required")],
  ["all", "Read only", valueOf("Read only")],
  ["all", "Shows only for", valueOf("Shows only for")],
  ["internal", "Options", valueOf("Options")],
  // The facts of an insurer have a sentence in place of the lookup.
  ["insurer", "Options", ({ values }) => values.get("Options") ?? values.get("Lookup")],
  ["internal", "Lookup id", valueOf("Lookup")],
  ["all", "Risk group", ({ question }) => question.data.riskGroup],
  ["all", "Help text", valueOf("Help text")],
  ["all", "Information text", valueOf("Information text")],
  ["all", "Link text", valueOf("Link text")],
  ["all", "Limits and other settings", ({ more }) => more],
];

// The triggers

type TriggerRow = Readonly<{ id: string; data: FactOf<"trigger">["data"]; pageTitle?: string; target?: Ref; number?: number; condition?: TriggerCondition; tested?: Ref }>;

function triggerRows(facts: readonly Fact[], isInsurer: boolean): TriggerRow[] {
  const pages = new Map(ofKind(facts, "page").map(({ source, data }) => [source.id, data.title ?? ""]));
  const refs = refsOf(facts, isInsurer);
  // insurer.ts gives the target as a number, such as "3" or "3_1", and the question of a condition as “Text” (question 3).
  const numbers = new Map<string, Ref>();
  if (isInsurer) {
    for (const { source, data } of ofKind(facts, "question")) {
      const question = source.id;
      const ref: Ref = { question, text: data.text ?? "" };
      numbers.set(question, ref).set(`“${data.text}” (question ${question})`, ref);
      data.columns?.forEach((column, index) => {
        const own: Ref = { question, column: String(index + 1), text: column.text ?? "" };
        numbers.set(`${question}_${index + 1}`, own).set(`“${column.text}” in “${data.text}” (question ${question})`, own);
      });
    }
  }
  const find = (name: string | null): Ref | undefined => (name === null ? undefined : isInsurer ? numbers.get(name) : (refIn(refs, name) ?? { question: name, text: "" }));
  return ofKind(facts, "trigger").flatMap(({ source: { id }, data }) => {
    const target = data.targetKind === "question" ? find(data.target) : undefined;
    const row = { id, data, target, ...(data.targetKind === "page" && data.target !== null ? { pageTitle: pages.get(data.target) } : {}) };
    // A condition of a hidden item is only a sign of the editor (HIDDEN_TRIGGER_VALUE).
    if (data.conditions.length === 0 || (isInsurer && data.hidden)) return [row];
    return data.conditions.map((condition, index) => ({ ...row, number: index + 1, condition, tested: find(condition.question) }));
  });
}

const TRIGGERS: readonly Column<TriggerRow>[] = [
  ["internal", "Trigger id", ({ id }) => id],
  ["insurer", "Trigger number", ({ id }) => id],
  ["all", "Action", ({ data }) => data.action],
  ["all", "Always hidden", ({ data }) => yesOnly(data.hidden)],
  ["all", "Target", ({ data }) => upperFirst(data.targetKind)],
  ["internal", "Target id", ({ data, target }) => (data.targetKind === "page" ? data.target : target?.question)],
  ["insurer", "Target number", ({ data, target }) => (data.targetKind === "page" ? data.target : target?.question)],
  ["internal", "Target column id", ({ target }) => target?.column],
  ["insurer", "Target column number", ({ target }) => target?.column],
  ["all", "Target name", ({ target, pageTitle }) => pageTitle ?? target?.text],
  ["internal", "Page id", ({ data }) => data.page],
  ["insurer", "Page number", ({ data }) => data.page],
  ["all", "Condition", ({ number }) => number],
  ["internal", "Question id", ({ tested }) => tested?.question],
  ["insurer", "Question number", ({ tested }) => tested?.question],
  ["internal", "Column id", ({ tested }) => tested?.column],
  ["insurer", "Column number", ({ tested }) => tested?.column],
  ["all", "Question", ({ tested }) => tested?.text],
  ["all", "Comparison", ({ condition }) => condition && (COMPARISON_TEXT[condition.comparison as ComparisonType] ?? condition.comparison)],
  ["all", "Value", ({ condition }) => condition?.value],
  ["internal", "Value type", ({ condition }) => condition?.valueType],
  ["internal", "Parameter", ({ condition }) => condition?.parameter],
  ["all", "Column of the table", ({ condition }) => condition?.column],
  ["internal", "Assist held back a part", ({ condition }) => yesOnly(condition?.withheld)],
];

// The rules

type RuleData = FactOf<"rule">["data"];
type RulePart = RuleData["conditions"][number] | RuleData["actions"][number];
const HELD_BACK = "Assist held back this part.";
const NO_WORDS = "Assist has no words for this part.";

// The words of an action have more than the words of its rule: the authority level, and if SchemeServe sends or shows the document. The document
// for an insurer does not have these, so this file does not have them.
function wordsOf(part: RulePart, isInsurer: boolean): string {
  const { type, words, withheld } = part;
  if (withheld) return HELD_BACK;
  if (words === undefined) return NO_WORDS;
  if (!isInsurer) return words;
  if (type === "Refer" || type === "Decline") return words.replace(/, at authority level .*$/s, "");
  return type === "Generate Document" ? words.replace(/, (?:with email template|send email|visible) .*$/s, "") : words;
}
const reasonOf = ({ parameters = [] }: RulePart): string => lines(parameters.flatMap(({ name, value }) => (name === "Reason" && value ? [value] : [])));

type RuleRow = Readonly<{ id: string; data: RuleData; conditions: string; actions: string }>;
const ruleRows = (facts: readonly Fact[], isInsurer: boolean): RuleRow[] =>
  ofKind(facts, "rule").map(({ source, data }) => ({ id: source.id, data, conditions: lines(data.conditions.map((part) => wordsOf(part, isInsurer))), actions: lines(data.actions.map((part) => wordsOf(part, isInsurer))) }));

const RULES: readonly Column<RuleRow>[] = [
  ["internal", "Rule id", ({ id }) => id],
  ["insurer", "Rule number", ({ id }) => id],
  ["all", "In words", ({ data }) => data.words ?? "Assist has no words for the whole rule. Read its parts."],
  ["internal", "Insurer", ({ data }) => data.insurer],
  ["all", "Record type", ({ data }) => data.recordType ?? "None"],
  ["all", "Status", ({ data }) => data.status ?? "None"],
  ["internal", "Priority", ({ data }) => data.priority],
  ["internal", "On", ({ data }) => yesNo(data.on)],
  ["internal", "Place in the run order", ({ data }) => data.position],
  ["insurer", "Place in the run order, in this file", ({ data }) => data.position],
  ["all", "Conditions", ({ conditions }) => conditions],
  ["all", "Actions", ({ actions }) => actions],
  ["all", "Reason", ({ data }) => lines(data.actions.map(reasonOf).filter(Boolean))],
  ["internal", "Assist held back a part", ({ data }) => yesOnly(data.withheld)],
];

type PartRow = Readonly<{ rule: string; kind: "Condition" | "Action"; number: number; part: RulePart; words: string; questions: string; columns: string; codes: string }>;

// rawOf gives the rule of SchemeServe, for the names of its questions and endorsements. The facts of an insurer do not have them. Only a name with a
// place in the sheets of this file gives a number.
function partRows(facts: readonly Fact[], refs: Refs, isInsurer: boolean, rawOf: (fact: FactOf<"rule">) => RuleData): PartRow[] {
  return ofKind(facts, "rule").flatMap((fact) => {
    const raw = rawOf(fact);
    const rows = (kind: PartRow["kind"], parts: readonly RulePart[], given: readonly RulePart[]) =>
      parts.map((part, index): PartRow => {
        const own = given[index]!;
        const direct = (own.parameters ?? []).flatMap(({ name, value }) => (/^QuestionName\d*$/i.test(name ?? "") && value ? [value] : []));
        const column = own.parameters?.find(({ name }) => name === "ColumnName")?.value;
        const found = testedQuestions([own]).flatMap((name) => {
          const ref = (column && refIn(refs, `${name}_${column}`)) || refIn(refs, name);
          return ref ?? (!isInsurer && direct.includes(name) ? { question: name, text: "", ...(column ? { column } : {}) } : []);
        });
        return { rule: fact.source.id, kind, number: index + 1, part, words: wordsOf(part, isInsurer), questions: once(found.map(({ question }) => question)), columns: once(found.flatMap((ref) => ref.column ?? [])), codes: once(codesOf([own]).map((code) => code.trim())) };
      });
    return [...rows("Condition", fact.data.conditions, raw.conditions), ...rows("Action", fact.data.actions, raw.actions)];
  });
}

const PARTS: readonly Column<PartRow>[] = [
  ["internal", "Rule id", ({ rule }) => rule],
  ["insurer", "Rule number", ({ rule }) => rule],
  ["all", "Part", ({ kind }) => kind],
  ["all", "Number", ({ number }) => number],
  ["internal", "Type", ({ part }) => part.type],
  ["all", "In words", ({ words }) => words],
  ["internal", "Question id", ({ questions }) => questions],
  ["insurer", "Question number", ({ questions }) => questions],
  ["internal", "Column id", ({ columns }) => columns],
  ["insurer", "Column number", ({ columns }) => columns],
  ["all", "Endorsement code", ({ codes }) => codes],
  ["internal", "Operator", ({ part }) => ("operator" in part ? part.operator : undefined)],
  ["internal", "Test value", ({ part }) => ("testValue" in part ? part.testValue : undefined)],
  ["all", "Reason", ({ part }) => reasonOf(part)],
  ["internal", "Parameters", ({ part }) => part.parameters && lines(part.parameters.map(({ name, value }) => `${name} = ${value}`))],
  ["internal", "Assist held back a part", ({ part }) => yesOnly(part.withheld)],
];

// The endorsements and the notes

const ENDORSEMENTS: readonly Column<FactOf<"endorsement">>[] = [
  ["internal", "Endorsement id", ({ source }) => source.id],
  ["insurer", "Endorsement number", ({ source }) => source.id],
  ["all", "Code", ({ data }) => data.code],
  ["all", "Title", ({ data }) => data.title],
  ["internal", "Type", ({ data }) => data.type],
  ["insurer", "Type", ({ data }) => data.type && typeWords(data.type)],
  ["internal", "Insurer", ({ data }) => data.insurer ?? "Not known"],
  ["all", "Wording", ({ data }) => data.body],
];

const STATE_TEXT: Readonly<Record<NoteState, string>> = { found: "Item found", gone: "Item not found. The scheme does not have it now.", "not-checked": "Assist does not know if the scheme has the item." };
const NOTES: readonly Column<FactOf<"note">>[] = [
  ["all", "Item", ({ source }) => upperFirst(source.kind)],
  ["internal", "Item id", ({ source }) => source.id],
  // The scheme has no number.
  ["insurer", "Item number", ({ source }) => (source.kind === "scheme" ? "" : source.id)],
  ["internal", "Name of the item at the last save", ({ data }) => data.name],
  ["all", "Note", ({ data }) => data.text],
  ["internal", "Author", ({ data }) => data.author],
  ["internal", "Saved", ({ data }) => `${data.savedAt.slice(0, 10)} ${data.savedAt.slice(11, 16)} UTC`],
  ["insurer", "Saved", ({ data }) => data.savedAt.slice(0, 10)],
  ["internal", "State", ({ data }) => STATE_TEXT[data.state]],
];

// The sheets

function sheetOf<Row>(id: TableSheet, columns: readonly Column<Row>[], rows: readonly Row[], isInsurer: boolean): XlsxSheet {
  const own = columns.filter(([who]) => who === "all" || who === (isInsurer ? "insurer" : "internal"));
  return { name: SHEET_NAME[id], head: own.map(([, head]) => head), rows: rows.map((row) => own.map(([, , value]) => value(row) ?? "")) };
}

// What a row is, and the sheets that its ids belong to. word is "id" or "number".
const SHEET_WHAT: Readonly<Record<TableSheet, (word: string) => string>> = {
  questions: () => "One row for each question and for each column of a table.",
  triggers: (word) => `One row for each condition of a trigger, and one row for a trigger with no condition. Find a question ${word} in “Questions”.`,
  rules: () => "One row for each rule, in the run order.",
  parts: (word) => `One row for each condition and each action of a rule. Find a rule ${word} in “Rules”, a question ${word} in “Questions”, and an endorsement code in “Endorsements”.`,
  endorsements: () => "One row for each endorsement.",
  notes: (word) => `One row for each note. Find the item ${word} in the sheet of the item.`,
};
const CONTINUES = "A text is too long for one cell, so it continues in the next row, with a mark. That row repeats the other cells. So the sheet has more rows than items.";
const NOT_FULL = "Not read in full";
const NOT_HERE = "Not in this file";
const PART_OF: Readonly<Record<TableSheet, PartName>> = { questions: "questions", triggers: "triggers", rules: "rules", parts: "rules", endorsements: "endorsements", notes: "notes" };
// The parts of the scheme that a sheet or a column shows. A gap of another part takes nothing from the file.
const TABLE_PARTS: ReadonlySet<PartName | "scheme"> = new Set(["scheme", "insurers", "pages", "questions", "triggers", "riskGroups", "rules", "endorsements", "notes"]);
const TABLE_KINDS: ReadonlySet<Fact["kind"]> = new Set(["scheme", "insurer", "page", "question", "trigger", "rule", "endorsement", "note"]);

export const TABLES_INTERNAL = "Internal. This file has commercial data and the notes of the authors. Do not send it to an insurer or a broker.";

// The counts that the facts also give.
const ITEM_COUNTS: ReadonlySet<string> = new Set(["Pages", "Questions", "Triggers", "Rules", "Endorsements", "Notes"]);

type AboutRow = readonly [part: string, item: string, value: XlsxCell, rows: XlsxCell, details: string];
const ABOUT_HEAD = ["Part", "Item", "Value", "Rows", "Details"];

type Given = Readonly<{ facts: SchemeFacts; made: Date; sheets: readonly TableSheet[]; isInsurer: boolean; refs: Refs; rawOf: (fact: FactOf<"rule">) => RuleData; fileName: string; gapLine?: string; about: (missing: readonly string[], emptyPages: string | undefined) => { file: AboutRow[]; end: AboutRow[] } }>;

function schemeTables({ facts: { facts, counts }, sheets: picked, isInsurer, refs, rawOf, fileName, gapLine, about }: Given): SchemeTables {
  const made: Readonly<Record<TableSheet, XlsxSheet>> = {
    questions: sheetOf("questions", QUESTIONS, questionRows(facts, isInsurer), isInsurer),
    triggers: sheetOf("triggers", TRIGGERS, triggerRows(facts, isInsurer), isInsurer),
    rules: sheetOf("rules", RULES, ruleRows(facts, isInsurer), isInsurer),
    parts: sheetOf("parts", PARTS, partRows(facts, refs, isInsurer, rawOf), isInsurer),
    endorsements: sheetOf("endorsements", ENDORSEMENTS, ofKind(facts, "endorsement"), isInsurer),
    notes: sheetOf("notes", NOTES, ofKind(facts, "note"), isInsurer),
  };
  // An empty sheet says that the authors have notes. So a file for an insurer has no word on them.
  const own = TABLE_SHEETS.filter((id) => !(isInsurer && id === "notes" && made.notes.rows.length === 0));
  const shown = own.filter((id) => picked.includes(id));
  const missing = own.filter((id) => !shown.includes(id));

  // Each number comes from the items of the facts. undefined is a part that Assist did not read in full.
  const items = (kind: Fact["kind"]) => facts.filter((fact) => fact.kind === kind).length;
  const questions = ofKind(facts, "question");
  const rules = ofKind(facts, "rule");
  const sum = (numbers: readonly number[]) => numbers.reduce((total, number) => total + number, 0);
  const numbers: [string, PartName, number][] = [
    ["Pages", "pages", items("page")],
    ["Questions", "questions", questions.length],
    ["Columns of tables", "questions", sum(questions.map(({ data }) => data.columns?.length ?? 0))],
    ["Triggers", "triggers", items("trigger")],
    ["Rules", "rules", rules.length],
    ["Conditions of rules", "rules", sum(rules.map(({ data }) => data.conditions.length))],
    ["Actions of rules", "rules", sum(rules.map(({ data }) => data.actions.length))],
    ["Endorsements", "endorsements", items("endorsement")],
    ...(own.includes("notes") ? ([["Notes", "notes", items("note")]] as [string, PartName, number][]) : []),
  ];
  const withQuestions = new Set(questions.map(({ data }) => data.page));
  const empty = ofKind(facts, "page").filter(({ source }) => !withQuestions.has(source.id));
  const emptyPages = empty.length === 0 ? undefined : `${counted(empty.length, "page")} ${empty.length === 1 ? "has" : "have"} no question, so “Questions” has no row for ${empty.length === 1 ? "it" : "them"}: ${empty.map(({ source }) => itemWords(source)).join(", ")}.`;
  const { file, end } = about(missing.map((id) => SHEET_NAME[id]), emptyPages);
  const word = isInsurer ? "number" : "id";
  const aboutRows: AboutRow[] = [
    ...file,
    ...numbers.map(([name, part, number]): AboutRow => ["Count", name, counts[part] === null ? NOT_FULL : number, "", counts[part] === null ? `Assist read ${number}. See the gaps below.` : ""]),
    ...own.map((id): AboutRow => {
      const { rows } = made[id];
      if (!shown.includes(id)) return ["Sheet", SHEET_NAME[id], NOT_HERE, "", ""];
      const all = xlsxRowCount(made[id]);
      return ["Sheet", SHEET_NAME[id], counts[PART_OF[id]] === null ? NOT_FULL : rows.length, all, [SHEET_WHAT[id](word), ...(all > rows.length ? [CONTINUES] : [])].join(" ")];
    }),
    ...end,
  ];
  const fault = numbers.flatMap(([name, part, number]) => (ITEM_COUNTS.has(name) && counts[part] !== null && counts[part] !== number ? [`${name}: the file has ${number} of ${counted(counts[part], "item")}.`] : []));
  return { sheets: [{ name: ABOUT, head: ABOUT_HEAD, rows: aboutRows }, ...shown.map((id) => made[id])], fileName, ...(fault.length === 0 ? {} : { fault: fault.join(" ") }), ...(gapLine === undefined ? {} : { gapLine }) };
}

const tableGaps = ({ gaps }: SchemeFacts) => gaps.filter(({ part }) => TABLE_PARTS.has(part));

// The file for the people of the account, with the items of all insurers.
export function internalTables(facts: SchemeFacts, made: Date, sheets: readonly TableSheet[] = TABLE_SHEETS): SchemeTables {
  const { scheme, environment, readAt, cautions, leftOut } = facts;
  const gaps = tableGaps(facts);
  const gapLine = gapLineOf({ ...facts, gaps });
  const own = ofKind(facts.facts, "scheme")[0]?.data;
  return schemeTables({
    facts, made, sheets, isInsurer: false, refs: refsOf(facts.facts, false), rawOf: ({ data }) => data, ...(gapLine === undefined ? {} : { gapLine }),
    fileName: `scheme-tables-internal-${environment}-${scheme.schemeId}-${scheme.version}-${readAt.slice(0, 10)}.xlsx`,
    about: (missing, emptyPages) => ({
      file: [
        ["File", "Complete", yesNo(gapLine === undefined && missing.length === 0), "", [gapLine, missing.length > 0 && `The file does not have these sheets: ${missing.join(", ")}.`].filter(Boolean).join(" ")],
        ["File", "Reader", TABLES_INTERNAL, "", ""],
        ["File", "Scheme", scheme.name || "No name", "", ""],
        ["File", "Scheme id", String(scheme.schemeId), "", ""],
        ["File", "Environment", environment, "", ""],
        ["File", "Version of the question set", VERSION_TEXT[scheme.version], "", own?.questionSetId ? `Question set ${own.questionSetId}` : ""],
        ["File", "Insurers", "All insurers", "", ""],
        ["File", "Read started", timeWords(readAt), "", ""],
        ["File", "Read ended", timeWords(made.toISOString()), "", ""],
      ],
      end: [
        ...gaps.map(({ part, text, details = [] }): AboutRow => ["Gap", PART_TEXT[part], "", "", [text, ...details].join(" ")]),
        ...cautions.filter(({ part }) => TABLE_PARTS.has(part)).map(({ part, text }): AboutRow => ["What to know", PART_TEXT[part], "", "", text]),
        ...(emptyPages === undefined ? [] : [["What to know", PART_TEXT.pages, "", "", emptyPages] satisfies AboutRow]),
        ["Left out", "Other parts", "", "", "The file has no sheet for the insurers, the risk groups, the charges, the document templates, the lookups, and the ratings. The product specification has them."],
        ...leftOut.filter(({ part, count }) => TABLE_PARTS.has(part) && part !== "riskGroups" && count !== 0).map(({ part, what, count, reason, items = [] }): AboutRow => ["Left out", PART_TEXT[part], count ?? "Not counted", "", [`${upperFirst(what)}.`, reason.replace(IN_SPEC, "").trim(), items.length > 0 && `Items: ${items.map(itemWords).join(", ")}.`].filter(Boolean).join(" ")]),
      ],
    }),
  });
}

// The version with only the facts that a sheet can show. So the person decides on no text that is not in the file, such as the name of a charge.
// The search still needs left of the whole version (otherInsurerSearch).
export function tablesVersion(version: InsurerVersion): InsurerVersion {
  const { facts, origins, left, parts } = version;
  const stays = facts.facts.map(({ kind }) => TABLE_KINDS.has(kind));
  return { ...version, facts: { ...facts, facts: facts.facts.filter((_, index) => stays[index]) }, origins: origins.filter((_, index) => stays[index]), left: left.filter(({ kind }) => TABLE_KINDS.has(kind)), parts: parts.filter(({ kind }) => TABLE_KINDS.has(kind)) };
}

const CONDITIONS = "A question or a page can have a condition that this file does not show.";
const valuesText = (hasValues: boolean): string => (hasValues ? "A rule in this file can have a figure of the price, such as a fee." : "This file has no rule with a figure of the price. A text can have an amount.");

// The file for one insurer. version comes from tablesVersion, and all has the facts that it comes from. No text here says that a scheme can have
// more than one insurer.
export function insurerTables(version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts, sheets: readonly TableSheet[] = TABLE_SHEETS): SchemeTables {
  const { facts, insurer, gapParts, origins } = version;
  const { scheme, readAt, cautions, leftOut } = facts;
  const given = new Map<Fact, Fact>(facts.facts.map((fact, index) => [fact, all.facts[origins[index]!]!]));
  const gapLine = gapLineOf({ ...facts, gaps: tableGaps(facts) });
  return schemeTables({
    facts, made, sheets, isInsurer: true, ...(gapLine === undefined ? {} : { gapLine }),
    refs: refsOf(facts.facts, true, (fact) => (given.get(fact) as FactOf<"question">).data),
    rawOf: (fact) => (given.get(fact) as FactOf<"rule">).data,
    fileName: `${insurerFileName("scheme-tables", insurer.name, readAt)}.xlsx`,
    about: (missing, emptyPages) => ({
      file: [
        ["File", "Complete", "No", "", ["This file is not the whole record of the scheme.", rulesLeftText(version, "file"), CONDITIONS, missing.length > 0 && `The file does not have these sheets: ${missing.join(", ")}.`].filter(Boolean).join(" ")],
        ["File", "Source", "SchemeServe Assist made this file from the record of the scheme. The sender chose what it holds.", "", ""],
        ...(scheme.name ? [["File", "Scheme", scheme.name, "", ""] satisfies AboutRow] : []),
        ["File", "Insurer", insurer.name, "", ""],
        ["File", "Version of the question set", VERSION_TEXT[scheme.version], "", ""],
        ["File", "Read started", timeWords(readAt), "", ""],
        ["File", "Read ended", timeWords(made.toISOString()), "", ""],
        ["File", "Rating values", yesNo(hasValues), "", valuesText(hasValues)],
      ],
      end: [
        ...gapParts.filter((part) => TABLE_PARTS.has(part)).map((part): AboutRow => ["Gap", PART_TEXT[part], "", "", "Assist did not read this part in full. So this file can miss an item of it."]),
        ...cautions.map(({ part, text }): AboutRow => ["What to know", PART_TEXT[part], "", "", text]),
        ...(emptyPages === undefined ? [] : [["What to know", PART_TEXT.pages, "", "", emptyPages] satisfies AboutRow]),
        // This line is in each version, so it does not tell what the scheme has.
        ["Left out", "Other parts", "", "", "The file has no sheet for risk groups, charges, document templates, and ratings."],
        ...leftOut.filter(({ part }) => TABLE_PARTS.has(part)).map(({ part, what, count, items = [] }): AboutRow => ["Left out", PART_TEXT[part], count ?? "Not counted", "", [`${upperFirst(what)}.`, items.length > 0 && `Items: ${items.map(itemWords).join(", ")}.`].filter(Boolean).join(" ")]),
      ],
    }),
  });
}

// Each text of the tables: the names and the heads of the sheets, and the cells. A number is a text here, because an id can have the same digits.
export const tableTexts = ({ sheets }: SchemeTables): string[] => [...new Set(sheets.flatMap(({ name, head, rows }) => [name, ...head, ...rows.flat().map(String)]))].filter((text) => text !== "");

// The texts that Assist itself writes in the file of this version (see fixedTexts of insurer-document.ts).
export function fixedTableTexts(version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts): string[] {
  const tables = insurerTables(maskedVersion(version), made, hasValues, all);
  return [...tableTexts(tables), tables.fileName, CONTINUES, NOT_HERE, `The file does not have these sheets: ${Object.values(SHEET_NAME).join(", ")}.`];
}

// It throws when the writer cannot write a sheet in full, or when the facts do not have each item. Then there is no file.
export function tablesXlsx({ sheets, fault }: SchemeTables): Uint8Array<ArrayBuffer> {
  if (fault !== undefined) throw new Error(fault);
  return writeXlsx(sheets);
}
