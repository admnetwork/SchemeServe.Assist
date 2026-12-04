import type { ReadBackRow } from "../proposal";
import { isBlank } from "../question-set/blank";
import { CALCULATION_PAGE_ID, CALCULATION_PAGE_NAMES } from "../question-set/calculation-page";
import { isMultiRow, loadOrDiscountType, parseControlType, type ControlType } from "../question-set/control-types";
import { parseQuestionSet } from "../question-set/parse";
import type {
  PageTrigger,
  Question,
  QuestionOption,
  QuestionPage,
  QuestionSet,
  QuestionTrigger,
  RiskGroup,
  RiskGroupModifier,
  TableColumn,
  Validator,
} from "../question-set/types";
import { COLUMN_ORDER, diffSets, fieldNames, sameJson, type DiffEntry } from "./diff";
import { LOOKUP_TYPES } from "./lookups"; // The types that keep a lookup id. SER:108-113.

// Compare the set that Core returns after a save with the set that Assist sent. After a publish, compare the published
// read with the set that the save returned, in the same way.
// Spec: docs/specs/done/slice-2-scheme-edit.md, "domain/change". Publish: plan Task 10.
// Source: ../SchemeServe.Core at 247c7db46. QSA is SchemeServe.QuestionSetsApi.
// SER is QSA/BLL/QuestionSetSerializerService.cs. QSS is QSA/BLL/QuestionSetsService.cs.
// TP is QSA/Models/SchemeServeObjects/TemplateParser.cs. Q is QSA/Models/QuestionSets/Question.cs.
// QP is QSA/Models/QuestionSets/QuestionPage.cs. QCT is QSA/Models/SchemeServeObjects/QuestionControlTypes.cs.
//
// The save response is the set that Core reads again after the write (QSA/DAL/QuestionSetsData.cs:130). So the
// response shows each change that the save and the read make. An allowance accepts two values for a field: the
// value that Assist sent, and the form that Core makes of it. It never requires Core's form, so the exact value
// still passes when Core stops making a change. A difference that no allowance explains is a mismatch row.
//
// Core changes that have no allowance, so each gives a mismatch row:
// - Rule fields that the read derives, such as testValueType (SER:448, :881-899). Slice 2 does not change rules.
// - Risk group ids and report fields that the read takes from the risk group API (SER:163-182).

export type ReadBackResult = {
  // True when no row is left.
  matches: boolean;
  // One row for each difference that no allowance explains. A value is undefined when that set does not have it.
  rows: ReadBackRow[];
  // The number of differences that an allowance explains.
  allowed: number;
};

// The row for a response that Assist cannot read. It holds fixed text only.
const UNREADABLE: ReadBackRow = {
  field: "The response from SchemeServe",
  intended: "The saved question set",
  readBack: "A response that Assist cannot read as a question set",
  matches: false,
};

// The types that get the default titles as options. SER:605-606, :1065-1066.
const CONTACT_NAME_TYPES: readonly ControlType[] = ["Client.ContactName", "Standard.ContactName"];

// The prefix that the save adds to a lookup id that starts with a digit, and that the read removes. SER:115.
const DATALOOKUP_PREFIX = "DATALOOKUP_ID_";

// The options that the read gives a YesNo or YesNoDropDown question or column. SER:589-603, :744-758.
const YES_NO: readonly QuestionOption[] = [
  { key: "Yes", value: "Yes" },
  { key: "No", value: "No" },
];

// The length of each part of a GUID. A generated column name ends with part (index % 5). SER:829-833.
const GUID_PART_LENGTHS = [8, 4, 4, 4, 12];

