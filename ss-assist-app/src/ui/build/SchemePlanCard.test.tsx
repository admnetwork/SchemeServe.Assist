// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { pathModel, RATED_SPEC } from "../../../test/rules-path";
import { REPLIES, SPEC, modelFailure, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds } from "../../domain/build/built-bundle";
import { BuildPanel } from "./BuildPanel";
import { RULES_TEXT } from "./rules-review-text";
import { SCHEME_PLAN_TEXT } from "./SchemePlanCard";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The plan of the whole scheme on the page, and "Build everything" (slice 11). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
const onImport = vi.fn();
const HAND_OVER = { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() };
afterEach(() => {
  cleanup();
  onImport.mockClear();
});

const TEXT = `${SPEC}\n`;
const { names } = SCHEME_PLAN_TEXT;
const card = () => within(document.querySelector<HTMLElement>("[data-scheme-plan]")!);
const part = (name: string) => within(card().getByRole("listitem", { name }));
const press = (name: string) => fireEvent.click(card().getByRole("button", { name }));

const hold = () => new Promise<Response>(() => {});
const stopped = (name: string) => waitFor(() => expect(card().getByRole("status").textContent).toBe(SCHEME_PLAN_TEXT.stoppedAt(name)));
const taskOf = ({ init }: { init: RequestInit }) => (JSON.parse(String(init.body)) as ActBody).task;

// A specification with rules and rates, with the calls of one task changed.
async function openRated(answer: (body: ActBody) => Response | Promise<Response> | undefined = () => undefined) {
  const api = fakeFetch((url, init) => answer(JSON.parse(String(init.body)) as ActBody) ?? pathModel(url, init));
  render(<BuildPanel handOver={HAND_OVER} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([RATED_SPEC], "synth.md")] } });
  await screen.findByRole("heading", { name: SCHEME_PLAN_TEXT.title });
  return { count: (task: string) => api.calls.filter((call) => taskOf(call) === task).length };
}

async function open(answers: Parameters<typeof specAct>[0] = {}) {
  const api = specAct(answers);
  render(<BuildPanel handOver={HAND_OVER} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  await screen.findByRole("heading", { name: SCHEME_PLAN_TEXT.title });
  return api;
}

it("shows each part of the scheme before the first model call", async () => {
  const api = await open();
  for (const name of Object.values(names)) expect(part(name)).toBeTruthy();
  expect(part(names.questions).getByText(SCHEME_PLAN_TEXT.states.start)).toBeTruthy();
  expect(part(names.rules).getByText(SCHEME_PLAN_TEXT.states.later)).toBeTruthy();
  expect(part(names.rules).getByText(/^Assist reads every section for rules/)).toBeTruthy();
  expect(api.calls).toEqual([]);
});

it("builds everything after one press, and starts no import", async () => {
  const api = await open();
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(api.bodies("build-rules").length).toBeGreaterThan(0));
  await waitFor(() => expect(card().queryByRole("button", { name: SCHEME_PLAN_TEXT.stop })).toBeNull());
  expect(api.bodies("build-plan")).toHaveLength(1);
  expect(part(names.rules).getByText(/^Built/)).toBeTruthy();
  expect(part(names.documents).getByText(/^Built/)).toBeTruthy();
  expect(card().queryByRole("button", { name: SCHEME_PLAN_TEXT.rest })).toBeNull();
  expect(onImport).not.toHaveBeenCalled();
});

it("goes on by hand after a stop, and then builds the rest", async () => {
  const api = await open();
  press(SCHEME_PLAN_TEXT.build(names.questions));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  await waitFor(() => expect(part(names.rules).getByText(SCHEME_PLAN_TEXT.states.start)).toBeTruthy());
  expect(api.bodies("build-rules")).toEqual([]);
  expect(screen.getByRole("button", { name: RULES_TEXT.start })).toBeTruthy();
  press(SCHEME_PLAN_TEXT.rest);
  await waitFor(() => expect(part(names.rules).getByText(/^Built/)).toBeTruthy());
});

it("stops at the questions when the plan fails, and makes no later call", async () => {
  const api = await open({ plan: () => modelFailure() });
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(card().getByRole("status").textContent).toBe(SCHEME_PLAN_TEXT.stoppedAt(names.questions)));
  expect(api.bodies("build-page")).toEqual([]);
  expect(api.bodies("build-rules")).toEqual([]);
});

it("builds the questions, the rules, and the rating in one run, and counts the decisions that block", async () => {
  const api = await openRated();
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(part(names.rating).getByText(/^Built/)).toBeTruthy());
  await waitFor(() => expect(card().queryByRole("button", { name: SCHEME_PLAN_TEXT.stop })).toBeNull());
  expect(api.count("build-plan")).toBe(1);
  expect(part(names.rules).getByText(/^Built, \d+ decisions? for you$/)).toBeTruthy();
});

