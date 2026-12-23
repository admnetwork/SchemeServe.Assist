import { loadOrDiscountType, parseControlType, usesOptions } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import type { Question, QuestionPage, QuestionSet, TableColumn } from "../question-set/types";
import { resolveInsurer, type InsurerList } from "./insurers";
import { isLookupType } from "./lookups";
import {
  checkOneChange,
  findColumn,
  checkRiskGroupEdit,
  type SetInsurer,
  type AddColumns,
  type AddOption,
  type AddPage,
  type AddQuestion,
  type AddTable,
  type BuildOnlyChange,
  type ChangeProblem,
  type LoadedLookups,
  type NewPage,
  type NewQuestion,
  type OneChange,
  type RemoveQuestion,
  type UpdateOption,
  type UpdateColumn,
  type UpdateQuestion,
} from "./one-change";
import { applySystemIdChange, applySystemIdItems, type SystemIdReferenceProblem } from "./system-id-apply";

// Apply one change to a copy of a question set. Spec: docs/specs/done/slice-2-scheme-edit.md, "domain/change".
// Source: ../SchemeServe.Core at 247c7db46. QSA is SchemeServe.QuestionSetsApi.
// SER is QSA/BLL/QuestionSetSerializerService.cs.

// A problem of the change, or "apply-failed" when the apply stops on an error. "apply-failed" holds no text.
// "system-id-reference-ambiguous": see applySystemIdChange.
export type ApplyProblem = ChangeProblem | SystemIdReferenceProblem | { kind: "apply-failed" };

export type ApplyResult = { ok: true; set: QuestionSet } | { ok: false; problems: ApplyProblem[] };

// The question with the form name, as checkOneChange finds it: the first match, page by page.
function findQuestion(set: QuestionSet, formName: string): { question: Question; questions: Question[] } {
  for (const page of set.questionPages) {
    const question = page.questions.find((item) => item.formName === formName);
    if (question) return { question, questions: page.questions };
  }
  // checkOneChange returns a problem for a question that is not found, so the apply does not get here.
  throw new Error("The question is not in the set.");
}

// Core's control type name for the value. checkOneChange refuses an unknown type, so the fallback does not occur.
function controlTypeName(value: string): string {
  return parseControlType(value) ?? value;
}

// The group that Core's read gives a question in the group All. TemplateParser.cs:310-318.
function readGroup(controlType: string): string {
  return loadOrDiscountType(controlType) !== null || parseControlType(controlType) === "Total" ? "Calculation" : "Standard";
}

// True for a type that does not use options (usesOptions in control-types.ts). Nic decided on 2026-12-04: a change to
// such a type clears the options, for questions and columns, and a change between option types keeps them. Core writes
// the options of a column for any type (SER:1206-1218), and the options of a question with no lookup (SER:1061-1086),
// so the options of a Text question or column would stay in the saved set.
function clearsOptions(controlType: string): boolean {
  return !usesOptions(controlType);
}

// Set one field of a question or a column. The field and the value come from one variant of the change.
function setField<T, K extends keyof T>(target: T, field: K, value: T[K]): void {
  target[field] = value;
}

