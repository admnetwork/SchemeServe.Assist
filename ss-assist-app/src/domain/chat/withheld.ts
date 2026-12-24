import { DEV_TYPE_TABLE } from "../bundle/type-table";
import { ACTION_NAMES, CONDITION_NAMES, itemNameHead, type RatingItemBody } from "../change/rating-names";
import { lex } from "../formula/lexer";
import { parseFormula } from "../formula/parse";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "../rules/types";

// Some rule actions and rating items call another service, and their parameters can hold a user name, a password, or a key.
// No secret goes to the model (spec, "The injection boundary"). So the tools hold back the parameters of these items.
//
// Code holds back an item for each of these reasons:
// 1. Its type calls another service. In the ratings: RatingsApi/BLL/RatingsService.cs:521 (PostcodePerilsInsurerLookup:
//    DataQuestionName|Username|Password), :525 (GetApiResponse:...|url|username|password|...), and ApiRequest, whose value
//    is a request in JSON. In the rules: "Send Http Post" (61) and "API Request" (71), also by the id.
// 2. Its type has a name that looks like a call of a service, or like a secret.
// 3. Assist does not know its type. A type with no name is one of these, and a type name in digits, which Enum.TryParse
//    of the rating engine accepts.
// 4. It names a question whose name looks like a secret, such as ApiPassword. Its type is known, so the name of the
//    question stays, and only the value goes. A cyber scheme can refer on PasswordPolicy, and the model must explain that.
//    The test value of a condition stays when the question set proves that the answer is one of a fixed list.
// 5. It is a value for an Authorization header: Bearer and a text, or Basic and an encoded word. This holds for each name.
// 6. It is a formula that names such a question, or that holds a text as in 5. The formula stays, with a mark in place of
//    each text and long number. When Assist cannot parse the formula, the whole formula goes.
// The rating engine reads a name with no regard to case (bundle/rating-lookups.ts), so each comparison does that too.

export type ItemKind = "condition" | "action" | "rating condition" | "rating action";

const lowerCase = (names: Iterable<string>): ReadonlySet<string> => new Set([...names].map((name) => name.toLowerCase()));
const ruleTypes = (kind: string): string[] => DEV_TYPE_TABLE.filter((type) => type.kind === kind).map(({ name }) => name);

// The types that Assist knows. The names of the rule types are those of dev, and the names with Group are the names of the
// Tag types in docs/schemeserve-rules. GetCover is an old name of Cover (bundle/rating-strip.ts).
const KNOWN: Readonly<Record<ItemKind, ReadonlySet<string>>> = {
  condition: lowerCase([...ruleTypes("condition-type"), "Has Group"]),
  action: lowerCase([...ruleTypes("action-type"), "Add Client Group", "Add Policy Group", "Add Agent Group"]),
  "rating condition": lowerCase([...CONDITION_NAMES, "GetCover"]),
  "rating action": lowerCase(ACTION_NAMES),
};

const CALLS_BY_NAME = lowerCase(["GetApiResponse", "ApiRequest", "PostcodePerilsInsurerLookup", "API Request", "Send Http Post"]);
const CALLS_BY_ACTION_ID: ReadonlySet<number> = new Set([61, 71]);
// "api" is not a word of its own in "Capital" and "Rapid".
const CALLS_A_SERVICE = /(?<!c)api(?!d\b)|http|web ?service|insurer ?lookup/i;
// A question about a secretary holds no secret.
const SECRET_QUESTION = /password|passwd|passphrase|passcode|pwd|secret(?!ar)|token|credential|user[ _-]?name|(?:api|access|private)[ _-]?key/i;
// A question such as FCAAuthorisation holds no secret. A parameter or a type with that name can hold a header of a request.
const AUTHORISATION = /authori[sz]ation/i;
const isSecretName = (name: string): boolean => SECRET_QUESTION.test(name) || AUTHORISATION.test(name);

export const WITHHELD_NOTE =
  "withheld is true where code held back parameters, the test value, or the value. They can hold a password or a key, or Assist does not know the type. In a formula, the text \"withheld\" is in the place of a value. Say so if the person asks about them.";

