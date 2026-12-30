import { describe, expect, it } from "vitest";
import { json } from "../../../test/fake-fetch";
import type { SectionBlock } from "../../domain/synthetic/presentation";
import type { SubmissionItem, SubmissionPlan, SubmissionSection } from "../../domain/synthetic/submission-items";
import { writePresentation, type SectionProgress } from "./presentation-run";

// The calls of a presentation (slice 13 Task 38): one for each section, and one more on a miss. All values are made up.

const item = (id: string, label: string, value: string): SubmissionItem => ({ id, label, kind: "text", unit: "plain", values: [value], options: [], row: null, target: { destination: { kind: "question", name: id }, value } });
const SECTIONS: SubmissionSection[] = [
  { title: "The building", items: [item("a1", "Roof", "Slate"), item("a2", "Walls", "Brick")] },
  { title: "The garden", items: [item("a3", "Hedge", "Beech")] },
];
const PLAN: SubmissionPlan = { sections: SECTIONS, typed: [item("a4", "Broker note", "Typed-marker")], withheld: ["ApiPassword"] };
type Body = { section: string; style: string; items: { id: string; label: string; values: string[] }[]; again: { failed: { id: string; state: string }[]; extras: string[] } | null };
const tidy = ({ items }: Pick<Body, "items">, leave: string[] = []): SectionBlock[] => [{ kind: "text", title: null, statements: items.filter(({ id }) => !leave.includes(id)).map(({ id, label, values }) => ({ text: `${label}: ${values.join(" ")}.`, ids: [id] })) }];
const ok = (blocks: SectionBlock[] | null) => json(200, { blocks, model: "glm", durationMs: 5, issues: [] });

async function run(answer: (body: Body, call: number) => Response | Promise<Response>, style: "tidy" | "untidy" = "tidy", control = new AbortController()) {
  const bodies: Body[] = [];
  const progress: SectionProgress[][] = [];
  let ended = 0;
  const result = await writePresentation({
    send: async (_url, init) => {
      const body = JSON.parse(String(init.body)) as Body;
      bodies.push(body);
      return answer(body, bodies.filter(({ section }) => section === body.section).length);
    },
    signal: control.signal,
    current: () => !control.signal.aborted,
    plan: PLAN,
    style,
    onProgress: (list) => void progress.push([...list]),
    onSessionEnded: () => void (ended += 1),
    retryWaits: { firstDelayMs: 0, stepMs: 0 },
  });
  return { bodies, progress, result, ended: () => ended };
}

describe("writePresentation", () => {
  it.each(["tidy", "untidy"] as const)("makes one call for each section in the %s style, and proves each one", async (style) => {
    const { bodies, result, progress } = await run((body) => ok(tidy(body)), style);
    expect(bodies.map((body) => [body.section, body.style, body.again])).toEqual([["The building", style, null], ["The garden", style, null]]);
    expect(result.map(({ blocks }) => blocks !== null)).toEqual([true, true]);
    expect(progress.at(-1)!.map(({ state }) => state)).toEqual(["held", "held"]);
  });

  it("sends the answers and the names of the questions only", async () => {
    const { bodies } = await run((body) => ok(tidy(body)));
    expect(Object.keys(bodies[0]!).sort()).toEqual(["again", "items", "section", "style", "task"]);
    expect(Object.keys(bodies[0]!.items[0]!).sort()).toEqual(["id", "kind", "label", "row", "values"]);
    expect(JSON.stringify(bodies)).not.toMatch(/Typed-marker|ApiPassword/);
  });

  it("makes one more call for a section with a missing answer, and says which one", async () => {
    const { bodies, progress } = await run((body, call) => ok(tidy(body, call === 1 ? ["a2"] : [])));
    expect(bodies.filter(({ section }) => section === "The building").map(({ again }) => again)).toEqual([null, { failed: [{ id: "a2", state: "missing" }], extras: [] }]);
    expect(progress.some((list) => list[0]!.state === "again")).toBe(true);
    expect(progress.at(-1)![0]).toMatchObject({ state: "held", failed: [] });
  });

  it("gives a failed mark after the second miss, and makes no third call", async () => {
    const { bodies, progress, result } = await run((body) => ok(tidy(body, ["a2"])));
    expect(bodies).toHaveLength(3);
    expect(progress.at(-1)![0]).toMatchObject({ state: "failed", failed: [{ id: "a2", state: "missing" }] });
    expect(result[0]!.blocks).not.toBeNull();
  });

  it("keeps the better of the two replies", async () => {
    const { progress } = await run((body, call) => ok(tidy(body, body.section === "The building" ? (call === 1 ? ["a2"] : ["a1", "a2"]) : [])));
    expect(progress.at(-1)![0]!.failed).toEqual([{ id: "a2", state: "missing" }]);
  });

  it("makes one more call after a failed call, and none after a body that is too large", async () => {
    const twice = await run((body, call) => (call === 1 ? json(502, { error: "unavailable" }) : ok(tidy(body))));
    expect(twice.bodies).toHaveLength(4);
    expect(twice.progress.at(-1)!.map(({ state }) => state)).toEqual(["held", "held"]);
    const large = await run((body) => (body.section === "The garden" ? json(413, { error: "too_large" }) : ok(tidy(body))));
    expect(large.bodies).toHaveLength(2);
    expect(large.result[1]!.blocks).toBeNull();
    expect(large.progress.at(-1)![1]).toMatchObject({ state: "failed", failure: "too-large" });
  });

  it("does not trust a reply of the route that it cannot read", async () => {
    const { result } = await run(() => json(200, { blocks: [{ kind: "text", title: null, statements: [{ text: "Roof: slate.", ids: ["a99"] }] }], model: "glm", durationMs: 5, issues: [] }));
    expect(result.every(({ blocks }) => blocks === null)).toBe(true);
  });

  it("makes no more calls after Stop, and keeps the sections that are done", async () => {
    const control = new AbortController();
    const { bodies, result } = await run((body) => {
      if (body.section === "The building") return ok(tidy(body, ["a2"]));
      control.abort();
      return Promise.reject(new Error("aborted"));
    }, "tidy", control);
    expect(bodies.length).toBeLessThanOrEqual(3);
    expect(result).toHaveLength(2);
    expect(result[1]!.blocks).toBeNull();
  });

  it("ends the session on 401", async () => {
    expect((await run(() => json(401, { error: "unauthenticated" }))).ended()).toBeGreaterThan(0);
  });
});
