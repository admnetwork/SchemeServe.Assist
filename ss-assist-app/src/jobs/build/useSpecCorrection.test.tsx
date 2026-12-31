// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { json, type FakeFetch } from "../../../test/fake-fetch";
import { addPage, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { correction, list, q, rows, version, when } from "../../../test/spec-kennel";
import { specSections } from "../../domain/build/spec-sections";
import { useSpecBuild, type SpecSource } from "./useSpecBuild";

// The correction of the faults after the sections (slice 11 Task 33): the calls, the stop, and the new start. Synthetic
// values only.

afterEach(cleanup);

const TEXT = `1. Kennel\n${rows("K1 | Kennel name | Text | Yes | ", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored")}2. Alarm\n${rows("K3 | Alarm type | Dropdown | Yes | None, monitored")}`;
const SOURCE: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text: TEXT, sections: specSections(TEXT), startOnly: false, unread: [] } };
const PLAN = { pages: [{ title: "Kennel", sectionIds: ["section-1", "section-2"] }], notUsed: [] };
const FIRST = { operations: [addPage("PageKennel", "Kennel"), q("KennelName", "Kennel name"), q("Firm", "Monitoring firm")], notBuilt: null };
const SECOND = { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked"))], notBuilt: null };
const ALARM = correction({ questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Monitored")] });
const FIRM = correction({ conditions: [when("AlarmType", ["Monitored"], "Firm")] });

type Answer = (body: ActBody, count: number) => Response | Promise<Response>;
function api(correct: Answer, section: Answer = (body) => sectionReply(body.section.title.startsWith("1") ? FIRST : SECOND)) {
  let corrections = 0;
  let sections = 0;
  return specAct({ plan: () => planReply(PLAN), section: (body) => section(body, ++sections), correct: (body) => correct(body, ++corrections) });
}

async function built(fake: FakeFetch) {
  const ended = vi.fn();
  const onCall = vi.fn();
  const hook = renderHook(() => useSpecBuild({ send: fake.fetch, onCall, onSessionEnded: ended, source: SOURCE, reference: undefined }));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  const settled = () => waitFor(() => expect(hook.result.current.work).toBeUndefined());
  return { hook, ended, onCall, settled };
}
const REPLIES: Answer = (body) => sectionReply(body.section.title.startsWith("2") ? ALARM : FIRM);

it("corrects the faults in two rounds after the last section, with one call for each section that has a fault", async () => {
  const fake = api(REPLIES);
  const { hook, onCall, settled } = await built(fake);
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await settled();
  expect(fake.bodies("build-correct").map(({ section }) => section.title)).toEqual(["1. Kennel", "2. Alarm", "1. Kennel"]);
  expect(hook.result.current.corrections?.calls.map(({ round, outcome }) => [round, outcome])).toEqual([[1, "not-kept"], [1, "corrected"], [2, "corrected"]]);
  expect(hook.result.current.build).toBe(hook.result.current.corrections?.build);
  // The usage job hears of each call of the build. A failed suggestion call is not a failed build.
  expect(fake.bodies("build-suggest")).toHaveLength(1);
  expect(onCall).toHaveBeenCalledTimes(1 + 2 + 3);
  expect(hook.result.current.canGoOn).toBe(false);
});

it("sends the faults and no other question", async () => {
  const fake = api(REPLIES);
  const { hook } = await built(fake);
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  const [body] = fake.bodies("build-correct");
  expect(Object.keys(body!).sort()).toEqual(["controls", "faults", "index", "pageId", "pageTitle", "questions", "section", "task"]);
  expect(JSON.stringify([body!.questions, body!.controls])).not.toContain("Kennel name");
});

it("stops with a valid build, and goes on with the call that it stopped", async () => {
  const fake = api((body, count) => (count === 2 ? new Promise<Response>(() => undefined) : REPLIES(body, count)));
  const { hook, settled } = await built(fake);
  await waitFor(() => expect(fake.bodies("build-correct")).toHaveLength(2));
  expect(hook.result.current.work).toMatchObject({ step: "correct", round: 1, sectionId: "section-2", n: 2, of: 2 });
  act(() => hook.result.current.stop());
  expect(hook.result.current).toMatchObject({ stopped: "person", canGoOn: true, result: { importState: { canImport: true } } });
  act(() => hook.result.current.goOn());
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await settled();
  expect(fake.bodies("build-correct").map(({ section }) => section.title)).toEqual(["1. Kennel", "2. Alarm", "2. Alarm", "1. Kennel"]);
  expect(hook.result.current.stopped).toBeUndefined();
});

it("keeps the build when a call fails, and corrects again when the person asks for it", async () => {
  const fake = api((body, count) => (count <= 2 ? json(502, { error: "failed", message: "The model call failed." }) : REPLIES(body, count)));
  const { hook, settled } = await built(fake);
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await settled();
  expect(hook.result.current.corrections?.calls.map(({ outcome }) => outcome)).toEqual(["call-failed", "call-failed"]);
  expect(hook.result.current.canCorrectAgain).toBe(true);
  act(() => hook.result.current.correctAgain());
  await waitFor(() => expect(hook.result.current.corrections?.calls).toHaveLength(5));
  await settled();
  expect(hook.result.current.canCorrectAgain).toBe(false);
});

it("ends the session on a 401, and records no call", async () => {
  const { hook, ended, settled } = await built(api(() => json(401, { error: "unauthorized" })));
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  await settled();
  expect(hook.result.current.corrections).toMatchObject({ calls: [], next: { round: 1, sectionId: "section-1" } });
});

it("starts the correction again after a section that failed ran again", async () => {
  const fake = api(REPLIES, (body, count) => (count === 2 ? json(502, { error: "failed" }) : sectionReply(body.section.title.startsWith("1") ? FIRST : SECOND)));
  const { hook, settled } = await built(fake);
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await settled();
  act(() => hook.result.current.runAgain("section-2"));
  await waitFor(() => expect(hook.result.current.corrections?.changes).toHaveLength(2));
  await settled();
  expect(hook.result.current.build?.pages[0]?.sections.map(({ state }) => state)).toEqual(["built", "built"]);
});
