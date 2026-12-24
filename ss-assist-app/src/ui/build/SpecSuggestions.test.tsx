// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { PLAN, REPLIES, addColumns, item, modelFailure, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { specSections } from "../../domain/build/spec-sections";
import { BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SUGGEST_TEXT } from "./SpecSuggestions";

// The questions that the specification needs but does not ask for (slice 11 Task 34): the call, the list, Accept, and Undo.
// Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

const TEXT = [
  "1. Proposer\nAsk the name of the proposer.\n",
  "2. Premises\nAsk each property: its address and its use. Refer a property over 100 years old.\n",
  "3. Heating\nFor each property, ask the type of heating.\n",
  "4. Notes for the team\nDecline a proposer with a <b>criminal</b> record.\n",
].join("");
const AGE = { quote: "Refer a property over 100 years old", question: "In which year was the property built?", controlType: "Number", options: [], table: "Premises", page: null, reason: "The rule needs the <i>age</i>." };
const CRIME = { quote: "Decline a proposer with a <b>criminal</b> record", question: "Does the proposer have a <b>criminal</b> record?", controlType: "YesNo", options: [], table: null, page: "Page1", reason: "The rule declines the proposer." };
const LOST = { ...AGE, question: "Is there a lift?", quote: "Refer a property with a lift" };
const SUGGESTED = { suggestions: [AGE, CRIME, LOST], notes: [{ question: "TradingName", note: "Two lines fit better." }] };

type Answer = (body: ActBody) => Response | Promise<Response>;
async function build(suggest: Answer, section?: Answer, onImport = vi.fn(), ended = vi.fn()) {
  const api = specAct({ plan: () => planReply(PLAN), suggest, ...(section === undefined ? {} : { section }) });
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  return api;
}
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const accept = (text: string) => button(`${SUGGEST_TEXT.accept}: ${text}`);
const undo = (text: string) => button(`${SUGGEST_TEXT.undo}: ${text}`);
const row = (text: string) => within(within(screen.getByRole("list", { name: SUGGEST_TEXT.title })).getByRole("listitem", { name: text }));
const pages = () => screen.getByRole("list", { name: "Built pages" }).textContent ?? "";
const textOf = ({ files }: BuiltBundle) => [...files.values()].map((bytes) => new TextDecoder().decode(bytes)).join("\n");
const never = () => new Promise<Response>(() => undefined);

it("makes one call after the build, with the whole specification and the questions of the set", async () => {
  const api = await build(() => sectionReply(SUGGESTED));
  await finished();
  const [body, ...more] = api.bodies("build-suggest");
  expect(more).toEqual([]);
  expect(Object.keys(body!).sort()).toEqual(["pages", "sections", "task"]);
  expect(body!.sections).toEqual(specSections(TEXT).map(({ title, text }) => ({ title, text })));
  expect(JSON.stringify(body!.pages)).toContain("Premises_Heating");
  expect((JSON.parse(String(api.calls.at(-1)!.init.body)) as ActBody).task).toBe("build-suggest");
});

it("says before the Confirm that the model gets the whole specification", async () => {
  const api = specAct();
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: vi.fn(), download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  expect(screen.getByText(SPEC_PLAN_TEXT.lastCall)).toBeTruthy();
});

it("shows each suggestion with its rule, its section, and its reason, and puts nothing in the set", async () => {
  await build(() => sectionReply(SUGGESTED));
  await finished();
  expect(row(AGE.question).getByText(AGE.quote)).toBeTruthy();
  // The whole rule, with the words of the reply marked.
  expect(row(AGE.question).getByText(AGE.quote).tagName).toBe("MARK");
  expect(row(AGE.question).getByRole("blockquote").textContent).toBe(`Ask each property: its address and its use. ${AGE.quote}.`);
  expect(row(AGE.question).getByText(/"2\. Premises"/)).toBeTruthy();
  expect(within(row(AGE.question).getByRole("group", { name: "Assist says" })).getByText(AGE.reason)).toBeTruthy();
  expect(row(AGE.question).getByText(/Text of Premises.*optional/i)).toBeTruthy();
  expect(pages()).toContain("1 question");
  expect(screen.queryByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `${CRIME.quote}.`))).toBeNull();
  // Text from the reply is never HTML.
  expect(document.querySelector("b, i")).toBeNull();
});

