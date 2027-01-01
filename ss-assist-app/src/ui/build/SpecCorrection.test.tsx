// @vitest-environment jsdom
import { openAct } from "../../../test/act-stream";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import type { FakeFetch } from "../../../test/fake-fetch";
import { addPage, addTable, item, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { checklistOf, correction, kennel, list, q, rows, sectionsOf, version, when } from "../../../test/spec-kennel";
import { buildIds } from "../../domain/build/built-bundle";
import { TICK_TEXT } from "../../domain/build/spec-compare";
import { parseCorrectionReply } from "../../domain/build/spec-correct";
import { recordCorrection, startCorrections, type CorrectionState } from "../../domain/build/spec-correct-loop";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SECTION_NOTE_TEXT } from "./SpecSectionNotes";
import { specChecklist } from "../../domain/build/spec-checklist";
import { withTextReads } from "../../domain/build/spec-checklist-text";
import { SpecWordsProvider } from "./SpecWords";
import { CORRECTION_TEXT, SpecCorrection } from "./SpecCorrection";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// What the person sees of the correction of a build (slice 11 Task 33). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

const TEXT = `1. Kennel\n${rows("K1 | Kennel name | Text | Yes | ", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored", "K3 | Vet name | Text | Yes | ")}2. Alarm\n${rows("K4 | Alarm type | Dropdown | Yes | None, monitored", "K5 | Number of dogs kept | Number | Yes | ")}`;
const PLAN = { pages: [{ title: "Kennel", sectionIds: ["section-1", "section-2"] }], notUsed: [] };
const FIRST = { operations: [addPage("PageKennel", "Kennel"), q("NameOfIt", "Kennel name", "Text", { required: false }), q("Firm", "Monitoring firm", "Text", { required: false }), q("Fax", "Fax line")], notBuilt: null };
const SECOND = { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked")), q("Dogs", "Count of dogs kept", "Number")], notBuilt: null };
const ALARM = correction({ questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Monitored")] });
const KENNEL = correction({ conditions: [when("AlarmType", ["Monitored"], "Firm")], remove: ["Fax"], reasons: [{ fault: "missing:section-1/item:3", reason: "The vet is on the case." }] });

async function build(correct: (body: ActBody) => Response | Promise<Response>): Promise<FakeFetch> {
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => sectionReply(body.section.title.startsWith("1") ? FIRST : SECOND), correct });
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: vi.fn(), download: vi.fn() }} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([TEXT], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  return api;
}
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const items = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((item) => item.textContent);
const good = (body: ActBody) => sectionReply(body.section.title.startsWith("2") ? ALARM : KENNEL);

it("says what the model does in a correction", async () => {
  await build(() => openAct(actPhaseLine("thinking")).response);
  await waitFor(() => expect(status()).toContain(`${CORRECTION_TEXT.working(1, 1, 2, "1. Kennel")} ${PHASE_TEXT.thinking}`));
});

it("shows each change of Assist by the text of its question, with the words before and after", async () => {
  await build(good);
  await finished();
  const changes = items(CORRECTION_TEXT.changed).join("\n");
  expect(changes).toContain('"Kennel name" is now required.');
  expect(changes).toContain('"Alarm type" had the answers None, Linked. It now has the answers None, Monitored.');
  expect(changes).toContain('"Monitoring firm" now shows only when "Alarm type" is Monitored.');
  expect(changes).toContain('Assist removed "Fax line".');
  expect(changes).not.toMatch(/NameOfIt|AlarmType/);
});

it("shows each fault that stays, with the reason of the model under its label", async () => {
  await build(good);
  await finished();
  const list = within(screen.getByRole("list", { name: CORRECTION_TEXT.open }));
  expect(list.getAllByRole("listitem")).toHaveLength(1);
  expect(list.getByText(/The specification asks "Vet name"/)).toBeTruthy();
  expect(within(list.getByRole("group", { name: "Assist says" })).getByText("The vet is on the case.")).toBeTruthy();
  expect(status()).toContain("You can check 1 fault that stays.");
  expect(screen.queryByRole("button", { name: CORRECTION_TEXT.again })).toBeNull();
});

it("shows the questions that Assist cannot match, for the person", async () => {
  await build(good);
  await finished();
  expect(items(CORRECTION_TEXT.unsure).join("\n")).toContain('The specification asks "Number of dogs kept". The build has "Count of dogs kept".');
});

it("names the round and the section in the progress text, and stops and goes on", async () => {
  let isHeld = true;
  await build((body) => (isHeld ? new Promise<Response>(() => undefined) : good(body)));
  await waitFor(() => expect(status()).toContain(CORRECTION_TEXT.working(1, 1, 2, "1. Kennel")));
  fireEvent.click(screen.getByRole("button", { name: SPEC_BUILD_TEXT.stopBuild }));
  expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByPerson);
  isHeld = false;
  fireEvent.click(screen.getByRole("button", { name: SPEC_BUILD_TEXT.goOn }));
  await finished();
  expect(items(CORRECTION_TEXT.changed).join()).toContain("Monitored");
});

