// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { buildJobs } from "../../../test/build-hand-over";
import { REPLIES, addQuestion, modelFailure, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { deferred } from "../../../test/fake-fetch";
import { buildIds } from "../../domain/build/built-bundle";
import type * as CompareModule from "../../domain/build/spec-compare";
import type * as PartsModule from "../../domain/build/spec-not-checked";
import { BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { LONG_CALL_MS } from "../../jobs/build/open-calls";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { CORRECTION_TEXT } from "./SpecCorrection";
import { SPEC_PLAN_TEXT, NotUsed } from "./SpecPlan";
import { sectionsOf } from "../../../test/spec-kennel";

// A build with parts that Assist did not use, a check that did not run, and a call that takes too long (slice 11 Task 35). Synthetic
// values only.

const mocks = vi.hoisted(() => ({ fails: false, partsFail: false }));
vi.mock("../../domain/build/spec-compare", async (load) => {
  const real = await load<typeof CompareModule>();
  return { ...real, leftOutConditions: (...given: Parameters<typeof real.leftOutConditions>) => {
    if (mocks.fails) throw new Error("a fault");
    return real.leftOutConditions(...given);
  } };
});

vi.mock("../../domain/build/spec-not-checked", async (load) => {
  const real = await load<typeof PartsModule>();
  return { ...real, partsNotChecked: (...given: Parameters<typeof real.partsNotChecked>) => {
    if (mocks.partsFail) throw new Error("a fault");
    return real.partsNotChecked(...given);
  } };
});

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mocks.fails = false;
  mocks.partsFail = false;
});

const OWNER = "1. Proposer";
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const section = (title: string) => {
  openPages();
  return within(screen.getByRole("listitem", { name: title }));
};
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const own = REPLIES[OWNER]!.operations;
const LOSES = { operations: [...own, addQuestion("PageNone", "Lost", { text: "Fax line" })], notBuilt: null };
const BETTER = { operations: [...own, addQuestion("Page1", "Fax", { text: "Fax line" })], notBuilt: null };

const TEXT = Object.keys(REPLIES).map((title) => `${title}\nAsk it.\n`).join("") + "4. Notes for the team\nNothing.\n";
async function toBuild(api: ReturnType<typeof specAct>, text = TEXT) {
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: vi.fn(), download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  importWithNoRules();
}
// The first call of the owner loses a part, and answer gives each later one.
function withLoss(answer: () => Response | Promise<Response>) {
  let calls = 0;
  return specAct({ section: (body: ActBody) => (body.section.title !== OWNER ? sectionReply(REPLIES[body.section.title]) : (calls += 1) === 1 ? sectionReply(LOSES) : answer()) });
}
const again = `${SPEC_BUILD_TEXT.runAgain}: ${OWNER}`;
const items = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((one) => one.textContent);

it("counts the parts that are not in the build in the status, the review, and the import step, and does not block the import", async () => {
  await toBuild(withLoss(() => sectionReply(BETTER)));
  await finished();
  expect(status()).toContain(SPEC_BUILD_TEXT.lostParts(1, 1));
  expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy();
  expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy();
  fireEvent.click(button(SPEC_BUILD_TEXT.toSection(OWNER)));
  expect(document.activeElement?.textContent).toBe(OWNER);
  expect(items(STEP_TEXT.notes).join()).toMatch(/1 part of the reply/);
  expect(button(STEP_TEXT.import).disabled).toBe(false);
});

it("builds such a section again with no second copy of a question", async () => {
  const api = withLoss(() => sectionReply(BETTER));
  await toBuild(api);
  await finished();
  fireEvent.click(button(again));
  await waitFor(() => expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy());
  await finished();
  expect(status()).not.toContain(SPEC_BUILD_TEXT.lostParts(1, 1));
  expect(api.bodies("build-page").map((body) => body.section.title)).toEqual([OWNER, "2. Premises", "3. Heating", OWNER]);
  expect(JSON.stringify(api.bodies("build-page")[3]!.index)).not.toContain("TradingName");
  fireEvent.click(section(OWNER).getByRole("button", { name: /built items/ }));
  expect(section(OWNER).getAllByText(/TradingName/)).toHaveLength(1);
  expect(section(OWNER).getByText(/Fax line/)).toBeTruthy();
  expect(section("3. Heating").getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
  expect(screen.queryByRole("button", { name: again })).toBeNull();
});

it.each([
  ["failed", () => modelFailure(3046), "failed"],
  ["lost as many parts", () => sectionReply(LOSES), "not-better"],
] as const)("keeps the first result when the new call %s, and says so", async (_, answer, why) => {
  await toBuild(withLoss(answer));
  await finished();
  fireEvent.click(button(again));
  await waitFor(() => expect(section(OWNER).getByText(SPEC_BUILD_TEXT.firstStays[why])).toBeTruthy());
  await finished();
  expect(section(OWNER).getByText(/^The question "Fax line"\. /)).toBeTruthy();
  expect(button(STEP_TEXT.import).disabled).toBe(false);
  expect(button(again)).toBeTruthy();
});

it("keeps the first result when the person stops the new call", async () => {
  await toBuild(withLoss(() => deferred<Response>().promise));
  await finished();
  fireEvent.click(button(again));
  await waitFor(() => expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states.running)).toBeTruthy());
  fireEvent.click(button(SPEC_BUILD_TEXT.stopBuild));
  expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy();
  expect(button(STEP_TEXT.import).disabled).toBe(false);
  expect(button(again).disabled).toBe(false);
});

