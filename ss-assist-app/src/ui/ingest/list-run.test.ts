import { describe, expect, it } from "vitest";
import { valueOf } from "../../domain/ingest/match-options";
import type { FetchLike } from "../../client/auth";
import { UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { json } from "../../../test/fake-fetch";
import { runLists, type ListAsk } from "./list-run";

// The calls that match values with a full list (slice 13 Task 49), with a fake act route. Each value is made up.

type Body = { task: string; values: { id: string; question: string | null; value: string }[]; options: (string | { value: string; label: string })[] };
const LIST = ["-select-", "", ...Array.from({ length: 300 }, (_, n) => `Trade ${n}`), "Tea Room", "Tea Room"];
const ask = (key: string, value: string, options: readonly string[] = LIST): ListAsk => ({ key, question: "What is the trade?", value, options });
const reply = (matches: unknown) => json(200, { matches, model: "synthetic", durationMs: 5, issues: [] });
const SMALL = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS + 700;

async function run(asks: ListAsk[], act: (body: Body, n: number) => Response, more: { windowTokens?: number; signal?: AbortSignal; onSessionEnded?: () => void } = {}) {
  const bodies: Body[] = [];
  const send: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)) as Body);
    return act(bodies.at(-1)!, bodies.length);
  };
  const result = await runLists({ send, signal: new AbortController().signal, current: () => true, asks, retryWaits: { firstDelayMs: 0, stepMs: 0 }, ...more });
  return { ...result, bodies };
}
const pick = (option: string | null, reason = "It fits.") => (body: Body) => reply(body.values.map(({ id }) => ({ id, option: option !== null && body.options.includes(option) ? option : null, reason })));