it("lets the person try again when a fault has no reason, and says which correction it did not use", async () => {
  let tries = 0;
  const api = await build((body) => {
    tries += 1;
    return tries <= 2 ? sectionReply(correction({ questions: body.section.title.startsWith("2") ? [version("AlarmType", "Alarm type", "DropDown")] : [] })) : good(body);
  });
  await finished();
  expect(screen.getByRole("list", { name: CORRECTION_TEXT.open }).textContent).toContain(CORRECTION_TEXT.causes["no-reason"]);
  expect(items(CORRECTION_TEXT.notUsed).join()).toContain("2. Alarm");
  fireEvent.click(screen.getByRole("button", { name: CORRECTION_TEXT.again }));
  await waitFor(() => expect(items(CORRECTION_TEXT.changed).join()).toContain("Monitored"));
  await finished();
  expect(api.calls.length).toBeGreaterThan(5);
  // The button went away, so the focus is on the status.
  expect(document.activeElement).toBe(screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).closest("[tabindex='-1']"));
});

function show(body: string, ...operations: object[]) {
  showState(startCorrections(kennel({ operations }), checklistOf(body)), body);
}

function showState(corrections: CorrectionState, ...bodies: string[]) {
  render(<SpecCorrection corrections={corrections} sections={sectionsOf(...bodies)} off={false} canCorrectAgain={false} onCorrectAgain={() => undefined} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
}

it("says what SchemeServe does with a tick box that Assist made required", () => {
  show(rows("K1 | I accept the terms | Checkbox | Yes | "), q("Terms", "I accept the terms", "CheckBox", { required: false }));
  expect(items(CORRECTION_TEXT.changed).join()).toContain(`"I accept the terms" is now required. ${TICK_TEXT}`);
});

it("shows a row that Assist cannot read, also when the build has nothing for it", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | | Text | Yes | Ask for the vet");
  show(body, q("KennelName", "Kennel name"));
  const text = items(CORRECTION_TEXT.unsure).join();
  expect(text).toContain("Assist cannot read this row of the specification");
  expect(text).toContain("Ask for the vet");
  expect(text).not.toMatch(/The build has \./);
});

it("names each section that Assist did not check, and says why, also with no change and no call", () => {
  const bodies = [rows("K1 | Kennel name | Text | Yes | "), "Ask the vet about the dogs.\n", rows("K2 | Alias | Text | Yes | "), rows("K3 | Fax | Text | Yes | ")];
  const build = kennel({ operations: [q("KennelName", "Kennel name")] }, { operations: [q("Vet", "Vet name")] });
  build.pages[0]!.sections.push({ sectionId: "section-3", state: "failed", failure: { kind: "unreadable" } } as (typeof build.pages)[0]["sections"][0]);
  showState(startCorrections(build, checklistOf(...bodies)), ...bodies);
  expect(items(CORRECTION_TEXT.unchecked)).toEqual([
    'Assist can read no table of questions in "2. Part".',
    'Assist has no result for "3. Part".',
    CORRECTION_TEXT.noPage(1),
  ]);
  expect(CORRECTION_TEXT.noPage(35)).toBe('35 sections have no question in the build. "What Assist builds", at the top, shows what each one is for.');
  expect(screen.queryByText(CORRECTION_TEXT.clean)).toBeNull();
  expect(screen.getByText(CORRECTION_TEXT.cleanInPart)).toBeTruthy();
});

it("says that no section was compared when the compare failed", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  showState(startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), { sections: [] }), body);
  expect(items(CORRECTION_TEXT.unchecked)).toEqual(['Assist could not compare "1. Part".']);
  expect(screen.queryByText(CORRECTION_TEXT.clean)).toBeNull();
});

const FIRM_BODY = rows("K1 | Kennel name | Text | Yes | ", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored", "K3 | Alarm type | Dropdown | Yes | None, monitored");
const firmState = (...alarm: string[]) => startCorrections(kennel({ operations: [q("KennelName", "Kennel name"), q("Firm", "Monitoring firm"), q("AlarmType", "Alarm type", "DropDown", list(...alarm))], conditions: [when("AlarmType", ["Monitored"], "Firm")] }), checklistOf(FIRM_BODY));
function reply(state: CorrectionState, fields: object): CorrectionState {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply }, 1);
}

it("gives the real cause when a call failed or when code refused the correction", () => {
  showState(recordCorrection(firmState("None", "Linked"), { failure: "call-failed" }, 1), FIRM_BODY);
  const text = screen.getByRole("list", { name: CORRECTION_TEXT.open }).textContent;
  expect(text).toContain(CORRECTION_TEXT.causes["call-failed"]);
  expect(text).not.toContain(CORRECTION_TEXT.causes["no-reason"]);
});

