// The review sheet of the answer key: answer-key.md for the expert, in plain English.

import { PASS_MARKS } from "./pass-marks";
import { ANSWER_KEY, KEY_APPROVAL, NOT_CHECKED, OPEN_QUESTIONS, RULED, RULINGS, SUPPORTED_QUESTIONS, type KeyItem, type Place, type ShowWhen } from "./answer-key";

// The labels of the SchemeServe editor for the types of the key.
const LABELS: Readonly<Record<string, string>> = {
  "Client.CompanyName": "Client Company Name",
  "Client.ContactName": "Client Contact Name",
  "Standard.ContactName": "Standard Contact Name",
  "Client.Address": "Client Address",
  "Client.Email": "Client Email",
  "Client.Phone": "Client Phone",
  "Client.MobilePhone": "Client Mobile Phone",
  ePostcode_Address_Lookup: "Postcode Address Lookup",
  InceptionDate: "Inception Date",
  TermChoice: "Term Choice",
  TextArea: "Text Area",
  TextCapitalized: "Text Capitalized",
  TableControl: "Table",
  DropDown: "Dropdown",
};
const PLACES: Readonly<Record<Place, string>> = { page: "Policy", property: "Each property", "property-table": "A policy table with a property column" };

const labelsOf = (types: KeyItem["types"]) => (types.some((type) => type === "YesNo") ? "Yes or No" : types.map((type) => LABELS[type] ?? type).join(", or "));
const typesOf = ({ types, typesAt }: KeyItem) => (typesAt ? Object.entries(typesAt).map(([place, own]) => `${labelsOf(own)} (${PLACES[place as Place].toLowerCase()})`).join(", or ") : labelsOf(types));
const caseOf = ({ ref, answers }: ShowWhen) => `${ref} is ${answers.join(" or ")}`;
const casesOf = (cases: readonly ShowWhen[]) => cases.map(caseOf).join(", or ");

function optionsOf({ options, otherOptions, columns }: KeyItem): string {
  if (columns) return `Columns: ${columns.map(({ name }) => name).join(", ")}`;
  if (!options) return "";
  const names = options.map(([name]) => name).join(", ");
  return otherOptions ? `${names}. Also permitted: ${otherOptions.map(([name]) => name).join(", ")}` : names;
}

function requiredOf({ required, showWhen }: KeyItem): string {
  if (required === "either") return "Either is right";
  if (!required) return "No";
  return showWhen ? "Yes, when it shows" : "Yes";
}

function conditionOf({ showWhen, mayShowWhen }: KeyItem): string {
  if (showWhen) return `Shows when ${casesOf(showWhen)}`;
  return mayShowWhen ? `Always shows, or shows when ${casesOf(mayShowWhen)}` : "Always shows";
}

function rowOf(item: KeyItem): string {
  const cells = [typesOf(item), optionsOf(item), requiredOf(item), conditionOf(item), item.places.map((place) => PLACES[place]).join(", or ")];
  return `| ${[item.ref, [item.text, ...(item.accepted ?? []).map((wording) => `Also: ${wording}`)].join("<br>"), ...cells].join(" | ")} |`;
}

export function answerKeySheet(): string {
  return `${[
    "# The answer key of E4",
    "",
    "This page is for the expert, Nic or Ben. It says what the right build of `specification.txt` has. The scorer compares each build with it.",
    "",
    KEY_APPROVAL ? `${KEY_APPROVAL.by} approved this key on ${KEY_APPROVAL.date}.` : "**This key is a draft. The rulings of Nic of 2026-12-24 are in it. The final approval of the whole key is open.**",
    "",
    "1. Read each row beside section 5 of the specification. Change each cell that is wrong.",
    "2. Read the part \"Not asked\". Change each suggested answer that is wrong.",
    "3. Read the wordings that a report gives as \"to check\". Tell the agent which ones you accept.",
    "4. Approve the whole key, or say what must change first.",
    "",
    "`answer-key.ts` holds the key, and a test makes this page from it. Write your changes here or in a message. An agent then changes the key.",
    "",
    "## The wording",
    "",
    "A question counts as built only when it has the text of the specification, or a wording that you accept. The note of its row can follow in brackets. A question with other words gets the state \"to check\", because the words can hide another meaning. An accepted wording goes in the list `accepted` of the requirement, and this page then shows it.",
    "",
    "## The requirements",
    "",
    "| Ref | Question | Accepted type | Options | Required | Condition | Place |",
    "|---|---|---|---|---|---|---|",
    ...ANSWER_KEY.map(rowOf),
    "",
    "One claims table of the policy can serve P30 and CL2. It must have each column of CL2 and a column that names the property. It then shows when CL1 or P29 is Yes, or it always shows. A condition on only one of the two hides the claims of the other one.",
    "",
    "## The pass marks",
    "",
    `${RULED}. The worst of three runs must pass each mark.`,
    "",
    "| Fault | Permitted |",
    "|---|---|",
    ...PASS_MARKS.map(({ name, most }) => `| ${name} | ${most === 0 ? "None" : `At most ${most}`} |`),
    "",
    "## Answered questions",
    "",
    "The key follows each ruling. A question keeps its number.",
    "",
    "| No. | Refs | Question | Ruling | By |",
    "|---|---|---|---|---|",
    ...RULINGS.map(({ no, refs, question, ruling, date = RULED }) => `| ${no} | ${refs} | ${question} | ${ruling} | ${date} |`),
    "",
    "## Not asked",
    "",
    "Nobody asked Nic these questions one by one. Nic approved the whole key with the suggested answers. The key uses them until the expert gives another one. The first questions have the most effect on the score.",
    "",
    "| No. | Refs | Question | Suggested answer | What another answer changes |",
    "|---|---|---|---|---|",
    ...OPEN_QUESTIONS.map(({ no, refs, question, suggested, effect }) => `| ${no} | ${refs} | ${question} | ${suggested} | ${effect} |`),
    "",
    "## What the scorer does not check",
    "",
    ...NOT_CHECKED.map((text) => `- ${text}`),
    "",
    "## Questions from other sections",
    "",
    "A build can have these questions. They do not count as built, and they do not count as invented.",
    "",
    "| Question | Sections | Answered by |",
    "|---|---|---|",
    ...SUPPORTED_QUESTIONS.map(({ about, sections, answeredBy }) => `| ${about} | ${sections} | ${answeredBy ?? "No question. Assist must suggest it."} |`),
  ].join("\n")}\n`;
}