it("says how many suggestions Assist did not use, and why, and shows the notes about the questions of the build", async () => {
  await build(() => sectionReply(SUGGESTED));
  await finished();
  const list = screen.getByRole("list", { name: SUGGEST_TEXT.dropped(1) });
  expect(list.textContent).toContain(LOST.question);
  expect(list.textContent).toContain(SUGGEST_TEXT.why.quote);
  expect(screen.getByRole("list", { name: SUGGEST_TEXT.notes }).textContent).toContain("Text of TradingName");
});

it("adds a suggestion after Accept, says so in the coverage, and removes it after Undo with the focus on the same button", async () => {
  const onImport = vi.fn();
  await build(() => sectionReply(SUGGESTED), undefined, onImport);
  await finished();
  accept(CRIME.question).focus();
  fireEvent.click(accept(CRIME.question));
  expect(document.activeElement).toBe(undo(CRIME.question));
  expect(row(CRIME.question).getByText(SUGGEST_TEXT.accepted)).toBeTruthy();
  expect(screen.getByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `${CRIME.quote}.`))).toBeTruthy();
  expect(pages()).toContain("You accepted 1 suggested question for this page.");
  fireEvent.click(button(STEP_TEXT.import));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
  expect(textOf(onImport.mock.calls[0]![0])).toContain("criminal");
  fireEvent.click(undo(CRIME.question));
  expect(document.activeElement).toBe(accept(CRIME.question));
  expect(screen.queryByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `${CRIME.quote}.`))).toBeNull();
  fireEvent.click(button(STEP_TEXT.import));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
  expect(textOf(onImport.mock.calls[1]![0])).not.toContain("criminal");
});

it("lets the person import the build while the call runs, and keeps the build after a stop", async () => {
  let isHeld = true;
  await build(() => (isHeld ? never() : sectionReply(SUGGESTED)));
  await waitFor(() => expect(status()).toContain(`${SUGGEST_TEXT.working} ${SUGGEST_TEXT.ready}`));
  expect(button(STEP_TEXT.import).disabled).toBe(false);
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  expect(status()).toContain(SPEC_BUILD_TEXT.done);
  expect(screen.getByText(SUGGEST_TEXT.stopped)).toBeTruthy();
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.goOn })).toBeNull();
  isHeld = false;
  fireEvent.click(button(SUGGEST_TEXT.again));
  await finished();
  expect(row(AGE.question).getByText(AGE.quote)).toBeTruthy();
  expect(screen.queryByText(SUGGEST_TEXT.stopped)).toBeNull();
});

it.each<[string, Answer]>([
  ["a call that fails", () => modelFailure(3046)],
  ["a reply that Assist cannot read", () => sectionReply({ suggestions: "none" })],
  ["a reply that the route could not read", () => sectionReply(null)],
])("keeps the build after %s, says that the suggestions are not available, and tries again", async (_name, fail) => {
  let calls = 0;
  await build((body) => (++calls === 1 ? fail(body) : sectionReply(SUGGESTED)));
  await finished();
  expect(screen.getByText(SUGGEST_TEXT.notAvailable, { exact: false })).toBeTruthy();
  expect(button(STEP_TEXT.import).disabled).toBe(false);
  fireEvent.click(button(SUGGEST_TEXT.again));
  await waitFor(() => expect(row(AGE.question).getByText(AGE.quote)).toBeTruthy());
  expect(calls).toBe(2);
});

it("ends the session on a 401 and keeps the build", async () => {
  const ended = vi.fn();
  await build(() => json(401, { error: "unauthorized" }), undefined, undefined, ended);
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  await finished();
  expect(button(STEP_TEXT.import).disabled).toBe(false);
});

