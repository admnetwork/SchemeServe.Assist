import type { ControlType } from "../question-set/control-types";

// The control types that fit the answer type of a specification (slice 11 Task 33). The left side is the words of a
// specification, and code never guesses the meaning of other words. A type is accepted when a SchemeServe rule can ask for
// it (schemeserve-rules.ts), such as Client.Email for an email address (client-types) or Money for an amount
// (amount-types). So the check does not tell if the model must use the type of the client or of the policy.

export const YES_NO_TYPES: readonly ControlType[] = ["YesNo", "YesNoDropDown", "Radio", "DropDown"];
// A TableControl cannot have a Radio column, so the two types of a choice are equal here.
const CHOICE_TYPES: readonly ControlType[] = ["DropDown", "Radio", "TermChoice"];
const NAMES: readonly ControlType[] = ["Client.CompanyName", "Client.ContactName", "Standard.ContactName", "Client.BusinessDescription"];
const ONE_LINE: readonly ControlType[] = ["Text", "TextCapitalized", ...NAMES];
const TICK: readonly ControlType[] = ["CheckBox"];
const SEVERAL: readonly ControlType[] = ["CheckBox"];
const DATES: readonly ControlType[] = ["DatePicker", "InceptionDate", "ExpiryDate", "Client.DOB"];
export const isDateType = (type: ControlType | null): boolean => type !== null && DATES.includes(type);
const EMAILS: readonly ControlType[] = ["Client.Email", "Client.EmailAndPassword"];
const PHONES: readonly ControlType[] = ["Client.Phone", "Client.MobilePhone"];
const ADDRESSES: readonly ControlType[] = ["Address", "Client.Address", "AddressNoPostCode", "Client.AddressNoPostCode", "ePostcode_Address_Lookup"];
const DISTANCES: readonly ControlType[] = ["Kilometre", "Metre", "Mile"];

// Each type that takes a text. When the specification says "Text", one of these can be a better form of the same answer.
const TEXTS: readonly ControlType[] = [...ONE_LINE, "TextArea", ...EMAILS, ...PHONES, ...ADDRESSES, "Postcode", "EmployersReferenceNumber", "DvlaLookup", "TextValidationFromLookup"];
const NUMBERS: readonly ControlType[] = ["Number", "Money", "Percentage", ...DISTANCES];

// possible holds the types that can also be right. Code does not judge them, so they are not a fault.
type Entry = { words: string; types: readonly ControlType[]; possible?: readonly ControlType[] };
const ACCEPTED: readonly Entry[] = [
  { words: "yes/no|yes or no|yes no|y/n|boolean", types: YES_NO_TYPES },
  { words: "dropdown|drop down|drop down list|dropdown list|list|pick list|picklist|select|single select|radio|radio button|radio buttons|single choice|choice", types: CHOICE_TYPES },
  { words: "multi select|multiselect|multi select list|multiple select|multiple selection|multiple answers|select all that apply|checkboxes|check boxes|checkbox list|tick boxes|tick all that apply", types: SEVERAL, possible: ["TextArea", "TableControl", "MultiPage"] },
  { words: "checkbox|check box|tick box|tickbox|tick", types: TICK },
  { words: "text|short text|single line text|string", types: ONE_LINE, possible: TEXTS },
  { words: "free text", types: [...ONE_LINE, "TextArea"], possible: TEXTS },
  { words: "text area|textarea|long text|multi line text|paragraph", types: ["TextArea"], possible: ["Client.BusinessDescription"] },
  { words: "money|currency|monetary|monetary amount|gbp|£", types: ["Money"] },
  { words: "amount", types: ["Money"], possible: NUMBERS },
  { words: "number|numeric|integer|whole number|decimal|year", types: ["Number"], possible: NUMBERS },
  { words: "percentage|percent|%", types: ["Percentage"] },
  { words: "date", types: DATES },
  { words: "date of birth|dob", types: ["Client.DOB", "DatePicker"] },
  { words: "address", types: ADDRESSES },
  { words: "postcode|post code", types: ["Postcode"] },
  // SchemeServe has a type for the email address and the telephone number of the client only.
  { words: "email|e mail|email address", types: [...EMAILS, "Text"], possible: ["TextCapitalized"] },
  { words: "telephone|phone|telephone number|phone number|mobile|mobile number", types: [...PHONES, "Text"], possible: ["TextCapitalized", "Number"] },
  { words: "table|grid|repeating table", types: ["TableControl", "MultiPage"] },
  { words: "file|file upload|upload|attachment", types: ["FileUpload"] },
];
const BY_WORDS = new Map(ACCEPTED.flatMap((entry) => entry.words.split("|").map((word) => [word, entry] as const)));

