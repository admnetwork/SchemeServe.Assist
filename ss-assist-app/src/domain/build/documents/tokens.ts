import { compositeSuffixes, DATE_TYPES, NUMBER_QUESTION_TYPES, type ControlType } from "../../question-set/control-types";

// The token syntax of a SchemeServe document. This is the only file that knows it, so a result of the token test on dev changes this
// file only. The facts come from the package admSchemeServeDBLib, classes DocumentParser, AdmScriptCaller, and TemplateTools. The spec
// has the table (docs/specs/idea/build-documents-from-specification.md, "The tokens").
//
// SchemeServe reads a file in this order: the blocks, then the formulas "##...##", then the plain tokens "[...]". So it reads "[...]"
// in the result of a formula again, and drops it. A formula with wrong syntax stops the whole document. A wrong name gives no error.

// table is the multi-page of a column, and name is then the name of the column alone.
export type AnswerField = { table: string | null; name: string; controlType: ControlType };

// - no-answer: the type holds no answer that a document can print, such as a title.
// - type: Assist knows no form for the type.
// - name: SchemeServe reads the name as another thing, or cannot find it in a block.
export type TokenRefusal = "no-answer" | "type" | "name";
// emptyWhen is a condition that is true when the answer is empty. It is null when no answer can say that.
export type AnswerToken = { ok: true; print: string; emptyWhen: string | null } | { ok: false; reason: TokenRefusal };

const NO_ANSWER: readonly ControlType[] = ["Title", "SmallTitle", "Spacer", "Hidden", "DownloadDocument", "FileUpload", "PrivacyTermsConditions"];
const FREE_TEXT: readonly ControlType[] = ["Text", "TextArea", "TextCapitalized"];
const CHOICES: readonly ControlType[] = ["DropDown", "Radio", "YesNo", "YesNoDropDown", "FileLookup", "TermChoice", "Postcode"];
const NUMBERS: readonly ControlType[] = ["Number", "Kilometre", "Metre", "Mile"];
const ADDRESSES: readonly ControlType[] = ["Address", "AddressNoPostCode", "Client.Address", "Client.AddressNoPostCode"];
const CONTACTS: readonly ControlType[] = ["Client.ContactName", "Standard.ContactName"];
const CLIENT_TEXT: readonly ControlType[] = ["Client.CompanyName", "Client.BusinessDescription", "Client.Phone", "Client.MobilePhone"];

const DATE_FORMAT = "dd MMMM yyyy";
const MONEY_FORMAT = "C2";

const formula = (text: string) => `##${text}##`;
const isEmpty = (name: string) => `[${name}_Value]=''`;

// A name that starts so is an object or a total of SchemeServe (AdmScriptCaller.GetObjectFromName).
const OTHER_THING = /^(Policy|Case|MtaDiff|PreviousAnswer|RiskGroup)_/i;
const PLAIN_NAME = /^[A-Za-z0-9_-]+$/;
// The pattern of DocumentParser.ReplaceFormula in a block: a column of one part, then a second part that does not start as a form does.
const BLOCK_COLUMN = /^[^_]+(?:_(?!Value|DateValue|Cover|Rate|Fee|Result)[^_]+)?$/i;

function isUsableName({ table, name, controlType }: AnswerField): boolean {
  if (!PLAIN_NAME.test(name)) return false;
  if (table === null) return !OTHER_THING.test(name);
  // The part of an address takes the second place.
  return PLAIN_NAME.test(table) && !OTHER_THING.test(table) && (compositeSuffixes(controlType).length > 0 ? !name.includes("_") : BLOCK_COLUMN.test(name));
}

// Each part of a composite answer, with separator before each part after the first.
function joined(name: string, controlType: ControlType, separator: string): AnswerToken {
  const parts = compositeSuffixes(controlType).map((suffix) => `${name}_${suffix}`);
  const print = parts.map((part, index) => (index === 0 ? formula(`[${part}_Value]`) : formula(`IF(${isEmpty(part)},'','${separator}'+[${part}_Value])`))).join("");
  return { ok: true, print, emptyWhen: parts.map(isEmpty).join(" AND ") };
}