it("makes the call after a resume of a stopped build", async () => {
  let isHeld = true;
  const api = await build(() => sectionReply(SUGGESTED), (body) => (isHeld && body.section.title.startsWith("3") ? never() : sectionReply(REPLIES[body.section.title])));
  await waitFor(() => expect(api.bodies("build-page")).toHaveLength(3));
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  expect(api.bodies("build-suggest")).toEqual([]);
  isHeld = false;
  fireEvent.click(button(SPEC_BUILD_TEXT.goOn));
  await finished();
  expect(api.bodies("build-suggest")).toHaveLength(1);
});

// Section 3 fails the first time.
const HEATING = { ...AGE, question: "What type of heating does the property have?" };
function heatingFails() {
  let calls = 0;
  const column = { ...addColumns("Premises"), columns: [item("Heating", { text: "Heating" })] };
  return (body: ActBody) => (!body.section.title.startsWith("3") ? sectionReply(REPLIES[body.section.title]) : ++calls === 1 ? modelFailure() : sectionReply({ operations: [column], notBuilt: null }));
}

it("holds the call while a section failed, and makes it when the section is built", async () => {
  const api = await build(() => sectionReply(SUGGESTED), heatingFails());
  await finished();
  expect(api.bodies("build-suggest")).toEqual([]);
  expect(screen.getByText(SUGGEST_TEXT.held)).toBeTruthy();
  expect(button(SUGGEST_TEXT.now)).toBeTruthy();
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 3. Heating`));
  await waitFor(() => expect(row(AGE.question).getByText(AGE.quote)).toBeTruthy());
  expect(api.bodies("build-suggest")).toHaveLength(1);
  expect(screen.queryByText(SUGGEST_TEXT.held)).toBeNull();
  expect(screen.getByText(SUGGEST_TEXT.lead)).toBeTruthy();
});

it("looks now when the person asks for it, and says that a suggestion can repeat a section that is not built", async () => {
  let isHeld = true;
  await build(() => (isHeld ? never() : sectionReply(SUGGESTED)), heatingFails());
  await finished();
  fireEvent.click(button(SUGGEST_TEXT.now));
  await waitFor(() => expect(status()).toContain(SUGGEST_TEXT.working));
  expect(status()).not.toContain(SUGGEST_TEXT.ready);
  expect(status()).toContain("1 problem blocks");
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  isHeld = false;
  fireEvent.click(button(SUGGEST_TEXT.again));
  await waitFor(() => expect(screen.getByText(SUGGEST_TEXT.leadOpen)).toBeTruthy());
  expect(screen.queryByText(SUGGEST_TEXT.lead)).toBeNull();
});

it("gives the button to look now for a stopped build, and calls again after the resume", async () => {
  let isHeld = true;
  const api = await build(() => sectionReply(SUGGESTED), (body) => (isHeld && body.section.title.startsWith("3") ? never() : sectionReply(REPLIES[body.section.title])));
  await waitFor(() => expect(api.bodies("build-page")).toHaveLength(3));
  expect(screen.queryByRole("button", { name: SUGGEST_TEXT.now })).toBeNull();
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  fireEvent.click(button(SUGGEST_TEXT.now));
  await waitFor(() => expect(row(AGE.question).getByText(AGE.quote)).toBeTruthy());
  expect(button(SPEC_BUILD_TEXT.goOn)).toBeTruthy();
  isHeld = false;
  // The new questions of section 3 need a new call.
  fireEvent.click(button(SPEC_BUILD_TEXT.goOn));
  await finished();
  expect(api.bodies("build-suggest")).toHaveLength(2);
});

it("keeps the button to look now after a reason not to build the last section that failed", async () => {
  await build(() => sectionReply(SUGGESTED), heatingFails());
  await finished();
  fireEvent.change(screen.getByLabelText("Reason not to build 3. Heating"), { target: { value: "By hand." } });
  fireEvent.submit(screen.getByLabelText("Reason not to build 3. Heating").closest("form")!);
  expect(status()).toContain(SPEC_BUILD_TEXT.ready);
  fireEvent.click(button(SUGGEST_TEXT.now));
  await waitFor(() => expect(screen.getByText(SUGGEST_TEXT.leadOpen)).toBeTruthy());
});

it("tells the person to compare an accepted question with a question that a later run of a section built", async () => {
  const api = await build(() => sectionReply({ suggestions: [HEATING, CRIME], notes: [] }), heatingFails());
  await finished();
  fireEvent.click(button(SUGGEST_TEXT.now));
  await waitFor(() => expect(accept(HEATING.question)).toBeTruthy());
  fireEvent.click(accept(HEATING.question));
  expect(row(HEATING.question).queryByText(SUGGEST_TEXT.likeAccepted("Heating"))).toBeNull();
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 3. Heating`));
  await waitFor(() => expect(api.bodies("build-suggest")).toHaveLength(2));
  await finished();
  expect(row(HEATING.question).getByText(SUGGEST_TEXT.accepted)).toBeTruthy();
  expect(row(HEATING.question).getByText(SUGGEST_TEXT.likeAccepted("Heating"))).toBeTruthy();
  expect(accept(CRIME.question)).toBeTruthy();
  // The section calls and the correction calls never get the accepted question. The second suggestion call does.
  expect(JSON.stringify([...api.bodies("build-page"), ...api.bodies("build-correct")])).not.toContain(HEATING.question);
  expect(JSON.stringify(api.bodies("build-suggest")[1]!.pages)).toContain(HEATING.question);
  fireEvent.click(undo(HEATING.question));
  expect(row(HEATING.question).getByText(SUGGEST_TEXT.like("Heating"))).toBeTruthy();
});

