// @vitest-environment jsdom
import { act, cleanup, configure, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { given, kennelSections, replyFor } from "../../../test/rule-match";
import { kennelRuleSet, test } from "../../../test/rule-result";
import { MAX_GROUP_UNITS, matchCounts } from "../../domain/build/rules/match";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import { CALLS_IN_FLIGHT, MAX_FAILED_CALLS } from "../../domain/build/spec-schedule";
import { specSections, type SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { CALL_TEXT } from "./spec-calls";
import { useRuleMatch } from "./useRuleMatch";

// Five groups show what a full pool does with 3 calls at one time. The product has more (CALLS_IN_FLIGHT).
vi.mock("../../domain/build/spec-schedule", async (original) => ({ ...(await original<object>()), CALLS_IN_FLIGHT: 3 }));

// The calls that match the units of a specification with the questions of a build (slice 18 Task 6). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ reactStrictMode: true });
afterEach(cleanup);

const set = kennelRuleSet();
const GROUPS = 5;
// Each section fills one group.
const LONG = specSections(Array.from({ length: GROUPS }, (_, n) => `## ${n + 1}. Part\n\n${Array.from({ length: MAX_GROUP_UNITS }, (_, k) => `- Rule ${n + 1}.${k + 1} of the kennels`).join("\n")}\n\n`).join(""));

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as RulesInput & { task: string };
const bodies = (api: FakeFetch) => api.calls.map(({ init }) => bodyOf(init));
const good = (body: RulesInput, change?: Parameters<typeof replyFor>[1]) => json(200, { reply: replyFor(body.units, change), model: "synth-model", durationMs: 1, issues: [] });
const failed = (more: object = {}) => json(502, { error: "failed", message: "The model call failed.", ...more });
const partOf = ({ units }: RulesInput) => units[0]!.sectionTitle;

function open(answer: (body: RulesInput) => Response | Promise<Response>, sections: SpecSection[] = LONG) {
  const api = fakeFetch((_url, init) => answer(bodyOf(init)));
  const [ended, onCall] = [vi.fn(), vi.fn()];
  const hook = renderHook((props: { sections: SpecSection[]; set: QuestionSet }) => useRuleMatch({ send: api.fetch, onCall, onSessionEnded: ended, ...props }), { initialProps: { sections, set } });
  const now = () => hook.result.current;
  const start = () => act(() => now().start());
  const idle = () => waitFor(() => expect(now().work).toBeUndefined());
  return { api, hook, now, start, idle, ended, onCall };
}

it("runs the groups at the same time, with the limit of the section calls, and covers each unit", async () => {
  const waiting: (() => void)[] = [];
  let [inFlight, most] = [0, 0];
  const { api, now, start, idle } = open(async (body) => {
    most = Math.max(most, (inFlight += 1));
    const gate = deferred<void>();
    waiting.push(() => gate.resolve());
    await gate.promise;
    inFlight -= 1;
    return good(body);
  });
  start();
  await waitFor(() => expect(waiting).toHaveLength(CALLS_IN_FLIGHT));
  expect(now().work).toMatchObject({ running: ["group-1", "group-2", "group-3"], waiting: ["group-4", "group-5"] });
  for (let n = 0; n < GROUPS; n += 1) {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(n));
    await act(async () => waiting[n]!());
  }
  await idle();
  expect(most).toBe(CALLS_IN_FLIGHT);
  expect(bodies(api).map(({ task }) => task)).toEqual(Array(GROUPS).fill("build-rules"));
  expect(bodies(api).every((body) => !("effort" in body))).toBe(true);
  expect(matchCounts(now().units)).toEqual({ done: GROUPS * MAX_GROUP_UNITS, notBuilt: 0, failed: 0, waiting: 0 });
  expect(now()).toMatchObject({ canGoOn: false, stopped: undefined });
});

it("sends only the wrong and the missing units again, and only the same fault a last time", async () => {
  const wrong = [given("A kennel in the East", { anyOf: [[test("Cats", "is", "Yes")]] })];
  const { api, now, start, idle } = open((body) => good(body, { "- A kennel": wrong, "| K2": null }), kennelSections());
  start();
  await waitFor(() => expect(now().units.length).toBeGreaterThan(0));
  await idle();
  expect(bodies(api).slice(1).map(({ units }) => units.map(({ text }) => text.slice(0, 4)))).toEqual([["- A ", "| K2"], ["- A "]]);
  expect(matchCounts(now().units)).toMatchObject({ notBuilt: 2, failed: 0, waiting: 0 });
});

it("keeps the other groups when one fails, and runs that one again alone", async () => {
  let isDown = true;
  const { api, now, start, idle, onCall } = open((body) => (isDown && partOf(body) === "2. Part" ? failed() : good(body)));
  start();
  await idle();
  expect(matchCounts(now().units)).toEqual({ done: 4 * MAX_GROUP_UNITS, notBuilt: 0, failed: MAX_GROUP_UNITS, waiting: 0 });
  expect(now().groups[1]!.failure).toEqual({ kind: "call-failed", message: "The model call failed." });
  expect(onCall.mock.calls.filter(([isFailed]) => isFailed === true)).toHaveLength(1);
  isDown = false;
  act(() => now().runAgain("group-2"));
  await idle();
  expect(bodies(api).slice(GROUPS).map(partOf)).toEqual(["2. Part"]);
  expect(matchCounts(now().units).done).toBe(GROUPS * MAX_GROUP_UNITS);
});

it("stops the calls, keeps the good results, and goes on with the other groups", async () => {
  let isHeld = true;
  const { api, now, start, idle } = open((body) => (isHeld && partOf(body) !== "1. Part" ? new Promise<Response>(() => {}) : good(body)));
  start();
  await waitFor(() => expect(matchCounts(now().units).done).toBe(MAX_GROUP_UNITS));
  act(() => now().stop());
  expect(now()).toMatchObject({ work: undefined, stopped: "person", canGoOn: true });
  expect(api.calls.at(-1)!.init.signal!.aborted).toBe(true);
  isHeld = false;
  const made = api.calls.length;
  act(() => now().goOn());
  await idle();
  expect(bodies(api).slice(made).map(partOf)).toEqual(["2. Part", "3. Part", "4. Part", "5. Part"]);
  expect(now()).toMatchObject({ canGoOn: false, stopped: undefined });
});

it("starts no other call after too many failures in a row", async () => {
  const { api, now, start, idle } = open(() => failed());
  start();
  await idle();
  expect(api.calls).toHaveLength(MAX_FAILED_CALLS);
  expect(now()).toMatchObject({ stopped: "failures", canGoOn: true });
  expect(matchCounts(now().units)).toMatchObject({ failed: MAX_FAILED_CALLS * MAX_GROUP_UNITS, waiting: (GROUPS - MAX_FAILED_CALLS) * MAX_GROUP_UNITS });
});

it("ends the session one time on a 401", async () => {
  const { api, now, start, idle, ended } = open(() => json(401, { error: "unauthorized" }));
  start();
  await idle();
  expect(ended).toHaveBeenCalledTimes(1);
  expect(api.calls).toHaveLength(CALLS_IN_FLIGHT);
  expect(now().groups[0]!.failure).toEqual({ kind: "call-failed", message: CALL_TEXT.ended });
});

it("makes a call with no sign one more time", async () => {
  let calls = 0;
  const { now, start, idle } = open((body) => ((calls += 1) === 1 ? failed({ silent: true }) : good(body)), kennelSections());
  start();
  await idle();
  expect(calls).toBe(2);
  expect(matchCounts(now().units)).toMatchObject({ failed: 0, waiting: 0 });
});

it.each([
  ["a reply that Assist cannot read", () => json(200, { reply: null, issues: [] }), { kind: "unreadable" }],
  ["a group that is too large", () => json(413, { error: "too_large_for_model", message: "Too large." }), { kind: "too-large" }],
])("names the failure for %s", async (_name, answer, failure) => {
  const { now, start, idle } = open(answer, kennelSections());
  start();
  await idle();
  expect(now().groups[0]!.failure).toEqual(failure);
});

it("starts one run only, and drops a late reply after a new specification", async () => {
  const gate = deferred<Response>();
  const { api, hook, now, start } = open(() => gate.promise, kennelSections());
  start();
  start();
  expect(api.calls).toHaveLength(1);
  hook.rerender({ sections: LONG, set });
  await act(async () => gate.resolve(good(bodies(api)[0]!)));
  expect(now()).toMatchObject({ units: [], groups: [], work: undefined, canGoOn: false });
});

it("reads a reply with the set of its call, and shows the results for the set of now", async () => {
  const sections = kennelSections();
  const gate = deferred<Response>();
  const { api, hook, now, start, idle } = open(() => gate.promise, sections);
  start();
  const noDogs = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "Dogs") })) };
  hook.rerender({ sections, set: noDogs });
  await act(async () => gate.resolve(good(bodies(api)[0]!)));
  await idle();
  expect(api.calls).toHaveLength(1);
  expect(matchCounts(now().units)).toMatchObject({ notBuilt: 1, failed: 0, waiting: 0 });
  hook.rerender({ sections, set });
  expect(matchCounts(now().units)).toMatchObject({ notBuilt: 0 });
});