export function answerToken(field: AnswerField): AnswerToken {
  const { table, controlType } = field;
  if (NO_ANSWER.includes(controlType)) return { ok: false, reason: "no-answer" };
  const name = table === null ? field.name : `${table}_${field.name}`;
  const value = formula(`[${name}_Value]`);
  const given = (print: string): AnswerToken => (isUsableName(field) ? { ok: true, print, emptyWhen: isEmpty(name) } : { ok: false, reason: "name" });

  // Free text outside a block has a plain token, because a formula loses the words in brackets of an answer. In a block, SchemeServe
  // reads the result again in each case, so the words are lost with each form.
  if (FREE_TEXT.includes(controlType)) return given(table === null ? `[${name}]` : value);
  if (CLIENT_TEXT.includes(controlType)) return given(`[${name}]`);
  if (CHOICES.includes(controlType) || NUMBERS.includes(controlType)) return given(value);
  if (controlType === "Percentage") return given(`${value}%`);
  // "Policy_" gives the value of the whole policy, also after an adjustment.
  if (controlType === "Money") return given(formula(`[Policy_${name}_Cover].ToString("${MONEY_FORMAT}")`));
  if (DATE_TYPES.includes(controlType)) return given(formula(`[${name}_DateValue].ToString("${DATE_FORMAT}")`));
  // A tick box holds "checked" (spec-conditions.ts).
  if (controlType === "CheckBox") return given(formula(`IF([${name}_Value]='checked','Yes',[${name}_Value])`));
  // SchemeServe prints the address of the client record, not the answer (HtmlGenerator_ClientEmail).
  if (controlType === "Client.Email") return isUsableName(field) ? { ok: true, print: `[${name}]`, emptyWhen: null } : { ok: false, reason: "name" };
  if (ADDRESSES.includes(controlType) || CONTACTS.includes(controlType)) {
    return isUsableName(field) ? joined(name, controlType, ADDRESSES.includes(controlType) ? "<br />" : " ") : { ok: false, reason: "name" };
  }
  return { ok: false, reason: "type" };
}

// The facts of the case that are no answer.
// - start: the first day of the current term, also on an adjustment. "[InceptionDate]" is the date of the adjustment then.
// - The premium and the commission are of this record. "[Commission]" is of the whole policy, so it is not here.
const CASE_TOKENS = {
  scheme: "[SchemeName]",
  reference: "[PolicyReference]",
  insurer: "[InsurerFullName]",
  broker: "##[Agent.Name]##",
  "broker-reference": "##[Agent.AccountRef]##",
  start: `##[Policy.InceptionDate].ToString("${DATE_FORMAT}")##`,
  effective: "[InceptionDate]",
  end: "[ExpiryDate]",
  today: "[CurrentDate]",
  "net-premium": `##[TotalPremiumNet_Result].ToString("${MONEY_FORMAT}")##`,
  fee: `##[PolicyFee_Result].ToString("${MONEY_FORMAT}")##`,
  tax: `##[IPT_Result].ToString("${MONEY_FORMAT}")##`,
  "total-premium": `##[TotalPremium_Result].ToString("${MONEY_FORMAT}")##`,
  commission: "£[TotalCommission_1]",
  "policy-endorsements": "[Underwriting.Memorandum.Policy]",
  "referral-notes": "[RecordReferralsHtml]",
} as const;
export type CaseItem = keyof typeof CASE_TOKENS;
export const caseToken = (item: CaseItem): string => CASE_TOKENS[item];

export const wholeTable = (name: string): string => `[${name}]`;
export const rowNumber = (table: string): string => formula(`[${table}_RowNumber]`);
export const eachRow = (table: string, html: string): string => `[GroupBy Field="${table}"]\n${html}\n[/GroupBy]`;
const ROW_ENDORSEMENTS = "Underwriting.Memorandum.";
// The endorsements of one row of a multi-page, inside its block. SchemeServe finds the row by its key column.
export const rowEndorsements = (table: string): string => `[${ROW_ENDORSEMENTS}${table}]`;
export const ONLY_ON_ADJUSTMENT = `display:${formula("IF([Record.Type]='Adjustment','','none')")}`;
// A style that hides an element when the condition is true.
export const showUnless = (condition: string): string => `display:${formula(`IF(${condition},'none','')`)}`;

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "[": "&#91;", "]": "&#93;", "#": "&#35;" };