it("uses the text of a question and not its form name, in the faults and in the corrections that are not used", () => {
  const state = reply(firmState("None", "Linked"), {
    questions: [version("AlarmType", "Alarm type", "DropDown"), version("NoSuchName", "What?")],
    remove: ["KennelName"],
    reasons: [{ fault: "condition:section-1/item:2", reason: "AlarmType has no such answer." }],
  });
  showState(state, FIRM_BODY);
  const all = document.body.textContent ?? "";
  expect(all).toContain('"Monitored" is not an answer of "Alarm type"');
  expect(all).toContain('"Alarm type" has no such answer.');
  expect(all).toContain("a question that the build does not have");
  expect(all).not.toMatch(/AlarmType|KennelName|NoSuchName/);
});

it("names a list with no options, and says that it blocks the import", () => {
  const body = rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard");
  showState(startCorrections(kennel({ operations: [q("Term", "Boarding term", "DropDown")] }), checklistOf(body)), body);
  expect(items(CORRECTION_TEXT.open).join()).toContain('The list "Boarding term" has no options. Add them.');
  expect(screen.getByText(CORRECTION_TEXT.openLead).textContent).toMatch(/A list with no options blocks the import/);
});

it("shows the system name that a new question of a correction got, and why", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  showState(reply(startCorrections(kennel({ operations: [q("Fax", "Fax line")] }), checklistOf(body)), { operations: [q("ClientName", "Kennel name")] }), body);
  expect(items(CORRECTION_TEXT.changed).join()).toContain(SECTION_NOTE_TEXT.freed("Kennel name", "ClientName", "ClientName2", "reserved"));
});

it("names the part of a correction that SchemeServe does not accept, and shows the other changes", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Vet name | Text | Yes | ");
  const lost = { ...q("Vet", "Vet name"), page: "PageNone" };
  showState(reply(startCorrections(kennel({ operations: [q("Fax", "Fax line")] }), checklistOf(body)), { operations: [q("KennelName", "Kennel name"), lost] }), body);
  expect(items(CORRECTION_TEXT.changed).join()).toContain('Assist added "Kennel name".');
  expect(items(CORRECTION_TEXT.notUsed).join()).toContain('SchemeServe does not accept "Vet name". SchemeServe does not accept the page of the correction.');
});

it("does not show a reason from before a change as if it is still true", () => {
  const bodies = [rows("K1 | Kennel name | Text | Yes | ", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored"), rows("K3 | Alarm type | Dropdown | Yes | None, monitored")];
  let state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name"), q("Firm", "Monitoring firm")] }, { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked"))] }), checklistOf(...bodies));
  state = reply(state, { reasons: [{ fault: "condition:section-1/item:2", reason: "No such answer." }] });
  state = reply(state, { questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Monitored")] });
  showState(recordCorrection(state, { failure: "call-failed" }, 1), ...bodies);
  const text = screen.getByRole("list", { name: CORRECTION_TEXT.open }).textContent ?? "";
  expect(text).toContain(CORRECTION_TEXT.causes["call-failed"]);
  expect(text).toMatch(new RegExp(`${CORRECTION_TEXT.oldReason}.*No such answer\\.`));
});

it("gives a free system name to a question whose name differs only in capital letters", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Vet name | Text | Yes | ");
  showState(reply(startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body)), { operations: [q("kennelname", "Vet name")] }), body);
  expect(items(CORRECTION_TEXT.changed).join()).toContain('Assist added "Vet name".');
  expect(screen.queryByRole("list", { name: CORRECTION_TEXT.notUsed })).toBeNull();
});

it("shows the covers with a sum insured first, and the other covers of a general sentence in one line", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  const cover = (text: string, more: object = {}) => ({ sectionId: "section-1", text, because: null, tableText: "Boats", name: text, isGeneral: true as const, dependents: [], why: "not-clear" as const, ...more });
  showState({ ...state, notMoved: [cover("Legal cover"), cover("Hull cover", { dependents: ["Hull sum insured"], hasAmount: true, why: "checks" }), cover("Crew cover", { why: "used-elsewhere" }), cover("Mast value", { isAmount: true })] }, body);
  const lines = items(CORRECTION_TEXT.notMoved);
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(/^"Hull cover" .*"Hull sum insured"/);
  expect(lines[1]).toMatch(/^"Mast value" .*it is not clear that each item needs its own answer/);
  expect(lines[2]).toMatch(/^These covers are asked one time for the policy: "Legal cover", "Crew cover"\./);
});

it("says that a table of the specification gives the cover of a question to each item", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  showState({ ...state, notMoved: [{ sectionId: "section-1", name: "Hull", text: "Hull amount", because: null, tableText: "Boats", dependents: ["Hull cover wanted?"], given: { cover: "Hull", heading: "Arranged for", words: "each of the boats", names: ["Hull", "HullYN"] }, why: "not-clear" }] }, body);
  expect(items(CORRECTION_TEXT.notMoved)[0]).toContain('A table of the specification has "Arranged for: each of the boats" for "Hull". These questions are asked one time for the policy: "Hull amount", "Hull cover wanted?". Assist did not move them, because it is not clear that each item needs its own answer.');
});

