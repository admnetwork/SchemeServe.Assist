// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, json, type FakeFetch } from "../../../test/fake-fetch";
import { SPEC, addColumns, addQuestion, addTable, modelFailure, planReply, sectionReply, specAct } from "../../../test/spec-build";
import { rows } from "../../../test/spec-kennel";
import type * as SpecBuildModule from "../../domain/build/spec-build";
import { specSections } from "../../domain/build/spec-sections";
import { useSpecBuild, type SpecSource } from "./useSpecBuild";

// The state of a specification build (slice 11 Task 22): the parts that the view alone cannot show. Synthetic values only.

const mocks = vi.hoisted(() => ({ faultFor: "" }));
vi.mock("../../domain/build/spec-build", async (load) => {
  const real = await load<typeof SpecBuildModule>();
  return {
    ...real,
    recordSection: (...given: Parameters<typeof real.recordSection>) => {
      if (given[1] === mocks.faultFor && "reply" in given[2]) throw new Error("a fault of the apply code");
      return real.recordSection(...given);
    },
  };
});

afterEach(() => {
  cleanup();
  mocks.faultFor = "";
});

const SOURCE: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text: SPEC, sections: specSections(SPEC), startOnly: false, unread: [] } };

function open(api: FakeFetch) {
  const ended = vi.fn();
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: ended, source: SOURCE, reference: undefined }));
  return { hook, ended };
}

it("makes one plan call and one build when an action comes twice before the view shows the first", async () => {
  const api = specAct();
  const { hook } = open(api);
  act(() => {
    hook.result.current.makePlan();
    hook.result.current.makePlan();
  });
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  expect(api.bodies("build-plan")).toHaveLength(1);
  act(() => {
    hook.result.current.confirm();
    hook.result.current.confirm();
  });
  await waitFor(() => expect(hook.result.current.result?.importState.canImport).toBe(true));
  expect(api.bodies("build-page").map(({ section }) => section.title)).toEqual(["1. Proposer", "2. Premises", "3. Heating"]);
});

it("runs a section after the one whose question its condition names, when the plan misses that need", async () => {
  const text = `1. Dogs\n${rows("K1 | Does the kennel board dogs? | Yes/No | Yes | ")}2. Walks\n${rows("K2 | Number of walks | Number | Conditional | If K1 is Yes")}`;
  const source: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text, sections: specSections(text), startOnly: false, unread: [] } };
  const plan = { pages: [{ title: "Dogs", sectionIds: ["section-1", "section-2"] }], notUsed: [], needs: { "section-1": [], "section-2": [] } };
  const first = deferred<Response>();
  const api = specAct({ plan: () => planReply(plan), section: ({ section: { title } }) => (title === "1. Dogs" ? first.promise : sectionReply({ operations: [addQuestion("PageDogs", "Walks", { text: "Number of walks", controlType: "Number" })], notBuilt: null })) });
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: vi.fn(), source, reference: undefined }));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan?.needs).toEqual({ "section-1": [], "section-2": ["section-1"] }));
  act(() => hook.result.current.confirm());
  await waitFor(() => expect(api.bodies("build-page")).toHaveLength(1));
  await act(async () => first.resolve(sectionReply({ operations: [addQuestion("PageDogs", "BoardsDogs", { text: "Does the kennel board dogs?", controlType: "YesNo" })], notBuilt: null })));
  await waitFor(() => expect(api.bodies("build-page")).toHaveLength(2));
  expect(JSON.stringify(api.bodies("build-page")[1])).toContain("BoardsDogs");
});

it("ends the session on a 401 of the plan call", async () => {
  const { hook, ended } = open(specAct({ plan: () => json(401, { error: "unauthorized" }) }));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(hook.result.current.plan).toBeUndefined();
});

it("fails the section and goes on when the apply code has a fault", async () => {
  mocks.faultFor = "section-1";
  const { hook } = open(specAct());
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  await waitFor(() => expect(hook.result.current.build?.pages[1]?.sections[1]?.state).toBe("built"));
  expect(hook.result.current.build?.pages[0]?.sections[0]).toMatchObject({ state: "failed", failure: { kind: "call-failed", error: "fault" } });
});

