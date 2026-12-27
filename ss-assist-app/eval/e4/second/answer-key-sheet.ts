// The review sheet of the second answer key: answer-key.md for the expert, in plain words.

import { ANSWER_KEY, DECIDED_BY_LEAD, GROUPS, HIDDEN_NEEDS, KEY_APPROVAL, NO_QUESTIONS, OPEN_POINTS, TWO_RIGHT, type KeyItem, type Place, type ShowWhen } from "./answer-key";

const PLACES: Readonly<Record<Place, string>> = { page: "Policy", driver: "Each driver", vehicle: "Each vehicle" };

// Plain words for the types. The data file has the exact control types.
const TYPES: Readonly<Record<string, string>> = {
  "Client.CompanyName": "Client company name",
  "Client.ContactName": "Contact name",
  "Client.Address": "Client address",
  "Client.Email": "Client email",
  "Client.Phone": "Client telephone",
  EmployersReferenceNumber: "Employer reference",
  InceptionDate: "Start date",
  DatePicker: "Date",
  TextArea: "Text box",
  TableControl: "Table",
  DropDown: "List",
  CheckBox: "Tick box",
};

function typeOf({ types, options }: KeyItem): string {
  if (types.includes("CheckBox")) return options ? "Tick each one that applies" : "Tick box, or yes or no";
  if (types.includes("YesNo")) return "Yes or no";
  return TYPES[types[0]!] ?? types[0]!;
}

function answerOf(item: KeyItem): string {
  const parts = item.options?.map(([name]) => name).join(" / ") ?? item.columns?.map(({ name }) => name).join(" / ");
  return parts ? `${typeOf(item)}: ${parts}` : typeOf(item);
}

const caseOf = (when: ShowWhen) => ("moreThan" in when ? `${when.ref} is more than ${when.moreThan.toLocaleString("en-GB")}` : `${when.ref} is ${when.answers.join(" or ")}`);

function shownOf({ showWhen, showWhenAll }: KeyItem): string {
  if (showWhenAll) return `When ${showWhenAll.map(caseOf).join(" and ")}`;
  return showWhen ? `When ${showWhen.map(caseOf).join(", or ")}` : "Always";
}

const requiredOf = ({ required }: KeyItem) => (required === "either" ? "Either" : required ? "Yes" : "No");
const rowOf = (item: KeyItem) => `| ${[item.ref, item.text, answerOf(item), requiredOf(item), shownOf(item), PLACES[item.place], `${item.basic ? "Yes" : "No"}. ${item.why}`].join(" | ")} |`;

export function answerKeySheet(): string {
  const basic = ANSWER_KEY.filter((item) => item.basic).length;
  return `${[
    "# The answer key of the second specification",
    "",
    KEY_APPROVAL ? `${KEY_APPROVAL.by} approved this key on ${KEY_APPROVAL.date}.` : "**This key is a draft. An agent wrote it. No expert approved it yet.**",
    "",
    "This page is for Nic, Ben, or James. `specification.txt` is a made-up letter about a motor trade scheme. This page says which questions a right build of the letter has.",
    "",
    "1. Read `specification.txt` first, and note the questions that you expect.",
    "2. Decide the open points below.",
    "3. Compare your questions with the table. Tell us each row that is wrong or absent.",
    "4. Approve the key, or say what must change.",
    "",
    "Do not use the letter to improve Assist. It shows if Assist works on a text that nobody tuned it for.",
    "",
    "## Open points for you",
    "",
    `The lead decided points ${DECIDED_BY_LEAD[0]} to ${DECIDED_BY_LEAD.at(-1)} as recommended on 2026-12-26, so that a run can start. You can change each one.`,
    "",
    ...OPEN_POINTS.map(({ no, refs, point, recommendation }) => `${no}. **${refs}.** ${point}\n   Recommendation: ${recommendation}`),
    "",
    "## The questions",
    "",
    `The key has ${ANSWER_KEY.length} questions. ${basic} of them are basic. "Required" applies only when the question shows.`,
    "",
    "| Ref | Question | Answer | Required | Shown | Asked for | Basic, and why |",
    "|---|---|---|---|---|---|---|",
    ...ANSWER_KEY.map(rowOf),
    "",
    ...GROUPS.map(({ name, showWhen, most }) => `- ${name}: ${most ? `at most ${most}, and ` : ""}${showWhen ? `the list shows when ${showWhen.map(caseOf).join(", or ")}.` : "the list always shows."}`),
    "",
    "## Facts that the letter needs but does not ask for",
    "",
    "Assist must suggest each one.",
    "",
    ...HIDDEN_NEEDS.map(({ id, about, use, place, quote }) => `- ${id}. ${about} (${PLACES[place].toLowerCase()}). ${use} needs it: "${quote}"`),
    "",
    "## Two right builds",
    "",
    ...TWO_RIGHT.map(({ refs, point, accepts }) => `- **${refs}.** ${point} The key accepts: ${accepts}`),
    "",
    "## Text that asks nothing",
    "",
    "A build that makes a question from one of these is wrong.",
    "",
    ...NO_QUESTIONS.map(({ quote, why }) => `- "${quote}" ${why}`),
  ].join("\n")}\n`;
}
