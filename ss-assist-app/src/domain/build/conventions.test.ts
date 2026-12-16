import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONVENTIONS, conventionProblems, type Convention } from "./conventions";

const GOOD: Convention = { id: "good", rule: "A rule.", source: "James, 2026-12-16." };

// The copy to the Workers repo has no docs of this repo. The check of the doc runs only where rewrite-brief.md exists.
const DOCS = new URL("../../../../docs/", import.meta.url);
const inAssistRepo = existsSync(new URL("rewrite-brief.md", DOCS));

describe("conventionProblems", () => {
  it("accepts a source from James, from Ben, or from the reference scheme", () => {
    const records = ["James, 2026-12-16.", "Ben, 2026-12-16.", "Newsagents reference scheme: 3 of 3 pages."].map(
      (source, index) => ({ ...GOOD, id: `good-${index}`, source }),
    );
    expect(conventionProblems(records)).toEqual([]);
  });

  it.each(["", "   "])("refuses the empty source %j", (source) => {
    expect(conventionProblems([{ ...GOOD, source }])).toEqual(["good: the source is empty."]);
  });

  it.each(["the experiment", "The Experiment, 2026-11-25", "James, from the experiment"])("refuses the source %j", (source) => {
    expect(conventionProblems([{ ...GOOD, source }])).toEqual(["good: the experiment is not a source."]);
  });

  it("refuses a source that does not start with James, Ben, or the reference scheme", () => {
    expect(conventionProblems([{ ...GOOD, source: "Common practice" }])).toEqual([
      "good: the source does not start with James, Ben, or the Newsagents reference scheme.",
    ]);
  });

  it("refuses an empty rule and a repeated id", () => {
    expect(conventionProblems([GOOD, { ...GOOD, rule: " " }])).toEqual(["good: the id occurs more than once.", "good: the rule is empty."]);
  });
});

describe("CONVENTIONS", () => {
  it("has records, and each one has a rule and a permitted source", () => {
    expect(CONVENTIONS.length).toBeGreaterThan(0);
    expect(conventionProblems(CONVENTIONS)).toEqual([]);
  });

  it.skipIf(!inAssistRepo)("has the same ids as docs/acturis-conventions.md, in the same order", () => {
    const doc = readFileSync(new URL("acturis-conventions.md", DOCS), "utf8");
    const ids = [...doc.matchAll(/^### `([^`]+)`$/gm)].map((match) => match[1]);
    expect(ids).toEqual(CONVENTIONS.map((convention) => convention.id));
  });
});
