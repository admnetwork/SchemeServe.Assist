// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { SPEC, modelFailure, specAct } from "../../../test/spec-build";
import { buildIds } from "../../domain/build/built-bundle";
import { BuildPanel } from "./BuildPanel";
import { RULES_TEXT } from "./rules-review-text";
import { SCHEME_PLAN_TEXT } from "./SchemePlanCard";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The plan of the whole scheme on the page, and "Build everything" (slice 11). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
const onImport = vi.fn();
afterEach(() => {
  cleanup();
  onImport.mockClear();
});

const TEXT = `${SPEC}\n`;
const { names } = SCHEME_PLAN_TEXT;
const card = () => within(document.querySelector<HTMLElement>("[data-scheme-plan]")!);
const part = (name: string) => within(card().getByRole("listitem", { name }));
const press = (name: string) => fireEvent.click(card().getByRole("button", { name }));

async function open(answers: Parameters<typeof specAct>[0] = {}) {
  const api = specAct(answers);
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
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
  expect(api.bodies("build-section")).toEqual([]);
  expect(api.bodies("build-rules")).toEqual([]);
});
