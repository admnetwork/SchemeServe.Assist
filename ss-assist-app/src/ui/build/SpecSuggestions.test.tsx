// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { buildJobs } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { PLAN, REPLIES, addColumns, item, modelFailure, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { specParts } from "../../domain/build/spec-suggest-parts";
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
async function build(suggest: Answer, section?: Answer, onImport = vi.fn(), ended = vi.fn(), text = TEXT) {
  const api = specAct({ plan: () => planReply(PLAN), suggest, ...(section === undefined ? {} : { section }) });
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  importWithNoRules();
  return api;
}
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const accept = (text: string) => button(`${SUGGEST_TEXT.accept}: ${text}`);
const undo = (text: string) => button(`${SUGGEST_TEXT.undo}: ${text}`);
const row = (text: string) => within(within(screen.getByRole("list", { name: SUGGEST_TEXT.title })).getByRole("listitem", { name: text }));
const pages = () => {
  openPages();
  return screen.getByRole("list", { name: "Pages of the build" }).textContent ?? "";
};
const textOf = ({ files }: BuiltBundle) => [...files.values()].map((bytes) => new TextDecoder().decode(bytes)).join("\n");
const never = () => new Promise<Response>(() => undefined);

it("makes one call after the build, with the whole specification and the questions of the set", async () => {
  const api = await build(() => sectionReply(SUGGESTED));
  await finished();
  const [body, ...more] = api.bodies("build-suggest");
  expect(more).toEqual([]);
  expect(Object.keys(body!).sort()).toEqual(["otherSections", "pages", "sections", "task"]);
  expect(body!.sections).toEqual(specSections(TEXT).map(({ title, text }) => ({ title, above: [], text })));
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
  expect(row(AGE.question).getByRole("blockquote").textContent).toBe(`2. Premises\nAsk each property: its address and its use. ${AGE.quote}.`);
  expect(row(AGE.question).getByText(/"2\. Premises"/)).toBeTruthy();
  expect(within(row(AGE.question).getByRole("group", { name: "Assist says" })).getByText(AGE.reason)).toBeTruthy();
  expect(row(AGE.question).getByText(/Text of Premises.*optional/i)).toBeTruthy();
  expect(pages()).toContain("1 question");
  expect(screen.queryByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `4. Notes for the team\n${CRIME.quote}.`), { normalizer: (words) => words })).toBeNull();
  expect(row(AGE.question).getByText(SUGGEST_TEXT.from("2. Premises"))).toBeTruthy();
  // The whole section is closed. It has the text of the specification, with the same words marked.
  expect(document.querySelector(".spec-text")).toBeNull();
  fireEvent.click(row(AGE.question).getByRole("button", { name: `Read ${SUGGEST_TEXT.whole} of ${AGE.question}` }));
  const whole = document.querySelector(".spec-text")!;
  expect(whole.textContent).toBe(`2. Premises\nAsk each property: its address and its use. ${AGE.quote}.`);
  expect(whole.querySelector("mark")!.textContent).toBe(AGE.quote);
  expect(document.body.textContent).not.toContain("The rule:");
  expect(screen.getAllByText("Another section can change a rule. Check the specification when you are not sure.")).toHaveLength(1);
  // Text from the reply is never HTML.
  expect(document.querySelector("b, i")).toBeNull();
});

