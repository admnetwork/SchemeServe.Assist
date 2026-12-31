import { DEV_TYPE_TABLE } from "../../src/domain/bundle/type-table";
import type { Row } from "../../test/fake-core";
import { WORDING_NEEDED } from "../../src/domain/bundle/wording-needed";

// The counts of the records that the import wrote to the fake SchemeServe.

export type Post = { path: string; body: Row };
// A file of a document template that the import sent.
export type SentDocument = { name: string; text: string };
export type RecordCounts = { schemes: number; questions: number; questionsByPage: Record<string, number>; rules: number; rulesByAction: Record<string, number>; rulesThatMakeADocument: number; endorsements: number; templates: number; wordingNeeded: Record<string, number>; ratings: number; paths: Record<string, number> };

// The fake Core has the types of dev.
const NAMES = new Map(DEV_TYPE_TABLE.map(({ id, name, kind }) => [`${kind} ${id}`, name]));
const actionName = (id: number) => NAMES.get(`action-type ${id}`) ?? `type ${id}`;
const listOf = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const tally = (names: readonly string[]) => names.reduce<Record<string, number>>((all, name) => ({ ...all, [name]: (all[name] ?? 0) + 1 }), {});

// The import can save the set more than one time. The last one is the set of the scheme.
const savedSet = (posts: readonly Post[]) => posts.filter(({ path }) => /^\/questionsets\/scheme\/\d+\/$/.test(path)).at(-1)?.body;

const OPERATORS: Readonly<Record<string, string>> = { Equal_To: "is", Not_Equal_To: "is not", Greater_Than: "is over", Greater_Than_Or_EqualTo: "is at least", Less_Than: "is under", Less_Than_Or_Equal_To: "is at most" };

// One line for each rule that the import wrote, in the order of the priority: priority, type of case, status, conditions, action, level, and
// message. A question has its text and its name in SchemeServe.
export function ruleLines(posts: readonly Post[]): string[] {
  const questions = listOf(savedSet(posts)?.questionPages).flatMap((page) => listOf(page.questions));
  const texts = new Map(questions.map((one) => [String(one.formName), String(one.text)]));
  const columns = new Map(questions.flatMap((one) => listOf(one.columns).map((column) => [`${String(one.formName)}.${String(column.formName)}`, String(column.text)])));
  const named = (name: string, text: string | undefined) => (text === undefined ? name : `"${text}" (${name})`);
  const conditionOf = ({ conditionTypeId, operator, testValue, parameters }: Row) => {
    const type = NAMES.get(`condition-type ${String(conditionTypeId)}`) ?? `type ${String(conditionTypeId)}`;
    if (type === "Always Run") return "always";
    const given = new Map(listOf(parameters).map(({ name, value }) => [String(name), String(value)]));
    const [question, column] = [given.get("QuestionName") ?? "", given.get("ColumnName")];
    const subject = [
      ...(column === undefined ? [] : [`${named(column, columns.get(`${question}.${column}`))} in`]),
      ...(question === "" ? [] : [named(question, texts.get(question))]),
      ...[...given].filter(([name]) => name !== "QuestionName" && name !== "ColumnName").map(([name, value]) => `${name} ${value}`),
    ];
    const value = String(testValue ?? "");
    // The two types that read one answer need no name of their type.
    return `${/^Get (Answer|Multipage Child \(by name\))$/.test(type) ? "" : `${type} of `}${subject.join(" ") || "the case"} ${OPERATORS[String(operator)] ?? String(operator)} ${value === "" ? "(empty)" : value}`;
  };
  return posts
    .filter(({ path }) => path === "/rules/")
    .map(({ body }) => body)
    .sort((a, b) => Number(a.priority) - Number(b.priority))
    .map(({ priority, caseRecordType, caseRecordStatus, conditions, actions }) => {
      const all = listOf(actions).map(({ actionTypeId, parameters }) => ({ name: actionName(actionTypeId as number), given: new Map(listOf(parameters).map(({ name, value }) => [String(name), String(value)])) }));
      const others = ({ name, given }: (typeof all)[number]) => [name, ...[...given].filter(([key]) => key !== "AuthLevel" && key !== "Reason").map(([key, value]) => `${key} ${value}`)].join(" ");
      const valuesOf = (key: string) => all.flatMap(({ given }) => given.get(key) ?? []).join(", ");
      return [priority, caseRecordType, caseRecordStatus, listOf(conditions).map(conditionOf).join(" AND "), all.map(others).join(", "), `level ${valuesOf("AuthLevel") || "none"}`, valuesOf("Reason") || "no message"].map((part) => String(part).replace(/\s+/g, " ")).join(" | ");
    });
}

