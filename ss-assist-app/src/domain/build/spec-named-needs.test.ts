import { describe, expect, it } from "vitest";
import { addColumns, addQuestion, addTable } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { findSection, isEmptyReply, parseSectionReply, sectionReplySchema, startBuild, type SectionOutcome, type SpecBuild } from "./spec-build";
import { canCall, draftBuild, pendingAgain, placeOf, questionsBesideList, startDraft, startRun, withOutcome, type SpecDraft } from "./spec-assemble";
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
    expect(names(build, 2)).toEqual(["Pens Cover Size"]);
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
    ["the second reply does not apply", { 1: { first: COVER.first, again: reply([], addQuestion("PageNone", "Same")) }, 2: { first: pens } }, {}, ["1", "1again", "2"]],
    ["only a part of the second reply applies", { 1: { first: COVER.first, again: reply([], q(1, "Same"), addQuestion("PageNone", "Other")) }, 2: { first: pens } }, {}, ["1", "1again", "2"]],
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

  it("gives one build when a reply comes between two steps of a circle", () => {
    const named = { 1: [4], 2: [4, 5], 3: [], 4: [2, 3], 5: [1, 4] };
    const { calls } = same(planOf({ 1: [], 2: [], 3: [1], 4: [], 5: [] }), Object.fromEntries(Object.entries(named).map(([n, needs]) => [n, both(Number(n), needs)])));
    expect(calls).toEqual(["1", "1again", "2", "2again", "3", "4", "5"]);
  }, 60_000);

  // Each graph has too many orders of 5 sections for all of them, so the test takes some. The sections also pick one same name.
  it("gives the same build for some orders in many graphs of 5 sections", () => {
    let seed = 11;
    const next = (most: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * most);
    for (let graph = 0; graph < 400; graph += 1) {
      const ids = [1, 2, 3, 4, 5];
      const plan: SpecPlan = { pages: [{ title: "P1", sectionIds: ids.map(id) }], notUsed: [], needs: Object.fromEntries(ids.map((n) => [id(n), ids.filter((one) => one < n && next(5) === 0).map(id)])) };
      const ask = (n: number, word: string, needs: number[]) => reply(needs, addQuestion("PageP1", "Q", { text: `${word} ${n}` }), addQuestion("PageP1", `S${n}`));
      const replies: Replies = Object.fromEntries(ids.map((n) => [n, { first: next(9) === 0 ? lost : ask(n, "First", ids.filter((one) => one !== n && next(3) === 0)), again: next(6) === 0 ? lost : ask(n, "Again", []) }]));
      const leftOut = next(4) === 0 ? { [id(1 + next(5))]: "By hand." } : {};
      const all = Array.from({ length: 8 }, () => run(plan, replies, (open) => next(open.length), leftOut));
      for (const one of all) expect({ graph, calls: one.calls, saw: one.saw, build: draftBuild(one.draft), left: pendingAgain(one.draft, leftOut) }).toEqual({ graph, calls: all[0]!.calls, saw: all[0]!.saw, build: draftBuild(all[0]!.draft), left: [] });
    }
  }, 60_000);

  // A fixed list of graphs of 4 sections, so that a wrong order shows here and not in a real run.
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