it("starts no next step after the Stop of the status, and looks for the missing questions again on a press", async () => {
  let isHeld = true;
  const api = await open({ suggest: () => (isHeld ? hold() : sectionReply({ suggestions: [], notes: [] })) });
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(api.bodies("build-suggest").length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole("button", { name: SPEC_BUILD_TEXT.stop }));
  await waitFor(() => expect(part(names.questions).getByText(SCHEME_PLAN_TEXT.states.stopped)).toBeTruthy());
  expect(api.bodies("build-rules")).toEqual([]);
  isHeld = false;
  press(SCHEME_PLAN_TEXT.rest);
  await waitFor(() => expect(part(names.rules).getByText(/^Built/)).toBeTruthy());
});

it("ends after the step that runs when the person presses the stop of the card", async () => {
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  const api = await open({ suggest: async () => (await held, sectionReply({ suggestions: [], notes: [] })) });
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(api.bodies("build-suggest").length).toBeGreaterThan(0));
  press(SCHEME_PLAN_TEXT.stop);
  go();
  await waitFor(() => expect(part(names.questions).getByText(/^Built/)).toBeTruthy());
  expect(api.bodies("build-rules")).toEqual([]);
});

it("does not read the rules when a section failed, and calls that section again on a press", async () => {
  let fails = true;
  const api = await open({ section: ({ section: { title } }) => (fails && title === "1. Proposer" ? modelFailure() : sectionReply(REPLIES[title])) });
  press(SCHEME_PLAN_TEXT.all);
  await stopped(names.questions);
  expect(part(names.questions).getByText(SCHEME_PLAN_TEXT.states.stopped)).toBeTruthy();
  expect(api.bodies("build-rules")).toEqual([]);
  fails = false;
  press(SCHEME_PLAN_TEXT.rest);
  await waitFor(() => expect(part(names.rules).getByText(/^Built/)).toBeTruthy());
});

it("does not read the rules when the search for missing questions failed", async () => {
  const api = await open({ suggest: () => modelFailure() });
  press(SCHEME_PLAN_TEXT.all);
  await stopped(names.questions);
  expect(api.bodies("build-rules")).toEqual([]);
});

it("makes no call for the rules that the person left out", async () => {
  const api = await openRated(({ task }) => (task === "build-rules" ? modelFailure() : undefined));
  press(SCHEME_PLAN_TEXT.all);
  await stopped(names.rules);
  const before = api.count("build-rules");
  fireEvent.click(screen.getByRole("checkbox", { name: "Import with no rules" }));
  press(SCHEME_PLAN_TEXT.rest);
  await waitFor(() => expect(part(names.rating).getByText(/^Built/)).toBeTruthy());
  expect(api.count("build-rules")).toBe(before);
  expect(part(names.rules).getByText(SCHEME_PLAN_TEXT.states.out)).toBeTruthy();
});

it("looks for the missing questions before the rules when the person leaves out the section that failed", async () => {
  const api = await open({ section: ({ section: { title } }) => (title === "3. Heating" ? modelFailure() : sectionReply(REPLIES[title])) });
  press(SCHEME_PLAN_TEXT.all);
  await stopped(names.questions);
  expect(api.bodies("build-suggest")).toEqual([]);
  const first = screen.queryByRole("button", { name: "Do not build: 3. Heating" });
  if (first !== null) fireEvent.click(first);
  const reason = screen.getByLabelText("Reason not to build 3. Heating");
  fireEvent.change(reason, { target: { value: "Another system asks this." } });
  fireEvent.click(within(reason.closest("form") ?? reason.closest("li")!).getByRole("button", { name: "Do not build" }));
  await waitFor(() => expect(part(names.questions).getByText(SCHEME_PLAN_TEXT.states.stopped)).toBeTruthy());
  press(SCHEME_PLAN_TEXT.rest);
  await waitFor(() => expect(part(names.rules).getByText(/^Built/)).toBeTruthy());
  expect(api.bodies("build-suggest").length).toBeGreaterThan(0);
  const order = api.calls.map(taskOf);
  expect(order.indexOf("build-suggest")).toBeLessThan(order.indexOf("build-rules"));
});

it("goes on to the rules when a part is too large for the search of missing questions, and counts it", async () => {
  const api = await open({ suggest: () => json(413, { error: "too-large", message: "x" }) });
  press(SCHEME_PLAN_TEXT.all);
  await waitFor(() => expect(part(names.rules).getByText(/^Built/)).toBeTruthy());
  expect(api.bodies("build-suggest").length).toBeGreaterThan(0);
  expect(part(names.questions).getByText(/^Built, \d+ decisions? for you$/)).toBeTruthy();
});
