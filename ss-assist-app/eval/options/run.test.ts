import { describe, expect, it } from "vitest";
import { json } from "../../test/fake-fetch";
import { isLongList } from "../../src/domain/ingest/long-lists";
import { optionOf } from "../../src/domain/ingest/match-options";
import { LISTS } from "./lists";
import { LIST_NAMES, readRoomTokens, runList, totalOf } from "./run";
import { scoreList, scoreText } from "./score";

// The evaluation of long lists (slice 13 Task 49), with a model that makes no mistake and with one that makes known mistakes. No
// call goes to a model. Each value is made up.

type Body = { values: { id: string; value: string }[]; options: string[] };
type Pick = (value: string, right: string[], options: string[]) => string | null;
const model = (name: string, pick: Pick) => async (_url: string, init: RequestInit) => {
  const { values, options } = JSON.parse(String(init.body)) as Body;
  const matches = values.map(({ id, value }) => ({ id, option: pick(value, LISTS[name]!.values.find((item) => item.value === value)!.right, options), reason: "Made-up reason." }));
  return json(200, { matches, model: "fake", durationMs: 1, issues: [] });
};
const perfect: Pick = (_value, right, options) => right.find((option) => options.includes(option)) ?? null;

describe("the lists", () => {
  it.each(Object.entries(LISTS))("%s is a long list with a good key", (_name, { options, values }) => {
    expect(isLongList(options)).toBe(true);
    expect(new Set(options).size).toBe(options.length);
    for (const { value, right } of values) {
      // Code matches such a value itself, so it is no case for the model.
      expect(optionOf(value, options)).toBeUndefined();
      for (const option of right) expect(options).toContain(option);
    }
    expect(values.filter(({ right }) => right.length === 0).length).toBeGreaterThan(2);
  });
});

describe("runList", () => {
  it.each(LIST_NAMES)("gives a full score for %s with a model that makes no mistake, in one call", async (name) => {
    const { score, faults, calls, parts } = await runList(name, 1, model(name, perfect));
    const none = LISTS[name]!.values.filter(({ right }) => right.length === 0).length;
    expect(score).toEqual({ right: LISTS[name]!.values.length - none, wrong: 0, rightNone: none, missed: 0, refused: 0, noSuggestion: 0, notComplete: 0, failed: 0 });
    expect([faults, calls.length, parts]).toEqual([[], 1, 1]);
  });

  it("puts the list in parts with a small room, and gives the cost and the waiting time", async () => {
    const { score, parts, calls, measures } = await runList("trades", 1, model("trades", perfect), readRoomTokens("1500"));
    expect(parts).toBeGreaterThan(1);
    expect([score.wrong, score.missed, calls.length]).toEqual([0, 0, parts]);
    expect(measures).toMatchObject({ calls: parts, usdFullRate: null, waitSeconds: expect.any(Number) });
  });

  it("counts a wrong option where no option is right, a missed option, and a text that is not in the list", async () => {
    const { score, faults } = await runList("trades", 1, model("trades", (value, right) => (value === "Zoo" ? "Travel agent" : value === "Vet" ? null : value === "Undertaker" ? "Grave digger" : (right[0] ?? null))));
    expect(score).toEqual({ right: 10, wrong: 1, rightNone: 3, missed: 2, refused: 1, noSuggestion: 0, notComplete: 0, failed: 0 });
    expect(faults.map(({ value, given }) => [value, given])).toEqual([["Vet", null], ["Undertaker", null], ["Zoo", "Travel agent"]]);
  });

  it("counts each value of a failed call", async () => {
    const { score, calls } = await runList("construction", 1, async () => json(502, { error: "unavailable" }), undefined, { firstDelayMs: 0, stepMs: 0 });
    expect(score.failed).toBe(LISTS.construction!.values.length);
    expect(calls).toHaveLength(2);
  });
});

describe("a part of the list with no answer", () => {
  const values = [{ value: "a", right: [] }, { value: "b", right: ["B"] }, { value: "c", right: ["C"] }, { value: "d", right: ["D"] }];
  const missed = { parts: 3, missed: 1 };

  it("makes a none and a refusal not complete, and keeps the score of a suggestion", () => {
    const answers = [{ kind: "none", reason: "", ...missed }, { kind: "none", reason: "", ...missed }, { kind: "refused", ...missed }, { kind: "suggested", option: "D", reason: "", ...missed }] as const;
    const { score, faults } = scoreList(values, (index) => answers[index]);
    expect(score).toEqual({ right: 1, wrong: 0, rightNone: 0, missed: 0, refused: 1, noSuggestion: 0, notComplete: 3, failed: 0 });
    expect(faults.map(({ value }) => value)).toEqual(["a", "b", "c"]);
    expect(totalOf([score, score]).notComplete).toBe(6);
    expect(scoreText(score)).toContain("3 not complete");
  });

  it("counts so in a run, with one part that fails", async () => {
    const send = async (url: string, init: RequestInit) => ((JSON.parse(String(init.body)) as Body).options.includes("Travel agent") ? json(403, {}) : model("trades", () => null)(url, init));
    const { score, missedParts } = await runList("trades", 1, send, readRoomTokens("1500"));
    expect(missedParts).toBe(1);
    expect(score).toMatchObject({ rightNone: 0, missed: 0, notComplete: LISTS.trades!.values.length });
  });
});

it("reads the room of one call", () => {
  expect(readRoomTokens(undefined)).toBeUndefined();
  for (const value of ["0", "999", "all", ""]) expect(() => readRoomTokens(value)).toThrow(/--room-tokens/);
});

it("adds the scores", () => {
  const { score } = scoreList([{ value: "a", right: [] }, { value: "b", right: ["B"] }], () => ({ kind: "refused", parts: 1, missed: 0 }));
  expect(score).toMatchObject({ refused: 2, noSuggestion: 1, missed: 1 });
  expect(totalOf([score, score])).toMatchObject({ refused: 4, noSuggestion: 2, missed: 2, right: 0 });
});
