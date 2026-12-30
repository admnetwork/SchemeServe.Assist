import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONVENTIONS, conventionProblems, type Convention } from "./conventions";

const GOOD: Convention = { id: "good", rule: "A rule.", source: "James, 2026-12-16." };

// The copy to the Workers repo has no docs of this repo. The check of the doc runs only where rewrite-brief.md exists.
const DOCS = new URL("../../../../docs/", import.meta.url);
const inAssistRepo = existsSync(new URL("rewrite-brief.md", DOCS));

describe("conventionProblems", () => {
  it("accepts a source from James, from Nic, from Ben, or from the reference scheme", () => {
    const records = ["James, 2026-12-16.", "Nic, 2026-12-16.", "Ben, 2026-12-16.", "Newsagents reference scheme: 3 of 3 pages."].map(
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

  it("refuses a source that does not start with James, Nic, Ben, or the reference scheme", () => {
    expect(conventionProblems([{ ...GOOD, source: "Common practice" }])).toEqual([
      "good: the source does not start with James, Nic, Ben, or the Newsagents reference scheme.",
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

  describe.skipIf(!inAssistRepo)("and docs/acturis-conventions.md", () => {
    const records: readonly Convention[] = CONVENTIONS;

    it("have the same ids, in the same order", () => {
      expect(docEntries().map((entry) => entry.id)).toEqual(records.map((record) => record.id));
    });

    it("give each convention the same kind of source: James, Nic, Ben, or the reference scheme", () => {
      expect(docEntries().map(({ id, source }) => [id, source])).toEqual(records.map(({ id, source }) => [id, kindOf(source)]));
    });

    it("mark the same conventions as not confirmed, with the same open question", () => {
      expect(docEntries().map(({ id, openQuestion }) => [id, openQuestion])).toEqual(records.map(({ id, openQuestion }) => [id, openQuestion]));
    });

    it("have no convention that waits for an answer", () => {
      expect(records.filter((record) => record.openQuestion !== undefined)).toEqual([]);
    });

    it("name only conventions that exist in the table of answered questions", () => {
      const named = docAnswers();
      const ids = records.map((record) => record.id);
      expect(named.length).toBeGreaterThan(0);
      expect(named.filter((id) => !ids.includes(id))).toEqual([]);
    });
  });
});

function kindOf(source: string): string | undefined {
  return /^(James|Nic|Ben|Newsagents reference scheme)\b/.exec(source)?.[1];
}

function readDoc(): string {
  return readFileSync(new URL("acturis-conventions.md", DOCS), "utf8");
}

// The entries of the doc: each "### `id`" heading, with its "- Source:" line and its "- Not confirmed:" line.
function docEntries() {
  return readDoc()
    .split(/^(?=##+ )/m)
    .flatMap((section) => {
      const id = /^### `([^`]+)`$/m.exec(section)?.[1];
      if (id === undefined) return [];
      const question = /^- Not confirmed: .*\[question (\d+)\]/m.exec(section)?.[1];
      return [
        {
          id,
          source: kindOf(/^- Source: (.*)$/m.exec(section)?.[1] ?? ""),
          openQuestion: question === undefined ? undefined : Number(question),
        },
      ];
    });
}

// The convention ids in the last column of the table under "## Answered questions".
function docAnswers(): string[] {
  const section = readDoc().split(/^(?=## )/m).find((part) => part.startsWith("## Answered questions\n")) ?? "";
  return [...section.matchAll(/^\| \d+ \|.*\| ([^|]+) \|$/gm)].flatMap((match) => [...match[1].matchAll(/`([^`]+)`/g)].map((id) => id[1]));
}
