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
    expect({ right, changed, open }).toEqual({ right: 356, changed: 33, open: [] });
  });

  it("changes each submission, and keeps its lines", () => {
    expect(scores.filter(({ made }) => made.copy.text === made.original || made.copy.text.split("\n").length !== made.original.split("\n").length).map(({ id }) => id)).toEqual([]);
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
