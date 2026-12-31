// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { buildJobs } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { addPage, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { correction, q, rows } from "../../../test/spec-kennel";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { SPEC_REASON } from "../../domain/build/spec-result";
import { BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { CORRECTION_TEXT } from "./SpecCorrection";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SUGGEST_TEXT } from "./SpecSuggestions";

// The form that gives options to a list with no options (slice 11). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

const TERM = "Boarding term";
const TEXT = `1. Kennel\n${rows(`K1 | ${TERM} | Dropdown | Yes | 12 months as standard`)}2. Vet\n${rows("K2 | Vet name | Text | Yes | ")}Refer a kennel with more than 20 dogs.\n`;
const PLAN = { pages: [{ title: "Kennel", sectionIds: ["section-1", "section-2"] }], notUsed: [] };
const FIRST = { operations: [addPage("PageKennel", "Kennel"), q("Term", TERM, "DropDown")], notBuilt: null };
const SECOND = { operations: [q("Vet", "Vet name")], notBuilt: null };
const REASON = correction({ reasons: [{ fault: "no-options:Term", reason: "The section gives no answers." }] });
const DOGS = { quote: "Refer a kennel with more than 20 dogs", question: "Number of dogs", controlType: "Number", options: [], table: null, page: "PageKennel", reason: "The rule needs it." };

type Answer = (body: ActBody) => Response | Promise<Response>;
async function build({ section = (body) => sectionReply(body.section.title.startsWith("1") ? FIRST : SECOND), suggest = () => sectionReply({ suggestions: [DOGS], notes: [] }), correct = () => sectionReply(REASON) }: { section?: Answer; suggest?: Answer; correct?: Answer } = {}) {
  const onImport = vi.fn();
  const api = specAct({ plan: () => planReply(PLAN), section, correct, suggest });
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport, download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  importWithNoRules();
  return { api, onImport };
}
const statusBox = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel });
const status = () => statusBox().textContent ?? "";
const finished = () => waitFor(() => {
  expect(status()).toContain(SPEC_BUILD_TEXT.done);
  expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
});
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: CORRECTION_TEXT.optionsLabel(TERM) });
const addButton = () => button(`${CORRECTION_TEXT.addOptions}: ${TERM}`);
const give = (text: string) => {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.click(addButton());
};
const block = () => screen.queryAllByText(SPEC_REASON.emptyLists([TERM], true));
const givenList = () => screen.getByRole("list", { name: CORRECTION_TEXT.given }).textContent;

it("takes the options of the person, removes the fault and the block, and makes no call", async () => {
  const { api } = await build();
  await finished();
  expect(block()).not.toEqual([]);
  expect(SPEC_REASON.emptyLists([TERM], true)).toContain(`"${CORRECTION_TEXT.open}"`);
  expect(button(STEP_TEXT.download).disabled).toBe(true);
  const calls = api.calls.length;
  give(" 6 months \n\n12 months\n");
  expect(api.calls).toHaveLength(calls);
  expect(screen.queryByRole("list", { name: CORRECTION_TEXT.open })).toBeNull();
  expect(block()).toEqual([]);
  expect(status()).toContain(CORRECTION_TEXT.optionsAdded(TERM, 2));
  expect(status()).toContain(SPEC_BUILD_TEXT.ready);
  expect(document.activeElement).toBe(statusBox().closest("[tabindex='-1']"));
});

it("marks the options as given by the person", async () => {
  await build();
  await finished();
  give("6 months\n12 months");
  expect(givenList()).toContain(`"${TERM}": 6 months, 12 months.`);
  openPages();
  const section = screen.getByRole("listitem", { name: "1. Kennel" });
  fireEvent.click(within(section).getByRole("button", { name: /built item/ }));
  expect(section.textContent).toContain(`with the answers: 6 months, 12 months ${SPEC_BUILD_TEXT.givenOptions}`);
});