// The question fields that read back as absent when they hold their empty value. Each has
// DefaultValueHandling.Ignore (Q:79-203), so the JSON leaves out the C# default. The save writes no empty attribute
// (SER:999-1002), and the read turns an empty string into null (SER:629-671).
const EMPTY_STRING_FIELDS: ReadonlySet<string> = new Set([
  "defaultModifier",
  "defaultRate",
  "defaultResult",
  "defaultValue",
  "downloadDocumentTemplateId",
  "fileLookup",
  "helpText",
  "infoText",
  "linkText",
  "percentageOf",
  "tag",
  "termsConditionsTemplateId",
  "privacyDocumentTemplateId",
]);
const FALSE_FIELDS: ReadonlySet<string> = new Set([
  "defaultChecked",
  "editTime",
  "includeTime",
  "isCoverage",
  "isDropDownAutoComplete",
  "overrideDropdownCapacityLimit",
  "readOnly",
]);
const ZERO_FIELDS: ReadonlySet<string> = new Set([
  "maxDays",
  "minDays",
  "maxMonths",
  "minMonths",
  "maxPageLimit",
  "maxQuestionsPerPage",
  "maxWordLength",
  "maxYears",
  "minYears",
  "minDateOffset",
  "maxDateOffset",
]);
// TimeSpan.Zero, as Core writes it.
const ZERO_TIME = "00:00:00";

// The named entities that htmlDecode knows. .NET knows more. An entity that is not here stays as it is, so a value
// that Core decodes with another entity gives a mismatch row, never a pass.
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

// System.Web.HttpUtility.HtmlDecode for the entities above and for decimal and hexadecimal character references.
function htmlDecode(value: string): string {
  return value.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1] === "x" || body[1] === "X";
      const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
      return String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : match;
  });
}

function isEmptyString(value: unknown): boolean {
  return value === null || value === "";
}

function fieldOf(item: object, key: string): unknown {
  return (item as Record<string, unknown>)[key];
}

// True when the two lists have the same length, and each pair passes the test.
function pairsPass<T>(sent: readonly T[], back: readonly T[], test: (a: T, b: T, index: number) => boolean): boolean {
  return sent.length === back.length && sent.every((item, index) => test(item, back[index], index));
}

// True when each field of the two items is equal, or the allowance accepts it.
function fieldsPass<T extends object>(sent: T, back: T, allows: (field: string, before: unknown, after: unknown) => boolean): boolean {
  return fieldNames(sent as Record<string, unknown>, back as Record<string, unknown>).every((key) => {
    const before = fieldOf(sent, key);
    const after = fieldOf(back, key);
    return sameJson(before, after) || allows(key, before, after);
  });
}

// The type that the read gives: YesNo reads as Radio, and YesNoDropDown as DropDown. SER:589-603, :744-758.
function readType(type: ControlType | null): ControlType | null {
  if (type === "YesNo") return "Radio";
  if (type === "YesNoDropDown") return "DropDown";
  return type;
}

function isYesNo(type: ControlType | null): boolean {
  return type === "YesNo" || type === "YesNoDropDown";
}

// The group that the read gives a question in the group All: Calculation for a load, discount, or Total type,
// and Standard for each other type. TP:310-318.
function readGroupOfAll(question: Question): string {
  const type = parseControlType(question.controlType);
  return loadOrDiscountType(question.controlType) !== null || type === "Total" ? "Calculation" : "Standard";
}

// One allowance for a question field.
type QuestionField = { field: string; sent: Question; back: Question; before: unknown; after: unknown };
type QuestionAllowance = (fields: QuestionField) => boolean;

