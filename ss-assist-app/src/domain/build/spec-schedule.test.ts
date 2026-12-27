import { describe, expect, it } from "vitest";
import { parsePlan, PLAN_SCHEMA, planSchema, type SpecPlan } from "./spec-plan";
import { CALLS_IN_FLIGHT, allNeeds, buildOrder, planNeeds, runPool, type CallEnd } from "./spec-schedule";

// The order of the section calls of a build (slice 11 Task 39). Synthetic values only.

const page = (title: string, ...sections: [string, string[]?][]) => ({ title, sections: sections.map(([id, needs]) => ({ id, ...(needs === undefined ? {} : { needs }) })) });
const read = (...pages: object[]): SpecPlan => {
  const parsed = parsePlan({ pages, notUsed: [{ sectionId: "section-9", reason: "A note." }] });
  if (!parsed.ok) throw new Error("The plan does not parse.");
  return parsed.plan;
};
const needsOf = (...pages: object[]) => {
  const needs = planNeeds(read(...pages));
  return needs === null ? null : Object.fromEntries(needs);
};

describe("the needs in a plan reply", () => {
  it("are read for each section, and the sections stay in the order of the reply", () => {
    const plan = read(page("Pens", ["section-1", []]), page("Cover", ["section-2", ["section-1"]], ["section-3", []]));
    expect(plan.pages).toEqual([
      { title: "Pens", sectionIds: ["section-1"] },
      { title: "Cover", sectionIds: ["section-2", "section-3"] },
    ]);
    expect(plan.needs).toEqual({ "section-1": [], "section-2": ["section-1"], "section-3": [] });
    // The act route gives the plan in this form, and the browser reads it again.
    expect(parsePlan(JSON.parse(JSON.stringify(plan)))).toEqual({ ok: true, plan });
  });

  it("are absent for a reply from before Task 39 and for a reply with a part of them, and the plan stays usable", () => {
    expect(parsePlan({ pages: [{ title: "Pens", sectionIds: ["section-1"] }], notUsed: [] })).toEqual({ ok: true, plan: { pages: [{ title: "Pens", sectionIds: ["section-1"] }], notUsed: [] } });
    for (const pages of [[page("Pens", ["section-1", []], ["section-2"])], [{ title: "Pens", sections: [{ id: "section-1", needs: "section-2" }] }]]) expect(read(...pages).needs).toBeUndefined();
  });

  it("are in the schema of each section, with the section ids as the enum", () => {
    expect(JSON.stringify(PLAN_SCHEMA)).toContain('"required":["id","needs"]');
    expect(JSON.stringify(planSchema(["section-1", "section-2"])).match(/"enum":\["section-1","section-2"\]/g)).toHaveLength(3);
  });
});

describe("planNeeds", () => {
  it("gives the needs of each section, without a section that no page reads", () => {
    expect(needsOf(page("Pens", ["section-1", ["section-9"]]), page("Cover", ["section-2", ["section-1", "section-1"]]))).toEqual({ "section-1": [], "section-2": ["section-1"] });
  });

  it.each([
    ["no needs", [page("Pens", ["section-1"], ["section-2"])]],
    ["one section with no needs field", [page("Pens", ["section-1", []], ["section-2"])]],
    ["an unknown id", [page("Pens", ["section-1", []], ["section-2", ["section-77"]])]],
    ["a section that needs itself", [page("Pens", ["section-1", ["section-1"]])]],
    ["a circle of two", [page("Pens", ["section-1", ["section-2"]], ["section-2", ["section-1"]])]],
    ["a circle of three", [page("Pens", ["section-1", ["section-3"]], ["section-2", ["section-1"]], ["section-3", ["section-2"]])]],
  ])("gives null for %s, so the sections run one after the other", (_name, pages) => {
    expect(needsOf(...pages)).toBeNull();
  });

  it("follows a need through another section, and builds a section after its needs", () => {
    const plan = read(page("Cover", ["section-1", ["section-3"]]), page("Pens", ["section-2", []], ["section-3", ["section-4"]], ["section-4", []]));
    const needs = planNeeds(plan)!;
    expect([...allNeeds(needs, "section-1")].sort()).toEqual(["section-3", "section-4"]);
    expect(buildOrder(plan.pages.flatMap(({ sectionIds }) => sectionIds), needs)).toEqual(["section-4", "section-3", "section-1", "section-2"]);
  });
});

