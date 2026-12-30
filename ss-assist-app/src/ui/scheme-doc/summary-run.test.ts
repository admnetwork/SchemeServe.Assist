import { describe, expect, it, vi } from "vitest";
import { json } from "../../../test/fake-fetch";
import { sentItem, type SummaryItem, type SummaryUnit } from "../../domain/scheme-doc/summary";
import { runSummaryUnits, waitingUnit, type UnitProgress } from "./summary-run";

// The calls that write the summary (slice 13 Task 33). Each value is made up. No call goes to a model.

const item = (id: number): SummaryItem => ({ id: `F${id}`, kind: "rule", text: `Rule: Sets the fee when Claims is more than ${id}`, source: { kind: "rule", id: String(5000 + id) } });
const UNITS: SummaryUnit[] = [1, 2, 3, 4, 5, 6].map((number) => ({ number, items: [item(number)] }));
const GOOD = { sentences: [{ part: "covers", text: "Shops.", ids: ["F1"] }], groups: [{ subject: "Claims", ids: ["F1"] }] };
const EMPTY = { sentences: [], groups: [] };
const ok = (summary: unknown = GOOD) => json(200, { summary, model: "glm", durationMs: 1, issues: [] });

async function run(answer: (id: string, call: number) => Response | Promise<Response>, over: { units?: UnitProgress[]; signal?: AbortSignal } = {}) {
  const bodies: { task: string; items: { id: string }[] }[] = [];
  const onSessionEnded = vi.fn();
  const units = await runSummaryUnits({
    send: async (_url, init) => {
      bodies.push(JSON.parse(String(init.body)));
      return answer(bodies.at(-1)!.items[0]!.id, bodies.length);
    },
    signal: over.signal ?? new AbortController().signal,
    current: () => true,
    units: over.units ?? UNITS.map(waitingUnit),
    onProgress: () => undefined,
    onSessionEnded,
    retryWaits: { firstDelayMs: 1, stepMs: 0 },
  });
  return { bodies, units, onSessionEnded };
}

describe("runSummaryUnits", () => {
  it("sends each unit one time, with its items and nothing else", async () => {
    const { bodies, units } = await run(() => ok());
    expect(bodies.sort((a, b) => (a.items[0]!.id < b.items[0]!.id ? -1 : 1))).toEqual(UNITS.map(({ items }) => ({ task: "scheme-summary", items: items.map(sentItem) })));
    expect(units.map(({ state }) => state)).toEqual(UNITS.map(() => "answered"));
  });

  it("makes one more call for a unit that failed, and then names the failure", async () => {
    const { bodies, units } = await run((id) => (id === "F2" ? json(503, { error: "unavailable" }) : ok()));
    expect(bodies).toHaveLength(UNITS.length + 1);
    expect(units.filter(({ state }) => state !== "answered")).toEqual([{ unit: UNITS[1], state: "failed", answer: null, failure: "unavailable" }]);
  });

  it("keeps an empty list as an answer, and not as a failure", async () => {
    const { bodies, units } = await run((id) => ok(id === "F2" ? EMPTY : undefined));
    expect(bodies).toHaveLength(UNITS.length);
    expect(units[1]).toMatchObject({ state: "answered", answer: EMPTY });
  });

  it("marks a unit as failed when Assist cannot read the reply", async () => {
    const { units } = await run((id) => (id === "F2" ? ok(null) : ok()));
    expect(units[1]).toMatchObject({ state: "failed", failure: "bad-reply" });
  });

  it("sends only the units with no answer again", async () => {
    const units = UNITS.map((unit, index): UnitProgress => (index === 0 ? { unit, state: "failed", answer: null, failure: "failed" } : { unit, state: "answered", answer: EMPTY, failure: null }));
    const again = await run(() => ok(), { units });
    expect(again.bodies.map(({ items }) => items[0]!.id)).toEqual(["F1"]);
    expect(again.units.every(({ state }) => state === "answered")).toBe(true);
  });

  it("keeps the old groups of a unit that goes again for its sentences", async () => {
    const old = { sentences: [], groups: [{ subject: "Trade or occupation" as const, ids: ["F1"] }] };
    const { units } = await run(() => ok(), { units: [{ ...waitingUnit(UNITS[0]!), answer: old }] });
    expect(units[0]!.answer).toEqual({ sentences: GOOD.sentences, groups: old.groups });
  });

  it("keeps the old answer of a unit that goes again when the call fails", async () => {
    const units = [{ ...waitingUnit(UNITS[0]!), answer: EMPTY }];
    expect((await run(() => json(403, {}), { units })).units[0]).toMatchObject({ state: "answered", answer: EMPTY, failure: "forbidden" });
  });

  it("stops, keeps the answers that came, and marks the others as stopped", async () => {
    const control = new AbortController();
    const { units } = await run((_id, call) => {
      if (call === 5) control.abort();
      return call >= 5 ? Promise.reject(new Error("aborted")) : ok();
    }, { signal: control.signal });
    expect(new Set(units.map(({ state }) => state))).toEqual(new Set(["answered", "stopped"]));
    expect(units.filter(({ state }) => state === "stopped").every(({ failure }) => failure === null)).toBe(true);
  });

  it("tells the page when the session ended", async () => {
    const { bodies, onSessionEnded } = await run(() => json(401, {}), { units: [waitingUnit(UNITS[0]!)] });
    expect(bodies).toHaveLength(1);
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });
});