const QUESTION_ALLOWANCES: readonly QuestionAllowance[] = [
  // Save: a question that is not a Spacer and has empty text gets the text " " (QSS:459-463).
  ({ field, sent, before, after }) => field === "text" && isEmptyString(before) && parseControlType(sent.controlType) !== "Spacer" && after === " ",
  // Save: empty text is not written (SER:1008-1013). Read: no text is null (SER:672). Only a Spacer keeps empty text.
  ({ field, sent, before, after }) => field === "text" && before === "" && parseControlType(sent.controlType) === "Spacer" && after === null,
  // Read: the text and the info text are HTML-decoded (SER:672, :641-642). The help text is not (SER:639).
  ({ field, before, after }) =>
    (field === "text" || field === "infoText") && typeof before === "string" && before !== "" && after === htmlDecode(before),
  // Read and JSON: a field with its empty value is absent. See EMPTY_STRING_FIELDS.
  ({ field, before, after }) =>
    after === undefined &&
    ((EMPTY_STRING_FIELDS.has(field) && isEmptyString(before)) ||
      (FALSE_FIELDS.has(field) && before === false) ||
      (ZERO_FIELDS.has(field) && before === 0) ||
      (field === "defaultTime" && before === ZERO_TIME)),
  // Read: a Calculation question with no risk group gets the risk group Main (TP:325-328).
  // Otherwise an empty risk group is absent (Q:177-178, SER:662).
  ({ field, back, before, after }) =>
    field === "riskGroup" &&
    (before === undefined || isEmptyString(before)) &&
    (back.group === "Calculation" ? after === "Main" : after === undefined),
  // Save: the XML model has no risk group id and no question id, so the save does not write them (SER:965-1003).
  // Read: the risk group id is not set (SER:663), and the question id is not set (SER:622-673).
  ({ field, after }) => (field === "riskGroupId" || field === "questionId") && after === undefined,
  // Read: maxQuestionsPerPage is 0 for a type that is not multi-row (SER:653), so it is absent.
  ({ field, sent, after }) => field === "maxQuestionsPerPage" && !isMultiRow(sent.controlType) && after === undefined,
  // JSON: the reader ignores case and the writer gives Core's name (QCT:628-637, :682, :689).
  // Read: YesNo reads as Radio, and YesNoDropDown as DropDown, and both always get the options Yes and No
  // (SER:589-603). So Radio or DropDown passes for a YesNo type only with exactly those options.
  ({ field, sent, back, after }) => {
    if (field !== "controlType") return false;
    const sentType = parseControlType(sent.controlType);
    if (isYesNo(sentType) && !sameJson(back.options, YES_NO)) return false;
    const type = readType(sentType);
    return type !== null && after === type;
  },
  // Save: no upload types write no attribute (SER:999-1002). Read: the empty list joins to "" (SER:673).
  ({ field, before, after }) => field === "uploadTypes" && (before === undefined || before === null) && after === "",
  // Save and read: a type that is not a lookup type has no lookup id (SER:1043-1046, :676-679).
  ({ field, sent, after }) => {
    const type = parseControlType(sent.controlType);
    return field === "fileLookup" && (type === null || !LOOKUP_TYPES.includes(type)) && after === undefined;
  },
  // Save: the prefix is added to an id that starts with a digit (SER:1048-1056). Read: the prefix is removed
  // (SER:694-698). So an id that Assist sends with the prefix reads back without it.
  ({ field, sent, before, after }) => {
    const type = parseControlType(sent.controlType);
    return (
      field === "fileLookup" &&
      type !== null &&
      LOOKUP_TYPES.includes(type) &&
      typeof before === "string" &&
      before.startsWith(DATALOOKUP_PREFIX) &&
      after === before.slice(DATALOOKUP_PREFIX.length)
    );
  },
  // Read: the group All reads as Standard or Calculation (TP:310-318).
  ({ field, sent, before, after }) => field === "group" && before === "All" && after === readGroupOfAll(sent),
  // The columns list as one value, when one set has no list. See columnsPass.
  ({ field, sent, back }) => field === "columns" && columnsPass(sent.columns, back.columns),
];

// True when each sent title is a title of the read, in the same order.
function inTitleOrder(sentTitles: readonly QuestionOption[], titles: readonly QuestionOption[]): boolean {
  let last = -1;
  for (const option of sentTitles) {
    const index = titles.findIndex((title) => title.key === option.key || title.key === option.value);
    if (index <= last) return false;
    last = index;
  }
  return true;
}