it.each([
  ["", CORRECTION_TEXT.optionProblem({ kind: "empty" })],
  ["6 months\n6 MONTHS", CORRECTION_TEXT.optionProblem({ kind: "repeated", option: "6 MONTHS" })],
  ["- Select -\n6 months", CORRECTION_TEXT.optionProblem({ kind: "prompt", option: "- Select -" })],
  ["a".repeat(201), CORRECTION_TEXT.optionProblem({ kind: "long", option: "a".repeat(201) })],
])("refuses %j with a message at the field, and keeps the text", async (text, message) => {
  await build();
  await finished();
  give(text);
  expect(screen.getByRole("alert").textContent).toBe(message);
  expect(field().getAttribute("aria-invalid")).toBe("true");
  expect(field().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
  expect(field().value).toBe(text);
  expect(document.activeElement).toBe(field());
  fireEvent.change(field(), { target: { value: "6 months" } });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("is off while a call runs", async () => {
  await build({ suggest: () => new Promise<Response>(() => undefined) });
  await waitFor(() => expect(status()).toContain(SUGGEST_TEXT.working));
  expect([field().disabled, addButton().disabled]).toEqual([true, true]);
  fireEvent.click(button(SPEC_BUILD_TEXT.stop));
  expect([field().disabled, addButton().disabled]).toEqual([false, false]);
});

it("keeps the options through an accepted suggestion, a new suggestion run, and another section that runs again", async () => {
  let isDown = true;
  const { api, onImport } = await build({ section: (body) => (body.section.title.startsWith("1") ? sectionReply(FIRST) : isDown ? json(502, { error: "failed" }) : sectionReply(SECOND)) });
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull());
  give("6 months\n12 months");
  isDown = false;
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 2. Vet`));
  await finished();
  await screen.findByRole("list", { name: SUGGEST_TEXT.title });
  fireEvent.click(button(`${SUGGEST_TEXT.accept}: ${DOGS.question}`));
  expect(givenList()).toContain("6 months, 12 months");
  expect(status()).not.toContain(CORRECTION_TEXT.optionsAdded(TERM, 2));
  expect(JSON.stringify(api.bodies("build-suggest").at(-1)!.pages)).toContain("12 months");
  fireEvent.change(screen.getByLabelText(STEP_TEXT.name), { target: { value: "Kennels" } });
  fireEvent.click(button(STEP_TEXT.import));
  await waitFor(() => expect(onImport).toHaveBeenCalled());
  const files = [...(onImport.mock.calls[0]![0] as BuiltBundle).files.values()].map((bytes) => new TextDecoder().decode(bytes)).join("\n");
  expect(files).toContain("6 months");
  expect(files).toContain(DOGS.question);
});

it("does not add an option of another section to the list, and says so at that section", async () => {
  let isDown = true;
  const more = { op: "add-option", formName: "Term", option: { key: "Invented", value: "Invented" } };
  await build({ section: (body) => (body.section.title.startsWith("1") ? sectionReply(FIRST) : isDown ? json(502, { error: "failed" }) : sectionReply({ ...SECOND, operations: [...SECOND.operations, more] })) });
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull());
  give("6 months\n12 months");
  isDown = false;
  fireEvent.click(button(`${SPEC_BUILD_TEXT.runAgain}: 2. Vet`));
  await finished();
  openPages();
  expect(screen.getByRole("listitem", { name: "2. Vet" }).textContent).toContain(SPEC_BUILD_TEXT.refusedOptions(TERM, ["Invented"]));
  openPages();
  const section = screen.getByRole("listitem", { name: "1. Kennel" });
  fireEvent.click(within(section).getByRole("button", { name: /built item/ }));
  expect(section.textContent).toContain(`with the answers: 6 months, 12 months ${SPEC_BUILD_TEXT.givenOptions}`);
});

it.each([
  ["12 months", false],
  ["6 months", true],
])("says if the specification does not give the answer %j of a correction: %j", async (value, isUnlisted) => {
  const version = { name: "Term", text: TERM, controlType: "DropDown", options: [{ key: value, value }] };
  await build({ correct: () => sectionReply(correction({ questions: [version] })) });
  await finished();
  const changed = screen.getByRole("list", { name: CORRECTION_TEXT.changed }).textContent!;
  expect(changed).toContain(`the answers ${value}`);
  expect(changed.includes(CORRECTION_TEXT.unlisted)).toBe(isUnlisted);
});

it("says to go on with the build while the list of the faults is not on the page", async () => {
  await build({ section: (body) => (body.section.title.startsWith("1") ? sectionReply(FIRST) : new Promise<Response>(() => undefined)) });
  await waitFor(() => expect(status()).toContain("2. Vet"));
  fireEvent.click(button(SPEC_BUILD_TEXT.stopBuild));
  expect(block()).toEqual([]);
  expect(screen.queryAllByText(SPEC_REASON.emptyLists([TERM], false))).not.toEqual([]);
});

it("gives two lists with the same text labels that differ", async () => {
  const same = { operations: [...FIRST.operations, q("Term2", TERM, "DropDown"), addPage("PageVet", "Vets"), { ...q("Term3", TERM, "DropDown"), page: "PageVet" }], notBuilt: null };
  await build({ section: (body) => sectionReply(body.section.title.startsWith("1") ? same : SECOND) });
  await finished();
  const places = [' on the page "Kennel" (1 of 2)', ' on the page "Kennel" (2 of 2)', ' on the page "Vets"'];
  for (const place of places) {
    expect(screen.getByRole("textbox", { name: CORRECTION_TEXT.optionsLabel(TERM, place) })).toBeTruthy();
    expect(button(`${CORRECTION_TEXT.addOptions}: ${TERM}${place}`)).toBeTruthy();
  }
});

it("says the result, then the problem, then what the person can do, each one time", async () => {
  await build();
  await finished();
  expect(status()).toBe("The build ended. 2 sections built. 1 problem blocks the import. You can accept 1 suggested question.");
  expect(document.querySelector(".spec-status")!.className).toContain("banner--stop");
});

it("goes to the field of the options from the status, and scrolls to its fault", async () => {
  await build();
  await finished();
  const scrolled: Element[] = [];
  Element.prototype.scrollIntoView = function () {
    scrolled.push(this);
  };
  fireEvent.click(button(SPEC_BUILD_TEXT.toProblem(1)));
  expect(document.activeElement).toBe(field());
  expect(scrolled).toEqual([field().closest("li")]);
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  give("6 months");
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.toProblem(1) })).toBeNull();
});

it("has no such button while a call runs", async () => {
  await build({ suggest: () => new Promise<Response>(() => undefined) });
  await waitFor(() => expect(status()).toContain(SUGGEST_TEXT.working));
  expect(screen.queryByRole("button", { name: SPEC_BUILD_TEXT.toProblem(1) })).toBeNull();
});