it("keeps the second call that waits when the person gives options after Stop", async () => {
  const text = `1. Term\n${rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard")}2. Pens\nAsk each pen.\n3. Heating\nFor each pen.\n4. More\nFor each pen.\n`;
  const source: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text, sections: specSections(text), startOnly: false, unread: [] } };
  const plan = {
    pages: [{ title: "Term", sectionIds: ["section-1"] }, { title: "Pens", sectionIds: ["section-2", "section-3", "section-4"] }],
    notUsed: [],
    needs: { "section-1": [], "section-2": [], "section-3": ["section-2"], "section-4": ["section-2"] },
  };
  const replies: Record<string, object> = {
    "1. Term": { operations: [addQuestion("PageTerm", "Term", { text: "Boarding term", controlType: "DropDown", required: true })], notBuilt: null },
    "2. Pens": { operations: [addTable("PagePens", "Pens", ["Size"])], notBuilt: null },
    "3. Heating": { operations: [addQuestion("PagePens", "First")], notBuilt: null, needs: ["section-4"] },
    "4. More": { operations: [addColumns("Pens", "More")], notBuilt: null },
  };
  let works = false;
  let isHeld = true;
  const api = specAct({
    plan: () => planReply(plan),
    section: ({ section: { title }, others }) => {
      if (title === "2. Pens" && !works) return modelFailure();
      if (title === "4. More" && isHeld) return deferred<Response>().promise;
      if (title === "3. Heating" && (others as unknown[]).length === 0) return sectionReply({ operations: [addColumns("Pens", "Second")], notBuilt: null });
      return sectionReply(replies[title]);
    },
  });
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: vi.fn(), source, reference: undefined }));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await waitFor(() => expect(hook.result.current.work).toBeUndefined());
  works = true;
  act(() => hook.result.current.runAgain("section-2"));
  await waitFor(() => expect(hook.result.current.buildsAgain).toHaveLength(1));
  act(() => hook.result.current.stop());
  act(() => void hook.result.current.addOptions("Term", "Boarding term", ["6 months", "12 months"]));
  expect(hook.result.current.buildsAgain).toEqual([{ sectionId: "section-3", needs: ["section-4"] }]);

  isHeld = false;
  act(() => hook.result.current.goOn());
  await waitFor(() => expect(hook.result.current.result?.importState.canImport).toBe(true));
  const questions = hook.result.current.build!.set.questionPages.flatMap((page) => page.questions);
  expect(questions.map(({ formName }) => formName).slice(-2)).toEqual(["Term", "Pens"]);
  expect(questions.find(({ formName }) => formName === "Pens")!.columns.map((column) => column.formName).sort()).toEqual(["More", "Second", "Size"]);
  expect(questions.find(({ formName }) => formName === "Term")!.options?.map(({ value }) => value)).toEqual(["6 months", "12 months"]);
});