// True for a type whose parameters or value can hold a credential. typeId is the id of a rule type.
export function withheldType(kind: ItemKind, name: string | null, typeId?: number): boolean {
  if (kind === "action" && typeId !== undefined && CALLS_BY_ACTION_ID.has(typeId)) return true;
  if (name === null) return true;
  const key = name.trim().toLowerCase();
  return CALLS_BY_NAME.has(key) || CALLS_A_SERVICE.test(key) || isSecretName(key) || !KNOWN[kind].has(key);
}

// After Basic, a header has one encoded word of base64. A normal word stays, because "Basic cover" is a usual answer.
const isEncoded = (word: string): boolean => /^[\w+/=-]{8,}$/.test(word) && !/^(?:[A-Z]?[a-z-]+|[A-Z-]+)$/.test(word);
const isAuthorisationValue = (text: string): boolean => {
  const [, scheme, word] = /^\s*["']?\s*(basic|bearer)\s+([^\s"',;]+)/i.exec(text) ?? [];
  return scheme !== undefined && word !== undefined && (scheme.toLowerCase() === "bearer" || isEncoded(word));
};
const holdsSecret = (formula: string): boolean =>
  SECRET_QUESTION.test(formula) || [...formula.matchAll(/["']/g)].some(({ index }) => isAuthorisationValue(formula.slice(index)));
// True for a value that is too short to be a secret: empty, true, false, yes, no, or a number of three digits or fewer.
export const isPlain = (text: string): boolean => /^\s*(?:true|false|yes|no|[-\d.]*)\s*$/i.test(text) && text.replace(/\D/g, "").length <= 3;

// The formula with a mark in place of each value that can be a secret. Null when the parser refuses the formula, because then
// code cannot find each value. A date stays, because the parser refuses a date that is not real. The parser takes each text between "[" and "]" as a name, so an odd name also gives null.
function safeFormula(formula: string): string | null {
  // The parameter of a TableFormula starts with the name of the table: Table|formula.
  const table = /^[\w .-]+\|/.exec(formula)?.[0] ?? "";
  const text = formula.slice(table.length);
  const read = lex(text);
  if (!read.ok || !parseFormula(text).ok) return null;
  let safe = "";
  let end = 0;
  for (const token of read.tokens) {
    if (token.kind === "reference" && !/^[\w.# -]+$/.test(token.text)) return null;
    const holds = token.kind === "text" ? token.value.trim() !== "" : token.kind === "number" && !isPlain(token.text);
    if (!holds) continue;
    const length = token.kind === "number" ? token.text.length : text.indexOf(text[token.position], token.position + 1) + 1 - token.position;
    safe += `${text.slice(end, token.position)}"withheld"`;
    end = token.position + length;
  }
  return table + safe + text.slice(end);
}

// A reference beside an operator, as in "[ApiToken] = x". A reason such as "The answer [Roof_Value] is not valid" has none.
const LOOKS_LIKE_A_FORMULA = /\]\s*(?:=|<>|[<>]=|[+*&])|(?:=|<>|[<>]=|[+*&])\s*\[/;

// The value as the model can see it. Null when all of it is held back. isFormula is true for a parameter that is a formula.
function safeValue(value: string, isFormula = false): string | null {
  if (isAuthorisationValue(value)) return null;
  if (!holdsSecret(value)) return value;
  return isFormula || LOOKS_LIKE_A_FORMULA.test(value) || parseFormula(value).ok ? safeFormula(value) : value;
}

// The test value or the parameter of a trigger, beside the name of the question that it tests. Null when it is held back, by the
// rules that a condition of a rule has. isChoice is true for a question with a fixed list of answers.
export function safeTestValue(question: string | null, value: string | null, isChoice = false): string | null {
  if (value === null || value.trim() === "") return value;
  return !isChoice && SECRET_QUESTION.test(question ?? "") ? null : safeValue(value);
}

const isFilled = (value: string | null): boolean => value !== null && value.trim() !== "";
const hasSecretName = ({ name }: RuleParameter): boolean => name !== null && isSecretName(name);
// The parameters that name a question or a column: QuestionName, QuestionName1, QuestionName2, ColumnName, and ColumnIndex.
const namesQuestion = ({ name }: RuleParameter): boolean => /^(?:QuestionName\d*|ColumnName|ColumnIndex)$/i.test(name ?? "");
const namesSecretQuestion = (parameter: RuleParameter): boolean => namesQuestion(parameter) && SECRET_QUESTION.test(parameter.value ?? "");

const isFormulaParameter = ({ name }: RuleParameter): boolean => /^formula/i.test(name ?? "");

function safeParameter(parameter: RuleParameter): RuleParameter[] {
  if (parameter.value === null) return [parameter];
  const value = safeValue(parameter.value, isFormulaParameter(parameter));
  if (value === parameter.value) return [parameter];
  return value === null ? [] : [{ ...parameter, value }];
}

// True when the set proves that the one question or column of a condition has a fixed list of answers.
function isChoice({ parameters }: RuleCondition, choices: ReadonlySet<string>): boolean {
  const named = parameters.filter((parameter) => namesQuestion(parameter) && isFilled(parameter.value));
  const valueOf = (name: string) => named.find((parameter) => parameter.name === name)?.value;
  const [question, column] = [valueOf("QuestionName"), valueOf("ColumnName")];
  if (question == null || named.length !== (column == null ? 1 : 2)) return false;
  return choices.has(column == null ? question : `${question}_${column}`);
}

export type SafeRule = Readonly<{ rule: Rule; withheld: ReadonlySet<RuleCondition | RuleAction> }>;

// The rule with no parameter and no test value that can hold a credential. withheld has each condition and action of it that
// lost one. An item with nothing in it loses nothing. choices has the questions with a fixed list of answers.
export function safeRule(rule: Rule, choices: ReadonlySet<string> = new Set()): SafeRule {
  const withheld = new Set<RuleCondition | RuleAction>();
  const keep = <Item extends RuleCondition | RuleAction>(item: Item, holdsAll: boolean, choice = false): Item => {
    const holdsValue = !choice && item.parameters.some(namesSecretQuestion);
    const parameters = holdsAll ? [] : item.parameters.filter((parameter) => !hasSecretName(parameter) && (!holdsValue || namesQuestion(parameter))).flatMap(safeParameter);
    const given = "testValue" in item ? item.testValue : null;
    // The result of a formula about a secret can be the secret.
    const isResult = item.parameters.some((parameter) => isFormulaParameter(parameter) && holdsSecret(parameter.value ?? ""));
    const testValue = given === null || !isFilled(given) ? given : holdsAll || holdsValue || (isResult && !isPlain(given)) ? null : safeValue(given);
    if (testValue === given && !item.parameters.some((parameter) => !parameters.includes(parameter) && isFilled(parameter.value))) return item;
    const safe = { ...item, parameters, ...("testValue" in item ? { testValue } : {}) };
    withheld.add(safe);
    return safe;
  };
  const conditions = rule.conditions.map((item) => keep(item, withheldType("condition", item.conditionTypeName), isChoice(item, choices)));
  const actions = rule.actions.map((item) => keep(item, withheldType("action", item.actionTypeName, item.actionTypeId)));
  return { rule: { ...rule, conditions, actions }, withheld };
}

// A rating item for the model. The name can hold a parameter after its first ":", so a name that is held back stops there.
export function safeRatingItem(kind: "rating condition" | "rating action", { name, parameter, value, rangeMin, rangeMax }: RatingItemBody) {
  const head = itemNameHead(name);
  if (withheldType(kind, head)) return { name: head, withheld: true };
  const isFormula = /^(?:table)?formula$/i.test(head);
  const start = name.indexOf(":") + 1;
  const tail = start === 0 ? "" : safeValue(name.slice(start), isFormula);
  const shown = {
    name: tail === null ? head : start === 0 ? name : name.slice(0, start) + tail,
    parameter: parameter == null ? undefined : (safeValue(parameter, isFormula) ?? undefined),
  };
  const isSecret = holdsSecret(name) || holdsSecret(parameter ?? "") || tail === null || (parameter != null && shown.parameter === undefined);
  if (isSecret && !isFormula) return { ...shown, withheld: true };
  // The result of a formula about a secret can be the secret.
  const keeps = (given: unknown): boolean => given == null || !isSecret || isPlain(String(given));
  const safe = {
    ...shown,
    value: value == null || !keeps(value) ? undefined : (safeValue(value) ?? undefined),
    rangeMin: keeps(rangeMin) ? rangeMin : undefined,
    rangeMax: keeps(rangeMax) ? rangeMax : undefined,
  };
  const loses = safe.name !== name || safe.parameter !== (parameter ?? undefined) || safe.value !== (value ?? undefined) || safe.rangeMin !== rangeMin || safe.rangeMax !== rangeMax;
  return loses ? { ...safe, withheld: true } : safe;
}

// The answers of a case and the text of a submission (slice 13 Task 14). They can hold a credential, and also bank or card
// details. The spec names credentials only. Bank and card numbers are as useful to a thief, so code holds them back too.

const IBAN_NAME = String.raw`(?<![a-z])iban(?![a-z])`;
const BANK_WORDS = String.raw`sort[ _-]?code|bank[ ._-]?account(?:[ _-]?(?:number|no)(?![a-z]))?|account[ _-]?(?:number|no)(?![a-z])|card[ _-]?(?:number|no)(?![a-z])|${IBAN_NAME}|(?<![a-z])cv[vc]2?(?![a-z])`;
const BANK_NAME = new RegExp(BANK_WORDS, "i");
// "ClientIBAN" and "ClientIban": the word starts with a capital letter after a small one.
const isBankName = (name: string): boolean => BANK_NAME.test(name) || /[a-z]I(?:BAN|ban)(?![a-z])/.test(name);

const HELD = '"withheld"';
const BANK_VALUE = new RegExp(String.raw`(${BANK_WORDS})([^\d\n]{0,20}?)([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![A-Z0-9])|\d(?:[\d -]*\d)?)`, "gi");
const SECRET_VALUE = new RegExp(String.raw`((?:${SECRET_QUESTION.source})[^:=|]{0,40}?(?:[:=|]|\bis\b)\s*)(\S.*)$`, "i");
const HEADER_VALUE = /(authori[sz]ation\s*[:=]\s*)(?:basic|bearer)\s+\S.*$/i;
const TOKEN_VALUE = /\b(basic|bearer)(\s+)([^\s"',;]+)/gi;

// The words of a line that has only a label, such as "Sort code:" or "Portal password". The value is then on the next line.
function labelOnly(line: string): "secret" | "bank" | undefined {
  const text = line.trim();
  if (!/[:=]$/.test(text) && (/[.!?]$/.test(text) || text.split(/\s+/).length > 3)) return undefined;
  if (/[:=|]\s*[^\s:=|]/.test(text)) return undefined;
  return SECRET_QUESTION.test(text) ? "secret" : isBankName(text) ? "bank" : undefined;
}

// The lines of a text with a mark in the place of each password, key, and bank or card number that code finds by its label.
// held is the count of the lines that lost a value. Code does not find a secret with no label beside it.
export function safeLines(lines: readonly string[]): { lines: string[]; held: number } {
  let held = 0;
  let label: ReturnType<typeof labelOnly>;
  const safe = lines.map((line) => {
    if (line.trim() === "") return line;
    const before = label;
    label = labelOnly(line);
    let next = line;
    if (label === undefined) {
      if (before === "secret" && !isPlain(line)) next = HELD;
      else if (before === "bank" && /^\W*(?:[A-Z]{2}\d{2}[A-Z0-9 ]{8,}|\d[\d -]*)\W*$/i.test(line)) next = HELD;
      else {
        next = next.replace(HEADER_VALUE, `$1${HELD}`);
        next = next.replace(SECRET_VALUE, (all: string, start: string, value: string) => (isPlain(value.replace(/[|*\s]/g, "")) ? all : `${start}${HELD}`));
        next = next.replace(BANK_VALUE, `$1$2${HELD}`);
        next = next.replace(TOKEN_VALUE, (all: string, scheme: string, space: string, word: string) => (isEncoded(word) ? `${scheme}${space}${HELD}` : all));
      }
    }
    if (next !== line) held += 1;
    return next;
  });
  return { lines: safe, held };
}

// An answer as the model can see it. Null when all of it is held back. text is the text of the question. isChoice is true when
// the answer is one of a fixed list, so it cannot be a secret.
export function safeAnswer(name: string, text: string | null, value: string, isChoice: boolean): string | null {
  if (isChoice || isPlain(value)) return value;
  const names = [name, text ?? ""];
  if (names.some((part) => SECRET_QUESTION.test(part) || isBankName(part)) || isAuthorisationValue(value)) return null;
  const { lines, held } = safeLines(value.split("\n"));
  return held === 0 ? value : lines.join("\n");
}