// The text as HTML that holds no token.
export function escapeText(text: string): string {
  return text.replace(/[&<>"[\]#]/g, (sign) => ENTITIES[sign] ?? sign).replace(/\r?\n/g, "<br />");
}

// How a token asks for a value. "plain" is a token outside a formula.
const FORMS = ["_Value", "_DateValue", "_Cover", "_RowNumber"] as const;
export type TokenForm = (typeof FORMS)[number] | "plain" | "case" | "endorsements";
// name has no form and no "Policy_". block is the table of the block that holds the token.
export type TokenUse = { name: string; form: TokenForm; block: string | null; source: string };
export type SyntaxFault = { kind: "open-formula" | "formula" | "open-block"; source: string };

const NAME = "\\[[^\\[\\]]+\\]";
const TEXT = "'[^'#]*'";
const PRINT = `${NAME}(?:\\.ToString\\("[^"]*"\\))?`;
const TEST = `${NAME}(?:=|<>)${TEXT}`;
const RESULT = `(?:${TEXT}\\+)?${PRINT}|${TEXT}`;
// The formulas that this file writes, and no other.
const FORMULA = new RegExp(`^(?:${PRINT}|IF\\(${TEST}(?: AND ${TEST})*,(?:${RESULT}),(?:${RESULT})\\))$`);

const CASE_SOURCES: ReadonlySet<string> = new Set([...Object.values(CASE_TOKENS), ONLY_ON_ADJUSTMENT].flatMap((token) => token.match(new RegExp(NAME, "g")) ?? []));

function useOf(source: string, isFormula: boolean, block: string | null): TokenUse {
  const inside = source.slice(1, -1);
  if (CASE_SOURCES.has(source)) return { name: inside, form: "case", block, source };
  if (!isFormula && inside.startsWith(ROW_ENDORSEMENTS)) return { name: inside.slice(ROW_ENDORSEMENTS.length), form: "endorsements", block, source };
  const form = isFormula ? FORMS.find((one) => inside.endsWith(one)) : undefined;
  if (form === undefined) return { name: inside, form: "plain", block, source };
  return { name: inside.slice(0, -form.length).replace(/^Policy_/, ""), form, block, source };
}

function readPart(html: string, block: string | null): { uses: TokenUse[]; faults: SyntaxFault[] } {
  const uses: TokenUse[] = [];
  const faults: SyntaxFault[] = [];
  const tokens = (text: string, isFormula: boolean) => {
    for (const [source] of text.matchAll(new RegExp(NAME, "g"))) uses.push(useOf(source, isFormula, block));
  };
  for (const line of html.split("\n")) {
    const parts = line.split("##");
    // An even number of parts is an odd number of "##".
    if (parts.length % 2 === 0) {
      faults.push({ kind: "open-formula", source: line });
      continue;
    }
    parts.forEach((part, index) => {
      const isFormula = index % 2 === 1;
      if (isFormula && !FORMULA.test(part)) faults.push({ kind: "formula", source: part });
      tokens(part, isFormula);
    });
  }
  return { uses, faults };
}

const BLOCK_MARK = /\[GroupBy Field="([^"]*)"\]|\[\/GroupBy\]/g;

// Each token of a file, and the faults that need no question set.
export function readTokens(html: string): { uses: TokenUse[]; faults: SyntaxFault[]; blocks: string[] } {
  const uses: TokenUse[] = [];
  const faults: SyntaxFault[] = [];
  const blocks: string[] = [];
  let open: string | null = null;
  let at = 0;
  const readTo = (end: number) => {
    const part = readPart(html.slice(at, end), open);
    uses.push(...part.uses);
    faults.push(...part.faults);
  };
  for (const mark of html.matchAll(BLOCK_MARK)) {
    readTo(mark.index);
    at = mark.index + mark[0].length;
    const table = mark[1] ?? null;
    // An opening mark must follow no other one, and a closing mark must have one.
    if ((table === null) === (open === null)) faults.push({ kind: "open-block", source: mark[0] });
    if (table !== null) blocks.push(table);
    open = table;
  }
  readTo(html.length);
  if (open !== null) faults.push({ kind: "open-block", source: `[GroupBy Field="${open}"]` });
  return { uses, faults, blocks };
}

// The forms that fit the type of an answer.
export function formsOf(controlType: ControlType): readonly TokenForm[] {
  if (compositeSuffixes(controlType).length > 0) return ["plain"];
  if (NUMBER_QUESTION_TYPES.includes(controlType)) return ["plain", "_Value", "_Cover"];
  if (DATE_TYPES.includes(controlType)) return ["plain", "_Value", "_DateValue"];
  return ["plain", "_Value"];
}
