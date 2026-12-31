import type { QuestionSetVersion } from "../client/schemes";
import type { Issue, Method } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";

// The parts of a request loop that a job and the loop of the page share: the open scheme, the stage, and the issue of a stop.

// A field with another name stays out of the summary of a read.
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/;

const TEXT = {
  loadFailed: "Load failed",
  actFailed: "Act failed",
} as const;

export type LoopStage = "Load" | "Act";

// The open scheme of an open-scheme proposal, or of the open that a scheme edit used. insurerIds holds the insurers list of the scheme record
// (SchemesApi/Models/Schemes/Scheme.cs:104), or null when the record has no valid list. Ids only, no names.
// openId is the id of the open-scheme proposal. Each open gives a new id, so the rules view reads the rules again.
// renewable is the Renewable flag of the scheme record (SchemesApi/Models/Schemes/Scheme.cs:75), or null when the record
// has no boolean flag. A ref with no renewable field is the same as null (slice 5 Task 17). hidden is the Disabled flag
// of the scheme record (slice 15 Task 14), or null when it is not a boolean.
export type OpenSchemeRef = { schemeId: number; name: string; insurerIds: readonly number[] | null; openId: string; renewable?: boolean | null; hidden?: boolean | null; otherAccount?: boolean };

// The state of the last open. The chip shows "Not opened" after a failure.
export type OpenStatus = "opening" | "opened" | "failed";

// The question set of the last open. Another part, such as the answers of a case, uses it so that it does not read
// the same set again.
// - set is the parsed set, or null when the set did not parse or the read failed.
// - failure is the reason of a failed read of the set, in plain words, such as "SchemeServe returned status 403.".
//   It is undefined when Assist read the set, or did not send the read of the set.
export type OpenedSet = { schemeId: number; version: QuestionSetVersion; set: QuestionSet | null; failure?: string };

// Adds a line to the conversation. proposalId links it to a proposal. quote holds words of the model.
export type Say = (speaker: "you" | "assist", text: string, proposalId?: string, method?: Method, quote?: string) => void;

// What the person must see above Confirm: the messages of the person that made the change, and each source with personal data
// that the chat used in the conversation. answered is the reply of the chat with the question that the last message answers.
// notNamed has the title of each page that gets a new question, and that these texts do not name. kind is absent for a scheme edit.
export type FromChat = Readonly<{ words: readonly string[]; answered?: string; notNamed?: readonly string[]; used: readonly ("case" | "submission")[]; kind?: "status" }>;

// The blocking issue of a loop that stopped at a stage.
export function loopIssue(stage: LoopStage, reason: string): Issue {
  return { id: `loop:${stage.toLowerCase()}`, title: stage === "Load" ? TEXT.loadFailed : TEXT.actFailed, reason, blocking: true };
}

// The names of the fields of a record that the Worker accepts. Names only, never values.
export function fieldNames(record: Record<string, unknown>): string[] {
  return Object.keys(record).filter((field) => FIELD_NAME.test(field));
}