// The names that a condition of a rule reads. A column has the name of its table before it.
const namesInCondition = ({ parameters }: Row): string[] => {
  const given = new Map(listOf(parameters).map(({ name, value }) => [String(name), String(value)]));
  const [question, column] = [given.get("QuestionName"), given.get("ColumnName")];
  return question === undefined ? [...given.values()] : [column === undefined ? question : `${question}_${column}`];
};
// A condition with the value NOT_USED fits each answer. A formula has the name of a sum with "_Cover" after it.
const namesInRating = ({ tables }: Row): string[] =>
  listOf(tables).flatMap(({ rows }) => listOf(rows)).flatMap(({ conditions, actions }) => [
    ...listOf(conditions).filter(({ value }) => value !== "NOT_USED").map(({ parameter }) => String(parameter ?? "")),
    ...listOf(actions).flatMap(({ value }) => String(value ?? "").match(/[A-Za-z]\w*/g) ?? []).map((name) => name.replace(/_Cover$/, "")),
  ]);

// One line for each optional question or column that a rule or a rating of the import reads. With no answer, the rule can stay quiet and the
// price can be too low. whenNeeded: the questions that show when a rule needs them, in the words of the page. They are not in the list.
export function optionalQuestionsRead(posts: readonly Post[], whenNeeded: readonly string[] = []): string[] {
  const own = (path: string) => posts.filter((one) => one.path === path).map(({ body }) => body);
  const readers = [
    ...own("/rules/").sort((a, b) => Number(a.priority) - Number(b.priority)).map((rule) => ({ by: `rule ${String(rule.priority)}`, names: listOf(rule.conditions).flatMap(namesInCondition) })),
    ...own("/ratings/").map((rating) => ({ by: `the rating ${String(rating.recordType)}`, names: namesInRating(rating) })),
  ];
  const asked = listOf(savedSet(posts)?.questionPages).flatMap((page) => listOf(page.questions)).flatMap((one) => [
    { name: String(one.formName), text: String(one.text), onPage: words(one.text), one },
    ...listOf(one.columns).map((column) => ({ name: `${String(one.formName)}_${String(column.formName)}`, text: `${String(column.text)}, in "${String(one.text)}"`, onPage: words(`${String(column.text)} (${String(one.text)})`), one: column })),
  ]);
  return asked.filter(({ one, onPage }) => !whenNeeded.includes(onPage) && one.required !== true && one.controlType !== "Total").flatMap(({ name, text }) => {
    const by = [...new Set(readers.filter(({ names }) => names.includes(name)).map((reader) => reader.by))];
    return by.length === 0 ? [] : [`${text} (${name}): ${by.join(", ")}`];
  });
}

// One line for each question whose answer a price of the rating multiplies, with the cover, its rates, and the text of the question. A wrong
// question is then easy to see. SchemeServe stores £45 for
// each vehicle as the rate 4500. A price with a formula has no rate of its own.
export function basesOfPrices(posts: readonly Post[]): string[] {
  const fields = new Map(listOf(savedSet(posts)?.questionPages).flatMap((page) => listOf(page.questions)).flatMap((one) => [
    [String(one.formName), { one, text: words(one.text) }] as const,
    ...listOf(one.columns).map((column) => [`${String(one.formName)}_${String(column.formName)}`, { one: column, text: `${words(column.text)}, in "${words(one.text)}"` }] as const),
  ]));
  return posts.filter(({ path }) => path === "/ratings/").flatMap(({ body }) => {
    const actions = listOf(body.tables).flatMap(({ rows }) => listOf(rows)).flatMap((row) => listOf(row.actions)).map(({ name, parameter, value }) => ({ name: String(name), to: String(parameter), value: String(value ?? "") }));
    const basesIn = (value: string) => [...value.matchAll(/\[(\w+)_Cover\]/g)].map(([, base]) => base!);
    const pairs = new Map(actions.flatMap(({ to, value }) => basesIn(value).map((base) => [`${to} ${base}`, { to, base }] as const)));
    return [...pairs.values()].map(({ to, base }) => {
      const rates = [...new Set(actions.filter((one) => one.name === "SetRate" && one.to === to && Number(one.value) !== 0).map(({ value }) => value))];
      const isFormula = actions.some((one) => one.name !== "SetCover" && one.to === to && basesIn(one.value).includes(base));
      const isMoney = fields.get(base)?.one.controlType === "Money";
      const price = isFormula || rates.length === 0 ? "a formula with" : isMoney ? `${rates.map((rate) => `${rate}%`).join(", ")} of` : `${rates.map((rate) => `£${Number(rate) / 100}`).join(", ")} for each of`;
      // The price of a column is no column of the set, so its name gives the cover: "Premises_BusinessInterruptionSICalc".
      const cover = words(fields.get(to)?.one.riskGroup) || to.replace(/^[^_]*_/, "").replace(/(SI)?Calc$/, "").replace(/([a-z])([A-Z])/g, (_, end: string, next: string) => `${end} ${next.toLowerCase()}`);
      return `${cover}: ${price} “${fields.get(base)?.text ?? base}” (${base})`;
    });
  });
}

