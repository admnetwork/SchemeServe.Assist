import { describe, expect, it } from "vitest";
import { CHAT_ERROR_KINDS } from "../domain/chat/stream";
import { errorCodeOf } from "../domain/session-log/log";

// Each error code of the Worker is in the list of the session log (slice 13 Task 21). A code that is not there shows as
// "other", so the log does not say what failed. Add a new code to ERROR_CODES in src/domain/session-log/log.ts.

const files = import.meta.glob<string>(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true });
const sources = Object.entries(files).filter(([file]) => !file.includes(".test."));

// The forms that give a code to the browser: {error: "code"}, a refusal with a status and a code, a status table, and the
// kinds of a model error.
const FORMS = [/\berror: "([^"]+)"/g, /\b\w+\(\s*\d{3},\s*"([^"]+)"/g];

function codesOf(source: string): string[] {
  const codes = FORMS.flatMap((form) => [...source.matchAll(form)].map(([, code]) => code));
  const kinds = /type ModelErrorKind = ([^;]+);/.exec(source)?.[1] ?? "";
  const table = /const REFUSAL_STATUS = \{([^}]+)\}/.exec(source)?.[1] ?? "";
  return [...codes, ...[...kinds.matchAll(/"([^"]+)"/g)].map(([, code]) => code), ...[...table.matchAll(/(\w+):/g)].map(([, code]) => code)];
}

const codes = [...new Set([...sources.flatMap(([, source]) => codesOf(source)), ...CHAT_ERROR_KINDS])].sort();

describe("the error codes of the Worker", () => {
  it("finds the codes of each form", () => {
    expect(codes).toEqual(expect.arrayContaining(["invalid_proposal", "access_unavailable", "unauthenticated", "too_long", "unsupported_type", "no-binding", "time-limit"]));
    expect(codes.length).toBeGreaterThan(30);
  });

  it.each(codes)("knows %s in the session log", (code) => {
    expect(errorCodeOf(code)).toBe(code);
  });
});
