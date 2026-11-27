import type { EnvironmentName } from "../environments";
import type { Source } from "../proposal";

// A broker submission as Assist reads it in the browser. Phase 1 of slice 5 takes a .txt or .md file, or pasted text.
// PDF and DOCX come in phase 6. The text stays in React state only. It never goes into a Source, a log line, or
// browser storage. A Source of a submission holds its name and its count of characters only.

export type SubmissionKind = "text" | "markdown" | "pasted";

export type Submission = { name: string; kind: SubmissionKind; text: string; characters: number };

export type SubmissionRefusal = "kind" | "empty" | "too-long";

export type SubmissionResult = { ok: true; submission: Submission } | { ok: false; reason: SubmissionRefusal };

// The character limit of one submission. The synthetic property owners submission of the spec has about 50,000
// characters. Task 9 sets the limit of the submission field of the act route, under the model's window. This limit
// must stay at or under that one.
export const SUBMISSION_MAX_CHARACTERS = 200_000;

// UTF-8 uses at most 4 bytes for one character.
const MAX_BYTES_PER_CHARACTER = 4;

const PASTED_NAME = "Pasted text";

// The kind of a file by its extension, or null for a kind that phase 1 does not take.
export function submissionKind(name: string): Exclude<SubmissionKind, "pasted"> | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".md")) return "markdown";
  return null;
}

// True when a file has more bytes than a text at the limit can have. Assist then does not read the file.
export function tooLargeToRead(bytes: number): boolean {
  return bytes > SUBMISSION_MAX_CHARACTERS * MAX_BYTES_PER_CHARACTER;
}

// The count of characters as a person counts them: a character outside the basic plane counts once.
function characterCount(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

function checked(name: string, kind: SubmissionKind, text: string): SubmissionResult {
  if (text.trim() === "") return { ok: false, reason: "empty" };
  const characters = characterCount(text);
  if (characters > SUBMISSION_MAX_CHARACTERS) return { ok: false, reason: "too-long" };
  return { ok: true, submission: { name, kind, text, characters } };
}

// The submission of a file and its text.
export function readSubmission(name: string, text: string): SubmissionResult {
  const kind = submissionKind(name);
  if (kind === null) return { ok: false, reason: "kind" };
  return checked(name, kind, text);
}

// The submission of pasted text.
export function pastedSubmission(text: string): SubmissionResult {
  return checked(PASTED_NAME, "pasted", text);
}

export const SUBMISSION_SOURCE_ID = "submission";

// The Source of a submission for part 1 Context: its name and its count of characters. Never its text.
export function submissionSource(submission: Submission, environment: EnvironmentName, readAt: string): Source {
  return {
    id: SUBMISSION_SOURCE_ID,
    name: submission.name,
    environment,
    path: submission.kind === "pasted" ? "(pasted text)" : "(local file)",
    readAt,
    size: { characters: submission.characters },
  };
}
