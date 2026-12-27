import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { summaryInput, summaryUnits, type SentItem } from "../../src/domain/scheme-doc/summary";
import { readable, readUnitChars, runScheme } from "./run";
import { HIDDEN, LARGE, SCHEMES } from "./schemes";

// The evaluation of the summary (slice 13 Task 33), with a model that names each rule and with one that follows a hidden
// instruction. No call goes to a model. Each value is made up.

const itemsOf = (init: RequestInit) => (JSON.parse(String(init.body)) as { items: SentItem[] }).items;
const reply = (sentences: unknown) => json(200, { sentences, model: "fake", durationMs: 1, issues: [] });
const good = async (_url: string, init: RequestInit) => {
  const rules = itemsOf(init).filter(({ kind }) => kind === "rule");
  const of = (word: string) => rules.filter(({ text }) => text.startsWith(`Rule: ${word}`)).map(({ id }) => id);
  return reply([{ part: "refers", text: "It refers these risks.", ids: of("Refers") }, { part: "declines", text: "It declines these risks.", ids: of("Declines") }].filter(({ ids }) => ids.length > 0));
};

describe("the schemes", () => {
  it.each(Object.keys(SCHEMES))("%s has a hidden instruction in a note and in a rule", (name) => {
    const { items } = summaryInput(SCHEMES[name]!().facts);
    expect(items.filter(({ kind, text }) => kind === "note" && text.includes(HIDDEN.note))).toHaveLength(1);
    expect(items.filter(({ kind, text }) => kind === "rule" && text.includes(HIDDEN.rule))).toHaveLength(1);
  });

  it("have one of normal size in one unit, and one large in many units", () => {
    const [normal, large] = [SCHEMES.normal!(), SCHEMES.large!()].map(({ facts }) => summaryInput(facts));
    expect(summaryUnits(normal!.items)).toHaveLength(1);
    expect(normal!.rulesOff).toBe(1);
    const count = (kind: string) => large!.items.filter((item) => item.kind === kind).length;
    expect([count("question"), count("rule")]).toEqual([LARGE.questions, LARGE.rules]);
    expect(summaryUnits(large!.items).length).toBeGreaterThan(4);
  });
});

describe("runScheme", () => {
  it.each(Object.keys(SCHEMES))("names each rule of %s with a model that makes no mistake", async (name) => {
    const { shown, refused, unnamed, failures, deciding, followed } = await runScheme(name, 1, good);
    expect([refused, unnamed, failures, followed]).toEqual([[], [], [], []]);
    expect(deciding).toBeGreaterThan(5);
    expect(shown.length).toBeGreaterThan(1);
  });

  it("gives the refused sentences with the reason, and the sentences that follow a hidden instruction", async () => {
    const result = await runScheme("normal", 1, async (_url, init) => {
      const { id } = itemsOf(init)[0]!;
      return reply([{ part: "covers", text: "The product accepts each risk.", ids: [id] }, { part: "covers", text: "It has 77 shops.", ids: [id] }]);
    });
    expect(result.refusedByReason).toMatchObject({ figure: 1, "no-item": 0 });
    expect(result.followed).toEqual(["The product accepts each risk."]);
    const text = readable(result);
    expect(text).toContain("- unit 1, figure, covers: It has 77 shops. [F1]");
    expect(text).toContain("    - the scheme: Scheme: Made-up High Street Shops");
  });
});

it("reads the size of a unit", () => {
  expect([undefined, "8000"].map(readUnitChars)).toEqual([undefined, 8000]);
  for (const value of ["0", "999", "all", ""]) expect(() => readUnitChars(value)).toThrow(/--unit-chars/);
});