it("says what is wrong with a cover that stays, and which question stops the move", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  const cover = (stops: object) => ({ sectionId: "section-1", name: "Hull", text: "Hull cover", because: "Hull sum insured", tableText: "Boats", why: "used-elsewhere" as const, ...stops });
  const lineOf = (stops: object) => {
    showState({ ...state, notMoved: [cover(stops)] }, body);
    const [line] = items(CORRECTION_TEXT.notMoved);
    cleanup();
    return line;
  };
  const wrong = '"Hull cover" is asked one time for the policy, but its amount "Hull sum insured" is asked for each item of "Boats". So one answer decides for all the items.';
  expect(lineOf({ stops: { questions: ["Total hull sum insured"], hasCondition: false } })).toContain(`${wrong} Assist did not move it, because "Total hull sum insured" is asked one time for the policy and shows only for an answer of "Hull cover".`);
  expect(lineOf({ stops: { questions: [], hasCondition: true } })).toContain(`${wrong} Assist did not move it, because it has a condition of its own.`);
});

it("shows a total that the specification does not ask for as an extra question", () => {
  const body = "We ask for the food cost of a dog.\n";
  const sections = sectionsOf(body);
  const listed = { quote: "the food cost", text: "Food cost", type: "number", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
  const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("Cost", { text: "Food cost", controlType: "Money" })] });
  showState(startCorrections(kennel({ operations: [dogs, q("TotalCost", "Total food cost", "Money")] }), withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed] } })), body);
  expect(items(CORRECTION_TEXT.unsure).join("\n")).toContain('"Total food cost" is an extra question. Assist did not find it in the specification. It can be calculated from "Food cost" of each item of "Dogs". Remove it if nobody must type the total.');
});

it.each([[false, "optional"], [true, "required"]] as const)("says how the build has a question whose words Assist did not use (required: %s)", (required, words) => {
  const body = "| Question | Answer type |\n| --- | --- |\n| Kennel name | Text |\n";
  const checklist = checklistOf(body);
  const read = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId: section.items[0]!.id, part: "required" as const, text: "with a yes or no for each", setting: required ? ("optional" as const) : ("required" as const) }] } })) };
  showState(startCorrections(kennel({ operations: [q("KennelName", "Kennel name", "Text", { required })] }), read), body);
  expect(items(CORRECTION_TEXT.decide).join("\n")).toContain(`"Kennel name": the build has it as ${words}. Assist did not use the words that the model read for the required setting: "with a yes or no for each".`);
});

it("names the questions that stay behind in one line", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  const stay = (text: string) => ({ sectionId: "section-1", name: text, text, tableText: "Boats" });
  showState({ ...state, stayed: [stay("Hull survey"), stay("Crew")] }, body);
  expect(items(CORRECTION_TEXT.notMoved)).toEqual(['Assist asks other questions of the same section for each item of "Boats". But it asks these questions one time for the policy: "Hull survey", "Crew". Check if each item needs its own answer.']);
});

it("names the questions beside a table of the model in one closed line for each section, with the count", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  const stay = (text: string, sectionId = "section-1") => ({ sectionId, name: text, text, tableText: "Boats", isToCompare: true as const });
  showState({ ...state, stayed: [stay("Hull survey"), stay("Crew"), stay("Flares", "section-2")] }, body);
  expect(screen.queryByText(CORRECTION_TEXT.notMoved)).toBeNull();
  expect(screen.getByText(CORRECTION_TEXT.notChecked(0, 2))).toBeTruthy();
  expect(screen.queryByText(/Hull survey/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(2)) }));
  expect(screen.getByText(/^Assist asks other questions of the same section for each item of "Boats"\. But it asks these questions one time for the policy: "Hull survey", "Crew"\. Check if each item needs its own answer\. Section ".+"\.$/)).toBeTruthy();
  expect(screen.getByText(/But it asks this question one time for the policy: "Flares"\./)).toBeTruthy();
});

it("names the questions that a broker cannot read alone: open, or closed when the specification gives the text", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Is it heated? | Yes/No | Yes | ");
  show(body, q("KennelName", "Kennel name"), q("HeatedYN", "Is it heated?", "YesNo"), q("OwnYN", "Do you own it?", "YesNo"));
  expect(items(CORRECTION_TEXT.decide).join("\n")).toContain('A broker reads each question alone. This question does not say who or what "you" and "it" mean: "Do you own it?".');
  expect(screen.queryByText(/Is it heated/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) }));
  expect(screen.getByText(/The specification gives the text, so Assist did not change it. This question does not say who or what "it" means: "Is it heated\?"\./)).toBeTruthy();
});

it("names the covers without an amount in one closed line, and never in the open list", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(body));
  const cover = (text: string) => ({ sectionId: "section-1", name: text, text, tableText: "Boats", isPolicyCover: true as const });
  showState({ ...state, stayed: [cover("Legal cover"), cover("Crew cover")] }, body);
  expect(screen.queryByText(CORRECTION_TEXT.notMoved)).toBeNull();
  expect(screen.getByText(CORRECTION_TEXT.notChecked(0, 1))).toBeTruthy();
  const line = 'Assist keeps a cover without an amount with the policy: "Legal cover", "Crew cover".';
  expect(screen.queryByText(line)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) }));
  expect(screen.getByText(line)).toBeTruthy();
});

