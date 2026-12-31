// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { deferred, json } from "../../../test/fake-fetch";
import { referenceBundle, zipOf } from "../../../test/reference-bundle";
import { SPEC, specAct } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { BuildPanel, type BuildActivity } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { REFERENCE_TEXT } from "./ReferenceStep";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The review of the rules in the build of a specification (slice 18 Task 8b). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

const chooseReference = async () => {
  const bytes = await zipOf(await referenceBundle());
  fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [new File([bytes as BlobPart], "reference.zip")] } });
};
const LOADED = REFERENCE_TEXT.loaded("Synth Reference", "labs");
const answer = (name: RegExp) => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));

async function build({ hasReference = false, answers = {} }: { hasReference?: boolean; answers?: Parameters<typeof specAct>[0] } = {}) {
  const api = specAct(answers);
  const [onImport, onActivity] = [vi.fn<(bundle: BuiltBundle) => void>(), vi.fn<(activity: BuildActivity) => void>()];
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} onActivity={onActivity} />);
  const drop = () => fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([SPEC], "synth.txt")] } });
  drop();
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
  if (hasReference) {
    await chooseReference();
    await screen.findByText(LOADED);
  }
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  await waitFor(() => expect(screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: RULES_TEXT.start }).disabled).toBe(false));
  return { api, onImport, onActivity, drop };
}

it("shows the review before the import step, and reads the rules only after the press", async () => {
  const { api } = await build();
  expect(api.bodies("build-rules")).toEqual([]);
  const [rules, last] = [RULES_TEXT.title, STEP_TEXT.title].map((name) => screen.getByRole("heading", { name }));
  expect(rules!.compareDocumentPosition(last!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(api.bodies("build-rules")).toHaveLength(1));
  // The questions of the build go with the texts.
  expect(JSON.stringify(api.bodies("build-rules")[0]!.pages)).toContain("Premises_Heating");
});

it("puts no rule in the bundle, and asks before a new file drops the review", async () => {
  const { onImport, onActivity, drop } = await build();
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toMatchObject({ running: false, rules: { decisions: 0 } }));
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.import }));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
  expect([...onImport.mock.calls[0]![0].files.keys()].filter((name) => /rule|endorsement/.test(name))).toEqual([]);
  // A download of the bundle keeps the build, but not the review.
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.download }));
  await waitFor(() => expect(onActivity.mock.lastCall![0].results).toBeUndefined());
  drop();
  expect(screen.getByRole("alertdialog").textContent).toContain("You have a review of the rules. Replace it?");
});

it("asks before another reference scheme drops the build and the review", async () => {
  const { onActivity } = await build();
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(onActivity.mock.lastCall![0].rules).toMatchObject({ decisions: 0 }));
  await chooseReference();
  expect(screen.getByRole("alertdialog").textContent).toMatch(/You have a build with \d+ sections and a review of the rules\. Change the reference scheme\?/);
  answer(/^Stay here/);
  expect(screen.queryByText(LOADED)).toBeNull();
  expect(screen.getByRole("heading", { name: STEP_TEXT.title })).toBeTruthy();
  await chooseReference();
  answer(/^Yes/);
  await screen.findByText(LOADED);
  await waitFor(() => expect(screen.queryByRole("heading", { name: RULES_TEXT.title })).toBeNull());
});

it("asks before the removal of the reference scheme drops the build, and keeps the focus in the step", async () => {
  await build({ hasReference: true });
  const remove = screen.getByRole("button", { name: REFERENCE_TEXT.remove });
  remove.focus();
  fireEvent.click(remove);
  answer(/^Stay here/);
  expect(screen.getByText(LOADED)).toBeTruthy();
  expect(document.activeElement).toBe(remove);
  fireEvent.click(remove);
  answer(/^Yes, remove the reference scheme/);
  expect(screen.queryByText(LOADED)).toBeNull();
  expect(screen.queryByRole("heading", { name: STEP_TEXT.title })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: REFERENCE_TEXT.choose }));
});

it("names the reading of the rules in the question, and not the build", async () => {
  const { onActivity, drop } = await build({ answers: { rules: () => deferred<Response>().promise } });
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.download }));
  await waitFor(() => expect(onActivity.mock.lastCall![0].results).toBeUndefined());
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  // The reading holds no control outside the panel, because the question protects it.
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toEqual({ running: false, rules: { running: true, decisions: 0 } }));
  drop();
  const words = screen.getByRole("alertdialog").textContent;
  expect(words).toContain("You have rules that Assist reads now. Replace them?");
  expect(words).not.toMatch(/build that runs|build stops/);
});

it("does not ask about a review when Assist read nothing", async () => {
  const { onActivity, drop } = await build({ answers: { rules: () => json(500, { error: "x", message: "The call failed." }) } });
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.download }));
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(screen.getByRole("status", { name: RULES_TEXT.statusLabel }).textContent).toMatch(/did not read/));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toEqual({ running: false }));
  drop();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
