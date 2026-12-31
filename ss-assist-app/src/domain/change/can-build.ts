import { ADD_INSURER_AVAILABLE } from "./add-insurer-available";
import type { OneChange } from "./one-change";

// What Assist can build from words (slice 13 Task 16). The texts of the chat come from this table, so they follow the code. A
// new operation does not compile without its words. When a slice adds an operation for a rule, its part goes out of the list of
// the parts with no change.

const PARTS = ["question", "page", "risk group", "insurer", "rule", "endorsement", "lookup", "rating", "document"] as const;
export type SchemePart = (typeof PARTS)[number];

type Can = Readonly<{ part: SchemePart; text: string }>;

// null: the operation changes nothing, Assist always blocks it, or another operation has its words.
export const CAN_BUILD: Readonly<Record<OneChange["op"], Can | null>> = {
  "add-question": { part: "question", text: "add a question" },
  "update-question": { part: "question", text: "change a question" },
  "remove-question": { part: "question", text: "remove a question" },
  "add-option": { part: "question", text: "add an option to a question" },
  "update-option": { part: "question", text: "change an option" },
  "update-column": { part: "question", text: "change a column of a table" },
  "add-page": { part: "page", text: "add a page" },
  "risk-group.set-insurer": { part: "risk group", text: "set the insurer of a risk group" },
  "scheme.add-insurer": ADD_INSURER_AVAILABLE ? { part: "insurer", text: "add an insurer of the account to the scheme" } : null,
  "change-system-id": { part: "question", text: "change a system id" },
  "change-system-ids": null,
  "risk-group.clear-insurer": null,
  duplicate: null,
  "not-scheme-edit": null,
};

const CAN = Object.values(CAN_BUILD).filter((can) => can !== null);

// A change of a system id also updates the places that name it, such as a rule. It is not a change of the rule by itself.
export const PARTS_WITH_NO_CHANGE: readonly SchemePart[] = PARTS.filter((part) => !CAN.some((can) => can.part === part));

const list = (texts: readonly string[], word: string): string => (texts.length < 3 ? texts.join(` ${word} `) : `${texts.slice(0, -1).join(", ")}, ${word} ${texts[texts.length - 1]}`);

export const canBuildText = (): string => list(CAN.map(({ text }) => text), "or");

// "a rule, an endorsement, or a lookup". Assist can set an insurer on a risk group, so the text for an insurer says which act is not there.
const nounOf = (part: SchemePart): string => (part === "insurer" ? "a new insurer on the scheme" : `${/^[aeiou]/.test(part) ? "an" : "a"} ${part}`);
export const cannotBuildText = (): string => list(PARTS_WITH_NO_CHANGE.map(nounOf), "or");

// Empty when Assist can add an insurer.
export const NO_INSURER_ADD = ADD_INSURER_AVAILABLE
  ? ""
  : "Assist cannot add an insurer to a scheme yet, because SchemeServe cannot do that for Assist. The person adds the insurer in SchemeServe, outside Assist. Then Assist can set it as the insurer of a risk group.";

// The rules view filters, compares, and tests rules, and writes nothing. The result of a tool has only this text.
export const NO_RULE_CONTROL_SHORT = "Nobody can build or edit a rule, or switch a rule on or off, from words or in the rules view of Assist. The person does that in SchemeServe, outside Assist.";

export const SYSTEM_ID_RULES =
  "A change of a system id updates only the test values of rules that hold the old system id. A rule that names the question or the column in another part blocks the change, and the person must change that rule in SchemeServe first.";

// Two other functions write rules after a Confirm. An import adds the rules of a bundle to a new or an existing scheme. A change of a system id
// writes the test values of conditions (jobs/scheme/rule-step.ts). A reference in a rule parameter, such as QuestionName, blocks that change (ruleIssues in
// jobs/scheme/system-id-outside-issues.ts). The system text has all of this.
export const NO_RULE_CONTROL = `${NO_RULE_CONTROL_SHORT} Two other functions write rules. "Import a bundle" can add the rules of a bundle to a new or an existing scheme. ${SYSTEM_ID_RULES}`;