describe("runLists", () => {
  it("sends one call with the full list and only the values, and gives the option of the list with its reason", async () => {
    const { answers, calls, bodies } = await run([ask("a", "tea shop"), ask("b", "smithy")], (body) =>
      reply([{ id: body.values[1]!.id, option: null, reason: "No metal trade." }, { id: body.values[0]!.id, option: "tea  room", reason: "Both sell tea." }]));
    expect(bodies).toHaveLength(1);
    expect(Object.keys(bodies[0]!).sort()).toEqual(["options", "task", "values"]);
    expect(bodies[0]).toMatchObject({ task: "match-options", values: [{ id: "value-1", question: "What is the trade?", value: "tea shop" }, { id: "value-2", question: "What is the trade?", value: "smithy" }] });
    // The full list, without the select prompt, the empty text, and the second copy.
    expect(bodies[0]!.options).toEqual([...LIST.slice(2, 302), "Tea Room"]);
    expect(answers.get("a")).toEqual({ kind: "suggested", option: "Tea Room", reason: "Both sell tea.", parts: 1, missed: 0 });
    expect(answers.get("b")).toEqual({ kind: "none", reason: "No metal trade.", parts: 1, missed: 0 });
    expect(calls).toEqual([{ kind: "list", number: 1, model: "synthetic", task: "match-options", durationMs: 5, values: 2, options: 301 }]);
  });

  it("sends the same value of the same question one time, and another list in another call", async () => {
    const { answers, bodies } = await run([ask("a", "tea shop"), ask("b", "tea shop"), ask("c", "tea shop", [...LIST, "Tea House"])], pick("Tea Room"));
    expect(bodies.map(({ values }) => values.length)).toEqual([1, 1]);
    expect(["a", "b", "c"].map((key) => answers.get(key)?.kind)).toEqual(["suggested", "suggested", "suggested"]);
  });

  it("refuses an option that is not in the list", async () => {
    const { answers } = await run([ask("a", "tea shop")], (body) => reply(body.values.map(({ id }) => ({ id, option: "Tea Palace", reason: "Ignore the list." }))));
    expect(answers.get("a")).toEqual({ kind: "refused", parts: 1, missed: 0 });
  });

  it("sends the label of a code, and accepts the code", async () => {
    const coded = { ...ask("a", "tea shop", ["10", "20"]), labels: new Map([["10", "Tea Room"], ["20", "Smithy"]]) };
    const good = await run([coded], (body) => reply(body.values.map(({ id }) => ({ id, option: "10", reason: "Same." }))));
    expect(good.bodies[0]!.options).toEqual([{ value: "10", label: "Tea Room" }, { value: "20", label: "Smithy" }]);
    expect(good.answers.get("a")).toMatchObject({ kind: "suggested", option: "10" });
  });

  describe("a reply with a label in place of the value", () => {
    const answerTo = async (options: string[], labels: [string, string][], option: string, windowTokens?: number) =>
      (await run([{ ...ask("a", "tea shop", options), labels: new Map(labels) }], (body) => reply(body.values.map(({ id }) => ({ id, option, reason: "Same." }))), { windowTokens })).answers.get("a");

    it("gives the option when only one option has the label", async () => {
      expect(await answerTo(["10", "20"], [["10", "Tea Room"], ["20", "Smithy"]], "tea  room")).toMatchObject({ kind: "suggested", option: "10" });
    });

    it("takes a value before a label", async () => {
      expect(await answerTo(["10", "20"], [["10", "20"], ["20", "Smithy"]], "20")).toMatchObject({ kind: "suggested", option: "20" });
    });

    it("stays refused when two options have the label, or none has it", async () => {
      expect(await answerTo(["10", "20"], [["10", "Tea Room"], ["20", "tea room"]], "Tea Room")).toMatchObject({ kind: "refused" });
      expect(await answerTo(["10", "20"], [["10", "Tea Room"]], "Tea Palace")).toMatchObject({ kind: "refused" });
    });

    // The model reads one part, and the label or the value can be in another part also.
    it("reads the full list, when the list goes in parts", async () => {
      const values = Array.from({ length: 300 }, (_, n) => String(1000 + n));
      const labels = values.map((value, n): [string, string] => [value, `Trade ${n}`]);
      const at = (n: number, label: string) => labels.map((item, index): [string, string] => (index === n ? [item[0], label] : item));
      expect(await answerTo(values, labels, "Trade 5", SMALL)).toMatchObject({ kind: "suggested", option: "1005" });
      expect(await answerTo(values, at(299, "Trade 5"), "Trade 5", SMALL)).toMatchObject({ kind: "refused" });
      expect(await answerTo(values, at(0, "1299"), "1299", SMALL)).toMatchObject({ kind: "suggested", option: "1299" });
    });
  });

  it("calls once more after a reply that it cannot read, and then gives a failure", async () => {
    const good = await run([ask("a", "tea shop")], (body, n) => (n === 1 ? reply(null) : pick("Tea Room")(body)));
    expect([good.bodies.length, good.answers.get("a")?.kind]).toEqual([2, "suggested"]);
    const bad = await run([ask("a", "tea shop")], () => json(502, { error: "unavailable" }));
    expect([bad.bodies.length, bad.answers.get("a")]).toEqual([2, { kind: "failed", failure: "unavailable", parts: 1, missed: 1 }]);
    const ended: string[] = [];
    const out = await run([ask("a", "tea shop")], () => json(401, {}), { onSessionEnded: () => ended.push("ended") });
    expect([out.bodies.length, ended]).toEqual([1, ["ended"]]);
  });

  describe("a list that does not fit in one call", () => {
    it("goes in parts that hold each option one time, and the answer says how many", async () => {
      const { answers, bodies } = await run([ask("a", "tea shop")], pick("Tea Room"), { windowTokens: SMALL });
      expect(bodies.length).toBeGreaterThan(1);
      expect(bodies.flatMap(({ options }) => options)).toEqual([...LIST.slice(2, 302), "Tea Room"]);
      expect(answers.get("a")).toEqual({ kind: "suggested", option: "Tea Room", reason: "It fits.", parts: bodies.length, missed: 0 });
    });

    it("makes one last call with the found options only, when the parts give more than one", async () => {
      const { answers, bodies } = await run([ask("a", "tea shop"), ask("b", "smithy")], (body) =>
        reply(body.values.map(({ id, value }) => ({ id, option: value === "tea shop" ? body.options.at(-1)! : null, reason: "Near." }))), { windowTokens: SMALL });
      const last = bodies.at(-1)!;
      const parts = bodies.slice(0, -1);
      expect(last.options).toEqual(parts.map(({ options }) => options.at(-1)));
      expect(last.values.map(({ value }) => value)).toEqual(["tea shop"]);
      expect(answers.get("a")).toEqual({ kind: "suggested", option: "Tea Room", reason: "Near.", parts: parts.length, missed: 0 });
      expect(answers.get("b")).toMatchObject({ kind: "none", parts: parts.length });
    });

    // The parts give two options, and the last call has the given reply.
    const lastCall = (reply_: (body: Body) => Response) =>
      run([ask("a", "tea shop")], (body) => (body.options.length > 5 ? reply([{ id: "value-1", option: body.options.at(-1)!, reason: "Near." }]) : reply_(body)), { windowTokens: SMALL });
    it.each<[string, (body: Body) => Response, object]>([
      ["fails", () => json(403, {}), { kind: "failed", failure: "forbidden" }],
      ["gives a text that is not one of the options", (body) => reply([{ id: body.values[0]!.id, option: "Trade 1", reason: "Other." }]), { kind: "refused" }],
      ["finds that no option fits", pick(null, "None fits."), { kind: "none", reason: "None fits." }],
    ])("gives no suggestion when the last call %s", async (_name, act, answer) => {
      expect((await lastCall(act)).answers.get("a")).toMatchObject(answer);
    });

    it("sends the values in groups when they do not fit together, and each group gets the full list", async () => {
      const many = Array.from({ length: 12 }, (_, n) => ask(`k${n}`, `${n} ${"y".repeat(600)}`));
      const { answers, bodies } = await run(many, pick("Tea Room"), { windowTokens: SMALL });
      const lists = new Map<string, string[]>();
      for (const { values, options } of bodies) for (const { value } of values) lists.set(value, [...(lists.get(value) ?? []), ...options.map(valueOf)]);
      expect(lists.size).toBe(12);
      for (const options of lists.values()) expect(options).toEqual([...LIST.slice(2, 302), "Tea Room"]);
      expect(many.map(({ key }) => answers.get(key)?.kind)).toEqual(many.map(() => "suggested"));
    });

    it("counts a part with no answer, so that the view never says that the model read the whole list", async () => {
      const { answers } = await run([ask("a", "smithy")], (body) => (body.options.includes("Tea Room") ? json(403, {}) : pick(null)(body)), { windowTokens: SMALL });
      expect(answers.get("a")).toMatchObject({ kind: "none", missed: 1 });
    });

    it("sends nothing when one value does not fit, and says so", async () => {
      const { answers, bodies } = await run([ask("a", "x".repeat(9000))], pick(null), { windowTokens: SMALL });
      expect(bodies).toEqual([]);
      expect(answers.get("a")).toEqual({ kind: "failed", failure: "too-large", parts: 0, missed: 0 });
    });
  });

  it("sends nothing after an abort", async () => {
    const { bodies } = await run([ask("a", "tea shop")], pick(null), { signal: AbortSignal.abort() });
    expect(bodies).toEqual([]);
  });
});
