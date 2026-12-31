import { counted } from "../chat/index-text";
import type { NoteState } from "../notes/items";
import { writeXlsx, xlsxRowCount, type XlsxCell, type XlsxSheet } from "../office/xlsx-write";
import type { ComparisonType } from "../question-set/types";
import { COMPARISON_TEXT, controlParts, gapLineOf, itemWords, ofKind, PART_TEXT, timeWords, upperFirst, VERSION_TEXT, yesNo, yesOnly, type Part } from "./document";
import { IN_SPEC } from "./facts";
import { codesOf, ROW, testedQuestions, typeWords, type InsurerVersion } from "./insurer";
import { controlLines, insurerFileName, maskedVersion, rulesLeftText } from "./insurer-document";
import { type Fact, type FactOf, type FactSource, type PartName, type SchemeFacts, type TriggerCondition } from "./types";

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

const exact = (name: string): string => `=\n${name}`;
const columnId = (name: string | null | undefined, index: number, isInsurer: boolean): string => (isInsurer ? String(index + 1) : name || `#${index + 1}`);

function refsOf(facts: readonly Fact[], isInsurer: boolean, given: (fact: FactOf<"question">) => FactOf<"question">["data"] = ({ data }) => data): Map<string, Ref> {
  const refs = new Map<string, Ref>();
  // A name with the same letters goes before a name that differs only in its case, as in insurer.ts. No name has a line end.
  const add = (name: string, ref: Ref) => {
    for (const key of [exact(name), fold(name)]) if (!refs.has(key)) refs.set(key, ref);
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
const refIn = (refs: Refs, name: string): Ref | undefined => {
  const plain = name.replace(ROW, "");
  return refs.get(exact(name)) ?? refs.get(fold(name)) ?? refs.get(exact(plain)) ?? refs.get(fold(plain));
};
// A number that Assist made is a number in the sheet, so a sort gives 1, 2, 10. A list, such as "1; 3", stays a text.
const made = (number: string | null | undefined): XlsxCell | undefined => (number && /^\d+$/.test(number) ? Number(number) : (number ?? undefined));
// The data that SchemeServe gave for a fact. For the file for all insurers, that is the fact itself.
type RawOf = <Kind extends Fact["kind"]>(fact: FactOf<Kind>) => FactOf<Kind>["data"];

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
  ["insurer", "Page number", ({ pageId }) => made(pageId)],
  ["all", "Page title", ({ page }) => page?.title],
  ["internal", "Kind of page", ({ page }) => page?.kind],
  ["all", "Page after the quote", ({ page }) => yesOnly(page?.isPostQuote)],
  ["all", "Page shows only for", ({ page }) => typesOf(page?.quoteTypes)],
  ["internal", "Question id", ({ question }) => question.source.id],
  ["insurer", "Question number", ({ question }) => made(question.source.id)],
  ["all", "Question", ({ question }) => question.data.text],
  ["internal", "Column id", ({ column }) => column?.id],
  ["insurer", "Column number", ({ column }) => made(column?.id)],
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

function triggerRows(facts: readonly Fact[], refs: Refs, isInsurer: boolean, rawOf: RawOf): TriggerRow[] {
  const pages = new Map(ofKind(facts, "page").map(({ source, data }) => [source.id, data.title ?? ""]));
  // The names come from SchemeServe, because two questions or columns can have the same text.
  const find = (name: string | null): Ref | undefined => (name === null ? undefined : (refIn(refs, name) ?? (isInsurer ? undefined : { question: name, text: "" })));
  return ofKind(facts, "trigger").flatMap((fact, place) => {
    const { source, data } = fact;
    const raw = rawOf(fact);
    const target = data.targetKind === "question" ? find(raw.target) : undefined;
    const row = { id: isInsurer ? String(place + 1) : source.id, data, target, ...(data.targetKind === "page" && data.target !== null ? { pageTitle: pages.get(data.target) } : {}) };
    // A condition of a hidden item is only a sign of the editor (HIDDEN_TRIGGER_VALUE).
    if (data.conditions.length === 0 || (isInsurer && data.hidden)) return [row];
    return data.conditions.map((condition, index) => ({ ...row, number: index + 1, condition, tested: find(raw.conditions[index]!.question) }));
  });
}

const TRIGGERS: readonly Column<TriggerRow>[] = [
  ["internal", "Trigger id", ({ id }) => id],
  ["insurer", "Trigger number", ({ id }) => made(id)],
  ["all", "Action", ({ data }) => data.action],
  ["all", "Always hidden", ({ data }) => yesOnly(data.hidden)],
  ["all", "Target", ({ data }) => upperFirst(data.targetKind)],
  ["internal", "Target id", ({ data, target }) => (data.targetKind === "page" ? data.target : target?.question)],
  ["insurer", "Target number", ({ data, target }) => made(data.targetKind === "page" ? data.target : target?.question)],
  ["internal", "Target column id", ({ target }) => target?.column],
  ["insurer", "Target column number", ({ target }) => made(target?.column)],
  ["all", "Target name", ({ target, pageTitle }) => pageTitle ?? target?.text],
  ["internal", "Page id", ({ data }) => data.page],
  ["insurer", "Page number", ({ data }) => made(data.page)],
  ["all", "Condition", ({ number }) => number],
  ["internal", "Question id", ({ tested }) => tested?.question],
  ["insurer", "Question number", ({ tested }) => made(tested?.question)],
  ["internal", "Column id", ({ tested }) => tested?.column],
  ["insurer", "Column number", ({ tested }) => made(tested?.column)],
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
function wordsOf(part: RulePart, isInsurer: boolean, given: RulePart = part): string {
  const { type, words, withheld } = part;
  if (withheld) return HELD_BACK;
  if (words === undefined) return NO_WORDS;
  if (!isInsurer) return words;
  if (type === "Refer" || type === "Decline") return words.replace(/, at authority level .*$/s, "");
  if (type !== "Generate Document") return words;
  // The name of the document can have the words of Assist in it.
  const document = `Generates document ${given.parameters?.find(({ name }) => name === "DocumentName")?.value}`;
  return words.startsWith(document) ? document : words.replace(/, (?:with email template|send email|also sends an email|sends no email|visible) .*$/s, "");
}
const reasonOf = ({ parameters = [] }: RulePart): string => lines(parameters.flatMap(({ name, value }) => (name === "Reason" && value ? [value] : [])));

type RuleRow = Readonly<{ id: string; data: RuleData; conditions: string; actions: string }>;
const ruleRows = (facts: readonly Fact[], isInsurer: boolean, rawOf: RawOf): RuleRow[] =>
  ofKind(facts, "rule").map((fact) => {
    const { source, data } = fact;
    const raw = rawOf(fact);
    const words = (parts: readonly RulePart[], given: readonly RulePart[]) => lines(parts.map((part, index) => wordsOf(part, isInsurer, given[index])));
    return { id: source.id, data, conditions: words(data.conditions, raw.conditions), actions: words(data.actions, raw.actions) };
  });

const RULES: readonly Column<RuleRow>[] = [
  ["internal", "Rule id", ({ id }) => id],
  ["insurer", "Rule number", ({ id }) => made(id)],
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

// A formula can also name a field of the case, such as [Record] or [Policy.EndDate]. A question that the scheme does not have now keeps its name.
const isQuestionName = (name: string): boolean => name.trim() !== "" && name !== "Record" && !name.includes(".");

// A reference can have a suffix that the formula parser does not remove, such as _RowCount, or one in another case (formula/parse.ts,
// change/system-id-references.ts). A question can also have such a name, so the search for the whole name comes first.
const SUFFIX = /_(?:DateValue|Value|Cover|Result|Rate|Fee|CoverBefore|RowCount|DeletedRowCount)$/i;

type PartRow = Readonly<{ rule: string; kind: "Condition" | "Action"; number: number; part: RulePart; words: string; questions: string; columns: string; codes: string }>;

// rawOf gives the rule of SchemeServe, for the names of its questions and endorsements. The facts of an insurer do not have them. Only a name with a
// place in the sheets of this file gives a number. hasCodes is false for the texts that Assist itself writes (fixedTableTexts).
function partRows(facts: readonly Fact[], refs: Refs, isInsurer: boolean, rawOf: RawOf, hasCodes: boolean): PartRow[] {
  return ofKind(facts, "rule").flatMap((fact) => {
    const raw = rawOf(fact);
    const rows = (kind: PartRow["kind"], parts: readonly RulePart[], given: readonly RulePart[]) =>
      parts.map((part, index): PartRow => {
        const own = given[index]!;
        const column = own.parameters?.find(({ name }) => name === "ColumnName")?.value;
        const whole = new Set((own.parameters ?? []).flatMap(({ name, value }) => (/^QuestionName\d*$/i.test(name ?? "") && value ? [value] : [])));
        const found = testedQuestions([own]).flatMap((given) => {
          const name = whole.has(given) || refIn(refs, given) ? given : given.replace(SUFFIX, "");
          const ref = (column && refIn(refs, `${name}_${column}`)) || refIn(refs, name);
          return ref ?? (!isInsurer && isQuestionName(name) ? { question: name, text: "", ...(column ? { column } : {}) } : []);
        });
        return { rule: fact.source.id, kind, number: index + 1, part, words: wordsOf(part, isInsurer, own), questions: once(found.map(({ question }) => question)), columns: once(found.flatMap((ref) => ref.column ?? [])), codes: hasCodes ? once(codesOf([own]).map((code) => code.trim())) : "" };
      });
    return [...rows("Condition", fact.data.conditions, raw.conditions), ...rows("Action", fact.data.actions, raw.actions)];
  });
}

const PARTS: readonly Column<PartRow>[] = [
  ["internal", "Rule id", ({ rule }) => rule],
  ["insurer", "Rule number", ({ rule }) => made(rule)],
  ["all", "Part", ({ kind }) => kind],
  ["all", "Number", ({ number }) => number],
  ["internal", "Type", ({ part }) => part.type],
  ["all", "In words", ({ words }) => words],
  ["internal", "Question id", ({ questions }) => questions],
  ["insurer", "Question number", ({ questions }) => made(questions)],
  ["internal", "Column id", ({ columns }) => columns],
  ["insurer", "Column number", ({ columns }) => made(columns)],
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
  ["insurer", "Endorsement number", ({ source }) => made(source.id)],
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
  ["insurer", "Item number", ({ source }) => made(source.kind === "scheme" ? "" : source.id)],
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
// The sheets show the name of a risk group with its questions (tablesVersion).
const TABLE_KINDS: ReadonlySet<Fact["kind"]> = new Set(["scheme", "insurer", "page", "question", "trigger", "rule", "endorsement", "note"]);

export const TABLES_INTERNAL = "Internal. This file has commercial data and the notes of the authors. Do not send it to an insurer or a broker.";

// The counts that the facts also give.
const ITEM_COUNTS: ReadonlySet<string> = new Set(["Pages", "Questions", "Triggers", "Rules", "Endorsements", "Notes"]);

type AboutRow = readonly [part: string, item: string, value: XlsxCell, rows: XlsxCell, details: string];
const ABOUT_HEAD = ["Part", "Item", "Value", "Rows", "Details"];

type Given = Readonly<{ facts: SchemeFacts; made: Date; sheets: readonly TableSheet[]; isInsurer: boolean; refs: Refs; rawOf: RawOf; hasCodes?: boolean; fileName: string; gapLine?: string; about: (missing: readonly string[], onPages: readonly string[]) => { file: AboutRow[]; end: AboutRow[] } }>;

function schemeTables({ facts: { facts, counts }, sheets: picked, isInsurer, refs, rawOf, hasCodes = true, fileName, gapLine, about }: Given): SchemeTables {
  const all: Readonly<Record<TableSheet, XlsxSheet>> = {
    questions: sheetOf("questions", QUESTIONS, questionRows(facts, isInsurer), isInsurer),
    triggers: sheetOf("triggers", TRIGGERS, triggerRows(facts, refs, isInsurer, rawOf), isInsurer),
    rules: sheetOf("rules", RULES, ruleRows(facts, isInsurer, rawOf), isInsurer),
    parts: sheetOf("parts", PARTS, partRows(facts, refs, isInsurer, rawOf, hasCodes), isInsurer),
    endorsements: sheetOf("endorsements", ENDORSEMENTS, ofKind(facts, "endorsement"), isInsurer),
    notes: sheetOf("notes", NOTES, ofKind(facts, "note"), isInsurer),
  };
  // An empty sheet says that the authors have notes. So a file for an insurer has no word on them.
  const own = TABLE_SHEETS.filter((id) => !(isInsurer && id === "notes" && all.notes.rows.length === 0));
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
  const pageIds = ofKind(facts, "page").map(({ source }) => source);
  const double = [...new Set(pageIds.filter(({ id }, index) => pageIds.findIndex((one) => one.id === id) !== index).map(itemWords))];
  const onPages = [
    ...(empty.length === 0 ? [] : [`${counted(empty.length, "page")} ${empty.length === 1 ? "has" : "have"} no question, so “Questions” has no row for ${empty.length === 1 ? "it" : "them"}: ${empty.map(({ source }) => itemWords(source)).join(", ")}.`]),
    ...double.map((page) => `More than one page has the ${isInsurer ? "number" : "id"} of ${page}. “Questions” shows the title of the last one for each of their questions.`),
  ];
  const { file, end } = about(missing.map((id) => SHEET_NAME[id]), onPages);
  const word = isInsurer ? "number" : "id";
  const aboutRows: AboutRow[] = [
    ...file,
    ...numbers.map(([name, part, number]): AboutRow => ["Count", name, counts[part] === null ? NOT_FULL : number, "", counts[part] === null ? `Assist read ${number}. See the gaps below.` : ""]),
    ...own.map((id): AboutRow => {
      const { rows } = all[id];
      if (!shown.includes(id)) return ["Sheet", SHEET_NAME[id], NOT_HERE, "", ""];
      const count = xlsxRowCount(all[id]);
      return ["Sheet", SHEET_NAME[id], counts[PART_OF[id]] === null ? NOT_FULL : rows.length, count, [SHEET_WHAT[id](word), ...(count > rows.length ? [CONTINUES] : [])].join(" ")];
    }),
    ...end,
  ];
  const fault = numbers.flatMap(([name, part, number]) => (ITEM_COUNTS.has(name) && counts[part] !== null && counts[part] !== number ? [`${name}: the file has ${number} of ${counted(counts[part], "item")}.`] : []));
  return { sheets: [{ name: ABOUT, head: ABOUT_HEAD, rows: aboutRows }, ...shown.map((id) => all[id])], fileName, ...(fault.length === 0 ? {} : { fault: fault.join(" ") }), ...(gapLine === undefined ? {} : { gapLine }) };
}

const tableGaps = ({ gaps }: SchemeFacts) => gaps.filter(({ part }) => TABLE_PARTS.has(part));

// The file for the people of the account, with the items of all insurers.
export function internalTables(facts: SchemeFacts, made: Date, sheets: readonly TableSheet[] = TABLE_SHEETS): SchemeTables {
  const { scheme, environment, readAt, cautions, leftOut } = facts;
  const gaps = tableGaps(facts);
  const gapLine = gapLineOf({ ...facts, gaps });
  const own = ofKind(facts.facts, "scheme")[0]?.data;
  // The words "Yes" for a complete file say nothing about a value that Assist held back in an item.
  const held = facts.facts.filter((fact) => (fact.kind === "rule" && fact.data.withheld) || (fact.kind === "trigger" && fact.data.conditions.some(({ withheld }) => withheld))).length;
  return schemeTables({
    facts, made, sheets, isInsurer: false, refs: refsOf(facts.facts, false), rawOf: ({ data }) => data, ...(gapLine === undefined ? {} : { gapLine }),
    fileName: `scheme-tables-internal-${environment}-${scheme.schemeId}-${scheme.version}-${readAt.slice(0, 10)}.xlsx`,
    about: (missing, onPages) => ({
      file: [
        ["File", "Complete", yesNo(gapLine === undefined && missing.length === 0), "", [gapLine, held > 0 && `Assist held back a part of ${counted(held, "item")}. See the rows “Left out”.`, missing.length > 0 && `The file does not have these sheets: ${missing.join(", ")}.`].filter(Boolean).join(" ")],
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
        ...onPages.map((text): AboutRow => ["What to know", PART_TEXT.pages, "", "", text]),
        ["Left out", "Other parts", "", "", "The file has no sheet for the insurers, the risk groups, the charges, the document templates, the lookups, and the ratings. The product specification for the people of the account has them."],
        ...leftOut.filter(({ part, count }) => TABLE_PARTS.has(part) && part !== "riskGroups" && count !== 0).map(({ part, what, count, reason, items = [] }): AboutRow => ["Left out", PART_TEXT[part], count ?? "Not counted", "", [`${upperFirst(what)}.`, reason.replace(IN_SPEC, "").trim(), items.length > 0 && `Items: ${items.map(itemWords).join(", ")}.`].filter(Boolean).join(" ")]),
      ],
    }),
  });
}

// The version with only the facts that a sheet can show. So the person decides on no text that is not in the file, such as the name of a charge.
// A risk group stays when a question shows its name, and only with that name. Then the person decides one time, on the group.
// The search still needs left of the whole version (otherInsurerSearch).
export function tablesVersion(version: InsurerVersion): InsurerVersion {
  const { facts, origins, left, parts } = version;
  const groups = new Set(ofKind(facts.facts, "question").flatMap(({ data }) => data.riskGroup ?? []));
  const kept = facts.facts.flatMap((fact, index): { fact: Fact; origin: number }[] => {
    const origin = origins[index]!;
    if (fact.kind !== "risk-group") return TABLE_KINDS.has(fact.kind) ? [{ fact, origin }] : [];
    const { name, isAddOn } = fact.data;
    return name !== null && groups.has(name) ? [{ fact: { ...fact, data: { name, isAddOn } }, origin }] : [];
  });
  return {
    ...version,
    facts: { ...facts, facts: kept.map(({ fact }) => fact) },
    origins: kept.map(({ origin }) => origin),
    // The person can take back a group that they left out.
    left: left.filter(({ kind, why }) => TABLE_KINDS.has(kind) || (kind === "risk-group" && why === "person")),
    parts: parts.filter(({ kind }) => TABLE_KINDS.has(kind)),
  };
}

const CONDITIONS = "A question or a page can have a condition that this file does not show.";
const valuesText = (hasValues: boolean): string => (hasValues ? "A rule in this file can have a figure of the price, such as a fee." : "This file has no rule with a figure of the price. A text can have an amount.");

// The file for one insurer. version comes from tablesVersion, and all has the facts that it comes from. No text here says that a scheme can have
// more than one insurer.
export function insurerTables(version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts, sheets: readonly TableSheet[] = TABLE_SHEETS, hasCodes = true): SchemeTables {
  const { facts, insurer, gapParts, origins } = version;
  const { scheme, readAt, cautions, leftOut } = facts;
  const given = new Map<Fact, Fact>(facts.facts.map((fact, index) => [fact, all.facts[origins[index]!]!]));
  const rawOf: RawOf = <Kind extends Fact["kind"]>(fact: FactOf<Kind>) => (given.get(fact as unknown as Fact) as unknown as FactOf<Kind>).data;
  // The number of a trigger in its sheet.
  const triggers = new Map(ofKind(facts.facts, "trigger").map(({ source }, index) => [source.id, `trigger ${index + 1}`]));
  const words = (item: FactSource): string => (item.kind === "trigger" && triggers.get(item.id)) || itemWords(item);
  const gapLine = gapLineOf({ ...facts, gaps: tableGaps(facts) });
  return schemeTables({
    facts, made, sheets, isInsurer: true, hasCodes, ...(gapLine === undefined ? {} : { gapLine }),
    refs: refsOf(facts.facts, true, rawOf),
    rawOf,
    fileName: `${insurerFileName("scheme-tables", insurer.name, readAt)}.xlsx`,
    about: (missing, onPages) => ({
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
        ...onPages.map((text): AboutRow => ["What to know", PART_TEXT.pages, "", "", text]),
        // This line is in each version, so it does not tell what the scheme has.
        ["Left out", "Other parts", "", "", "The file has no sheet for risk groups, charges, document templates, and ratings."],
        ...leftOut.filter(({ part }) => TABLE_PARTS.has(part)).map(({ part, what, count, items = [] }): AboutRow => ["Left out", PART_TEXT[part], count ?? "Not counted", "", [`${upperFirst(what)}.`, items.length > 0 && `Items: ${items.map(words).join(", ")}.`].filter(Boolean).join(" ")]),
      ],
    }),
  });
}

// Each text of the tables: the names and the heads of the sheets, and the cells. A number is a text here, because an id can have the same digits.
export const tableTexts = ({ sheets }: SchemeTables): string[] => [...new Set(sheets.flatMap(({ name, head, rows }) => [name, ...head, ...rows.flat().map(String)]))].filter((text) => text !== "");

// The texts that Assist itself writes in the file of this version (see fixedTexts of insurer-document.ts). A code of an endorsement is a text of the
// scheme. With it, the search would not look for an equal code of another insurer.
export function fixedTableTexts(version: InsurerVersion, made: Date, hasValues: boolean, all: SchemeFacts): string[] {
  const tables = insurerTables(maskedVersion(version), made, hasValues, all, TABLE_SHEETS, false);
  return [...tableTexts(tables), tables.fileName, CONTINUES, NOT_HERE, `The file does not have these sheets: ${Object.values(SHEET_NAME).join(", ")}.`];
}

// It throws when the writer cannot write a sheet in full, or when the facts do not have each item. Then there is no file.
export function tablesXlsx({ sheets, fault }: SchemeTables): Uint8Array<ArrayBuffer> {
  if (fault !== undefined) throw new Error(fault);
  return writeXlsx(sheets);
}