// The options of a contact name question. Save: an option whose key or value is a default title is not written
// (SER:1061-1080). Read: the default titles from the database come first, each with the title as key and value
// (SER:611-617). Then come the saved options in the sent order (SER:619). Core never changes the order of the
// saved options. Assist does not know the titles, so any titles at the start pass, with two limits. The limits
// assume that a title in the sent set came from Core's read, so it is at the start of the sent list in Core's order:
// - The sent options that Core drops as titles are the first sent options.
// - They come back among the titles in the sent order.
// A title that Assist sends in another place or order gives a mismatch row, never a pass.
function contactNameOptionsPass(sent: readonly QuestionOption[], back: readonly QuestionOption[]): boolean {
  for (let count = 0; count <= back.length; count += 1) {
    const titles = back.slice(0, count);
    if (!titles.every((option) => option.key !== null && option.key === option.value)) return false;
    const names = new Set(titles.map((option) => option.key));
    const isTitle = (option: QuestionOption) => names.has(option.key) || names.has(option.value);
    const dropped = sent.filter(isTitle);
    const kept = sent.filter((option) => !isTitle(option));
    if (!sameJson(dropped, sent.slice(0, dropped.length)) || !inTitleOrder(dropped, titles)) continue;
    if (sameJson(back.slice(count), kept)) return true;
  }
  return false;
}

// The options of a question as one value, because one Core change can give many option entries.
function optionsPass(sent: Question, back: Question): boolean {
  const type = parseControlType(sent.controlType);
  const sentOptions = sent.options ?? [];
  // Read: a question with no options list reads with an empty list, when it has no lookup (SER:681-690).
  if (sameJson(back.options, sentOptions)) return true;
  // Read: a YesNo or YesNoDropDown question gets the options Yes and No (SER:589-603).
  if (isYesNo(type)) return sameJson(back.options, YES_NO);
  // Save: a lookup question writes its lookup id and no options (SER:1048-1057). Read: a question with a lookup id
  // keeps the empty list that the constructor gives (Q:71, :162-163), because the read fills the list only for a
  // question with no lookup id (SER:681-692).
  const lookupId = sent.fileLookup;
  const noOptions = Array.isArray(back.options) && back.options.length === 0;
  if (type !== null && LOOKUP_TYPES.includes(type) && typeof lookupId === "string" && lookupId !== "" && noOptions) {
    return true;
  }
  if (type !== null && CONTACT_NAME_TYPES.includes(type) && Array.isArray(back.options)) {
    return contactNameOptionsPass(sentOptions, back.options);
  }
  return false;
}

// The form name that the read gives a column with no form name. A column that is not a Spacer has its text as
// its Name attribute (SER:1149-1153), and the read takes the Name as the form name (TP:393-399, :464-467).
// A column with no Name gets a generated TEMPID name (SER:783, :829-833).
function columnFormNamePasses(sent: TableColumn, back: TableColumn, index: number, after: unknown): boolean {
  if (sent.formName !== null || typeof after !== "string") return false;
  // The Name is the text as sent (SER:1151). The read takes any Name that is not null (TP:394, :466), so a text
  // of spaces is a form name too. An empty text gives the form name "", which does not pass here.
  if (parseControlType(sent.controlType) !== "Spacer" && typeof sent.text === "string" && sent.text !== "" && after === sent.text) return true;
  const prefix = `${back.controlType ?? ""}${index}-TEMPID`;
  const part = after.slice(prefix.length);
  return after.startsWith(prefix) && part.length === GUID_PART_LENGTHS[index % 5] && /^[0-9a-f]+$/.test(part);
}

// True when the read gives the column the type FileLookup. Save: a column with a lookup id writes the id as its Type,
// with the prefix when the id starts with a digit (SER:1191-1200). Read: a Type that holds the prefix gives the type
// FileLookup and the id without the prefix (TP:423-428).
function readsAsFileLookup(sent: TableColumn): boolean {
  const id = sent.fileLookup;
  return typeof id === "string" && id !== "" && (/^[0-9]/.test(id) || id.includes(DATALOOKUP_PREFIX));
}

