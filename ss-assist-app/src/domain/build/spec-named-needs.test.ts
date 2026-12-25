import { describe, expect, it } from "vitest";
import { addColumns, addQuestion, addTable } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { findSection, parseSectionReply, sectionReplySchema, startBuild, type SectionOutcome, type SpecBuild } from "./spec-build";
import { canCall, draftBuild, pendingAgain, placeOf, startDraft, withOutcome, type SpecDraft } from "./spec-assemble";
import { planNeeds } from "./spec-schedule";
import type { SpecPlan } from "./spec-plan";

// A section that names a need that the plan missed (slice 11 Task 39). Its call runs one more time after the section that it named.
// Synthetic values only.

const id = (n: number) => `section-${n}`;
function reply(needs: number[], ...operations: object[]): SectionOutcome {
  const parsed = parseSectionReply({ operations, conditions: [], notBuilt: operations.length === 0 ? "None." : null, needs: needs.map(id) });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { reply: parsed.reply };
}
const lost: SectionOutcome = { failure: { kind: "call-failed", error: "unavailable" } };
const planOf = (needs: Record<number, number[]>): SpecPlan => ({
  pages: Object.keys(needs).map((n) => ({ title: `P${n}`, sectionIds: [id(Number(n))] })),
  notUsed: [],
  needs: Object.fromEntries(Object.entries(needs).map(([n, own]) => [id(Number(n)), own.map(id)])),
});
const q = (n: number, name: string) => addQuestion(`PageP${n}`, name);
const draftOf = (plan: SpecPlan) => startDraft(startBuild(newSchemeSet(), plan.pages), planNeeds(plan));

type Replies = Record<number, { first: SectionOutcome; again?: SectionOutcome }>;
type Call = { n: number; again: boolean };
// Runs the calls as the pool does, at most 3 at one time. pick chooses the call that ends next.
function run(plan: SpecPlan, replies: Replies, pick: (open: Call[]) => number, leftOut = {}) {
  let draft = draftOf(plan);
  const left: Call[] = [false, true].flatMap((again) => Object.keys(replies).map((n) => ({ n: Number(n), again })));
  const open: Call[] = [];
  const saw: Record<string, string> = {};
  for (;;) {
    while (open.length < 3) {
      const at = left.findIndex(({ n, again }) => canCall(draft, leftOut, id(n), again));
      if (at === -1) break;
      const [call] = left.splice(at, 1);
      saw[`${call!.n}${call!.again ? "again" : ""}`] = JSON.stringify(placeOf(draft, id(call!.n), call!.again));
      open.push(call!);
    }
    if (open.length === 0) return { draft, saw, calls: Object.keys(saw).sort() };
    const [{ n, again }] = open.splice(pick(open), 1) as [Call];
    draft = withOutcome(draft, id(n), again ? (replies[n]!.again ?? lost) : replies[n]!.first, again);
  }
}
// Each order in which the calls can end.
function allRuns(plan: SpecPlan, replies: Replies, leftOut = {}) {
  const results: ReturnType<typeof run>[] = [];
  const go = (path: number[]) => {
    const sizes: number[] = [];
    let step = 0;
    const result = run(plan, replies, (open) => {
      sizes.push(open.length);
      return path[step++] ?? 0;
    }, leftOut);
    results.push(result);
    for (let at = path.length; at < sizes.length; at += 1) for (let other = 1; other < sizes[at]!; other += 1) go([...path, ...Array<number>(at - path.length).fill(0), other]);
  };
  go([]);
  return results;
}
function same(plan: SpecPlan, replies: Replies, leftOut = {}) {
  const all = allRuns(plan, replies, leftOut);
  for (const one of all) {
    expect(one.calls).toEqual(all[0]!.calls);
    expect(one.saw).toEqual(all[0]!.saw);
    expect(draftBuild(one.draft)).toEqual(draftBuild(all[0]!.draft));
    expect(pendingAgain(one.draft, leftOut)).toEqual([]);
  }
  return { ...all[0]!, build: draftBuild(all[0]!.draft), count: all.length };
}
const names = ({ set }: SpecBuild, n: number) => set.questionPages.find(({ pageTitle }) => pageTitle === `P${n}`)?.questions.map(({ formName, columns }) => [formName, ...columns.map((column) => column.formName)].join(" ")) ?? [];