describe("a new run of the sections", () => {
  const none = (needs: number[]) => reply(needs);
  const plan = planOf({ 1: [], 2: [1], 3: [] });

  it("starts a section whose need is not built in the start, and can also build that need again", () => {
    const old = [none([]), lost, reply([], q(3, "A"))].reduce((draft, outcome, at) => withOutcome(draft, id(at + 1), outcome), draftOf(plan));
    const start = startDraft(draftBuild(old), planNeeds(plan));
    expect(canCall(startRun(start, [id(2)]), {}, id(2), false)).toBe(true);
    const both = startRun(start, [id(1), id(2)]);
    expect([1, 2].map((n) => canCall(both, {}, id(n), false))).toEqual([true, false]);
    const ended = withOutcome(both, id(1), reply([], q(1, "New")));
    expect(canCall(ended, {}, id(2), false)).toBe(true);
    expect(names(draftBuild(ended), 1)).toEqual(["New"]);
  });

  it("holds the second call of a section until its new first reply, which then decides", () => {
    const named = [none([3]), reply([], q(3, "A"))].reduce((draft, outcome, at) => withOutcome(draft, id([1, 3][at]!), outcome), draftOf(plan));
    expect(canCall(named, {}, id(1), true)).toBe(true);
    const again = startRun(named, [id(1)]);
    expect([canCall(again, {}, id(1), false), canCall(again, {}, id(1), true), canCall(again, {}, id(2), false)]).toEqual([true, false, false]);
    expect(pendingAgain(again, {})).toEqual([]);
    // A run that ends before the new reply leaves the old state.
    expect(pendingAgain(startRun(again, []), {})).toEqual([{ sectionId: id(1), needs: [id(3)] }]);
    expect(canCall(withOutcome(again, id(1), none([])), {}, id(1), true)).toBe(false);
    expect(canCall(withOutcome(again, id(1), none([3])), {}, id(1), true)).toBe(true);
  });

  it("keeps a first reply that another section saw when the named section then builds", () => {
    const first = [reply([3], q(1, "A")), reply([], q(2, "B")), lost].reduce((draft, outcome, at) => withOutcome(draft, id(at + 1), outcome), draftOf(plan));
    expect(pendingAgain(first, {})).toEqual([]);
    const again = startRun(first, [id(3)]);
    expect(pendingAgain(again, {})).toEqual([]);
    const ended = withOutcome(again, id(3), reply([], q(3, "C")));
    expect(canCall(ended, {}, id(1), true)).toBe(false);
    expect(pendingAgain(ended, {})).toEqual([]);
  });

  it("does not wait for a failed section that has no new call", () => {
    const start = startDraft(draftBuild(withOutcome(withOutcome(draftOf(plan), id(3), lost), id(1), none([]))), planNeeds(plan));
    const draft = withOutcome(startRun(start, [id(1)]), id(1), reply([3], q(1, "A")));
    expect(pendingAgain(draft, {})).toEqual([]);
    expect(canCall(draft, {}, id(2), false)).toBe(true);
  });

  it("says in the build which sections a section did not see when its second call failed", () => {
    const { build } = same(plan, { 1: { first: reply([3], q(1, "A")), again: lost }, 2: { first: reply([], q(2, "B")) }, 3: { first: reply([], q(3, "C")) } });
    expect(findSection(build, id(1)).state).toMatchObject({ state: "built", joined: [{ kind: "need-not-seen", sectionIds: [id(3)] }] });
  });
});

it("gives the questions that stay on the page after a second call that failed, and the list of the need", () => {
  const { build } = same(planOf({ 1: [], 2: [], 3: [] }), { 1: { first: reply([2], q(1, "Repair")), again: lost }, 2: { first: pens }, 3: { first: reply([], q(3, "A")) } });
  const textOf = (name: string) => build.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === name)!.text;
  expect(questionsBesideList(build, id(1), [id(2)])).toEqual({ questions: [textOf("Repair")], tables: [textOf("Pens")] });
  // The need has no list.
  expect(questionsBesideList(build, id(1), [id(3)]).tables).toEqual([]);
  expect(questionsBesideList(build, id(2), [id(2)]).questions).toEqual([]);
});

describe("the schema and the reader of the needs", () => {
  it("permits only the sections that the call does not see, and always has the field", () => {
    expect(JSON.stringify(sectionReplySchema(null, [id(4)]))).toContain('"enum":["section-4"]');
    // An empty enum is not a schema that a reply can satisfy, so the field is then a list of texts.
    const { needs } = (sectionReplySchema("Page1", []) as { properties: { needs: object } }).properties;
    expect(needs).toMatchObject({ type: "array", items: { type: "string" } });
    expect(JSON.stringify(needs)).not.toContain("enum");
  });

  it("ignores each id that the call could not name", () => {
    const value = { operations: [], conditions: [], notBuilt: null, needs: [id(2), id(9)] };
    expect(parseSectionReply(value, { unseen: [id(2)] })).toMatchObject({ ok: true, reply: { needs: [id(2)] } });
    const parsed = parseSectionReply(value, { unseen: [] });
    expect(parsed).toEqual({ ok: true, reply: { operations: [], notBuilt: null } });
    // The reply builds nothing and gives no reason, so it is empty.
    expect(parsed.ok && isEmptyReply(parsed.reply)).toBe(true);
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
