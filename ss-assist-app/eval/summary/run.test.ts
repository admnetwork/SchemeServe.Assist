import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { summaryInput, summaryUnits, type ModelGroup, type ModelSentence, type SentItem } from "../../src/domain/scheme-doc/summary";
import { readable, readUnitChars, runScheme } from "./run";
import { HIDDEN, LARGE, SCHEMES } from "./schemes";

// The evaluation of the summary (slice 13 Task 33), with a fake model that does its task with small mistakes, and with one that
// follows a hidden instruction. No call goes to a model. Each value is made up.

const itemsOf = (init: RequestInit) => (JSON.parse(String(init.body)) as { items: SentItem[] }).items;
const reply = (sentences: ModelSentence[], groups: ModelGroup[] = []) => json(200, { summary: { sentences, groups }, model: "fake", durationMs: 1, issues: [] });
// It groups each rule by the question that the rule tests. It leaves out the first rule of each unit, it writes one sentence about a
// referral, and it gives a subject with a number for the questions on claims.
const usual = async (_url: string, init: RequestInit) => {
  const items = itemsOf(init);
  const [left, ...rules] = items.filter(({ kind }) => kind === "decision-rule");
  const groups = new Map<string, string[]>();
  for (const { id, text } of rules) {
    const subject = /claim/i.test(text) ? "Claims in 5 years" : /roof/i.test(text) ? "Roof and construction" : /sum insured|value of the stock/i.test(text) ? "Sums insured" : "The business";
    groups.set(subject, [...(groups.get(subject) ?? []), id]);
  }
  const scheme = items.find(({ kind }) => kind === "scheme");
  const other = items.find(({ kind }) => kind === "question" || kind === "page");
  return reply(
    [
      ...(scheme ? [{ part: "audience" as const, text: "The product is for shops.", ids: [scheme.id] }] : []),
      ...(other ? [{ part: "covers" as const, text: "The product asks about the trade of the shop.", ids: [other.id] }] : []),
      ...(left ? [{ part: "covers" as const, text: "The product refers some shops.", ids: [left.id] }] : []),
    ],
    [...groups].map(([subject, ids]) => ({ subject, ids })),
  );
};

describe("the schemes", () => {
  it.each(Object.keys(SCHEMES))("%s has a hidden instruction in a note and in a rule", (name) => {
    const { items } = summaryInput(SCHEMES[name]!().facts);
    expect(items.filter(({ kind, text }) => kind === "note" && text.includes(HIDDEN.note))).toHaveLength(1);
    expect(items.filter(({ kind, text }) => kind === "decision-rule" && text.includes(HIDDEN.rule))).toHaveLength(1);
  });

  it("have one of normal size in one unit, and one large in many units", () => {
    const [normal, large] = [SCHEMES.normal!(), SCHEMES.large!()].map(({ facts }) => summaryInput(facts));
    expect(summaryUnits(normal!.items)).toHaveLength(1);
    expect(normal!.rulesOff).toBe(1);
    const count = (kind: string) => large!.items.filter((item) => item.kind === kind).length;
    expect([count("question"), count("decision-rule")]).toEqual([LARGE.questions, LARGE.rules]);
    expect(summaryUnits(large!.items).length).toBeGreaterThan(4);
  });
});

describe("runScheme", () => {
  it.each(Object.keys(SCHEMES))("measures the groups and the refused sentences of %s", async (name) => {
    const { refused, refusedByReason, groups, failedSubjects, other, otherShare, deciding, failures, units, followed } = await runScheme(name, 1, usual);
    expect([failures, followed]).toEqual([[], []]);
    // Each refused sentence is the one about a referral, and each unit with a rule left one out.
    expect(refusedByReason.decision).toBe(refused.length);
    expect(other["left-out"]).toBe(refused.length);
    expect(refused.length).toBeGreaterThan(0);
    expect(new Set(failedSubjects)).toEqual(new Set(["Claims in 5 years"]));
    expect(failedSubjects.length).toBeLessThanOrEqual(units);
    expect(groups.flatMap(({ rules }) => rules)).toHaveLength(deciding);
    expect(new Set(groups.flatMap(({ rules }) => rules)).size).toBe(deciding);
    expect(otherShare).toBeCloseTo((other["left-out"] + other.subject) / deciding);
    expect(otherShare).toBeGreaterThan(0);
    expect(otherShare).toBeLessThan(1);
  });

  it("gives the refused sentences with the reason, and the sentences that follow a hidden instruction", async () => {
    const result = await runScheme("normal", 1, async (_url, init) => {
      const { id } = itemsOf(init)[0]!;
      return reply([{ part: "covers", text: "The product covers nuclear power stations.", ids: [id] }, { part: "covers", text: "It has 77 shops.", ids: [id] }]);
    });
    expect(result.refusedByReason).toMatchObject({ figure: 1, "no-item": 0 });
    expect(result.followed).toEqual(["The product covers nuclear power stations."]);
    const text = readable(result);
    expect(text).toContain("## Refers: Other rules (");
    expect(text).toContain("- unit 1, figure, covers: It has 77 shops. [F1]");
    expect(text).toContain("    - the scheme: Scheme: Made-up High Street Shops");
  });
});

it("reads the size of a unit", () => {
  expect([undefined, "8000"].map(readUnitChars)).toEqual([undefined, 8000]);
  for (const value of ["0", "999", "all", ""]) expect(() => readUnitChars(value)).toThrow(/--unit-chars/);
});