it("keeps a section that a stopped second run built when the person then gives options", async () => {
  const text = `1. Term\n${rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard")}2. Pens\nAsk each pen.\n3. Heating\nFor each pen.\n`;
  const source: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text, sections: specSections(text), startOnly: false, unread: [] } };
  const plan = {
    pages: [{ title: "Term", sectionIds: ["section-1"] }, { title: "Pens", sectionIds: ["section-2", "section-3"] }],
    notUsed: [],
    needs: { "section-1": [], "section-2": [], "section-3": ["section-2"] },
  };
  const term = { operations: [addQuestion("PageTerm", "Term", { text: "Boarding term", controlType: "DropDown", required: true })], notBuilt: null };
  let works = false;
  let isHeld = true;
  const api = specAct({
    plan: () => planReply(plan),
    section: ({ section: { title } }) => {
      if (title === "1. Term") return sectionReply(term);
      if (title === "2. Pens") return works ? sectionReply({ operations: [addTable("PagePens", "Pens", ["Size"])], notBuilt: null }) : modelFailure();
      return isHeld ? deferred<Response>().promise : sectionReply({ operations: [addColumns("Pens", "Heating")], notBuilt: null });
    },
  });
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: vi.fn(), source, reference: undefined }));
  const states = () => hook.result.current.build?.pages.flatMap(({ sections }) => sections).map(({ state }) => state);
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  await waitFor(() => expect(hook.result.current.corrections?.next).toBeNull());
  await waitFor(() => expect(hook.result.current.work).toBeUndefined());
  expect(states()).toEqual(["built", "failed", "not-run"]);

  works = true;
  act(() => hook.result.current.runAgain("section-2"));
  await waitFor(() => expect(states()).toEqual(["built", "built", "not-run"]));
  act(() => hook.result.current.stop());
  act(() => void hook.result.current.addOptions("Term", "Boarding term", ["6 months", "12 months"]));
  expect(states()).toEqual(["built", "built", "not-run"]);
  expect(hook.result.current.corrections?.build).toBe(hook.result.current.build);

  isHeld = false;
  act(() => hook.result.current.goOn());
  await waitFor(() => expect(hook.result.current.result?.importState.canImport).toBe(true));
  expect(states()).toEqual(["built", "built", "built"]);
  const lists = hook.result.current.build!.set.questionPages.flatMap(({ questions }) => questions).filter(({ formName }) => formName === "Term");
  expect(lists.map(({ options }) => options?.map(({ value }) => value))).toEqual([["6 months", "12 months"]]);
});

it("keeps the options of the person and the other sections when a section that is built in part runs again after a correction", async () => {
  const text = `1. Term\n${rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard")}2. Pens\nAsk each pen.\n3. Heating\nFor each pen.\n`;
  const source: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text, sections: specSections(text), startOnly: false, unread: [] } };
  const plan = {
    pages: [{ title: "Term", sectionIds: ["section-1"] }, { title: "Pens", sectionIds: ["section-2", "section-3"] }],
    notUsed: [],
    needs: { "section-1": [], "section-2": [], "section-3": ["section-2"] },
  };
  const pens = addTable("PagePens", "Pens", ["Size"]);
  const replies: Record<string, object[]> = { "1. Term": [addQuestion("PageTerm", "Term", { text: "Boarding term", controlType: "DropDown", required: false })], "3. Heating": [addColumns("Pens", "Heating")] };
  let calls = 0;
  const api = specAct({
    plan: () => planReply(plan),
    section: ({ section: { title } }) => sectionReply({ operations: replies[title] ?? [pens, addQuestion((calls += 1) === 1 ? "PageNone" : "PagePens", "Roof")], notBuilt: null }),
  });
  const hook = renderHook(() => useSpecBuild({ send: api.fetch, onSessionEnded: vi.fn(), source, reference: undefined }));
  const idle = () => waitFor(() => expect([hook.result.current.corrections?.next, hook.result.current.work]).toEqual([null, undefined]));
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  act(() => hook.result.current.confirm());
  await idle();
  act(() => void hook.result.current.addOptions("Term", "Boarding term", ["6 months", "12 months"]));
  expect(hook.result.current.canBuildAgain).toBe(true);
  act(() => hook.result.current.runAgain("section-2"));
  await waitFor(() => expect(calls).toBe(2));
  await idle();
  const questions = hook.result.current.build!.set.questionPages.flatMap((page) => page.questions);
  expect(questions.slice(-3).map(({ formName, columns }) => [formName, ...columns.map((column) => column.formName)].join(" "))).toEqual(["Term", "Pens Size Heating", "Roof"]);
  expect(questions.find(({ formName }) => formName === "Term")).toMatchObject({ required: true, options: [{ value: "6 months" }, { value: "12 months" }] });
  expect(hook.result.current.corrections?.given).toHaveLength(1);
  expect(hook.result.current.corrections?.build).toBe(hook.result.current.build);
});