describe("runPool", () => {
  // Each call ends when the test says so.
  function pool(ids: string[], options: Parameters<typeof runPool<string>>[2] = {}) {
    const started: string[] = [];
    const ends = new Map<string, (end: CallEnd) => void>();
    const done = runPool(ids, (id) => (started.push(id), new Promise<CallEnd>((resolve) => ends.set(id, resolve))), { limit: 3, ...options });
    const end = async (id: string, how: CallEnd = "next") => {
      ends.get(id)!(how);
      await new Promise((resolve) => setTimeout(resolve));
    };
    return { started, end, done };
  }

  it("has at most limit calls in flight, 5 with no limit, and starts the next one in order when one ends", async () => {
    const { started, end, done } = pool(["a", "b", "c", "d", "e"]);
    expect(CALLS_IN_FLIGHT).toBe(5);
    expect(started).toEqual(["a", "b", "c"]);
    await end("b");
    expect(started).toEqual(["a", "b", "c", "d"]);
    for (const id of ["a", "c", "d", "e"]) await end(id);
    expect(await done).toEqual({ left: [], stopped: null });
    expect(pool(["a", "b", "c", "d", "e", "f"], { limit: undefined }).started).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("holds an item that is not ready, starts the ones after it, and gives the items that never got ready", async () => {
    const ready = new Set(["a", "c"]);
    const { started, end, done } = pool(["a", "b", "c", "d"], { isReady: (id) => ready.has(id) });
    expect(started).toEqual(["a", "c"]);
    ready.add("b");
    await end("c");
    expect(started).toEqual(["a", "c", "b"]);
    await end("a");
    await end("b");
    expect(await done).toEqual({ left: ["d"], stopped: null });
  });

  it("starts no other call after 3 failed calls in a row, and waits for the calls in flight", async () => {
    const { started, end, done } = pool(["a", "b", "c", "d", "e", "f", "g"]);
    for (const id of ["a", "b"]) await end(id, "failed");
    await end("c");
    for (const id of ["d", "e", "f"]) await end(id, "failed");
    await end("g");
    expect(await done).toEqual({ left: [], stopped: "failures" });
    const short = pool(["a", "b", "c", "d", "e", "f"]);
    for (const id of ["a", "b", "c"]) await short.end(id, "failed");
    expect(short.started).toEqual(["a", "b", "c", "d", "e"]);
    for (const id of ["d", "e"]) await short.end(id);
    expect(await short.done).toEqual({ left: ["f"], stopped: "failures" });
  });

  it("does not count the end of a call that changes no build", async () => {
    const { started, end, done } = pool(["a", "b", "c", "d", "e", "f", "g"]);
    await end("a", "failed");
    await end("b", "apart");
    for (const id of ["c", "d"]) await end(id, "failed");
    expect(started).toEqual(["a", "b", "c", "d", "e", "f"]);
    for (const id of ["e", "f"]) await end(id);
    expect(await done).toEqual({ left: ["g"], stopped: "failures" });
  });

  it("gives a call beside the sections at most one place while a section still has to run", async () => {
    const isAside = (id: string) => id.startsWith("t");
    let isOpen = false;
    const { started, end, done } = pool(["a", "b", "t1", "t2", "t3", "t4"], { isAside, isReady: (id) => id !== "b" || isOpen });
    expect(started).toEqual(["a", "t1"]);
    isOpen = true;
    await end("a");
    // No section waits after b, so the other calls take each free place.
    expect(started).toEqual(["a", "t1", "b", "t2"]);
    for (const id of ["b", "t1", "t2"]) await end(id);
    for (const id of ["t3", "t4"]) await end(id);
    expect(await done).toEqual({ left: [], stopped: null });
  });

  it("does not hold a place for an item that will not run", async () => {
    const isAside = (id: string) => id.startsWith("t");
    const { started } = pool(["a", "never", "t1", "t2"], { isAside, isReady: (id) => id !== "never", waits: (id) => id !== "never" });
    expect(started).toEqual(["a", "t1", "t2"]);
    // An item that can never start does not hold the places when nothing else runs.
    const other = pool(["b", "t1", "t2"], { isAside, isReady: (id) => id !== "b" });
    expect(other.started).toEqual(["t1", "t2"]);
  });

  it("starts no other call after a stop, and throws a fault of a call when the others ended", async () => {
    const { started, end, done } = pool(["a", "b", "c", "d"]);
    await end("a", "stop");
    for (const id of ["b", "c"]) await end(id);
    expect(started).toEqual(["a", "b", "c"]);
    expect(await done).toEqual({ left: ["d"], stopped: "stop" });
    let calls = 0;
    await expect(runPool(["a", "b", "c", "d"], async () => { calls += 1; throw new Error("a fault"); }, { limit: 3 })).rejects.toThrow("a fault");
    expect(calls).toBe(3);
  });
});
