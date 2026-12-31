// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJobs, noHandOver } from "../../../test/build-hand-over";
import { deferred, json } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { referenceBundle, zipOf } from "../../../test/reference-bundle";
import { given, replyFor } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { addQuestion, REPLIES, sectionReply, SPEC, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import { BuildPanel, type BuildActivity } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { REFERENCE_TEXT } from "./ReferenceStep";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The review of the rules in the build of a specification (slice 18 Task 8b). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const chooseReference = async () => {
  const bytes = await zipOf(await referenceBundle());
  fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [new File([bytes as BlobPart], "reference.zip")] } });
};
const LOADED = REFERENCE_TEXT.loaded("Synth Reference", "labs");
const answer = (name: RegExp) => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));

async function build({ hasReference = false, answers = {}, isKept }: { hasReference?: boolean; isKept?: (bundleId: string | undefined) => boolean; answers?: Parameters<typeof specAct>[0] } = {}) {
  const api = specAct(answers);
  const [onImport, onActivity] = [vi.fn<(bundle: BuiltBundle) => void>(), vi.fn<(activity: BuildActivity) => void>()];
  render(<BuildPanel isKept={isKept} handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} onActivity={onActivity} />);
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

it("asks before a new file drops the review, until a download or a whole import has its rules", async () => {
  const isKept = vi.fn<(bundleId: string | undefined) => boolean>(() => false);
  const { onImport, onActivity, drop } = await build({ isKept });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: STEP_TEXT.import }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toMatchObject({ running: false, rules: { decisions: 0 } }));
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.import }));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
  const { bundleId } = onImport.mock.calls[0]![0].manifest;
  await waitFor(() => expect(onActivity.mock.lastCall![0].rules).toMatchObject({ bundleId }));
  drop();
  expect(screen.getByRole("alertdialog").textContent).toContain("a review of the rules. Replace");
  answer(/^Stay here/);
  isKept.mockImplementation((id) => id === bundleId);
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.download }));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toEqual({ running: false }));
  drop();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("names a wording that the person typed and did not use, before a new file drops it", async () => {
  const quote = "Refer a property over 100 years old";
  const named = given(quote, { anyOf: [], kind: "endorsement", endorsement: "Property over 100 years", reason: null, authorityLevel: null });
  const { onActivity, drop } = await build({ answers: { rules: (body) => json(200, { reply: replyFor((body as unknown as RulesInput).units, { "Ask each property": [named] }), model: "synth-model", durationMs: 1, issues: [] }) } });
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  fireEvent.click(await screen.findByRole("button", { name: "Open the list: Endorsements" }));
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${RULES_TEXT.typeWording}`) }));
  fireEvent.change(screen.getByLabelText(RULES_TEXT.typed.fields.text), { target: { value: "The roof must be sound." } });
  await waitFor(() => expect(onActivity.mock.lastCall![0].rules).toMatchObject({ drafts: 1 }));
  drop();
  expect(screen.getByRole("alertdialog").textContent).toContain("1 wording that you did not use. Replace");
  answer(/^Stay here/);
  expect(screen.getByLabelText<HTMLTextAreaElement>(RULES_TEXT.typed.fields.text).value).toBe("The roof must be sound.");
});

it("names a question that the person typed and did not add, before a new file, another reference scheme, or a reload drops it", async () => {
  const quote = "Refer a property over 100 years old";
  const lacking = given(quote, { anyOf: [], untested: "No question gives the age", untestedKinds: ["missing-fact"] });
  const { onActivity, drop } = await build({ answers: { rules: (body) => json(200, { reply: replyFor((body as unknown as RulesInput).units, { "Ask each property": [lacking] }), model: "synth-model", durationMs: 1, issues: [] }) } });
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  fireEvent.click(await screen.findByRole("button", { name: /^Add a question/ }));
  fireEvent.change(screen.getByLabelText(/^Question$/), { target: { value: "How old is the property?" } });
  await waitFor(() => expect(onActivity.mock.lastCall![0].rules).toMatchObject({ questions: 1 }));
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  drop();
  expect(screen.getByRole("alertdialog").textContent).toContain("1 question that you did not add. Replace");
  answer(/^Stay here/);
  await chooseReference();
  expect(screen.getByRole("alertdialog").textContent).toContain("1 question that you did not add. Change the reference scheme?");
  answer(/^Stay here/);
  expect(screen.getByLabelText<HTMLInputElement>(/^Question$/).value).toBe("How old is the property?");
});

it("still asks about the review after a download with no rules", async () => {
  const { onActivity, drop } = await build();
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toMatchObject({ running: false, rules: { decisions: 0 } }));
  importWithNoRules();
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
  fireEvent.click(screen.getByRole("button", { name: `Show ${REFERENCE_TEXT.title}` }));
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
  importWithNoRules();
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
  importWithNoRules();
  fireEvent.click(screen.getByRole("button", { name: STEP_TEXT.download }));
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(screen.getByRole("status", { name: RULES_TEXT.statusLabel }).textContent).toMatch(/did not read/));
  await waitFor(() => expect(onActivity.mock.lastCall![0]).toEqual({ running: false }));
  drop();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

describe("a page plan with no build", () => {
  const PLAN_WORDS = "You have a page plan that you did not build.";
  async function plan(answers: Parameters<typeof specAct>[0] = {}) {
    const onActivity = vi.fn<(activity: BuildActivity) => void>();
    render(<BuildPanel handOver={noHandOver()} jobs={buildJobs(specAct(answers).fetch)} onSessionEnded={vi.fn()} onActivity={onActivity} />);
    const drop = (name = "synth.txt") => fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([SPEC], name)] } });
    drop();
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
    return { drop, onActivity };
  }
  const words = () => screen.getByRole("alertdialog").textContent;

  it("does not go with no question for a new file or another reference scheme", async () => {
    const { drop, onActivity } = await plan();
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    await waitFor(() => expect(onActivity.mock.lastCall![0]).toEqual({ running: false, plan: true }));
    drop();
    expect(words()).toContain(`${PLAN_WORDS} Replace it?`);
    answer(/^Stay here/);
    await chooseReference();
    expect(words()).toContain(`${PLAN_WORDS} Change the reference scheme?`);
    answer(/^Stay here/);
    expect(screen.getByRole("button", { name: SPEC_PLAN_TEXT.confirm })).toBeTruthy();
    await chooseReference();
    answer(/^Yes/);
    await screen.findByText(LOADED);
    expect(screen.queryByRole("button", { name: SPEC_PLAN_TEXT.confirm })).toBeNull();
    // Nothing is left to lose.
    fireEvent.click(screen.getByRole("button", { name: REFERENCE_TEXT.remove }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks also while the plan call runs", async () => {
    const { drop, onActivity } = await plan({ plan: () => deferred<Response>().promise });
    await waitFor(() => expect(onActivity.mock.lastCall![0].running).toBe(true));
    drop();
    expect(words()).toContain("You have a build that runs now. Replace it?");
    answer(/^Stay here/);
    await chooseReference();
    expect(words()).toContain("You have a build that runs now. Change the reference scheme?");
  });
});

describe("the check of the rules against the whole specification, in the state of the build", () => {
  const [QUOTE, OTHER] = ["Refer a property over 100 years old", "Nothing to ask here"];
  const rule = given(QUOTE, { anyOf: [[test("OldYN", "is", "Yes")]], reason: QUOTE, authorityLevel: 1 });
  const rules = (body: object) => json(200, { reply: replyFor((body as RulesInput).units, { "Ask each property": [rule] }), model: "synth-model", durationMs: 1, issues: [] });
  // The first section also asks a question that the rule can test.
  const section = ({ section: { title } }: ActBody) => {
    const own = REPLIES[title]!;
    const options = ["Yes", "No"].map((value) => ({ key: value, value }));
    return sectionReply(title === "1. Proposer" ? { ...own, operations: [...own.operations, addQuestion("Page1", "OldYN", { controlType: "DropDown", options })] } : own);
  };
  const state = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent;
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const against = (quote?: string) => json(200, { reply: { rules: [{ id: "rule-1", against: quote === undefined ? [] : [{ kind: "opposite", quote }] }] } });

  it("says that the check runs, and an unanswered contradiction then blocks the import", async () => {
    const check = deferred<Response>();
    await build({ answers: { rules, section, opposites: () => check.promise } });
    fireEvent.click(button(RULES_TEXT.start));
    await waitFor(() => expect(state()).toContain(SPEC_BUILD_TEXT.ruleCheck.running));
    expect(button(STEP_TEXT.import).disabled).toBe(false);
    check.resolve(against(OTHER));
    await waitFor(() => expect(state()).toContain(SPEC_BUILD_TEXT.blocked(1)));
    expect(state()).not.toContain(SPEC_BUILD_TEXT.ruleCheck.running);
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${RULES_TEXT.acceptOpposite}`) }));
    await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
    expect(state()).toContain(SPEC_BUILD_TEXT.ready);
  });

  it("says that the check failed or left out a rule, until another try is complete", async () => {
    let call = 0;
    await build({ answers: { rules, section, opposites: () => ((call += 1) === 1 ? json(500, { error: "x" }) : call < 4 ? json(200, { reply: { rules: [] } }) : against()) } });
    fireEvent.click(button(RULES_TEXT.start));
    await waitFor(() => expect(state()).toContain(SPEC_BUILD_TEXT.ruleCheck.failed));
    const points = () => Number(/(\d+) open points? waits? for you/.exec(state() ?? "")?.[1] ?? 0);
    const before = points();
    fireEvent.click(button(RULES_TEXT.opposites.again));
    await waitFor(() => expect(state()).toContain(SPEC_BUILD_TEXT.ruleCheck.missing));
    expect(points()).toBe(before);
    fireEvent.click(button(RULES_TEXT.opposites.again));
    await waitFor(() => expect(points()).toBe(before - 1));
    for (const words of Object.values(SPEC_BUILD_TEXT.ruleCheck)) expect(state()).not.toContain(words);
  });

  it("says nothing about the check when the person imports with no rules", async () => {
    await build({ answers: { rules, section, opposites: () => json(500, { error: "x" }) } });
    fireEvent.click(button(RULES_TEXT.start));
    await waitFor(() => expect(state()).toContain(SPEC_BUILD_TEXT.ruleCheck.failed));
    importWithNoRules();
    expect(state()).not.toContain(SPEC_BUILD_TEXT.ruleCheck.failed);
  });
});