it("shows each rule that needs the answer, and the words of the model that it did not use", async () => {
  const { quote, ...age } = AGE;
  const shared = { ...age, quotes: [CRIME.quote, quote, "Refer each zebra"] };
  await build(() => sectionReply({ suggestions: [shared], notes: [] }));
  await finished();
  const one = row(AGE.question);
  expect(one.getAllByRole("blockquote").map((item) => item.querySelector("mark")!.textContent)).toEqual([quote, CRIME.quote]);
  expect(one.getByText(SUGGEST_TEXT.count(2))).toBeTruthy();
  for (const [index, title] of ["2. Premises", "4. Notes for the team"].entries()) {
    expect(one.getByText(SUGGEST_TEXT.from(title))).toBeTruthy();
    fireEvent.click(one.getByRole("button", { name: `Read ${SUGGEST_TEXT.whole} of ${AGE.question}, rule ${index + 1}, section "${title}"` }));
  }
  expect([...document.querySelectorAll(".spec-text mark")].map((item) => item.textContent)).toEqual([quote, CRIME.quote]);
  expect(one.getByText(SUGGEST_TEXT.unused("Refer each zebra"))).toBeTruthy();
  // The line of the accepted question names each rule too.
  fireEvent.click(accept(AGE.question));
  const line = screen.getByRole("list", { name: SPEC_BUILD_TEXT.accepted }).textContent!;
  for (const words of [quote, CRIME.quote, "4. Notes for the team"]) expect(line).toContain(words);
});

it("does not say that the build asks an accepted question a second time, when another suggestion has the same words", async () => {
  await build(() => sectionReply({ suggestions: [CRIME, { ...CRIME, controlType: "Text" }], notes: [] }));
  await finished();
  const buttons = () => screen.getAllByRole("button", { name: `${SUGGEST_TEXT.accept}: ${CRIME.question}` });
  expect(buttons()).toHaveLength(2);
  fireEvent.click(buttons()[0]!);
  expect(screen.queryByText(SUGGEST_TEXT.likeAccepted(CRIME.question))).toBeNull();
  expect(screen.getAllByText(SUGGEST_TEXT.like(CRIME.question))).toHaveLength(1);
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
  expect(screen.getByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `4. Notes for the team\n${CRIME.quote}.`), { normalizer: (words) => words })).toBeTruthy();
  expect(pages()).toContain("You accepted 1 suggested question for this page.");
  fireEvent.click(button(STEP_TEXT.import));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
  expect(textOf(onImport.mock.calls[0]![0])).toContain("criminal");
  fireEvent.click(undo(CRIME.question));
  expect(document.activeElement).toBe(accept(CRIME.question));
  expect(screen.queryByText(SPEC_BUILD_TEXT.acceptedFor(CRIME.question, "4. Notes for the team", `4. Notes for the team\n${CRIME.quote}.`), { normalizer: (words) => words })).toBeNull();
  fireEvent.click(button(STEP_TEXT.import));
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
  expect(textOf(onImport.mock.calls[1]![0])).not.toContain("criminal");
});

it("lets the person import the build while the call runs, and keeps the build after a stop", async () => {
  let isHeld = true;
  await build(() => (isHeld ? never() : sectionReply(SUGGESTED)));
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.ready));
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
  fireEvent.click(button(SPEC_BUILD_TEXT.stopBuild));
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
  expect(status()).not.toContain(SPEC_BUILD_TEXT.ready);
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
  fireEvent.click(button(SPEC_BUILD_TEXT.stopBuild));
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
  openPages();
  fireEvent.click(button("Do not build: 3. Heating"));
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
  expect(status()).toContain("Nothing blocks the import. You can accept 2 suggested questions.");
  // Suggestions alone are no problem, so the status is not red. It is amber for the section on no page.
  expect(document.querySelector(".spec-status")!.className).toContain("banner--unknown-outcome");
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.toProblem(1) })).toBeNull();
  fireEvent.click(button(SPEC_BUILD_TEXT.toSuggestions));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: SUGGEST_TEXT.title }));
  fireEvent.click(accept(AGE.question));
  expect(status()).toContain("You can accept 1 suggested question.");
  fireEvent.click(accept(CRIME.question));
  expect(status()).not.toMatch(/suggested/);
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.toSuggestions })).toBeNull();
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