const pens = reply([], addTable("PageP2", "Pens", ["Size"]));
const COVER = { first: reply([2], q(1, "PenCover")), again: reply([], addColumns("Pens", "Cover")) };

describe("a section that names a need", () => {
  it("runs one more time after that section, sees it, and only the second reply is used, for each order", () => {
    const { calls, saw, build, count } = same(planOf({ 1: [], 2: [], 3: [], 4: [] }), { 1: COVER, 2: { first: pens }, 3: { first: reply([], q(3, "A")) }, 4: { first: reply([], q(4, "B")) } });
    expect(count).toBeGreaterThan(20);
    expect(calls).toEqual(["1", "1again", "2", "3", "4"]);
    expect(saw["1"]).not.toContain("Pens");
    expect(saw["1again"]).toContain("Pens");
    expect(names(build, 2)).toEqual(["Pens Size Cover"]);
    expect(names(build, 1)).toEqual([]);
  });

  it("can name only a section that it does not see, and the second call can name none", () => {
    const plan = planOf({ 1: [], 2: [1], 3: [2], 4: [] });
    const draft = withOutcome(withOutcome(draftOf(plan), id(1), reply([], q(1, "A"))), id(2), reply([], q(2, "B")));
    expect(placeOf(draft, id(3)).others).toEqual([id(4)]);
    const named = withOutcome(withOutcome(draft, id(4), reply([], q(4, "C"))), id(3), reply([4], q(3, "D")));
    expect(pendingAgain(named, {})).toEqual([{ sectionId: id(3), needs: [id(4)] }]);
    expect(placeOf(named, id(3), true).others).toEqual([]);
  });

  it("holds the section that needs it until its second reply", () => {
    const replies = { 1: { first: reply([3], q(1, "Old")), again: reply([], addTable("PageP1", "Vans", ["Plate"])) }, 2: { first: reply([], addColumns("Vans", "Colour")) }, 3: { first: reply([], q(3, "A")) } };
    const { saw, build } = same(planOf({ 1: [], 2: [1], 3: [] }), replies);
    expect(saw["2"]).toContain("Vans");
    expect(names(build, 1)).toEqual(["Vans Plate Colour"]);
  });

  it.each([
    ["the second call fails", { 1: { first: COVER.first, again: lost }, 2: { first: pens } }, {}, ["1", "1again", "2"]],
    ["the second reply does not apply", { 1: { first: COVER.first, again: reply([], q(1, "Same"), q(1, "Same")) }, 2: { first: pens } }, {}, ["1", "1again", "2"]],
    ["the named section fails", { 1: COVER, 2: { first: lost } }, {}, ["1", "2"]],
    ["the person left out the named section", { 1: COVER }, { [id(2)]: "By hand." }, ["1"]],
  ] as [string, Replies, Record<string, string>, string[]][])("keeps the first reply when %s", (_name, replies, leftOut, calls) => {
    const result = same(planOf({ 1: [], 2: [], 3: [] }), { ...replies, 3: { first: reply([], q(3, "A")) } }, leftOut);
    expect(result.calls).toEqual([...calls, "3"].sort());
    expect(names(result.build, 1)).toEqual(["PenCover"]);
    expect(findSection(result.build, id(1)).state.state).toBe("built");
  });

  it("gives no second call for an id that is not a section of the plan, the section itself, or a section that it saw", () => {
    const { calls } = same(planOf({ 1: [], 2: [1] }), { 1: { first: reply([1, 9], q(1, "A")) }, 2: { first: reply([1], q(2, "B")) } });
    expect(calls).toEqual(["1", "2"]);
  });

  it("keeps the first reply of a section that names one that waits for it", () => {
    const { calls, build } = same(planOf({ 1: [], 2: [1], 3: [2] }), { 1: { first: reply([3], q(1, "A")) }, 2: { first: reply([], q(2, "B")) }, 3: { first: reply([], q(3, "C")) } });
    expect(calls).toEqual(["1", "2", "3"]);
    expect([1, 2, 3].flatMap((n) => names(build, n))).toEqual(["A", "B", "C"]);
  });
});