const words = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const optionsText = ({ options }: Row) => (listOf(options).length === 0 ? "" : ` [${listOf(options).map(({ key, value }) => words(value ?? key)).join(" / ")}]`);
const questionText = (one: Row) => `${words(one.text) || words(one.formName)} (${words(one.formName)}), ${words(one.controlType)}${one.required === true ? ", required" : ""}${optionsText(one)}`;

// The parts of the scheme that the import wrote, for a person who compares them with the specification.
export function builtParts(posts: readonly Post[], documents: readonly SentDocument[]): { title: string; lines: string[] }[] {
  const own = (path: string) => posts.filter((one) => one.path === path).map(({ body }) => body);
  const itemText = ({ name, parameter, value, rangeMin, rangeMax }: Row) => [words(name), words(parameter), value == null && rangeMin != null ? `${words(rangeMin)} to ${words(rangeMax)}` : words(value)].filter(Boolean).join(" ");
  const parts = [
    ...listOf(savedSet(posts)?.questionPages).map((page) => ({ title: `Page "${words(page.pageTitle ?? page.questionPageId)}"`, lines: listOf(page.questions).flatMap((one) => [questionText(one), ...listOf(one.columns).map((column) => `  column: ${questionText(column)}`)]) })),
    { title: "Rules (priority, type of case, status, conditions, action, level, message)", lines: ruleLines(posts) },
    { title: "Endorsements", lines: own("/endorsements/").map(({ identifier, title, body }) => `${words(identifier)} ${words(title)}${String(body).includes(WORDING_NEEDED) ? " (the wording is missing)" : ""}`) },
    ...own("/ratings/").map(({ recordType, tables }) => ({ title: `Rating, ${words(recordType)}`, lines: listOf(tables).flatMap(({ rows }, at) => listOf(rows).map(({ conditions, actions }) => `table ${at + 1}: ${listOf(conditions).map(itemText).join(" AND ") || "always"} => ${listOf(actions).map(itemText).join(", ")}`)) })),
    { title: "Lookups", lines: own("/datalookups/").map(({ displayName }) => words(displayName)) },
    { title: "Documents", lines: documents.map(({ name, text }) => `${name}: ${text.split(WORDING_NEEDED).length - 1} places with no wording`) },
  ];
  return parts.map(({ title, lines }) => ({ title: `${title}: ${lines.length}`, lines }));
}

export function recordCounts(posts: readonly Post[], documents: readonly SentDocument[] = []): RecordCounts {
  const own = (pattern: RegExp) => posts.filter(({ path }) => pattern.test(path));
  const set = savedSet(posts);
  const pages = listOf(set?.questionPages).map((page) => ({ title: String(page.pageTitle ?? page.questionPageId), count: listOf(page.questions).length }));
  const actions = own(/^\/rules\/$/).flatMap(({ body }) => listOf(body.actions).map(({ actionTypeId }) => actionTypeId as number));
  return {
    schemes: own(/^\/schemes\/$/).length,
    questions: pages.reduce((sum, { count }) => sum + count, 0),
    questionsByPage: Object.fromEntries(pages.map(({ title, count }) => [title, count])),
    rules: own(/^\/rules\/$/).length,
    rulesByAction: tally(actions.map(actionName)),
    rulesThatMakeADocument: actions.filter((id) => actionName(id).startsWith("Generate ")).length,
    endorsements: own(/^\/endorsements\/$/).length,
    templates: own(/^\/documenttemplates\/$/).length,
    // The words are also in an endorsement whose full wording the specification does not give.
    wordingNeeded: Object.fromEntries([...documents, { name: "endorsements", text: JSON.stringify(own(/^\/endorsements\/$/).map(({ body }) => body)) }].map(({ name, text }) => [name, text.split(WORDING_NEEDED).length - 1])),
    ratings: own(/^\/ratings\/$/).length,
    paths: tally(posts.map(({ path }) => path.replace(/\d+/g, "{id}"))),
  };
}