it("gives one closed line with the count of the questions that the specification does not say to require", () => {
  const body = "| Question | Notes |\n| --- | --- |\n| Kennel name | |\n| Vet name | |\n";
  show(body, q("KennelName", "Kennel name"), q("Vet", "Vet name"));
  expect(screen.queryByText(/"Kennel name", "Vet name"/)).toBeNull();
  expect(screen.queryByText(/to decide/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.notSaidLabel.required(2)) }));
  expect(screen.getByText('Section "1. Part": "Kennel name", "Vet name".')).toBeTruthy();
  expect(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.notSaidLabel.type(2)) })).toBeTruthy();
});

it("keeps the words that say nothing about a question in one closed row with the count", () => {
  const body = "| Question | Answer type |\n| --- | --- |\n| Kennel name | Text |\n";
  const checklist = checklistOf(body);
  const read = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId: section.items[0]!.id, part: "place" as const, text: "We also ask for the name of the kennel" }] } })) };
  showState(startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), read), body);
  expect(screen.queryByText(/We also ask for the name of the kennel/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.notUsedLabel(1)) }));
  expect(screen.getByText(/We also ask for the name of the kennel/)).toBeTruthy();
});

it("shows the parts to decide open, and the parts to compare closed, with both counts in the title", () => {
  const body = rows("K1 | Kennel size | Dropdown | Yes | Small, big", "K2 | Licence number | Text | Conditional | Required where many dogs stay", "K3 | Vet name | Text | Yes | ");
  const build = kennel({ operations: [q("Size", "Kennel size", "DropDown", list("Small", "big")), q("Licence", "Licence number"), q("Vet", "Vet name")], conditions: [when("Size", ["big"], "Licence", "Vet")] });
  showState(startCorrections(build, checklistOf(body)), body);
  expect(screen.getByRole("heading", { name: CORRECTION_TEXT.notChecked(1, 1) })).toBeTruthy();
  expect(items(CORRECTION_TEXT.decide)).toHaveLength(1);
  expect(items(CORRECTION_TEXT.decide)[0]).toMatch(/^"Vet name": .*The build shows it only when "Kennel size" is big\. Section "1\. Part"\./);
  expect(screen.queryByText(/many dogs stay/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) }));
  const row = items('Parts to compare of "1. Part"')[0];
  expect(row).toContain('"Licence number"');
  expect(row).toContain('The words of the specification for the condition: "Required where many dogs stay"');
  expect(row).toContain('Build: it shows only when "Kennel size" is big.');
});