// A new question with Core's defaults. The change gives formName, controlType, text, required, and options.
// The Acturis build uses it too (src/domain/build/acturis-build.ts).
// QSA/Models/QuestionSets/Question.cs is Q.
export function newQuestion(fields: NewQuestion): Question {
  const group = readGroup(fields.controlType);
  return {
    // Q:73.
    cancellationCalculation: "ProRata",
    controlType: controlTypeName(fields.controlType),
    formName: fields.formName,
    // Core's read form, so the diff that the person confirms shows what Core stores. Q:110-111 has no initial value,
    // so the JSON default is All (QSA/Models/SchemeServeObjects/IQuestionControl.cs:12). The read gives Calculation
    // for a load, discount, or Total type, and Standard for each other type
    // (QSA/Models/SchemeServeObjects/TemplateParser.cs:310-318).
    group,
    // The change gives no risk group. The read gives a Calculation question with no risk group the risk group Main
    // (QSA/Models/SchemeServeObjects/TemplateParser.cs:325-328), so the new question has it too.
    ...(group === "Calculation" ? { riskGroup: "Main" } : {}),
    required: fields.required,
    // Q:175 has no initial value, so it is false.
    resetIfHidden: false,
    // A flag that the change leaves out is true. The C# default of the JSON model is false (Q:183-190), but the XML model
    // defaults each flag to true (QSA/Models/SchemeServeObjects/QuestionFromXml.cs:93, :103-104). The quote skips a
    // question whose flag is false for its quote type (SchemeServe.QuoteApi/DAL/ValidationData.cs:83-96). Core also
    // sets all three to true for each question of a new set (QSA/Models/QuestionSets/QuestionSetInput.cs:66-68).
    showOnFirstPremiumQuote: fields.showOnFirstPremiumQuote ?? true,
    showOnMtaQuote: fields.showOnMtaQuote ?? true,
    showOnRenewalQuote: fields.showOnRenewalQuote ?? true,
    text: fields.text,
    // Each list is empty, as the constructor makes it (Q:65-72). A missing list keeps the constructor list. Only an
    // explicit null fails the save, because the save reads each list with no null check (SER:1029, :1061, :1094,
    // :1226, :1244).
    terms: [],
    charges: [],
    modifiers: [],
    columns: [],
    // An option needs only its key and value. The save writes them in list order (SER:1074-1086).
    // checkOneChange refuses options on a lookup type, so a lookup question gets the empty list that Core's read gives
    // it (Q:71, SER:681-692).
    options: (fields.options ?? []).map(({ key, value }) => ({ key, value })),
    // The lookup id in Core's read form, with no prefix DATALOOKUP_ID_ (SER:694-698). checkOneChange allows it only on
    // a lookup type and only for an id in the loaded list, which holds plain ids.
    ...(fields.fileLookup === undefined ? {} : { fileLookup: fields.fileLookup }),
    // The read joins the upload types, so no upload types read back as "" (SER:673).
    uploadTypes: "",
    // Each other property is optional, and its C# default is absent from Core's JSON (DefaultValueHandling.Ignore).
  };
}

// A new TableControl or MultiPage question. The row limit is MaxPageLimit (Q:144), and the read gives it back (SER:652).
// The Mono editor requires the row limit and the link text of a MultiPage
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/validations/question/index.ts:715-732).
export function newTable(fields: Omit<NewQuestion, "options" | "fileLookup"> & { linkText: string; rowLimit: number; columns: TableColumn[] }): Question {
  const { linkText, rowLimit, columns, ...question } = fields;
  return { ...newQuestion(question), linkText, maxPageLimit: rowLimit, columns };
}

// A column that code builds always has a form name and a text. TableColumn allows null for a column that Core gives.
export type BuiltColumn = TableColumn & { formName: string; text: string };

// A new column in Core's read form, so that the read-back after the save matches it.
// - The read sets most of the fields (SER:760-818). It joins the upload types to "", and a column with no default time
//   gets the time 0.
// - The read does not set the calculation or reOrdered. They keep the defaults of the class: ProRata and false
//   (QSA/Models/QuestionSets/TableColumn.cs:137, :145).
// - The save ignores the group of a column (SER:68-105), so the column has no group.
// - excludeValueFromMatrixPageRow is true for a column that shows on a quote, as in the reference scheme. The Mono editor
//   also sets it for a new question (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/data/index.js:523). The
//   hidden columns of the reference scheme do not have it. Core leaves out a false value (TableColumn.cs:41-42).
// - The column has no key. The caller gives the key to one column of the table.
// - fileLookup is only for the Acturis build, which holds a long list as a lookup. add-table and add-columns give none.
export function newColumn(fields: NewQuestion): BuiltColumn {
  const { showOnFirstPremiumQuote = true, showOnMtaQuote = true, showOnRenewalQuote = true } = fields;
  return {
    formName: fields.formName,
    required: fields.required,
    resetIfHidden: false,
    sum: false,
    ...(showOnFirstPremiumQuote || showOnMtaQuote || showOnRenewalQuote ? { excludeValueFromMatrixPageRow: true } : {}),
    controlType: controlTypeName(fields.controlType),
    defaultTime: "00:00:00",
    options: (fields.options ?? []).map(({ key, value }) => ({ key, value })),
    ...(fields.fileLookup === undefined ? {} : { fileLookup: fields.fileLookup }),
    text: fields.text,
    showOnFirstPremiumQuote,
    showOnMtaQuote,
    showOnRenewalQuote,
    cancellationCalculation: "ProRata",
    uploadTypes: "",
    reOrdered: false,
  };
}

