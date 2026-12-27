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
  const [, scheme, word] = /^\s*(?:["']\s*)?(basic|bearer)\s+([^\s"',;]+)/i.exec(text) ?? [];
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
export const namesQuestion = ({ name }: RuleParameter): boolean => /^(?:QuestionName\d*|ColumnName|ColumnIndex)$/i.test(name ?? "");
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

export type SafeRatingItem = { name: string; parameter?: string; value?: string; rangeMin?: number; rangeMax?: number; withheld?: true };

// A rating item for the model. The name can hold a parameter after its first ":", so a name that is held back stops there.
export function safeRatingItem(kind: "rating condition" | "rating action", { name, parameter, value, rangeMin, rangeMax }: RatingItemBody): SafeRatingItem {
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

// The answers of a case and the text of a submission (slice 13 Task 14). They can hold a password, a key, an access code, and
// bank or card numbers. Code finds each one by its label, and a card number also by its check digit. A name or a label that only
// speaks about a secret, such as "Describe your password policy", is not the label of a secret.

const HELD = '"withheld"';

const SECRET = SECRET_QUESTION.source;
// A code or a word that lets a person in.
const ACCESS = String.raw`memorable[ _-]?(?:word|information|info|place|name|date)|security[ _-]?(?:answer|question|word|code)|(?:alarm|access|entry|door|gate|safe|key ?pad|key ?safe|unlock|disarm)[ _-]?(?:pin|code|combination)|(?<![a-z])pin(?:[ _-]?(?:code|number|no))?(?![a-z])`;
const SECRET_LABEL = new RegExp(`${SECRET}|${ACCESS}`, "i");
const NUMBER_WORD = "[ _-]?(?:number|num|no)(?![a-z])";
// "Paid on account" is a premium fact.
const ACCOUNT = String.raw`(?<![a-z])(?<!(?<![a-z])on[ _-])(?:a\/c|acct?|account)(?![a-z])`;
// The number after or under one of these labels is a bank or card number.
const NUMBER_LABEL = String.raw`sort[ _-]?code|(?:a\/c|acct?|account|(?<!dis)card)${NUMBER_WORD}|card[ _-]?security[ _-]?code|(?<![a-z])iban(?![a-z])|(?<![a-z])cv[vc]2?(?![a-z])`;
// These need a number with the length of a bank number too. "Bank account: opened in 2019" is no secret.
const BANK_LABEL = String.raw`bank[ ._-]?(?:account|acct?|details)|${ACCOUNT}`;
const NUMBER_NAME = new RegExp(NUMBER_LABEL, "i");
const BANK_NAME = new RegExp(BANK_LABEL, "i");
const FIRST_ACCOUNT = new RegExp(ACCOUNT, "i");
// The number of "Account manager phone" is a phone number, and that of "Account premium" is an amount.
const OTHER_FACT = new RegExp(String.raw`phone|manager|${ACCOUNT}[ _-]{1,3}(?:premium(?![ _-]{1,3}refund)|period|policy(?![ _-]{1,3}holder))(?![a-z])`, "i");
const DATE_FACT = /(?<![a-z])(?:start|opened|inception|review|renewal|expiry|ends?|date|from|since|until|due)(?![a-z])/i;
// What a label with the word "account" speaks about when that is no bank number. Undefined when it can be a bank number, also
// when the label has the word "bank" or a second word for one, as in "Account premium, account".
function factOf(label: string): "other" | "date" | undefined {
  const fact = OTHER_FACT.test(label) ? "other" : DATE_FACT.test(label) ? "date" : undefined;
  const rest = label.replace(FIRST_ACCOUNT, " ");
  return fact && !/bank/i.test(label) && !NUMBER_NAME.test(label) && !FIRST_ACCOUNT.test(rest) ? fact : undefined;
}
const isBankName = (name: string): boolean => BANK_NAME.test(name) && factOf(name) === undefined;
// The heads of columns on one line. "Contact phone | Account" has a head for a bank number and one for a phone number.
const hasBankHead = (line: string): boolean => line.split(/\t| {2,}|[|,]| \/ /).some(isBankName);
// "12-34-56", also before an account number. "01 23 45 67 89" is a phone number.
const SORT_FORM = /(?<!\d|\d[ -])\d{2}([ -])\d{2}\1\d{2}(?!\d|[ -]\d{1,5}(?!\d))/;
// "ClientIBAN", "ClientIban", and "BankAcNo": a word starts with a capital letter after a small one.
const isNumberName = (name: string): boolean => NUMBER_NAME.test(name) || /[a-z]I(?:BAN|ban)(?![a-z])|(?:^|[a-z])Ac(?:c|ct)?(?:No|Num|Number)(?![a-z])/.test(name);
const CARD_NAME = /(?:credit|debit|bank|payment)[ _-]?card/i;

const IBAN = String.raw`[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![A-Z0-9])`;
const NUMBER = String.raw`\d(?:[ -]*\d)*`;
const digitsOf = (text: string): number => text.replace(/\D/g, "").length;
// "2019-01-20" and "20-01-2019". They have the length of a bank number.
const isDate = (value: string): boolean => /^(?:(?:19|20)\d{2}[ -](?:0?\d|1[0-2])[ -][0-3]?\d|[0-3]?\d[ -](?:0?\d|1[0-2])[ -](?:19|20)\d{2})$/.test(value.trim());
const isBankNumber = (value: string): boolean => digitsOf(value) >= 6 && !isDate(value);
// "01-02-26" has the form of a date and of a sort code. The label, or an account number beside it, decides.
const SHORT_DATE = String.raw`(?:0[1-9]|[12]\d|3[01])([ -])(?:0[1-9]|1[0-2])\1\d{2}`;
const isShortDate = (value: string): boolean => new RegExp(`^${SHORT_DATE}$`).test(value.trim());
const DATES = new RegExp(String.raw`(?<!\d)(?:${SHORT_DATE}|(?:19|20)\d{2}-\d{2}-\d{2}|\d{2}-\d{2}-(?:19|20)\d{2})(?!\d)`, "g");
const withoutDates = (value: string): string => value.replace(DATES, "/");
// A number of 8 digits beside a sort code or 6 digits: "12345678 12-34-56" and "123456, 12345678".
const SIX = String.raw`(?:\d{6}|\d{2}[ -]\d{2}[ -]\d{2})`;
const EIGHT_AND_SIX = new RegExp(String.raw`(?<!\d)(?:${SIX}[^\w\n£$€]{1,3}\d{8}|\d{8}[^\w\n£$€]{1,3}${SIX})(?!\d)`);
// True when the number after this label, or the answer of this question, can be a bank number. A sort code, and an account
// number beside a date or a sort code, count with each label.
function isBankValue(label: string, value: string): boolean {
  const fact = factOf(label);
  if (fact === undefined) return isBankNumber(value);
  const rest = withoutDates(value);
  return SORT_FORM.test(rest) || EIGHT_AND_SIX.test(value) || (rest !== value && digitsOf(rest) >= 8) || (fact === "date" && digitsOf(rest) >= 6);
}
// A yes or a no at the start, with no code after it.
const isYesNo = (value: string): boolean => /^\s*(?:$|(?:yes|no|true|false|none|n\/a|not applicable)(?=$|[\s.,;])[^\d]*$)/i.test(value);

// The words of a name or a question that only speaks about a secret.
const ABOUT = /polic(?:y|ies)|describ|explain|holder|value|amount|how (?:many|often|long)|number of|procedure|control|turnover|voucher|tokens(?![a-z])|expir|manage|require|^\s*(?:do|does|did|is|are|has|have|can|will|who|when|why)\b/i;
const isAbout = (label: string): boolean => ABOUT.test(label) || /^(?:Has|Is|Do|Does|Uses?)(?=[A-Z_])/.test(label);
// One word with a letter and another mark in it, such as "hunter-two" and "abc123".
const looksSecret = (value: string): boolean => /^\S{5,}$/.test(value.trim()) && /[a-z]/i.test(value) && /[^a-z\s.,;:!?]/i.test(value.trim());
const isLong = (value: string): boolean => value.trim().split(/\s+/).length >= 8;
// True when the value beside this label can be the secret.
const isSecretValue = (label: string, value: string): boolean => !isYesNo(value) && (looksSecret(value) || !(isAbout(label) || isLong(value)));

function isCardNumber(digits: string): boolean {
  if (!/^[2-6]\d{12,18}$/.test(digits)) return false;
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const number = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return total + (number > 9 ? number - 9 : number);
  }, 0);
  return sum % 10 === 0;
}

// The text with a mark in the place of each card number. A number can stand beside other digits, such as an expiry date, so
// code tries each run of whole groups. A run stops at 19 digits, so the time grows only with the length of the text.
function holdCards(text: string): string {
  return text.replace(new RegExp(String.raw`(?<!\d)${NUMBER}`, "g"), (run: string) => {
    if (digitsOf(run) < 13) return run;
    const groups = [...run.matchAll(/\d+/g)].map(({ 0: digits, index }) => ({ digits, start: index, end: index + digits.length }));
    let safe = "";
    let done = 0;
    for (let from = 0; from < groups.length; from += 1) {
      let digits = "";
      let last: number | undefined;
      for (let to = from; to < groups.length && digits.length + groups[to].digits.length <= 19; to += 1) {
        digits += groups[to].digits;
        if (isCardNumber(digits)) last = to;
      }
      if (last === undefined) continue;
      safe += run.slice(done, groups[from].start) + HELD;
      done = groups[last].end;
      from = last;
    }
    return safe + run.slice(done);
  });
}

// The length of an IBAN in each country, so that a normal code does not count as one.
const IBAN_LENGTHS: ReadonlyMap<string, number> = new Map(
  "AD24 AE23 AT20 BE16 BG22 CH21 CY28 CZ24 DE22 DK18 EE20 ES24 FI18 FR27 GB22 GI23 GR27 HR21 HU28 IE22 IS26 IT27 LI21 LT20 LU20 LV21 MC27 MT31 NL18 NO15 PL28 PT25 RO24 SA24 SE24 SI19 SK24 SM27 TR26 VA22".split(" ").map((item) => [item.slice(0, 2), Number(item.slice(2))]),
);
const IBAN_START = /(?<![a-z0-9])[a-z]{2}\d{2}(?=[ -]?[a-z0-9])/gi;

// The end of the IBAN that starts here, by its length and its check digits. Undefined when there is none.
function ibanEnd(text: string, start: number): number | undefined {
  const length = IBAN_LENGTHS.get(text.slice(start, start + 2).toUpperCase());
  if (length === undefined) return undefined;
  let code = "";
  let at = start;
  for (; code.length < length && at < text.length; at += 1) {
    if (/[a-z0-9]/i.test(text[at])) code += text[at].toUpperCase();
    else if (!/[ -]/.test(text[at]) || !/[a-z0-9]/i.test(text[at - 1])) return undefined;
  }
  if (code.length < length || /[a-z0-9]/i.test(text[at] ?? "")) return undefined;
  const digits = [...code.slice(4), ...code.slice(0, 4)].map((mark) => parseInt(mark, 36)).join("");
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0) === 1 ? at : undefined;
}

