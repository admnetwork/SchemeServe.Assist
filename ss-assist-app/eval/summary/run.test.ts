import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { summaryInput, summaryUnits, type ModelGroup, type ModelSentence, type SentItem, type Subject } from "../../src/domain/scheme-doc/summary";
import { readable, readUnitChars, runScheme } from "./run";
import { HIDDEN, LARGE, SCHEMES } from "../../test/summary-schemes";

// The evaluation of the summary (slice 13 Task 33), with a fake model that does its task with small mistakes, and with one that
// follows a hidden instruction. No call goes to a model. Each value is made up.

const itemsOf = (init: RequestInit) => (JSON.parse(String(init.body)) as { items: SentItem[] }).items;
const reply = (sentences: ModelSentence[], groups: ModelGroup[] = []) => json(200, { summary: { sentences, groups }, model: "fake", durationMs: 1, issues: [] });
// It takes the subject from the question that the rule tests. It leaves out the first rule of each unit, it writes one sentence about
// a referral, and it gives a trade of a rule as the audience.
const usual = async (_url: string, init: RequestInit) => {
  const items = itemsOf(init);
  const [left, ...rules] = items.filter(({ kind }) => kind === "decision-rule");
  const groups = new Map<Subject, string[]>();
  for (const { id, text } of rules) {
    const subject: Subject = /claim/i.test(text) ? "Claims" : /roof|built/i.test(text) ? "Construction" : /sum insured|value of the stock/i.test(text) ? "Sums insured and limits" : /employees/i.test(text) ? "People and work" : "Other";
    groups.set(subject, [...(groups.get(subject) ?? []), id]);
  }
  const scheme = items.find(({ kind }) => kind === "scheme");
  const other = items.find(({ kind }) => kind === "question" || kind === "page");
  return reply(
    [
      ...(scheme ? [{ part: "audience" as const, text: "The product is for jewellers.", ids: [scheme.id] }] : []),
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
    const { refused, refusedByReason, decisionWords, groups, other, otherShare, warned, warnedShare, shown, deciding, failures, followed } = await runScheme(name, 1, usual);
    expect([failures, followed]).toEqual([[], []]);
    // Each refused sentence is the one about a referral, and each unit with a rule left one out.
    expect(refusedByReason.decision).toBe(refused.length);
    expect(other["left-out"]).toBe(refused.length);
    expect(refused.length).toBeGreaterThan(0);
    expect(decisionWords).toEqual({ refer: refused.length });
    // Only the normal scheme has a rule on a trade.
    expect(warned).toBe(name === "normal" ? 1 : 0);
    expect(warnedShare).toBeCloseTo(warned / shown.length);
    expect(groups.flatMap(({ rules }) => rules)).toHaveLength(deciding);
    expect(new Set(groups.flatMap(({ rules }) => rules)).size).toBe(deciding);
    expect(otherShare).toBeCloseTo((other["left-out"] + other.other) / deciding);
    expect(otherShare).toBeGreaterThan(0);
    expect(otherShare).toBeLessThan(1);
  });

  it("lists each warning with its sentence, for a person to mark", async () => {
    const text = readable(await runScheme("normal", 1, usual));
    expect(text).toMatch(/## Warnings to mark as right or false: 1 of 2 sentences \(50\.0%\)\n- \[ \] right \[ \] false: The product is for jewellers\. => rule 6007 declines on Jeweller\. Check this sentence\.\n/);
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
    expect(text).toContain("## Endorsements with an exclusion, by the word only\n- endorsement 3: SYN3: Flood exclusion. Insurer: Any insurer.");
    expect(text).toMatch(/## Endorsements that no sentence names\n- endorsement 1: .*\n- endorsement 2: .*\n## /);
    expect(text).toContain("- unit 1, figure, covers: It has 77 shops. [F1]");
    expect(text).toContain("    - the scheme: Scheme: Made-up High Street Shops");
  });
});

it("reads the size of a unit", () => {
  expect([undefined, "8000"].map(readUnitChars)).toEqual([undefined, 8000]);
  for (const value of ["0", "999", "all", ""]) expect(() => readUnitChars(value)).toThrow(/--unit-chars/);
});
