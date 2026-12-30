// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { SPEC, specAct } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { BuildPanel, type BuildActivity } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The review of the rules in the build of a specification (slice 18 Task 8b). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

async function build() {
  const api = specAct();
  const [onImport, onActivity] = [vi.fn<(bundle: BuiltBundle) => void>(), vi.fn<(activity: BuildActivity) => void>()];
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} onActivity={onActivity} />);
  const drop = () => fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([SPEC], "synth.txt")] } });
  drop();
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