function holdIbans(text: string): string {
  let safe = "";
  let done = 0;
  for (const { index } of text.matchAll(IBAN_START)) {
    const end = index < done ? undefined : ibanEnd(text, index);
    if (end === undefined) continue;
    safe += text.slice(done, index) + HELD;
    done = end;
  }
  return safe + text.slice(done);
}

const AFTER_NUMBER_LABEL = new RegExp(String.raw`(${NUMBER_LABEL})([^\d\n]{0,20}?)(${IBAN}|${NUMBER})`, "gi");
const AFTER_BANK_LABEL = new RegExp(String.raw`(${BANK_LABEL})([^\d\n£$€]{0,20}?)(${IBAN}|${NUMBER})`, "gi");
const AFTER_SECRET_LABEL = new RegExp(String.raw`^(.*?(?:${SECRET}|${ACCESS})[^:=|]{0,40}?[:=|]\s*)(\S.*)$`, "i");
// "The alarm code is 4821" and "PIN 482199".
const CODE_IS = new RegExp(String.raw`((?:${ACCESS})["']?\s{1,5}(?:is\s{1,5})?["']?)\d{4,8}(?!\d|[-/]\d{1,2}[-/]\d)`, "gi");
// A sort code and an account number that belong together: "SC: 12-34-56 AC: 12345678" and "Account 12345678 / 12-34-56".
const PAIR_NUMBER = String.raw`\d(?:[ -]?\d){5,9}(?!\d)`;
const ACCOUNT_WORD = String.raw`(?<![a-z])(?:on[ _-])?(?:a\/c|acct?|account)(?![a-z])`;
// "Bank: 12-34-56 / 12345678" and "BACS payment 12-34-56 12345678".
const BANK_WORD = "(?:bank|bacs|chaps)(?:[ _-](?:transfer|payment|credit|details?))?";
const AFTER_BANK_WORD = new RegExp(String.raw`(?<![a-z])(${BANK_WORD}[ :.]{1,3})\d{2}([ -]?)\d{2}\2\d{2}[ -]{1,3}\d{6,8}(?![\d.,]?\d)`, "gi");
const PAIR = new RegExp(
  String.raw`((?:${NUMBER_LABEL}|${BANK_LABEL}|${ACCOUNT_WORD})[^\d\n£$€]{0,20}?|(?<![a-z])(?:sort|s\/?c|a\/?n|${BANK_WORD})[ :.]{1,3})(${PAIR_NUMBER})(?=[ -]*[^\s\d-])([^\w\n£$€]{1,8}(?:(?:a\/?[cn]|acct?|account|sort[ _-]?code|sort|s\/?c|number|num|no)[^\w\n£$€]{1,6}){0,3})(${PAIR_NUMBER})`,
  "gi",
);
const isSortCode = (value: string): boolean => /^\d{2}[ -]?\d{2}[ -]?\d{2}$/.test(value);
const OTHER_LABEL = /a\/?c|account|sort|s\/?c|(?<![a-z])a\/?n(?![a-z])/i;
// "Account 2: 12345678". The number of the account comes before its value. A value with five zeros at its end is an amount.
const NUMBERED = new RegExp(String.raw`(${ACCOUNT}[ _-]?\d{1,2}\s?[:)–-]\s{0,3})(\d{2}[ -]\d{2}[ -]\d{2}[ -]{1,3}\d{6,8}|\d(?:[ -]?\d){7,9})(?!\d|[ -]\d)`, "gi");
const SECRET_IS = new RegExp(String.raw`((?:${SECRET}|${ACCESS})\s+(?:is\s+)?["']?)([^\s"',;]{5,})`, "gi");
// "Sort 12-34-56" and "s/c 12-34-56".
const SHORT_SORT_CODE = /(?<![a-z])(sort|s\/?c)([ :.]{1,3})\d{2}[ -]\d{2}[ -]\d{2}(?!\d)/gi;
// "Sort code 12.34.56" and "Sort code 12/34/56".
const MARKED_SORT_CODE = /(sort[ _-]?code[^\d\n]{0,20}?|(?<![a-z])(?:sort|s\/?c)[ :.]{1,3})\d{2}([./])\d{2}\2\d{2}(?![./]?\d)/gi;
const HEADER_VALUE = /(authori[sz]ation\s*[:=]\s*)(?:basic|bearer)\s+\S.*$/i;
const TOKEN_VALUE = /\b(basic|bearer)(\s+)([^\s"',;]+)/gi;

const holdNumber = (all: string, label: string, gap: string, value: string): string => (digitsOf(value) >= 3 && !isDate(value) ? `${label}${gap}${HELD}` : all);
const holdBankNumber = (all: string, label: string, gap: string, value: string): string => (isBankValue(label + gap, value) ? `${label}${gap}${HELD}` : all);
// One of the two is a sort code. The other one needs 7 digits or a label, because "125000" can be a premium.
function holdPair(all: string, before: string, first: string, between: string, second: string): string {
  if (isDate(first) || isDate(second)) return all;
  const isLabelled = OTHER_LABEL.test(between);
  // "an 125000, 123456" has no label.
  if (/^a\/?n/i.test(before) && !isLabelled) return all;
  // "Client on account 1250000, 01-02-26" has an amount and a date. An account number has 8 digits.
  const isFact = /on[ _-]account/i.test(before) || factOf(before) !== undefined;
  if (isFact && !isLabelled && (isShortDate(first) ? digitsOf(second) : isShortDate(second) ? digitsOf(first) : 8) < 8) return all;
  const isPair = (isSortCode(first) && (digitsOf(second) >= 7 || isLabelled)) || (isSortCode(second) && (isLabelled || SORT_FORM.test(second)));
  // "Account premium 12345678, 123456" has an account number, whatever its label says.
  if (factOf(before) !== undefined && EIGHT_AND_SIX.test(`${first} ${second}`)) return `${before}${HELD}${between}${HELD}`;
  return isPair ? `${before}${HELD}${between}${HELD}` : all;
}

// One line with a mark in the place of each secret that has its label on the same line.
function safeLine(line: string): string {
  const next = holdCards(holdIbans(line))
    .replace(HEADER_VALUE, `$1${HELD}`)
    .replace(MARKED_SORT_CODE, `$1${HELD}`)
    .replace(AFTER_BANK_WORD, `$1${HELD}`)
    .replace(PAIR, holdPair)
    .replace(NUMBERED, (all: string, label: string, value: string) => (isDate(value) || /^\d{3}0{5}$/.test(value) ? all : `${label}${HELD}`))
    .replace(AFTER_NUMBER_LABEL, holdNumber)
    .replace(AFTER_BANK_LABEL, holdBankNumber)
    .replace(SHORT_SORT_CODE, `$1$2${HELD}`)
    .replace(CODE_IS, `$1${HELD}`);
  const [, start, value] = AFTER_SECRET_LABEL.exec(next) ?? [];
  // The words between the start of the sentence, or the cell before, and the mark after the label.
  const label = start?.trimEnd().replace(/[:=|]$/, "").trimEnd().split(/[|;.]\s*/).at(-1) ?? "";
  const plain = value?.replace(/[|*]/g, "").trim() ?? "";
  const held = value !== undefined && value !== HELD && isSecretValue(label, plain) && !isPlainWord(plain, label) ? `${start}${HELD}` : next;
  return held
    .replace(SECRET_IS, (all: string, before: string, word: string) => (looksSecret(word) && /\d/.test(word) ? `${before}${HELD}` : all))
    .replace(TOKEN_VALUE, (all: string, scheme: string, space: string, word: string) => (isEncoded(word) ? `${scheme}${space}${HELD}` : all));
}

// A short number beside the word for a password is a count, but beside the word for an access code it is the code.
const isPlainWord = (value: string, label: string): boolean => isPlain(value) && !new RegExp(ACCESS, "i").test(label);

// once is true for a label with one value under it. The heads of columns can have many rows.
// The heads of columns: the mark between them, and for each one whether it names a bank or card number.
type RowOfHeads = Readonly<{ mark: RegExp; bank: readonly boolean[] }>;
type Heads = Readonly<{ secret: boolean; bank: boolean; short: boolean; once: boolean; columns?: readonly number[]; row?: RowOfHeads }>;

const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|");
// Two tests, because one expression for both takes a very long time on a long line of dashes.
const isSeparator = (line: string): boolean => /^[\s:|-]+$/.test(line) && line.includes("--");

const COLUMN_MARKS = [/\|/, /\t| {2,}/, /,/, / \/ /];
const isBankHead = (cell: string): boolean => isNumberName(cell) || hasBankHead(cell) || /^\s*(?:sort|s\/?c)\s*$/i.test(cell);
function rowOfHeads(text: string): RowOfHeads | undefined {
  const mark = COLUMN_MARKS.find((item) => item.test(text));
  return mark && { mark, bank: text.split(mark).map(isBankHead) };
}
// The cells of a row with the same columns as its heads, or undefined. Then the number can be in each place of the row. This
// is also so when another column has a sort code.
function cellsUnder({ row, bank }: Heads, line: string): string[] | undefined {
  const cells = row && bank ? line.trim().split(row.mark) : [];
  if (!row?.bank.includes(true) || cells.length !== row.bank.length) return undefined;
  return cells.some((cell, index) => !row.bank[index] && SORT_FORM.test(withoutDates(cell))) ? undefined : cells;
}

// The labels of a line whose values are on the next lines: a label alone, or the heads of columns. Undefined for each other line.
function headsOf(line: string, after: string | undefined): Heads | undefined {
  const text = line.trim();
  if (/\d/.test(text.replace(/cv[vc]2/gi, "")) || text.length > 200) return undefined;
  if (text.includes("|") && after !== undefined && isSeparator(after)) {
    const cells = cellsOf(text);
    const columns = cells.flatMap((cell, index) => (SECRET_LABEL.test(cell) && !isAbout(cell.trim()) ? [index] : []));
    const bank = isNumberName(text) || hasBankHead(text);
    return columns.length > 0 || bank ? { secret: false, bank, short: isNumberName(text), once: false, columns, row: rowOfHeads(text) } : undefined;
  }
  // "Password: hunter-two" has its value on the same line.
  if (/[:=]\s*[^\s:=]/.test(text) || /[.!?]$/.test(text) || text.includes("|")) return undefined;
  const words = text.split(/\s+/).length;
  const isHead = /[:=]$/.test(text) || words <= 3 || (words <= 12 && /\t| {2,}|[,/]/.test(text));
  if (!isHead) return undefined;
  const heads = { secret: SECRET_LABEL.test(text) && !isAbout(text), bank: isNumberName(text) || hasBankHead(text), short: isNumberName(text), once: !/\t| {2,}/.test(text), row: rowOfHeads(text) };
  return heads.secret || heads.bank ? heads : undefined;
}

// A line under the heads, with a mark in the place of each value that they name.
function underHeads(line: string, heads: Heads): string {
  const { secret, bank, short, columns = [] } = heads;
  if (secret && !isPlain(line) && !isLong(line)) return HELD;
  let next = line;
  if (columns.length > 0 && line.includes("|")) {
    const lead = /^\s*\|/.exec(line)?.[0] ?? "";
    const cells = cellsOf(line).map((cell, index) => (columns.includes(index) && cell.trim() !== "" && !isYesNo(cell) ? ` ${HELD} ` : cell));
    next = `${lead}${cells.join("|")}${/\|\s*$/.test(line) ? "|" : ""}`;
  }
  if (!bank) return next;
  const holdNumbers = (text: string): string => {
    const safe = holdCards(holdIbans(text)).replace(new RegExp(`${IBAN}|(?<![\\d£$€,.])\\d(?:[ -]?\\d)*(?![\\d,.]\\d)`, "gi"), (value) => (digitsOf(value) >= 6 ? HELD : value));
    return short ? safe.replace(/(?<![\d.])\d{2}\.\d{2}\.\d{2}(?![\d.])/g, HELD) : safe;
  };
  // A number of exactly 8 digits can be an account number in each column.
  const holdEight = (text: string): string => text.replace(/(?<![\d£$€,.])\d(?:[ -]?\d)*(?![\d,.]\d)/g, (value) => (digitsOf(value) === 8 && !isDate(value) ? HELD : value));
  const cells = cellsUnder(heads, next);
  let held = holdNumbers(next);
  if (cells) {
    // Each separator of the line, in its order.
    const marks = next.trim().match(new RegExp(heads.row?.mark ?? "", "g")) ?? [];
    const safe = cells.map((cell, index) => (heads.row?.bank[index] ? holdNumbers(cell) : holdEight(safeLine(cell))));
    held = `${/^\s*/.exec(next)?.[0] ?? ""}${safe.map((cell, index) => cell + (marks[index] ?? "")).join("")}`;
  }
  // A card security code has three or four digits. It counts only beside another number of the card.
  return short && held !== next ? held.replace(/(?<![\d/£$€.,-])\d{3,4}(?![\d/.-]|,\d)/g, HELD) : held;
}

// The lines of a text with a mark in the place of each secret that code finds. held is the count of the lines that lost a value.
// Code does not find a secret with no label beside it or above it, apart from a card number.
export function safeLines(lines: readonly string[]): { lines: string[]; held: number } {
  let held = 0;
  let heads: Heads | undefined;
  const safe = lines.map((line, index) => {
    if (line.trim() === "" || isSeparator(line)) return line;
    const own = headsOf(line, lines[index + 1]);
    if (own) {
      heads = own;
      return line;
    }
    let next = heads ? underHeads(line, heads) : line;
    // The heads stay for the next row only while the rows have values of them.
    if (next === line) {
      // An empty column of the bank number does not end the table.
      if (!heads || heads.secret || !cellsUnder(heads, line)) heads = undefined;
      next = safeLine(line);
    } else if (heads?.secret && heads.once) heads = undefined;
    if (next !== line) held += 1;
    return next;
  });
  return { lines: safe, held };
}

// An answer as the model can see it. Null when all of it is held back. text is the text of the question. isChoice is true when
// the answer is one of a fixed list, so it cannot be a secret.
export function safeAnswer(name: string, text: string | null, value: string, isChoice: boolean): string | null {
  if (isChoice || isYesNo(value)) return value;
  const names = [name, text ?? ""];
  const has = (test: (part: string) => boolean) => names.some(test);
  if (has(isNumberName) && /\d/.test(value) && !names.some((part) => /^\s*number of\b/i.test(part))) return null;
  const numbers = value.match(new RegExp(`${IBAN}|${NUMBER}`, "gi")) ?? [];
  if (has((part) => BANK_NAME.test(part) && (EIGHT_AND_SIX.test(value) || numbers.some((found) => isBankValue(part, found))))) return null;
  if (has((part) => CARD_NAME.test(part)) && (value.match(new RegExp(NUMBER, "g")) ?? []).some((found) => digitsOf(found) >= 12)) return null;
  // A question that only speaks about a secret does so in its name or in its text.
  if (has((part) => SECRET_LABEL.test(part)) && isSecretValue(names.find(isAbout) ?? name, value)) return null;
  if (isAuthorisationValue(value)) return null;
  const { lines, held } = safeLines(value.split("\n"));
  const safe = lines.join("\n");
  return held === 0 ? value : safe === HELD ? null : safe;
}
