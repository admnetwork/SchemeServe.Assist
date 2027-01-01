// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { SPEC, REPLIES, sectionReply, specAct } from "../../../test/spec-build";
import { buildIds } from "../../domain/build/built-bundle";
import { notCovered, openPartsOf } from "./spec-not-covered";
import { NO_CHECKS } from "./spec-checks";
import { faultsToCheck, openPointsOf } from "./spec-outcome";
import { pageList, totalsOf } from "./spec-page-list";
import { openSuggestions } from "./spec-progress";
import { useBuild } from "./useBuild";
import { useSpecHandOver } from "./useSpecHandOver";

// Slice 19 Task 16, BU1, BU9, and BU10: the list of pages and the list of what the build does not cover. The specification is made up.

afterEach(cleanup);

const fail = (failing: () => readonly string[]) => specAct({ section: ({ section: { title } }) => (failing().includes(title) ? json(502, { error: "failed", message: "The model call failed." }) : sectionReply(REPLIES[title])) });

function open(api: ReturnType<typeof specAct>) {
  const handOver = { environment: "dev" as const, ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} };
  const jobs = buildJobs(api.fetch);
  const onSessionEnded = vi.fn();
  const isKept = () => false;
  const view = renderHook(() => {
    const build = useBuild({ isKept, handOver, jobs, onSessionEnded, onPagesRead: () => {} });
    const review = useSpecHandOver({ spec: build.spec, handedOver: build.spec.result?.build, reading: build.readingReference, name: build.schemeName, reference: build.loaded });
    return { build, review };
  });
  const now = () => view.result.current;
  const lists = () => {
    const { build, review } = now();
    const conditions = review.review?.conditions ?? [];
    const missing = notCovered(build.spec, build.specSource?.read.sections ?? [], conditions);
    const set = build.spec.result!.build.set;
    return { missing, pages: pageList({ spec: build.spec, set, missing: missing.sections, conditions, checks: NO_CHECKS }), totals: totalsOf(set, conditions) };
  };
  return { now, lists };
}

async function build({ now }: ReturnType<typeof open>) {
  act(() => now().build.choose([new File([SPEC], "synth.txt")]));
  await waitFor(() => expect(now().build.specSource?.read.sections).toHaveLength(4));
  act(() => now().build.spec.makePlan());
  await waitFor(() => expect(now().build.spec.plan).toBeDefined());
  act(() => now().build.spec.confirm());
  await waitFor(() => expect(now().build.spec.work).toBeUndefined());
}

it("gives each page one line in the order of the plan, with its counts, and lists no missing part of a full build", async () => {
  const view = open(specAct());
  await build(view);
  const { pages, missing, totals } = view.lists();
  const planned = view.now().build.spec.plan!.pages.map(({ title }) => title);
  expect(pages.map(({ title }) => title).slice(0, planned.length)).toEqual(planned);
  expect(pages.filter(({ sections, done, page }) => sections.length !== done || page === undefined)).toEqual([]);
  expect(missing.sections.filter(({ blocks }) => blocks)).toEqual([]);
  expect(pages.reduce((sum, { questions }) => sum + questions, 0)).toBe(totals.questions);
  expect(totals.questions).toBeGreaterThan(3);
});

it("lists a failed section as a part that blocks, and puts its page in need of the person", async () => {
  const view = open(fail(() => ["1. Proposer"]));
  await build(view);
  const { pages, missing } = view.lists();
  expect(missing.sections.find(({ sectionId }) => sectionId === "section-1")).toMatchObject({ title: "1. Proposer", isOnPage: true, blocks: true, parts: [{ kind: "failed" }] });
  expect(pages.find(({ sections }) => sections.some(({ sectionId }) => sectionId === "section-1"))).toMatchObject({ state: "failed", count: 1, needsPerson: true });
});

it("keeps a section that the person left out in the list, with the reason and no block", async () => {
  const view = open(fail(() => ["1. Proposer"]));
  await build(view);
  act(() => view.now().build.spec.leaveOut(["section-1"], "Another system asks this."));
  const { pages, missing } = view.lists();
  expect(missing.sections.find(({ sectionId }) => sectionId === "section-1")).toMatchObject({ blocks: false, parts: [{ kind: "left-out", reason: "Another system asks this." }] });
  expect(pages.find(({ sections }) => sections.some(({ sectionId }) => sectionId === "section-1"))).toMatchObject({ needsPerson: false });
});

it("counts each failed section one time as an open point, although one reason names all of them", async () => {
  const view = open(fail(() => ["1. Proposer", "3. Heating"]));
  await build(view);
  const { build: job, review } = view.now();
  const reasons = review.state!.reasons;
  expect(reasons.filter((text) => text.includes("2 sections failed"))).toHaveLength(1);
  const { sections } = view.lists().missing;
  expect(sections.filter(({ blocks }) => blocks)).toHaveLength(2);
  const points = (reasonCount: number) => openPointsOf(job.spec, { reasons: reasonCount, missing: sections, pages: [], checks: 0, facts: { unread: 0, notRead: 0, base: 0, plan: 0, suggestions: 0, rules: 0, ruleCheck: 0, rates: 0, documents: 0 } });
  const parts = sections.reduce((sum, one) => sum + openPartsOf(one), 0);
  expect(points(1)).toBe(parts + openSuggestions(job.spec) + job.spec.notCheckedCounts.decide + job.spec.notCheckedCounts.compare + faultsToCheck(job.spec));
  // Each more reason, such as rules that Assist did not read, is one more point.
  expect(points(3)).toBe(points(1) + 2);
});

it("names a section with an amount again when the rating used nothing from it", async () => {
  const view = open(specAct());
  const text = SPEC.replace("Nothing to ask here.", "Ask the cost of each claim if it is over \u00a3500.");
  act(() => view.now().build.choose([new File([text], "synth.txt")]));
  await waitFor(() => expect(view.now().build.specSource?.read.sections).toHaveLength(4));
  act(() => view.now().build.spec.makePlan());
  await waitFor(() => expect(view.now().build.spec.plan).toBeDefined());
  act(() => view.now().build.spec.confirm());
  await waitFor(() => expect(view.now().build.spec.work).toBeUndefined());
  const of = (rated?: ReadonlySet<string>) => notCovered(view.now().build.spec, view.now().build.specSource!.read.sections, [], rated);
  const named = (rated?: ReadonlySet<string>) => of(rated).sections.filter(({ sectionId }) => sectionId === "section-4").map(({ parts }) => parts);
  // Before the reading of the rates, the section waits for it.
  expect([named(), of().noPage.prices]).toEqual([[], 1]);
  expect([named(new Set()), of(new Set()).noPage.prices]).toEqual([[[{ kind: "no-page" }]], 0]);
  expect([named(new Set(["section-4"])), of(new Set(["section-4"])).noPage.prices]).toEqual([[], 1]);
});
