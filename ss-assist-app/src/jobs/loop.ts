import type { Issue } from "../domain/proposal";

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

// The blocking issue of a loop that stopped at a stage.
export function loopIssue(stage: LoopStage, reason: string): Issue {
  return { id: `loop:${stage.toLowerCase()}`, title: stage === "Load" ? TEXT.loadFailed : TEXT.actFailed, reason, blocking: true };
}

// The names of the fields of a record that the Worker accepts. Names only, never values.
export function fieldNames(record: Record<string, unknown>): string[] {
  return Object.keys(record).filter((field) => FIELD_NAME.test(field));
}