// The new table goes in as one question, with the key on the named column. checkOneChange makes sure that one column has
// the name.
function addTable(set: QuestionSet, change: AddTable): QuestionSet {
  const { keyColumn, columns, ...fields } = change.question;
  const built = columns.map((column) => ({ ...(column.formName === keyColumn ? { key: true } : {}), ...newColumn(column) }));
  return insertQuestion(set, change, newTable({ ...fields, columns: built }));
}

// The new columns of a table that exists have no key, because the table has its key question.
function addColumns(set: QuestionSet, change: AddColumns): QuestionSet {
  const { question } = findQuestion(set, change.formName);
  // checkOneChange returns a problem when after is not a column, so -1 means null here: the start of the table.
  const index = question.columns.findIndex((item) => item.formName === change.after) + 1;
  question.columns.splice(index, 0, ...change.columns.map(newColumn));
  return set;
}

function addQuestion(set: QuestionSet, change: AddQuestion): QuestionSet {
  return insertQuestion(set, change, newQuestion(change.question));
}

function insertQuestion(set: QuestionSet, change: AddQuestion | AddTable, question: Question): QuestionSet {
  const page = set.questionPages.find((item) => item.questionPageId === change.page);
  if (page === undefined) throw new Error("The page is not in the set.");
  let index = 0;
  if (change.after !== null) {
    const afterIndex = page.questions.findIndex((item) => item.formName === change.after);
    // checkOneChange returns a problem when after is not on the page, so the apply does not get here.
    if (afterIndex === -1) throw new Error("The question for after is not on the page.");
    index = afterIndex + 1;
  }
  page.questions.splice(index, 0, question);
  return set;
}

function updateQuestion(set: QuestionSet, change: UpdateQuestion): QuestionSet {
  const { question } = findQuestion(set, change.formName);
  switch (change.field) {
    case "controlType":
      question.controlType = controlTypeName(change.value);
      if (clearsOptions(question.controlType)) question.options = [];
      if (!isLookupType(question.controlType)) {
        // Core clears the lookup of a type that is not a lookup type at save and at read (SER:1043-1046, :676-679).
        // The read then has no fileLookup field, so the apply removes the field.
        delete question.fileLookup;
      } else if (change.fileLookup !== undefined) {
        // Core saves a lookup question with no options (SER:1048-1057), and the read gives it an empty list
        // (Q:71, SER:681-692).
        question.fileLookup = change.fileLookup;
        question.options = [];
      }
      break;
    case "fileLookup":
      // Core's save writes no options when a lookup id is set (SER:1048-1060), so the read gives an empty list.
      question.fileLookup = change.value;
      question.options = [];
      break;
    default:
      setField(question, change.field, change.value);
  }
  return set;
}