describe("sections that name each other", () => {
  const other = reply([], q(3, "A"));
  const both = (n: number, needs: number[]) => ({ first: reply(needs, q(n, `First${n}`)), again: reply([], q(n, `Again${n}`)) });

  it("runs the first one of the plan again, and the other one keeps its reply", () => {
    const { calls, build } = same(planOf({ 1: [], 2: [], 3: [] }), { 1: both(1, [2]), 2: both(2, [1]), 3: { first: other } });
    expect(calls).toEqual(["1", "1again", "2", "3"]);
    expect([names(build, 1), names(build, 2)]).toEqual([["Again1"], ["First2"]]);
  });

  it.each([
    ["three in a circle", { 1: [], 2: [], 3: [] }, { 1: [2], 2: [3], 3: [1] }, ["1", "1again", "2", "2again", "3"]],
    ["two circles with one section", { 1: [], 2: [], 3: [] }, { 1: [2], 2: [1, 3], 3: [2] }, undefined],
    ["a circle through a need of the plan", { 1: [], 2: [], 3: [1] }, { 1: [2], 2: [3], 3: [] }, undefined],
    ["the same the other way", { 1: [], 2: [], 3: [2] }, { 1: [3], 2: [1], 3: [] }, undefined],
    ["each names each", { 1: [], 2: [], 3: [], 4: [] }, { 1: [2, 3, 4], 2: [1, 3, 4], 3: [1, 2, 4], 4: [1, 2, 3] }, undefined],
  ] as [string, Record<number, number[]>, Record<number, number[]>, string[] | undefined][])("ends, and gives the same build for each order: %s", (_name, plan, named, calls) => {
    const result = same(planOf(plan), Object.fromEntries(Object.entries(named).map(([n, needs]) => [n, both(Number(n), needs)])));
    if (calls !== undefined) expect(result.calls).toEqual(calls);
    for (const n of Object.keys(plan)) expect(names(result.build, Number(n))).toHaveLength(1);
  });

  // A fixed list of graphs of 5 sections, so that a wrong order shows here and not in a real run.
  it("gives the same build for each order in many graphs", () => {
    let seed = 7;
    const next = (most: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % most;
    for (let graph = 0; graph < 60; graph += 1) {
      const ids = [1, 2, 3, 4];
      const plan = planOf(Object.fromEntries(ids.map((n) => [n, ids.filter((one) => one < n && next(4) === 0)])));
      const replies: Replies = Object.fromEntries(ids.map((n) => [n, next(9) === 0 ? { first: lost } : { ...both(n, ids.filter((one) => one !== n && next(3) === 0)), ...(next(6) === 0 ? { again: lost } : {}) }]));
      const { calls } = same(plan, replies);
      expect(calls.length).toBeLessThanOrEqual(8);
    }
  }, 60_000);
});

describe("the schema and the reader of the needs", () => {
  it("permits only the sections that the call does not see, and has no such field when it sees all", () => {
    expect(JSON.stringify(sectionReplySchema(null, [id(4)]))).toContain('"enum":["section-4"]');
    expect(Object.keys((sectionReplySchema("Page1", []) as { properties: object }).properties)).not.toContain("needs");
  });

  it("reads a reply with no needs, as each saved run has it, and refuses needs that are not a list of texts", () => {
    const value = { operations: [], conditions: [], notBuilt: "None." };
    expect(parseSectionReply(value)).toEqual(parseSectionReply({ ...value, needs: [] }));
    expect(parseSectionReply({ ...value, needs: [4] })).toMatchObject({ ok: false, issues: [{ path: "$.needs" }] });
  });
});

it("asks for no second call when the sections run one after the other", () => {
  const { needs: _needs, ...plan } = planOf({ 1: [], 2: [] });
  const draft: SpecDraft = withOutcome(draftOf(plan), id(1), reply([2], q(1, "A")));
  expect(placeOf(draft, id(2)).others).toEqual([]);
  expect(pendingAgain(draft, {})).toEqual([]);
});