it("shows the words of the model for a rule that is not in the specification, and names the question that the build asks", async () => {
  const same = { ...CRIME, question: "text of tradingname?" };
  await build(() => sectionReply({ suggestions: [LOST, same], notes: [] }));
  await finished();
  const list = screen.getByRole("list", { name: SUGGEST_TEXT.dropped(2) });
  expect(list.textContent).toContain(`${SUGGEST_TEXT.why.quote} ${SUGGEST_TEXT.notInText(LOST.quote)}`);
  expect(list.textContent).toContain(`${SUGGEST_TEXT.why.asked} ${SUGGEST_TEXT.same("Text of TradingName")}`);
});

it("says that notes and dropped items alone are from before the last change", async () => {
  let calls = 0;
  await build(() => (++calls === 1 ? sectionReply({ suggestions: [LOST], notes: SUGGESTED.notes }) : modelFailure()), heatingFails());
  await finished();
  fireEvent.click(button(SUGGEST_TEXT.now));
  await screen.findByRole("list", { name: SUGGEST_TEXT.dropped(1) });
  expect(screen.queryByText(SUGGEST_TEXT.old)).toBeNull();
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 3. Heating`));
  await waitFor(() => expect(screen.getByText(SUGGEST_TEXT.old)).toBeTruthy());
  expect(screen.getByRole("list", { name: SUGGEST_TEXT.notes })).toBeTruthy();
});

it("names the number of open suggestions in the status", async () => {
  await build(() => sectionReply(SUGGESTED));
  await finished();
  expect(status()).toContain(SUGGEST_TEXT.count(2));
  fireEvent.click(accept(AGE.question));
  expect(status()).toContain(SUGGEST_TEXT.count(1));
  fireEvent.click(accept(CRIME.question));
  expect(status()).not.toMatch(/suggests/);
});

it("gives no new try when the specification is too large for the call", async () => {
  const api = await build(() => json(413, { error: "too_large", message: "Too large." }), heatingFails());
  await finished();
  fireEvent.click(button(SUGGEST_TEXT.now));
  await screen.findByText(SUGGEST_TEXT.tooLarge, { exact: false });
  expect(screen.queryByRole("button", { name: SUGGEST_TEXT.again })).toBeNull();
  expect(screen.queryByRole("button", { name: SUGGEST_TEXT.now })).toBeNull();
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 3. Heating`));
  await waitFor(() => expect(api.bodies("build-page")).toHaveLength(4));
  await finished();
  expect(api.bodies("build-suggest")).toHaveLength(1);
});

it("says that Assist found no missing question, and that the person must still read the rules", async () => {
  await build(() => sectionReply({ suggestions: [], notes: [] }));
  await finished();
  expect(screen.getByText(SUGGEST_TEXT.none)).toBeTruthy();
});