// Change one field of one column. checkOneChange finds the question and the column first. The column keeps its form
// name for each field, so a text change never renames it. The save writes the form name as the FormName attribute
// (SER:1108-1146, FormName is not in IGNORED_TABLECOLUMN_PROPERTIES at SER:68-105), and the text as the Name
// (SER:1149-1153). The read takes the FormName attribute before the Name
// (QSA/Models/SchemeServeObjects/TemplateParser.cs:392-399, :464-467).
function updateColumn(set: QuestionSet, change: UpdateColumn): QuestionSet {
  const { question } = findQuestion(set, change.formName);
  const column = findColumn(question, change.column);
  // checkOneChange returns a problem for a column that is not found, so the apply does not get here.
  if (column === undefined) throw new Error("The column is not in the question.");
  switch (change.field) {
    case "controlType":
      column.controlType = controlTypeName(change.value);
      if (clearsOptions(column.controlType)) column.options = [];
      // checkOneChange refuses a change to a lookup type. A column that leaves a lookup type keeps no lookup id.
      if (!isLookupType(column.controlType)) delete column.fileLookup;
      break;
    default:
      setField(column, change.field, change.value);
  }
  return set;
}

// The triggers and validators that name the question stay. The checks report them.
function removeQuestion(set: QuestionSet, change: RemoveQuestion): QuestionSet {
  const { question, questions } = findQuestion(set, change.formName);
  questions.splice(questions.indexOf(question), 1);
  return set;
}

// Core keeps the options in list order (SER:1074-1086, read: SER:685-688), so the new option goes last.
function addOption(set: QuestionSet, change: AddOption): QuestionSet {
  const { question } = findQuestion(set, change.formName);
  question.options = [...(question.options ?? []), { key: change.option.key, value: change.option.value }];
  return set;
}

// The first option with the key, as checkOneChange matches it.
function updateOption(set: QuestionSet, change: UpdateOption): QuestionSet {
  const { question } = findQuestion(set, change.formName);
  const option = (question.options ?? []).find((item) => item.key === change.key);
  if (option === undefined) throw new Error("The option is not in the question.");
  option.value = change.value;
  return set;
}

// A new page in Core's read form, so that the read-back after the save matches it. The Acturis build uses it too
// (src/domain/build/acturis-build.ts). QP is
// QSA/Models/QuestionSets/QuestionPage.cs. TP is QSA/Models/SchemeServeObjects/TemplateParser.cs.
// - The save writes the title, the id, the short title, and the three flags as attributes (SER:943-950). The read
//   gives them back as they are (TP:116-124), and copies them to the JSON model with no change (SER:259-269).
// - The read gives a page with no questions an empty list (TP:126-134, SER:272-274), and empty lists of validators and
//   question triggers (SER:271-280).
// - isPostQuote is false, because the save writes the page to QuestionPages (SER:1407-1414) and the read marks only
//   the pages of PostQuotePages (SER:135-138, :264).
// - isCalculationPage and isUnwritingPage are computed from the id (QP:42-43). checkOneChange refuses both ids, so
//   both are false.
// - pageType is absent: the save does not write it (SER:943-950), the read does not set it (TP:116-124), and the JSON
//   leaves out a null page type (QP:36-37).
export function newPage(fields: NewPage): QuestionPage {
  return {
    questions: [],
    showOnFirstPremiumQuote: fields.showOnFirstPremiumQuote ?? true,
    showOnMtaQuote: fields.showOnMtaQuote ?? true,
    showOnRenewalQuote: fields.showOnRenewalQuote ?? true,
    pageTitle: fields.pageTitle,
    questionPageId: fields.questionPageId,
    stubTitle: fields.stubTitle,
    validators: [],
    questionTriggers: [],
    isPostQuote: false,
    isCalculationPage: false,
    isUnwritingPage: false,
  };
}

// The new page goes after the named page, or first for null.
function addPage(set: QuestionSet, change: AddPage): QuestionSet {
  let index = 0;
  if (change.after !== null) {
    const afterIndex = set.questionPages.findIndex((page) => page.questionPageId === change.after);
    // checkOneChange returns a problem when the after page does not exist, so the apply does not get here.
    if (afterIndex === -1) throw new Error("The page for after is not in the set.");
    index = afterIndex + 1;
  }
  set.questionPages.splice(index, 0, newPage(change.page));
  return set;
}