// Three parts: section 1, sections 2 and 3, and section 4.
const PAD = "This line is about the company.\n".repeat(110);
const LONG = TEXT.replace(/\n(?=2\.|3\.)/g, `\n${PAD}`).replace(/\n(3\. Heating)/, "\n$1") + PAD;
const partOf = (body: ActBody) => (body as unknown as { sections: { title: string }[] }).sections.map(({ title }) => title).join();
const answerFor = (body: ActBody) => sectionReply({ suggestions: partOf(body).includes("2. Premises") ? [AGE] : partOf(body).includes("4. Notes") ? [CRIME] : [], notes: [] });
const buildLong = (suggest: Answer, ended = vi.fn()) => build(suggest, undefined, vi.fn(), ended, LONG);
function gate() {
  const waiting = new Map<string, () => void>();
  const hold: Answer = (body) => new Promise((resolve) => waiting.set(partOf(body), () => resolve(answerFor(body))));
  return { hold, waiting, open: (part: string) => waiting.get([...waiting.keys()].find((key) => key.includes(part))!)!() };
}
const names = () => within(screen.getByRole("list", { name: SUGGEST_TEXT.title })).getAllByRole("listitem").map((one) => one.getAttribute("aria-label"));

it("makes one call for each part, with its own sections and the titles of the others", async () => {
  const parts = specParts(specSections(LONG));
  expect(parts).toHaveLength(3);
  const api = await buildLong(answerFor);
  await finished();
  const bodies = api.bodies("build-suggest") as unknown as { sections: { text: string }[]; otherSections: string[]; pages: unknown }[];
  expect(bodies).toHaveLength(3);
  expect(bodies.flatMap(({ sections }) => sections).map(({ text }) => text).join("")).toBe(LONG);
  expect(bodies[0]!.otherSections).toEqual(["2. Premises", "3. Heating", "4. Notes for the team"]);
  expect(bodies[1]!.pages).toEqual(bodies[0]!.pages);
  expect(names()).toEqual([AGE.question, CRIME.question]);
});

it("shows how many parts are complete and each suggestion as it arrives, with Accept off until the end", async () => {
  const { hold, waiting, open } = gate();
  await buildLong(hold);
  await waitFor(() => expect(waiting.size).toBe(3));
  expect(status()).toContain(SUGGEST_TEXT.progress(0, 3));
  open("4. Notes");
  await waitFor(() => expect(status()).toContain(SUGGEST_TEXT.progress(1, 3)));
  expect(names()).toEqual([CRIME.question]);
  expect(accept(CRIME.question).disabled).toBe(true);
  open("2. Premises");
  await waitFor(() => expect(names()).toEqual([AGE.question, CRIME.question]));
  open("1. Proposer");
  await finished();
  expect(accept(CRIME.question).disabled).toBe(false);
});

it("keeps the other parts when one fails, names its sections, and tries only that part again", async () => {
  let isFailing = true;
  const api = await buildLong((body) => (isFailing && partOf(body).includes("2. Premises") ? modelFailure(3046) : answerFor(body)));
  await finished();
  expect(names()).toEqual([CRIME.question]);
  const missing = screen.getByRole("list", { name: SUGGEST_TEXT.missing });
  expect(missing.textContent).toContain('"2. Premises", "3. Heating"');
  expect(missing.textContent).not.toContain("1. Proposer");
  expect(status()).toContain(SUGGEST_TEXT.notRead(2));
  fireEvent.click(accept(CRIME.question));
  isFailing = false;
  fireEvent.click(button(SUGGEST_TEXT.again));
  await waitFor(() => expect(names()).toEqual([AGE.question, CRIME.question]));
  await finished();
  expect(api.bodies("build-suggest")).toHaveLength(4);
  expect(row(CRIME.question).getByText(SUGGEST_TEXT.accepted)).toBeTruthy();
  expect(screen.queryByRole("list", { name: SUGGEST_TEXT.missing })).toBeNull();
});

it("stops the other parts after 3 failed calls in a row, and says why", async () => {
  // The last section is long, so it is in many parts.
  const text = LONG + PAD.repeat(12);
  const parts = specParts(specSections(text));
  let isFailing = true;
  const api = await build(() => (isFailing ? json(502, { error: "bad-reply", message: "No answer." }) : sectionReply({ suggestions: [], notes: [] })), undefined, vi.fn(), vi.fn(), text);
  await finished();
  const made = api.bodies("build-suggest").length;
  expect(made).toBeLessThan(parts.length);
  const missing = screen.getByRole("list", { name: SUGGEST_TEXT.missing });
  expect(missing.children).toHaveLength(parts.length);
  expect(missing.textContent).toContain(SUGGEST_TEXT.failures);
  isFailing = false;
  fireEvent.click(button(SUGGEST_TEXT.again));
  await waitFor(() => expect(screen.queryByRole("list", { name: SUGGEST_TEXT.missing })).toBeNull());
  expect(api.bodies("build-suggest")).toHaveLength(made + parts.length);
});