// The covers of a boat (Nic, 2026-12-24): a cover with its sum insured for each item is asked in each item.
function marina(note: string, more: object[] = []) {
  const bodies = [rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required if hull cover required is yes"), rows(`C1 | Hull cover required? | Yes/No | Yes | ${note}`)];
  const boats = addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" }), item("HullSI", { text: "Hull sum insured", controlType: "Money" }), ...more] });
  const build = kennel({ operations: [boats] }, { operations: [q("HullYN", "Hull cover required?", "YesNo")], conditions: [when("HullYN", ["Yes"], "BoatsTbl_HullSI")] });
  render(<SpecCorrection corrections={startCorrections(build, checklistOf(...bodies))} sections={sectionsOf(...bodies)} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
}

it("names each cover that Assist asks in each item, with the reason and no form name", () => {
  marina("Applies per boat");
  const changes = items(CORRECTION_TEXT.changed).join("\n");
  expect(changes).toContain('"Hull cover required?" is now asked for each item of "Boats", because "Hull sum insured" is there.');
  expect(changes).not.toMatch(/does not say clearly|BoatsTbl|HullYN/);
});

it("says when the words of the specification are not clear about a cover that moved", () => {
  marina("");
  expect(items(CORRECTION_TEXT.changed).join("\n")).toContain("The specification does not say clearly if this cover is for each item or for the whole policy.");
});

it("gives the person a cover that Assist did not move", () => {
  marina("", [item("HullYN", { text: "Hull type" })]);
  const texts = items(CORRECTION_TEXT.notMoved).join("\n");
  expect(texts).toContain('"Hull cover required?" is asked one time for the policy, but it shows "Hull sum insured" for each item of "Boats".');
  expect(texts).not.toMatch(/BoatsTbl|HullYN/);
});

it("names a cover that the specification gives to each item, and one with no clear table", () => {
  for (const [note, title, text] of [
    ["Applies per boat", CORRECTION_TEXT.changed, '"Legal cover required?" is now asked for each item of "Boats", because the specification asks it for each item.'],
    ["Applies per vessel", CORRECTION_TEXT.notMoved, '"Legal cover required?" is asked one time for the policy, but the specification asks it for each item. Assist did not move it, because it is not clear which table has these items.'],
  ] as const) {
    const bodies = [rows("B1 | Boat name | Text | Yes | "), rows(`C1 | Legal cover required? | Yes/No | Yes | ${note}`)];
    const build = kennel({ operations: [addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" })] })] }, { operations: [q("LegalYN", "Legal cover required?", "YesNo")] });
    render(<SpecCorrection corrections={startCorrections(build, checklistOf(...bodies))} sections={sectionsOf(...bodies)} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
    expect(items(title).join("\n")).toContain(text);
    cleanup();
  }
});

it("names a cover that only a general sentence gives to each item, with the questions that depend on it", () => {
  const listed = { quote: "We ask if hull cover is required", text: "Hull cover required?", type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" } as const;
  const show = (amount: string) => {
    const sections = sectionsOf(rows("B1 | Boat name | Text | Yes | "), "Cover is arranged boat by boat. We ask if hull cover is required.\n");
    const list = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [{ ...listed, options: [], conditionAnswers: [] }] } });
    const boats = addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" })] });
    const build = kennel({ operations: [boats] }, { operations: [q("HullYN", "Hull cover required?", "YesNo"), q("HullSI", amount, "Money")], conditions: [when("HullYN", ["Yes"], "HullSI")] });
    render(<SpecCorrection corrections={startCorrections(build, list)} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
  };
  show("Hull sum insured");
  expect(items(CORRECTION_TEXT.changed).join("\n")).toContain('"Hull sum insured" is now asked for each item of "Boats", because it depends on "Hull cover required?", which moved there.');
  cleanup();
  show("Limit of indemnity");
  expect(screen.queryByText(CORRECTION_TEXT.notMoved)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) }));
  expect(screen.getByText('Assist keeps a cover without an amount with the policy: "Hull cover required?" (with "Limit of indemnity").')).toBeTruthy();
});

it("gives the person a question that shows an amount for each item, and does not call it a cover", () => {
  const bodies = [rows("B1 | Boat name | Text | Yes | ", "B2 | Trailer value | Money | Yes | "), rows("P1 | Is the proposer VAT registered? | Yes/No | Yes | ")];
  const boats = addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" }), item("TrailerValue", { text: "Trailer value", controlType: "Money" })] });
  const build = kennel({ operations: [boats] }, { operations: [q("VatYN", "Is the proposer VAT registered?", "YesNo")], conditions: [when("VatYN", ["Yes"], "BoatsTbl_TrailerValue")] });
  render(<SpecCorrection corrections={startCorrections(build, checklistOf(...bodies))} sections={sectionsOf(...bodies)} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
  const texts = items(CORRECTION_TEXT.notMoved).join("\n");
  expect(texts).toContain('"Is the proposer VAT registered?" is asked one time for the policy, but it shows "Trailer value" for each item of "Boats". Assist did not move it, because it is not clear that each item needs its own answer.');
  expect(texts + CORRECTION_TEXT.notMoved + CORRECTION_TEXT.notMovedLead).not.toMatch(/cover/i);
  expect(CORRECTION_TEXT.notMovedLead).toContain("You can ask for");
});

const NOTE = "The firm is optional and always shown.";
const noteOf = (title: string) => {
  openPages();
  return within(screen.getByRole("listitem", { name: title }));
};

it("says under the note of a section that Assist changed the section after it", async () => {
  FIRST.notBuilt = NOTE as never;
  SECOND.notBuilt = "A rule is not a question." as never;
  try {
    await build((body) => (body.section.title.startsWith("1") ? sectionReply(KENNEL) : sectionReply(correction({}))));
    await finished();
  } finally {
    FIRST.notBuilt = null;
    SECOND.notBuilt = null;
  }
  expect(noteOf("1. Kennel").getByText(NOTE)).toBeTruthy();
  expect(noteOf("1. Kennel").getByText('Assist also changed this section. See "Changed by Assist to follow the specification".')).toBeTruthy();
  expect(noteOf("2. Alarm").queryByText(SPEC_BUILD_TEXT.changedLater)).toBeNull();
});

it("names the texts of the specification that code put back, in one line for each section", () => {
  const body = rows("K1 | Vet cover required? | Yes/No | Yes | ", "K2 | Walks required? | Yes/No | Yes | ");
  const built = kennel({ operations: [q("VetYN", "Is vet cover required?", "YesNo"), q("WalksYN", "Is walks cover required?", "YesNo")] });
  const own = sectionsOf(body);
  render(<SpecCorrection corrections={startCorrections(built, checklistOf(body))} sections={own} off={false} canCorrectAgain={false} onCorrectAgain={() => undefined} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
  const lines = within(screen.getByRole("list", { name: CORRECTION_TEXT.changed })).getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(lines).toEqual([`The specification gives the text of these questions, so Assist put it back: "Vet cover required?" in place of "Is vet cover required?", "Walks required?" in place of "Is walks cover required?". Section "${own[0]!.title}".`]);
});

it("says that a question names no subject", () => {
  const body = rows("K1 | Kennel name | Text | Yes | ");
  const built = kennel({ operations: [q("KennelName", "Kennel name"), q("Story", "What happened?", "TextArea")] });
  render(<SpecCorrection corrections={startCorrections(built, checklistOf(body))} sections={sectionsOf(body)} off={false} canCorrectAgain={false} onCorrectAgain={() => undefined} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
  expect(screen.getByRole("list", { name: CORRECTION_TEXT.decide }).textContent).toContain('This question does not say what it is about: "What happened?".');
});

it("says which words ask about one item, for a question that moved because of them", () => {
  const listed = { quote: "We ask whether the boat is laid up", text: "Is the boat laid up?", type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" } as const;
  const sections = sectionsOf(rows("B1 | Boat name | Text | Yes | "), "We ask whether the boat is laid up.\n");
  const list = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [{ ...listed, options: [], conditionAnswers: [] }] } });
  const boats = addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" })] });
  const build = kennel({ operations: [boats] }, { operations: [q("LaidUpYN", "Is the boat laid up?", "YesNo")] });
  render(<SpecCorrection corrections={startCorrections(build, list)} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
  expect(items(CORRECTION_TEXT.changed).join("\n")).toContain('"Is the boat laid up?" is now asked for each item of "Boats", because the specification asks about one item: "We ask whether the boat is laid up".');
});

const readItem = (quote: string, text: string, fields: object = {}) => ({ quote, text, type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
// The view of a build of one section that a model read in a text.
function showRead(body: string, questions: object[], build: ReturnType<typeof kennel>, change: Partial<CorrectionState> = {}) {
  const sections = sectionsOf(body);
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions } } as Parameters<typeof withTextReads>[3]);
  const state = { ...startCorrections(build, checklist), ...change };
  render(
    <SpecWordsProvider sections={sections} checklist={checklist} build={state.build}>
      <SpecCorrection corrections={state} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />
    </SpecWordsProvider>,
  );
  return state;
}

it("shows the whole sentence for words such as \"If it is\", and never the words of another sentence as the condition", () => {
  const build = kennel({ operations: [q("RunYN", "Is there a dog run?", "YesNo"), q("RunLength", "Length of the run", "Number")], conditions: [when("RunYN", ["Yes"], "RunLength")] });
  showRead("Is there a dog run? We visit a kennel where we can. If there is, give us the length of the run.\n", [readItem("Is there a dog run", "Is there a dog run?"), readItem("give us the length of the run", "Length of the run", { type: "number", conditionQuote: "If there is" })], build);
  const toCompare = screen.queryByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) });
  if (toCompare !== null) fireEvent.click(toCompare);
  const page = document.body.textContent!;
  expect(page).toContain('"If there is, give us the length of the run."');
  expect(page).not.toContain("We visit a kennel where we can");
});