// The type that the text of the question asks for, when the answer type has a more general word.
const BY_QUESTION: readonly { question: RegExp; from: readonly ControlType[]; types: readonly ControlType[] }[] = [
  { question: /\be-?mail\b/i, from: ONE_LINE, types: EMAILS },
  { question: /\b(tele)?phone\b|\bmobile\b/i, from: ONE_LINE, types: PHONES },
  { question: /\baddress\b/i, from: ONE_LINE, types: ADDRESSES },
  { question: /\bpost ?code\b/i, from: ONE_LINE, types: ["Postcode"] },
  { question: /£|\bgbp\b|\b(turnover|revenue|income|wages?|wageroll|payroll|salar(y|ies)|cost|price|value|amount|sums? insured|premium|excess|fees?|profit)\b/i, from: ["Number"], types: ["Money"] },
  { question: /%|\b(percentage|percent|proportion)\b/i, from: ["Number"], types: ["Percentage"] },
];

// True when an address question has the fact only as one of its parts: the item asks for the postcode and not for the address. An underwriter
// decided that the postcode then needs a question of its own, because a rule or a rate reads one answer (Nic, 2026-12-24).
export function isPartOfAddress(item: { type: string | null; text: string }, controlType: string): boolean {
  const words = `${item.type ?? ""} ${item.text}`;
  return ADDRESSES.some((type) => type === controlType) && /\bpost ?code\b/i.test(words) && !/\baddress\b/i.test(words);
}

const plain = (words: string) => words.toLowerCase().replace(/[-_\s]+/g, " ").replace(/\s*\/\s*/g, "/").trim();

export type AnswerType = {
  // The accepted types, or null when the words have no mapping.
  accepted: readonly ControlType[] | null;
  // choice: the person chooses one answer of a list, so the specification must give the list.
  // several: the person can choose more than one answer. The build has one CheckBox for each (several-answers).
  // tick: one tick box. With a list of answers, it is the same as several.
  kind: "choice" | "yes-no" | "table" | "several" | "tick" | "other";
  // The text after a colon or in brackets, such as "Red, Blue" of "Dropdown: Red, Blue".
  detail: string | null;
  // Other types that can be right. They are not a fault.
  possible?: readonly ControlType[];
};

// question is the text of the question. It can make a general word more exact.
export function answerType(words: string, question = ""): AnswerType {
  const [, name = words, afterColon, inBrackets] = /^(.*?)\s*(?::\s*(.+)|\(([^()]*)\))?$/s.exec(words.trim()) ?? [];
  const entry = BY_WORDS.get(plain(words)) ?? BY_WORDS.get(plain(name));
  const detail = afterColon ?? inBrackets ?? null;
  if (entry === undefined) return { accepted: null, kind: "other", detail };
  const { types, possible } = entry;
  const kind = types === CHOICE_TYPES ? "choice" : types === YES_NO_TYPES ? "yes-no" : types === SEVERAL ? "several" : types === TICK ? "tick" : types.includes("TableControl") ? "table" : "other";
  const more = BY_QUESTION.filter(({ question: asks, from }) => from.some((type) => types.includes(type)) && asks.test(question)).flatMap((one) => one.types);
  return { accepted: more.length === 0 ? types : [...types, ...more], kind, detail, ...(possible === undefined ? {} : { possible }) };
}
