import { describe, expect, it } from "vitest";
import { loadE3 } from "../runner";
import { cleanCase, cleanRun, perfectAnswers } from "./clean";

// The restore step on the nine submissions of E3 (slice 13 Task 44), with no model. All data is made up.
const { cases, submissions } = loadE3();
const scores = cases.cases.map((item) => ({ id: item.id, made: cleanCase(item, submissions.get(item.submission)!), item })).map(({ id, made, item }) => ({ id, made, ...perfectAnswers(item, made) }));

describe("a clean copy of each E3 submission", () => {
  it("gives no wrong answer when the model makes no mistake", () => {
    expect(scores.flatMap(({ id, wrong }) => wrong.map((text) => `${id} ${text}`))).toEqual([]);
  });

  it("leaves few answers open", () => {
    const right = scores.reduce((sum, one) => sum + one.right, 0);
    const changed = scores.reduce((sum, one) => sum + one.changed, 0);
    const open = scores.flatMap((one) => one.open.map((label) => `${one.id} ${label}`));
    // Each open answer is a number that its quote does not hold: a limit of 0 for "Not required", a band, and two calculations.
    const calculated = ["e3-s1 Employers liability", "e3-s2 Employers liability", "e3-s3 Employers liability", "e3-s3 Number of tenancy agreements", "e3-s5 Employers liability", "e3-s9 Loss of rent sum insured", "e3-s9 Wageroll, property maintenance"];
    expect({ right, changed, open }).toEqual({ right: 349, changed: 22, open: calculated });
  });

  it("changes each submission, and keeps its lines", () => {
    expect(scores.filter(({ made }) => made.copy.text === made.original || made.copy.text.split("\n").length !== made.original.split("\n").length).map(({ id }) => id)).toEqual([]);
  });

  it("takes no Yes or No, and no normal word of the submission, as a name", () => {
    const wrong = scores.flatMap(({ id, made: { original, copy } }) => {
      const normal = new Set(original.match(/(?<![\p{L}@.-])\p{Ll}+(?![\p{L}@])/gu));
      return copy.edits.flatMap(({ start, end }, index) => {
        const text = original.slice(start, end);
        // A word of a company, such as Property, is also a normal word. It changes only beside another word of the name.
        const isBeside = [copy.edits[index - 1], copy.edits[index + 1]].some((other) => other !== undefined && Math.min(Math.abs(other.start - end), Math.abs(start - other.end)) <= 3);
        return /^(?:yes|no|none|n\/a|unknown)$/i.test(text) || (normal.has(text.toLowerCase()) && !isBeside) ? [`${id} ${text}`] : [];
      });
    });
    expect(wrong).toEqual([]);
  });

  it("gives the scorer an open question for an answer that code cannot put back", () => {
    const run = cleanRun(cases, submissions);
    const [item] = cases.cases;
    const [quote] = run.texts.get(item!.submission)!.split("\n").filter((line) => line.includes("@"));
    const mapping = run.restore(item!.id, {
      facts: [{ id: "fact-1", topic: "submission", label: "Email", value: quote!, source: "submission", quote: quote! }],
      dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "X" }, value: "no such text" }],
    });
    expect(mapping.dispositions[0]!.state).toBe("needs clarification");
    expect(run.open.get(item!.id)).toBe(1);
  });
});