it("says when the check of the conditions did not run", async () => {
  mocks.fails = true;
  await toBuild(specAct());
  await finished();
  expect(screen.getByText(SPEC_BUILD_TEXT.conditionsNotChecked)).toBeTruthy();
});

it("keeps the build in view and says so when the check of the parts has a fault", async () => {
  mocks.partsFail = true;
  await toBuild(specAct());
  await finished();
  expect(screen.getByText(SPEC_BUILD_TEXT.partsNotChecked)).toBeTruthy();
  expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
});

it("says beside Run again that the corrections start from zero", async () => {
  await toBuild(withLoss(() => modelFailure(3046)));
  await finished();
  expect(section(OWNER).getByText(SPEC_BUILD_TEXT.runAgainNote)).toBeTruthy();
});

it("shows a call that runs for more than 2 minutes, and makes only that call again", async () => {
  const held = [deferred<Response>(), deferred<Response>()];
  let calls = 0;
  const api = specAct({ section: (body) => (body.section.title === OWNER ? held[(calls += 1) - 1]!.promise : sectionReply(REPLIES[body.section.title])) });
  const real = Date.now;
  await toBuild(api);
  await waitFor(() => expect(calls).toBe(1));
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.callAgain })).toBeNull();
  vi.spyOn(Date, "now").mockImplementation(() => real() + LONG_CALL_MS + 60_000);
  const one = await screen.findByRole("button", { name: SPEC_BUILD_TEXT.callAgain });
  expect(screen.getByText(SPEC_BUILD_TEXT.longCall(3, OWNER))).toBeTruthy();
  fireEvent.click(one);
  await waitFor(() => expect(calls).toBe(2));
  expect(api.calls.filter(({ init }) => init.signal?.aborted)).toHaveLength(1);
  await waitFor(() => expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.callAgain })).toBeNull());
  await act(async () => held[1]!.resolve(sectionReply(REPLIES[OWNER])));
  await finished();
  expect(section(OWNER).getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
});

it("says when code cannot tell which section makes the table of the items", () => {
  const plan = { pages: [{ title: "All", sectionIds: ["section-1", "section-2"] }], notUsed: [] };
  render(<NotUsed plan={plan} sections={sectionsOf("a\n", "b\n")} asks={[]} unclearItems={[{ noun: "boat", sectionIds: ["section-1", "section-2"] }, { noun: "vessel", sectionIds: [] }]} />);
  expect(items(SPEC_PLAN_TEXT.unclearItemsTitle)).toEqual([SPEC_PLAN_TEXT.unclearItem("boat", ["1. Part", "2. Part"]), SPEC_PLAN_TEXT.unclearItem("vessel", [])]);
});

it("gives the counts of the parts to decide and to compare in the status, and does not block the import for them", async () => {
  const table = "| Question | Answer type | Required | Notes |\n| --- | --- | --- | --- |\n";
  const text = `1. Proposer\n${table}| Trading style | Dropdown | Yes | Small, big |\n| Licence number | Text | Conditional | Required where many people work |\n`;
  const reply = { operations: [addQuestion("Page1", "Style", { text: "Trading style", controlType: "DropDown", options: ["Small", "big"].map((value) => ({ key: value, value })) }), addQuestion("Page1", "Licence", { text: "Licence number" })], conditions: [{ show: ["Licence"], question: "Style", test: "is", answers: ["big"] }], notBuilt: null };
  const plan = { pages: [{ title: "Client Details", sectionIds: ["section-1"] }], notUsed: [] };
  await toBuild(specAct({ plan: () => planReply(plan), section: () => sectionReply(reply) }), text);
  await finished();
  expect(status()).toContain(CORRECTION_TEXT.notCheckedStatus(0, 1));
  expect(button(STEP_TEXT.import).disabled).toBe(false);
});

it("leads to the parts to decide first, and is then not green", async () => {
  const text = "1. Proposer\n| Question | Answer type | Required | Notes |\n| --- | --- | --- | --- |\n| Trading style | Slider | Yes | |\n";
  const plan = { pages: [{ title: "Client Details", sectionIds: ["section-1"] }], notUsed: [] };
  await toBuild(specAct({ plan: () => planReply(plan), section: () => sectionReply({ operations: [addQuestion("Page1", "Style", { text: "Trading style" })], notBuilt: null }) }), text);
  await finished();
  expect(document.querySelector(".spec-status")!.className).toContain("banner--unknown-outcome");
  expect(status().indexOf("to decide")).toBeGreaterThan(-1);
  expect(status().indexOf(SPEC_BUILD_TEXT.ready)).toBeGreaterThan(status().indexOf("to decide"));
  const first = document.querySelector<HTMLButtonElement>(".spec-status button")!;
  expect(first.textContent).toBe(CORRECTION_TEXT.toDecide(1));
  fireEvent.click(first);
  expect((document.activeElement as HTMLElement).dataset.toDecide).toBe("");
  expect(button(STEP_TEXT.import).disabled).toBe(false);
});