// The lookup id that the read gives a column that readsAsFileLookup: the sent id with the prefix removed (TP:428).
function readLookupId(sent: TableColumn): string | undefined {
  return typeof sent.fileLookup === "string" ? sent.fileLookup.replaceAll(DATALOOKUP_PREFIX, "") : undefined;
}

function columnFieldPasses(field: string, sent: TableColumn, back: TableColumn, index: number, before: unknown, after: unknown): boolean {
  switch (field) {
    case "formName":
      return columnFormNamePasses(sent, back, index, after);
    // Read: the text and the info text of a column are HTML-decoded (SER:784, :786). The help text is not (SER:785).
    case "text":
    case "infoText":
      return typeof before === "string" && after === htmlDecode(before);
    // Save: a YesNo column is written as Radio, and a YesNoDropDown column as DropDown, with the options Yes and No
    // (SER:1155-1169). Read: the same change (SER:744-758). So the read type passes only with exactly those options.
    // A column lookup reads back as the type FileLookup, with the lookup id of the sent column. See readsAsFileLookup.
    case "controlType": {
      if (readsAsFileLookup(sent) && after === "FileLookup" && back.fileLookup === readLookupId(sent)) return true;
      const sentType = parseControlType(sent.controlType);
      return isYesNo(sentType) && sameJson(back.options, YES_NO) && after === readType(sentType);
    }
    // Save: a column with a lookup id writes no options (SER:1191-1215). Read: such a column keeps the empty list of
    // the constructor (SER:794-818, QSA/Models/QuestionSets/TableColumn.cs:18).
    case "options":
      if (readsAsFileLookup(sent) && sameJson(after, [])) return true;
      return isYesNo(parseControlType(sent.controlType)) && sameJson(after, YES_NO);
    // Read: the prefix is removed from the lookup id (TP:428).
    case "fileLookup":
      return typeof before === "string" && before.includes(DATALOOKUP_PREFIX) && after === readLookupId(sent);
    // Read: the empty list of upload types joins to "" (SER:770).
    case "uploadTypes":
      return (before === undefined || before === null) && after === "";
    default:
      return false;
  }
}

function columnsPass(sent: readonly TableColumn[], back: readonly TableColumn[]): boolean {
  return pairsPass(sent, back, (a, b, index) =>
    fieldsPass(a, b, (field, before, after) => columnFieldPasses(field, a, b, index, before, after)),
  );
}

// Read: a modifier is a rate when it has a DefaultRate, and a fee when it has a DefaultResult (SER:209-234).
// Save: a modifier that is not a fee gets DefaultRate "0.0" (SER:1365-1373). So a modifier that is neither reads
// back as a rate.
function modifiersPass(sent: readonly RiskGroupModifier[], back: readonly RiskGroupModifier[]): boolean {
  return pairsPass(sent, back, (a, b) =>
    fieldsPass(a, b, (field, _before, after) => field === "isRate" && !a.isRate && !a.isFee && after === true),
  );
}

// The nth risk group with the name, as diffSets pairs them: the nth one with a name in one set matches the nth one in
// the other set. Undefined when the set has no such risk group.
function nthRiskGroup(groups: readonly RiskGroup[], name: string | null | undefined, n: number | undefined): RiskGroup | undefined {
  return groups.filter((group) => group.name === name)[n ?? 0];
}

// A changed field of a risk group that is in both sets. diffSets matches the risk groups by name. An added or a removed
// risk group, and a move, have no allowance. defaultInsurer has no allowance: the read keeps DefaultInsurer from the
// saved file (QSA/Models/SchemeServeObjects/TemplateParser.cs:153, SER:175-182), so a save reads back the insurer that
// Assist sent, and any other value is a mismatch.
function riskGroupEntryAllowed(entry: DiffEntry, sent: QuestionSet, back: QuestionSet): boolean {
  if (entry.path.field === null) return false;
  const a = nthRiskGroup(sent.riskGroups, entry.path.riskGroup, entry.path.riskGroupOccurrence);
  const b = nthRiskGroup(back.riskGroups, entry.path.riskGroup, entry.path.riskGroupOccurrence);
  if (a === undefined || b === undefined) return false;
  switch (entry.path.field) {
    // Read: the position is the place of the risk group in the list (TP:137-146).
    case "position":
      return entry.after === back.riskGroups.indexOf(b);
    // Save: a null report name is written as the name (SER:1337).
    case "reportName":
      return entry.before === null && entry.after === a.name;
    case "modifiers":
      return modifiersPass(a.modifiers, b.modifiers);
    default:
      return false;
  }
}