it("makes no automatic new try, as the other build calls", async () => {
  const late = () => json(503, { error: "unavailable", message: "The model is not available now." });
  const api = await buildLong((body) => (partOf(body).includes("2. Premises") ? late() : answerFor(body)));
  await finished();
  expect(api.bodies("build-suggest")).toHaveLength(3);
  expect(screen.getByRole("list", { name: SUGGEST_TEXT.missing }).textContent).toBe('"2. Premises", "3. Heating": The model is not available now.');
});

it("stops each call, names the parts that did not arrive, and goes on with them only", async () => {
  const { hold, waiting, open } = gate();
  let isHeld = true;
  const api = await buildLong((body) => (isHeld ? hold(body) : answerFor(body)));
  await waitFor(() => expect(waiting.size).toBe(3));
  open("4. Notes");
  await waitFor(() => expect(names()).toEqual([CRIME.question]));
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  expect(api.calls.filter(({ init }) => (JSON.parse(String(init.body)) as ActBody).task === "build-suggest").every(({ init }) => init.signal!.aborted)).toBe(true);
  expect(screen.getByRole("list", { name: SUGGEST_TEXT.missing }).children).toHaveLength(2);
  isHeld = false;
  fireEvent.click(button(SUGGEST_TEXT.again));
  await waitFor(() => expect(names()).toEqual([AGE.question, CRIME.question]));
  expect(api.bodies("build-suggest")).toHaveLength(5);
});

it("ends the session one time when each part gets a 401", async () => {
  const ended = vi.fn();
  await buildLong(() => json(401, { error: "unauthorized" }), ended);
  await finished();
  expect(ended).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("list", { name: SUGGEST_TEXT.missing }).children).toHaveLength(3);
});

it("tells the person before Accept that two suggestions can be the same", async () => {
  const country = { ...CRIME, question: "In which country is the property?", controlType: "Text" };
  const place = { ...AGE, question: "Is the property in Wales?", controlType: "YesNo" };
  await buildLong((body) => sectionReply({ suggestions: partOf(body).includes("2. Premises") ? [place] : partOf(body).includes("4. Notes") ? [country] : [], notes: [] }));
  await finished();
  expect(row(place.question).getByText(SUGGEST_TEXT.near(country.question))).toBeTruthy();
  expect(row(country.question).getByText(SUGGEST_TEXT.near(place.question))).toBeTruthy();
  fireEvent.click(accept(place.question));
  expect(row(country.question).queryByText(SUGGEST_TEXT.near(place.question))).toBeNull();
  expect(row(country.question).getByText(SUGGEST_TEXT.like(place.question))).toBeTruthy();
});

it("asks which question gives the fact before it adds one that can repeat a question of the build", async () => {
  const again = { ...CRIME, question: "Text of TradingName for the certificate", controlType: "Text", page: "Page1" };
  await build(() => sectionReply({ suggestions: [again, AGE], notes: [] }));
  await finished();
  const added = () => screen.queryByRole("list", { name: SPEC_BUILD_TEXT.accepted });
  fireEvent.click(accept(again.question));
  expect(screen.getByRole("alertdialog").textContent).toContain('The build asks "Text of TradingName". Does its answer give this fact?');
  expect(screen.getByRole("alertdialog").textContent).toContain(again.question);
  fireEvent.click(button("Use the question of the build"));
  expect(added()).toBeNull();
  fireEvent.click(accept(again.question));
  fireEvent.click(button("Add this question too"));
  expect(added()!.textContent).toContain(again.question);
  // No question of the build is near this one.
  fireEvent.click(accept(AGE.question));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