it("says that only the place is open for a question with the text of the specification, and says nothing when code moved it", () => {
  const build = kennel({ operations: [addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("ChipYN", { text: "Is the dog chipped?", controlType: "YesNo" })] })] });
  const body = "Is the dog chipped? We think about the policy here.\n";
  const questions = [readItem("Is the dog chipped", "Is the dog chipped?")];
  showRead(body, questions, build);
  expect(document.body.textContent).toContain('"Is the dog chipped?" has the same text in the specification and in the build. Assist is not certain of its place: the build asks it for each item of "Dogs".');
  expect(document.body.textContent).not.toContain('The build has "Is the dog chipped?"');
  cleanup();
  const move = { sectionId: "section-1", name: "Dogs_ChipYN", text: "Is the dog chipped?", table: "Dogs" } as unknown as CorrectionState["moves"][number];
  showRead(body, questions, build, { moves: [move] });
  expect(document.body.textContent).not.toContain("Assist is not certain of its place");
});

it("gives each line to decide a lead and quotation marks, with the types in the words of the screen", () => {
  const body = rows("K1 | Kennel fact | Slider | Yes | ");
  showState(startCorrections(kennel({ operations: [q("Fact", "Kennel fact")] }), checklistOf(body)), body);
  expect(items(CORRECTION_TEXT.decide)[0]).toContain('"Kennel fact": The specification says: "Slider".');
  cleanup();
  showRead("Tell us of the opening hours.\n", [readItem("the opening hours", "Opening hours")], kennel({ operations: [q("Hours", "Opening hours", "TextArea")] }));
  expect(items(CORRECTION_TEXT.decide)[0]).toContain('The specification gives the type "yes/no", and the build has a box of text.');
});