// The pages in the order of the read. Save: a post-quote page goes in the post-quote list (SER:1407-1414).
// Read: the question pages come first, then the post-quote pages (SER:135-138).
function readPageOrder<T>(items: readonly T[], isPostQuote: (item: T) => boolean): T[] {
  return [...items.filter((item) => !isPostQuote(item)), ...items.filter(isPostQuote)];
}

function pageOrderPasses(sent: QuestionSet, before: unknown, after: unknown): boolean {
  if (!Array.isArray(before)) return false;
  const postQuote = (id: unknown) => sent.questionPages.find((page) => page.questionPageId === id)?.isPostQuote === true;
  return sameJson(after, readPageOrder(before, postQuote));
}

// The page triggers that the read gives. Save: a trigger with no rules is not written (SER:1419), nor a trigger
// whose page is not in the set (SER:1437-1450). Read: each page takes the triggers that name it (TP:196-221), and
// the set lists them page by page (SER:283). The read also removes a trigger whose page is missing (SER:308-318).
function readPageTriggers(sent: QuestionSet): PageTrigger[] {
  const withRules = sent.pageTriggers.filter((trigger) => trigger.rules.length > 0);
  return readPageOrder(sent.questionPages, (page) => page.isPostQuote).flatMap((page) =>
    withRules.filter((trigger) => trigger.pageName === page.questionPageId),
  );
}

// A limit of the three predictions below: they use the sent column names. Core uses the names that its read gives,
// for example a TEMPID name for a column with no form name (SER:783). So a column whose name changes on read can give
// a false mismatch row, never a false pass.

// The questions that the read keeps. The read leaves out a question with a blank form name (SER:576-579).
function readQuestions(page: QuestionPage): Question[] {
  return page.questions.filter((question) => !isBlank(question.formName));
}

// The question triggers that the read gives a page. Save: a trigger with no rules is not written (SER:1272).
// Read: each question takes the triggers on its page that name one of its columns (TP:485-509), then the triggers
// that name it (TP:559-583). The page lists them question by question (SER:727, :731). So a trigger whose target is
// missing, or on another page, is not in the read. SER:289-327 then removes no more of them.
function readQuestionTriggers(page: QuestionPage): QuestionTrigger[] {
  const withRules = page.questionTriggers.filter((trigger) => trigger.rules.length > 0);
  const named = (name: string) => withRules.filter((trigger) => trigger.targetQuestion === name);
  return readQuestions(page).flatMap((question) => [
    ...question.columns.flatMap((column) => named(`${String(question.formName)}_${column.formName ?? ""}`)),
    ...named(String(question.formName)),
  ]);
}

// The validators that the read gives a page. Save: a validator with no rules is not written (SER:1294).
// Read: a validator is removed when one of its rules names no question or column on the same page (SER:329-368).
function readValidators(page: QuestionPage): Validator[] {
  const names = new Set<string>();
  for (const question of readQuestions(page)) {
    if (question.formName) names.add(question.formName);
    for (const column of question.columns) if (column.formName) names.add(column.formName);
  }
  return page.validators.filter(
    (validator) =>
      validator.rules.length > 0 &&
      validator.rules.every((rule) => rule.testQuestionName !== null && names.has(rule.testQuestionName)),
  );
}

function findPage(set: QuestionSet, id: string | null): QuestionPage | undefined {
  return set.questionPages.find((page) => page.questionPageId === id);
}

function findQuestion(set: QuestionSet, pageId: string | null, formName: string | null): Question | undefined {
  return findPage(set, pageId)?.questions.find((question) => question.formName === formName);
}

