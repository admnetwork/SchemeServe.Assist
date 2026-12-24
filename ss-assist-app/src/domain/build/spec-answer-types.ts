import type { ControlType } from "../question-set/control-types";

// The control types that fit the answer type of a specification (slice 11 Task 33). The left side is the words of a
// specification, and code never guesses the meaning of other words. A type is accepted when a SchemeServe rule can ask for
// it, such as Client.Email for an email address (client-types in schemeserve-rules.ts). So the check does not tell if the
// model must use the type of the client or of the policy.

export const YES_NO_TYPES: readonly ControlType[] = ["YesNo", "YesNoDropDown", "Radio", "DropDown"];
// A TableControl cannot have a Radio column, so the two types of a choice are equal here.
const CHOICE_TYPES: readonly ControlType[] = ["DropDown", "Radio", "TermChoice"];
const NAMES: readonly ControlType[] = ["Client.CompanyName", "Client.ContactName", "Standard.ContactName", "Client.BusinessDescription"];
const ONE_LINE: readonly ControlType[] = ["Text", "TextCapitalized", ...NAMES];

const ACCEPTED: readonly { words: string; types: readonly ControlType[] }[] = [
  { words: "yes/no|yes or no|yes no|y/n|boolean", types: YES_NO_TYPES },
  { words: "dropdown|drop down|drop down list|dropdown list|list|pick list|picklist|select|single select|radio|radio button|radio buttons|single choice|choice", types: CHOICE_TYPES },
  { words: "checkbox|check box|tick box|tickbox|tick", types: ["CheckBox"] },
  { words: "text|short text|single line text|string", types: ONE_LINE },
  { words: "free text", types: [...ONE_LINE, "TextArea"] },
  { words: "text area|textarea|long text|multi line text|paragraph", types: ["TextArea"] },
  { words: "money|currency|amount|monetary|monetary amount|gbp|£", types: ["Money"] },
  { words: "number|numeric|integer|whole number|decimal|year", types: ["Number"] },
  { words: "percentage|percent|%", types: ["Percentage"] },
  { words: "date", types: ["DatePicker", "InceptionDate", "ExpiryDate", "Client.DOB"] },
  { words: "date of birth|dob", types: ["Client.DOB", "DatePicker"] },
  { words: "address", types: ["Address", "Client.Address", "AddressNoPostCode", "Client.AddressNoPostCode", "ePostcode_Address_Lookup"] },
  { words: "postcode|post code", types: ["Postcode"] },
  // SchemeServe has a type for the email address and the telephone number of the client only.
  { words: "email|e mail|email address", types: ["Client.Email", "Client.EmailAndPassword", "Text"] },
  { words: "telephone|phone|telephone number|phone number|mobile|mobile number", types: ["Client.Phone", "Client.MobilePhone", "Text"] },
  { words: "table|grid|repeating table", types: ["TableControl", "MultiPage"] },
  { words: "file|file upload|upload|attachment", types: ["FileUpload"] },
];
const BY_WORDS = new Map(ACCEPTED.flatMap(({ words, types }) => words.split("|").map((word) => [word, types] as const)));

const plain = (words: string) => words.toLowerCase().replace(/[-_\s]+/g, " ").replace(/\s*\/\s*/g, "/").trim();

export type AnswerType = {
  // The accepted types, or null when the words have no mapping.
  accepted: readonly ControlType[] | null;
  // choice: the person chooses one answer of a list, so the specification must give the list.
  kind: "choice" | "yes-no" | "table" | "other";
  // The text after a colon or in brackets, such as "Red, Blue" of "Dropdown: Red, Blue".
  detail: string | null;
};

export function answerType(words: string): AnswerType {
  const [, name = words, afterColon, inBrackets] = /^(.*?)\s*(?::\s*(.+)|\(([^()]*)\))?$/s.exec(words.trim()) ?? [];
  const accepted = BY_WORDS.get(plain(words)) ?? BY_WORDS.get(plain(name)) ?? null;
  const kind = accepted === CHOICE_TYPES ? "choice" : accepted === YES_NO_TYPES ? "yes-no" : accepted?.includes("TableControl") ? "table" : "other";
  return { accepted, kind, detail: afterColon ?? inBrackets ?? null };
}