it("has the button for the words at a question that code moved", () => {
  const sections = sectionsOf(rows("B1 | Boat name | Text | Yes | "), "We ask whether the boat is laid up.\n");
  const list = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [readItem("We ask whether the boat is laid up", "Is the boat laid up?")] } } as Parameters<typeof withTextReads>[3]);
  const build = kennel({ operations: [addTable("PageKennel", "BoatsTbl", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name" })] })] }, { operations: [q("LaidUpYN", "Is the boat laid up?", "YesNo")] });
  const state = startCorrections(build, list);
  render(
    <SpecWordsProvider sections={sections} checklist={list} build={state.build}>
      <SpecCorrection corrections={state} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={vi.fn()} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />
    </SpecWordsProvider>,
  );
  fireEvent.click(within(screen.getByRole("list", { name: CORRECTION_TEXT.changed })).getByRole("button", { name: /^Show the words in the specification of Is the boat laid up/ }));
  expect(document.querySelector("mark")?.textContent).toContain("the boat is laid up");
});

it("names no count of zero for what Assist refused", () => {
  expect(CORRECTION_TEXT.refused(0, 46)).toMatch(/^Assist refused 46 parts of a question that the model/);
  expect(CORRECTION_TEXT.refused(2, 0)).toMatch(/^Assist refused 2 questions that the model/);
  expect(CORRECTION_TEXT.refused(2, 1)).toMatch(/^Assist refused 2 questions and 1 part of a question that the model/);
});

it("shows the sentence of the question, and says so, when the words for the condition only give a place", () => {
  const build = kennel({ operations: [q("RunYN", "Is there a dog run?", "YesNo"), q("RunLength", "Length of the run", "Number")], conditions: [when("RunYN", ["Yes"], "RunLength")] });
  showRead("Is there a dog run? For each kennel give us the length of the run.\n", [readItem("Is there a dog run", "Is there a dog run?"), readItem("give us the length of the run", "Length of the run", { type: "number", conditionQuote: "For each kennel" })], build);
  const toCompare = screen.queryByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(1)) });
  if (toCompare !== null) fireEvent.click(toCompare);
  expect(document.body.textContent).toContain(CORRECTION_TEXT.askedSentence(["For each kennel give us the length of the run."]));
});

it.each(["", "For each kennel"])("never gives a section title, or a place of the other question (%j), as the words of a condition", (placeQuote) => {
  const body = "For each kennel, tell us this. Is there a dog run? Large kennels also have to tell us the length of the run.\n";
  const sections = sectionsOf(body).map((section) => ({ ...section, title: "For each kennel" }));
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [readItem("Is there a dog run", "Is there a dog run?", { placeQuote }), readItem("the length of the run", "Length of the run", { type: "number" })] } } as Parameters<typeof withTextReads>[3]);
  const build = kennel({ operations: [q("RunYN", "Is there a dog run?", "YesNo"), q("RunLength", "Length of the run", "Number")], conditions: [when("RunYN", ["Yes"], "RunLength")] });
  showState(startCorrections(build, checklist), body);
  const text = document.body.textContent!;
  expect(text).not.toContain('says: "For each kennel"');
  expect(text).toContain("Large kennels also have to tell us the length of the run.");
});

it("gives a fault of the type in the words of the screen", () => {
  const body = rows("K1 | Count of dogs | Number | Yes | ");
  showState(startCorrections(kennel({ operations: [q("Dogs", "Count of dogs", "DatePicker")] }), checklistOf(body)), body);
  expect(document.body.textContent).toContain('"Count of dogs" has a date as its answer. The specification asks for "Number".');
});

it("shows a question that asks the person for a fact of the insurer in the parts to decide only, with the answer of the correction", () => {
  const text = "What is the most that you will pay for one boat?";
  const build = kennel({ operations: [q("Most", text)] });
  showRead("Tell us the most we will pay for one boat.\n", [readItem("the most we will pay for one boat", "What is the most that we will pay for one boat?", { type: "text" })], build, { answers: { "wording:Most": { reason: "The broker gives the amount.", seen: "", call: 0 } } });
  const own = items(CORRECTION_TEXT.decide).filter((line) => line?.includes(text));
  expect(own).toHaveLength(1);
  expect(own[0]).toContain('The specification speaks of the insurer: "we will pay". The build asks the person: "you will pay".');
  expect(own[0]).toContain("The broker gives the amount.");
  expect(screen.queryByRole("list", { name: CORRECTION_TEXT.open })).toBeNull();
});

it("says that a note is from before a correction, and what the build has now", async () => {
  const old = "The condition on K2 (Firm) is not built, because the set has no question for the alarm.";
  FIRST.notBuilt = old as never;
  SECOND.notBuilt = "A rule is not a question." as never;
  try {
    await build(good);
    await finished();
  } finally {
    FIRST.notBuilt = null;
    SECOND.notBuilt = null;
  }
  expect(noteOf("1. Kennel").getByText(old)).toBeTruthy();
  const now = within(noteOf("1. Kennel").getByRole("list", { name: SPEC_BUILD_TEXT.oldNote })).getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(now).toEqual(['"Monitoring firm" shows only when "Alarm type" is Monitored.', '"Monitoring firm" is required.']);
  expect(noteOf("1. Kennel").getByText(SPEC_BUILD_TEXT.changedLater)).toBeTruthy();
  expect(noteOf("2. Alarm").queryByRole("list", { name: SPEC_BUILD_TEXT.oldNote })).toBeNull();
});