// Write the insurer id on the named risk group. The save writes it as the DefaultInsurer attribute of the risk group
// (SER:1330), and the read keeps it from the saved file (QSA/Models/SchemeServeObjects/TemplateParser.cs:153,
// SER:175-182). Publish then patches the risk group record with it (QSA/DAL/QuestionSetsData.cs:478-485, :906-909).
// checkOneChange makes sure that one risk group has the name.
function setInsurer(set: QuestionSet, change: SetInsurer, insurerId: number): QuestionSet {
  const group = set.riskGroups.find((item) => item.name === change.riskGroup);
  if (group === undefined) throw new Error("The risk group is not in the set.");
  group.defaultInsurer = insurerId;
  return set;
}

function applyTo(set: QuestionSet, change: OneChange | BuildOnlyChange): QuestionSet {
  switch (change.op) {
    case "add-question":
      return addQuestion(set, change);
    case "add-table":
      return addTable(set, change);
    case "add-columns":
      return addColumns(set, change);
    case "update-question":
      return updateQuestion(set, change);
    case "remove-question":
      return removeQuestion(set, change);
    case "add-option":
      return addOption(set, change);
    case "update-option":
      return updateOption(set, change);
    case "update-column":
      return updateColumn(set, change);
    case "duplicate":
    case "not-scheme-edit":
      return set;
    case "add-page":
      return addPage(set, change);
    case "risk-group.set-insurer":
      // applyChange applies this change with the id that it finds in the insurer list.
      throw new Error("A risk group insurer change needs the insurer list.");
    case "risk-group.clear-insurer":
      // checkOneChange always blocks this change, so the apply does not get here.
      throw new Error("Assist does not clear an insurer.");
    case "scheme.add-insurer":
      // The add writes the scheme, not the question set. The set stays the same.
      return set;
    case "change-system-id":
    case "change-system-ids":
      // applyChange applies this change, because the apply can give a problem.
      throw new Error("A change of a system id needs applyChange.");
  }
}

// Apply the change to a copy of the set. It calls checkOneChange first and returns its problems with no set.
// lookups holds the ids of the loaded data lookups, insurers the scheme's insurer list, and accountInsurers the
// account's insurer list, as checkOneChange takes them. A risk group insurer change gets its id from the list, and
// checkRiskGroupEdit checks the result. An add of an insurer to the scheme gives a copy of the set with no change.
// It never changes the input and never throws.
export function applyChange(set: QuestionSet, change: OneChange | BuildOnlyChange, lookups?: LoadedLookups, insurers?: InsurerList, accountInsurers?: InsurerList): ApplyResult {
  try {
    const problems = checkOneChange(change, set, buildNameIndex(set), lookups, insurers, accountInsurers);
    if (problems.length > 0) return { ok: false, problems };
    if (change.op === "change-system-id") {
      const result = applySystemIdChange(structuredClone(set), change);
      return result.problems.length > 0 ? { ok: false, problems: result.problems } : { ok: true, set: result.set };
    }
    if (change.op === "change-system-ids") {
      const result = applySystemIdItems(structuredClone(set), change.items);
      return result.problems.length > 0 ? { ok: false, problems: result.problems } : { ok: true, set: result.set };
    }
    if (change.op === "risk-group.set-insurer") {
      const match = resolveInsurer(change.insurerName, insurers);
      // checkOneChange returns a problem for a name that does not match, so the apply does not get here.
      if (!match.ok) return { ok: false, problems: [{ kind: "apply-failed" }] };
      const after = setInsurer(structuredClone(set), change, match.insurer.insurerId);
      const guard = checkRiskGroupEdit(set, after, change.riskGroup, insurers);
      return guard.length > 0 ? { ok: false, problems: guard } : { ok: true, set: after };
    }
    return { ok: true, set: applyTo(structuredClone(set), change) };
  } catch {
    return { ok: false, problems: [{ kind: "apply-failed" }] };
  }
}