// True when the added page holds exactly Core's calculation questions, in Core's order.
function calculationPageNamesPass(page: unknown): boolean {
  if (typeof page !== "object" || page === null) return false;
  const questions: unknown = fieldOf(page, "questions");
  return Array.isArray(questions) && sameJson(questions.map((question: Question) => question.formName), CALCULATION_PAGE_NAMES);
}

// The id of the template row that a publish creates. Publish writes a new row and puts its id on the template
// (QSA/DAL/QuestionSetsData.cs:109, :469). The read gives that id as questionSetId (SER:129). The published read takes
// the template of the current row (QSA/DAL/QuestionSetsData.cs:234-250). A read of the saved file gives the id 0
// (QSA/DAL/QuestionSetsData.cs:220), and JSON leaves out 0 (QSA/Models/QuestionSets/QuestionSet.cs:16-17).
// So after a publish, the id is a new whole number above 0 in place of no id or the id of an older row. It must equal
// the id that the publish response gave (QSA/DAL/QuestionSetsData.cs:109, :116, SER:129), so that no other row passes.
function publishedIdPasses(before: unknown, after: unknown, publishedId: unknown): boolean {
  return isTemplateId(after) && after === publishedId && (before === undefined || isTemplateId(before));
}

function isTemplateId(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

// The id that a save read leaves out. The saved read gives the id of the template row when that row is newer than the
// saved file (QSA/DAL/QuestionSetsData.cs:213-217, SER:129). So a set loaded after a publish has an id. The save
// response is a saved read just after the file write (QSA/DAL/QuestionSetsData.cs:126-130), so it reads the file and
// gives the id 0 (:221), which JSON leaves out (QSA/Models/QuestionSets/QuestionSet.cs:16-17). Core ignores the id in
// the save body: QuestionSetInput has no QuestionSetId (QSA/Models/QuestionSets/QuestionSetInput.cs). An equal id gives
// no difference, so both values pass.
function savedIdPasses(before: unknown, after: unknown): boolean {
  return isTemplateId(before) && after === undefined;
}

function setEntryAllowed(entry: DiffEntry, sent: QuestionSet, kind: ReadBackKind): boolean {
  switch (entry.path.field) {
    case "questionSetId":
      return kind.kind === "publish"
        ? publishedIdPasses(entry.before, entry.after, kind.publishedId)
        : savedIdPasses(entry.before, entry.after);
    case "order":
      return pageOrderPasses(sent, entry.before, entry.after);
    case "pageTriggers":
      return sameJson(entry.after, readPageTriggers(sent));
    default:
      return false;
  }
}

function pageEntryAllowed(entry: DiffEntry, sent: QuestionSet): boolean {
  const { page: id, field } = entry.path;
  // Save: Core adds its calculation page when the set has none (SER:924-936). The page holds Core's questions in
  // Core's order (QP:46-166).
  if (field === null) {
    return (
      entry.kind === "added" &&
      id === CALCULATION_PAGE_ID &&
      findPage(sent, CALCULATION_PAGE_ID) === undefined &&
      calculationPageNamesPass(entry.after)
    );
  }
  // JSON: Core computes both fields from the page id and ignores the sent value (QP:42-43).
  if (field === "isCalculationPage") return entry.after === (id === CALCULATION_PAGE_ID);
  if (field === "isUnwritingPage") return entry.after === (id === "PageUnderwriting");
  // Save: the page type is not written (SER:941-947). JSON: a null page type is absent (QP:36-37).
  if (field === "pageType") return entry.after === undefined;
  const page = findPage(sent, id);
  if (page === undefined) return false;
  if (field === "validators") return sameJson(entry.after, readValidators(page));
  if (field === "questionTriggers") return sameJson(entry.after, readQuestionTriggers(page));
  return false;
}

// The nth column with the form name, and its index in the list, as diffSets pairs them. Undefined when the list has no
// such column.
function nthColumn(columns: readonly TableColumn[], name: string | null | undefined, n: number | undefined): { column: TableColumn; index: number } | undefined {
  const column = columns.filter((item) => item.formName === name)[n ?? 0];
  return column === undefined ? undefined : { column, index: columns.indexOf(column) };
}

// An entry of a column. diffSets matches the columns by form name, but Core writes and reads them in place order, and
// the read can give a column a new form name (columnFormNamePasses). So an added or a removed column, and a move, pass
// only when the whole list passes when paired by place. A changed field passes when its own allowance accepts it.
// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 4.
function columnEntryAllowed(entry: DiffEntry, sentQuestion: Question, backQuestion: Question): boolean {
  if (entry.path.field === null) return columnsPass(sentQuestion.columns, backQuestion.columns);
  const sent = nthColumn(sentQuestion.columns, entry.path.column, entry.path.columnOccurrence);
  const back = nthColumn(backQuestion.columns, entry.path.column, entry.path.columnOccurrence);
  if (sent === undefined || back === undefined) return false;
  return columnFieldPasses(entry.path.field, sent.column, back.column, sent.index, entry.before, entry.after);
}

function questionEntryAllowed(entry: DiffEntry, sent: QuestionSet, back: QuestionSet): boolean {
  const { level, page, formName, field } = entry.path;
  // Read: a question with a blank form name is left out (SER:576-579).
  if (level === "question" && field === null) return entry.kind === "removed" && isBlank(formName);
  const sentQuestion = findQuestion(sent, page, formName);
  const backQuestion = findQuestion(back, page, formName);
  if (sentQuestion === undefined || backQuestion === undefined) return false;
  if (level === "column") return columnEntryAllowed(entry, sentQuestion, backQuestion);
  if (field === COLUMN_ORDER) return columnsPass(sentQuestion.columns, backQuestion.columns);
  // An option entry, the order of the options, or the options list as one value.
  if (level === "option" || field === "order" || field === "options") return optionsPass(sentQuestion, backQuestion);
  const fields: QuestionField = { field: String(field), sent: sentQuestion, back: backQuestion, before: entry.before, after: entry.after };
  return QUESTION_ALLOWANCES.some((allows) => allows(fields));
}

function isAllowed(entry: DiffEntry, sent: QuestionSet, back: QuestionSet, kind: ReadBackKind): boolean {
  switch (entry.path.level) {
    case "set":
      return setEntryAllowed(entry, sent, kind);
    case "page":
      return pageEntryAllowed(entry, sent);
    case "risk-group":
      return riskGroupEntryAllowed(entry, sent, back);
    default:
      return questionEntryAllowed(entry, sent, back);
  }
}

// What the read-back follows. "save": the save response against the set that Assist sent. "publish": the published
// read against the set that the save returned. For a publish, publishedId is the questionSetId of the publish
// response, and publishedIdPasses takes it in place of savedIdPasses.
export type ReadBackKind = { kind: "save" } | { kind: "publish"; publishedId: unknown };

// Compare the returned set with the expected set. For a save, expected is the set that Assist sent, and returned is
// the raw JSON of the save response. For a publish, expected is the set that the save returned, and returned is the
// raw JSON of the published read. It never throws: a response that Assist cannot read gives one mismatch row.
export function compareReadBack(expected: QuestionSet, returned: unknown, kind: ReadBackKind = { kind: "save" }): ReadBackResult {
  try {
    const parsed = parseQuestionSet(returned);
    if (!parsed.ok) return { matches: false, rows: [UNREADABLE], allowed: 0 };
    const rows: ReadBackRow[] = [];
    let allowed = 0;
    for (const entry of diffSets(expected, parsed.set)) {
      if (isAllowed(entry, expected, parsed.set, kind)) allowed += 1;
      else rows.push({ field: entry.path.display, intended: entry.before, readBack: entry.after, matches: false });
    }
    return { matches: rows.length === 0, rows, allowed };
  } catch {
    return { matches: false, rows: [UNREADABLE], allowed: 0 };
  }
}
