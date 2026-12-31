// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import type { ActurisReference, ActurisResult } from "../../domain/build/acturis-result";
import { GROUPS } from "../../domain/build/choices";
import type { ActurisSource, FailedUnit } from "../../domain/build/units";
import { handOver } from "../../domain/build/hand-over";
import { BuildOutcome, BuildStatus, FailedRows, OUTCOME_TEXT } from "./BuildOutcome";
import { HandOverReasons } from "./HandOverStep";
import { CHOICES_TEXT, ChoicesView } from "./ChoicesView";
import { MULTI_PAGE_TEXT, MultiPageStep } from "./MultiPageStep";
import { useActurisBuild } from "../../jobs/build/useActurisBuild";

// The choices view, the MultiPage step, and the result of a build (slice 11 Task 25). Most tests use the approved
// Property Owners workbook. The others use synthetic units.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let result: ActurisResult;

function Views({ source, reference }: { source: ActurisSource; reference?: ActurisReference }) {
  const build = useActurisBuild(source, reference);
  if (build.result === undefined || build.defaults === undefined) return <p>Stopped</p>;
  result = build.result;
  const state = handOver({ result, stopped: build.stopped, schemeName: "Synth" });
  const shared = { units: source.units, problems: result.problems, choices: build.choices, onChange: build.change };
  return (
    <>
      <BuildStatus result={result} handOver={state} />
      <FailedRows source={source} defaults={build.defaults} choices={build.choices} onChange={build.change} />
      <ChoicesView build={result.build} {...shared} />
      <MultiPageStep parts={result.build.parts} {...shared} />
      <BuildOutcome result={result} handOver={state} />
      <HandOverReasons reasons={state.reasons} />
    </>
  );
}

function sourceOf(rows: UnitFields[], failed: FailedUnit[] = []): ActurisSource {
  const units = makeUnits(...rows);
  const answerRows = [...units.flatMap((unit) => unit.answerRows), ...failed.flatMap((unit) => unit.answerRows)].length;
  return { cover: { category: null, policyType: null, productTarget: null }, units, failed, blank: [], counts: { questionRows: units.length + failed.length, answerRows } };
}

const propertyOwners = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners);
const item = (name: string, list?: string) => {
  const from = list === undefined ? screen : within(screen.getByRole("list", { name: list }));
  return within(from.getByRole("listitem", { name }));
};
const pick = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (name: string, value: string) => {
  const input = screen.getByRole("textbox", { name });
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const status = () => screen.getByRole("status", { name: "Result of the choices" }).textContent ?? "";
const reasons = () => within(screen.getByRole("list", { name: "Reasons that block the import" })).getAllByRole("listitem").map((entry) => entry.textContent);
const question = (formName: string) => result.build.set.questionPages.flatMap((page) => page.questions).find((entry) => entry.formName === formName);

describe("the groups of Property Owners", () => {
  it("show the default, the count, and the reason of each group that has a question, and nothing blocks", () => {
    render(<Views source={propertyOwners} />);
    const groups = within(screen.getByRole("list", { name: "Groups of questions" })).getAllByRole("listitem").map((entry) => entry.getAttribute("aria-label")).filter((name) => name !== null);
    // The workbook has no Number and no Percentage outside a MultiPage.
    expect(groups).toEqual(["Short drop-downs", "Currency outside a MultiPage", "Currency in a MultiPage", "Number in a MultiPage", "Percentage in a MultiPage", "Multiple Answers", "Long lists", "Other questions"]);
    const drop = item("Short drop-downs");
    expect(drop.getByText("58 questions")).toBeTruthy();
    expect(drop.getByText(`${CHOICES_TEXT.reason} Acturis is the master of these values, and the underwriters only read them.`)).toBeTruthy();
    expect(drop.getByRole<HTMLOptionElement>("option", { selected: true }).textContent).toBe("Text (default)");
    expect(status()).toBe(`88 questions and 376 columns on 11 pages. 189 of 190 rows built, 1 not built, 0 failed. ${OUTCOME_TEXT.ready}`);
  });

  it("change at once with one control, and keep the question that has its own choice", () => {
    render(<Views source={propertyOwners} />);
    press("Open the questions of Currency outside a MultiPage");
    const [first, second] = propertyOwners.units.filter((unit) => result.build.resolved.get(unit.id)?.kind === "option" && (result.build.resolved.get(unit.id) as { group: string }).group === "currency-question");
    const nameOf = (unit: typeof first) => `Choice for ${unit.question} (${[...unit.partPath.slice(1), `row ${unit.row}`].join(" / ")})`;
    const controlOf = (unit: typeof first) => question(result.build.items.find((entry) => entry.unitIds[0] === unit.id)!.formName)?.controlType;
    // An own choice that is not the option of the group, then the group changes twice.
    pick(nameOf(first), "money");
    expect([controlOf(first), controlOf(second)]).toEqual(["Money", "Text"]);
    const group = item("Currency outside a MultiPage");
    expect(group.getByText(CHOICES_TEXT.own(1))).toBeTruthy();
    expect(group.getAllByText(CHOICES_TEXT.ownChoice)).toHaveLength(1);
    pick("Choice for Currency outside a MultiPage", "money");
    pick("Choice for Currency outside a MultiPage", "text");
    expect([controlOf(first), controlOf(second)]).toEqual(["Money", "Text"]);
    pick("Choice for Currency outside a MultiPage", "money");
    press(new RegExp(`^${CHOICES_TEXT.setBack}: `));
    expect(group.queryByText(CHOICES_TEXT.ownChoice)).toBeNull();
    pick("Choice for Currency outside a MultiPage", "text");
    expect(controlOf(first)).toBe("Text");
  });

  it("leave out a question only with a reason, and the coverage changes at once", () => {
    render(<Views source={propertyOwners} />);
    press("Open the questions of Short drop-downs");
    const row = within(screen.getByRole("list", { name: "Questions of Short drop-downs" })).getAllByRole("listitem")[0];
    fireEvent.change(within(row).getByRole("combobox"), { target: { value: "leave-out" } });
    expect(status()).toContain("189 of 190 rows built");
    fireEvent.click(within(row).getByRole("button", { name: "Do not build" }));
    expect(within(row).getByRole("alert").textContent).toBe("Give a reason.");
    expect(status()).toContain("189 of 190 rows built");
    fireEvent.change(within(row).getByRole("textbox"), { target: { value: "Not used." } });
    fireEvent.submit(within(row).getByRole("textbox"));
    expect(status()).toContain("188 of 190 rows built, 2 not built, 0 failed.");
    expect(within(row).getByText(CHOICES_TEXT.leftOut("Not used."))).toBeTruthy();
    expect(within(screen.getByRole("list", { name: OUTCOME_TEXT.open })).getByText("Question rows, not built: 1. Reason: Not used.")).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: new RegExp(CHOICES_TEXT.setBack) }));
    expect(status()).toContain("189 of 190 rows built");
  });

  it("warn about a lookup while a question uses one, by the facts of the convention", () => {
    render(<Views source={propertyOwners} />);
    pick("Choice for Long lists", "lookup");
    const group = item("Long lists");
    const warning = group.getByRole("list", { name: "What to know about Long lists" }).textContent;
    expect(warning).toContain("SchemeServe now refuses a quote when the answer of a question on a lookup is empty, is missing, or is not in the list.");
    expect(warning).toContain("Nobody has proved that Acturis sends the text of the workbook.");
    pick("Choice for Long lists", "text");
    expect(group.queryByRole("list", { name: "What to know about Long lists" })).toBeNull();
    expect(result.build.lookups).toEqual([]);
    // The answer rows are thousands. The view gives their count, and one line for each question.
    const open = within(screen.getByRole("list", { name: OUTCOME_TEXT.open }));
    expect(open.getByText(/^Answer rows of long lists, not built: 2,368\./)).toBeTruthy();
    expect(open.getByRole("button", { name: "Open the list of 3 rows" })).toBeTruthy();
  });

  it("name the questions of the CheckBoxes with the same text when they are on", () => {
    render(<Views source={propertyOwners} />);
    expect(screen.queryByRole("list", { name: "CheckBoxes with the same text" })).toBeNull();
    pick("Choice for Multiple Answers", "check-boxes-on");
    const lines = within(screen.getByRole("list", { name: "CheckBoxes with the same text" })).getAllByRole("listitem").map((entry) => entry.textContent ?? "");
    const none = lines.find((line) => line.startsWith('"None" on the page "Core Premises Cover Sections"'))!;
    expect(none.match(/row \d+\)/g)).toHaveLength(3);
  });

  it("put two sections on one page", () => {
    render(<Views source={propertyOwners} />);
    press("Open the page of each section");
    const legal = result.build.sections.find((section) => section.name === "Legal Expenses")!;
    pick("Page of Terrorism", legal.firstUnitId);
    expect(status()).toContain("on 10 pages.");
    expect(result.build.set.questionPages.map((page) => page.pageTitle)).not.toContain("Terrorism");
    // A MultiPage has no row, because it cannot share a page.
    expect(screen.queryByRole("combobox", { name: "Page of Core Premises Cover Sections" })).toBeNull();
    const options = (name: string) => [...screen.getByRole<HTMLSelectElement>("combobox", { name }).options].map((option) => option.text);
    const names = result.build.sections.filter((section) => section.canShare).map((section) => `Page of ${section.name}`);
    for (const name of names) expect(new Set(options(name)).size).toBe(options(name).length);
    expect(options("Page of Terrorism")).toContain(CHOICES_TEXT.onPage("Legal Expenses"));
    expect(options(names[0])).not.toContain(CHOICES_TEXT.onPage("Terrorism"));
    // The page "Legal Expenses" holds both sections, and they move together. Then only one goes back.
    expect(item("Legal Expenses", "Page of each section").getByText(CHOICES_TEXT.guests(["Terrorism"]))).toBeTruthy();
    const other = result.build.sections.find((section) => section.canShare && !["Legal Expenses", "Terrorism"].includes(section.name))!;
    pick("Page of Legal Expenses", other.firstUnitId);
    expect(status()).toContain("on 9 pages.");
    pick("Page of Legal Expenses", "");
    expect(status()).toContain("on 10 pages.");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Page of Terrorism" }).value).toBe(other.firstUnitId);
    pick("Page of Terrorism", "");
    expect(status()).toContain("on 11 pages.");
  });
});

describe("the MultiPages of Property Owners", () => {
  const PREMISES = "Core Premises Cover Sections";
  const marks = () => item(PREMISES, MULTI_PAGE_TEXT.title).getAllByText(/^(Suggested|Suggested, accepted|Your choice)$/).map((mark) => mark.textContent);
  const table = () => result.build.set.questionPages.flatMap((page) => page.questions).find((entry) => entry.text === PREMISES)!;

  it("show the three values with a mark, one explanation of each, and the two facts on the key question", () => {
    render(<Views source={propertyOwners} />);
    const row = item(PREMISES, MULTI_PAGE_TEXT.title);
    expect(row.getByText("Premises Address (CorePremisesCoverSectionsPremisesAddress)", { exact: false })).toBeTruthy();
    expect(row.getByText(`Add another ${PREMISES}`)).toBeTruthy();
    expect(row.getByText("CorePremisesCoverSections")).toBeTruthy();
    expect(marks()).toEqual([MULTI_PAGE_TEXT.suggested, MULTI_PAGE_TEXT.suggested, MULTI_PAGE_TEXT.suggested]);
    for (const text of [MULTI_PAGE_TEXT.keyText, MULTI_PAGE_TEXT.keyRenewal, MULTI_PAGE_TEXT.keyDelete, MULTI_PAGE_TEXT.linkText, MULTI_PAGE_TEXT.idText]) expect(screen.getAllByText(text, { exact: false })).toHaveLength(1);
    press(`Open the settings of ${PREMISES}`);
    const key = screen.getByRole("combobox", { name: `Key question of ${PREMISES}` });
    expect(document.getElementById(key.getAttribute("aria-describedby")!)?.textContent).toContain(MULTI_PAGE_TEXT.keyRenewal);
  });

  it("accept all the suggestions with one action, and nothing in the set changes", () => {
    render(<Views source={propertyOwners} />);
    const before = result.build.set;
    press(MULTI_PAGE_TEXT.accept);
    expect(marks()).toEqual(Array(3).fill(MULTI_PAGE_TEXT.accepted));
    expect(screen.getByText(MULTI_PAGE_TEXT.acceptedNote(6))).toBeTruthy();
    expect(result.build.set).toBe(before);
  });

  it("change each value, and a value of the person has no suggestion mark", () => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`System id of ${PREMISES}`, "MP");
    type(`Link text of ${PREMISES}`, "Premises");
    const { keyOptions, keyQuestion } = result.build.parts[0];
    const second = keyOptions.find((option) => option.unitId !== keyQuestion?.suggestion.unitId)!;
    pick(`Key question of ${PREMISES}`, JSON.stringify([second.unitId, second.answer ?? null, null]));
    expect(marks()).toEqual(Array(3).fill(MULTI_PAGE_TEXT.person));
    expect(table()).toMatchObject({ formName: "MP", linkText: "Premises" });
    expect(table().columns.filter((column) => column.key === true).map((column) => column.formName)).toEqual([second.formName]);
    expect(status()).toContain(OUTCOME_TEXT.ready);
    press(`${MULTI_PAGE_TEXT.useSuggestion}: System id of ${PREMISES}`);
    expect(table().formName).toBe("CorePremisesCoverSections");
    expect(marks()[2]).toBe(MULTI_PAGE_TEXT.suggested);
  });

  it("show a system id that the build cannot use, and block the import until the person changes it", () => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`System id of ${PREMISES}`, "PolicyReference");
    const message = 'The build cannot use the system id "PolicyReference". SchemeServe keeps the name "PolicyReference" for its own use. The build uses the suggestion "CorePremisesCoverSections".';
    expect(item(PREMISES, MULTI_PAGE_TEXT.title).getByText(message)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: `System id of ${PREMISES}` }).getAttribute("aria-invalid")).toBe("true");
    expect(reasons()).toEqual([message]);
    expect(status()).toContain(OUTCOME_TEXT.blocked(1));
    type(`System id of ${PREMISES}`, "MP");
    expect(status()).toContain(OUTCOME_TEXT.ready);
  });

  it("report the key question that a later choice removes, and use the suggestion again", () => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    const second = result.build.parts[0].keyOptions.find((option) => option.answer === undefined && option.unitId !== result.build.parts[0].keyQuestion?.value.unitId)!;
    pick(`Key question of ${PREMISES}`, JSON.stringify([second.unitId, null, null]));
    for (const group of GROUPS) if (screen.queryByRole("button", { name: `Open the questions of ${group.title}` })) press(`Open the questions of ${group.title}`);
    press("Open the questions of Other questions");
    const unit = propertyOwners.units.find((entry) => entry.id === second.unitId)!;
    const name = `${unit.question} (${[...unit.partPath.slice(1), `row ${unit.row}`].join(" / ")})`;
    pick(`Choice for ${name}`, "leave-out");
    const reason = screen.getByRole("textbox", { name: `Reason not to build ${name}` });
    fireEvent.change(reason, { target: { value: "Not used." } });
    fireEvent.submit(reason);
    expect(reasons()).toEqual([expect.stringContaining(`The build cannot use the key question that you chose for the MultiPage "${PREMISES}".`)]);
    expect(table().columns.filter((column) => column.key === true).map((column) => column.formName)).toEqual(["CorePremisesCoverSectionsPremisesAddress"]);
  });

  it("change the row limit and the number of a nested part, and report a number that is not permitted", () => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`Row limit of ${PREMISES}`, "50");
    type(`Number of Commercial Occupant(s) of ${PREMISES}`, "2");
    expect(result.build.parts[0]).toMatchObject({ rowLimit: 50 });
    expect(result.build.size.columns).toBeLessThan(376);
    type(`Row limit of ${PREMISES}`, "281");
    expect(reasons()).toEqual([expect.stringContaining("Use a whole number from 1 to 280.")]);
    type(`Row limit of ${PREMISES}`, "");
    expect(result.build.parts[0]).toMatchObject({ rowLimit: 280 });
  });
});

describe("a number of a MultiPage", () => {
  const PREMISES = "Core Premises Cover Sections";
  const limit = () => screen.getByRole<HTMLInputElement>("textbox", { name: `Row limit of ${PREMISES}` });

  it.each([["", "280", 280], ["0280", "280", 280], [" 050 ", "50", 50]])("shows the value that the build uses after %j", (text, shown, used) => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`Row limit of ${PREMISES}`, text);
    expect(limit().value).toBe(shown);
    expect(result.build.parts[0].rowLimit).toBe(used);
    expect(status()).toContain(OUTCOME_TEXT.ready);
  });

  it.each(["abc", "1e2", "2.5", "-3", "281"])("keeps the text %s with a reason, and an empty field gives the limit back", (text) => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`Row limit of ${PREMISES}`, text);
    expect(limit().value).toBe(text);
    expect(limit().getAttribute("aria-invalid")).toBe("true");
    expect(reasons()).toEqual([`The part "${PREMISES}" cannot have the number "${text}". Use a whole number from 1 to 280. The limit of the workbook applies.`]);
    type(`Row limit of ${PREMISES}`, "");
    expect(limit().value).toBe("280");
    expect(limit().getAttribute("aria-invalid")).toBeNull();
    expect(status()).toContain(OUTCOME_TEXT.ready);
  });

  it("shows the problem of a nested part in the row of its MultiPage", () => {
    render(<Views source={propertyOwners} />);
    press(`Open the settings of ${PREMISES}`);
    type(`Number of Commercial Occupant(s) of ${PREMISES}`, "21");
    expect(item(PREMISES, MULTI_PAGE_TEXT.title).getByText(/^The part "Commercial Occupant\(s\)" cannot have the number "21"/)).toBeTruthy();
    expect(item("Employee Group", MULTI_PAGE_TEXT.title).queryByText(/cannot have the number/)).toBeNull();
  });
});

describe("an accepted suggestion", () => {
  it("is not accepted any more when a later choice changes its value", () => {
    render(<Views source={sourceOf([{ part: ["Staff"], max: 3, question: "Role" }, { part: ["Staff"], max: 3, question: "Name" }])} />);
    const marks = () => item("Staff", MULTI_PAGE_TEXT.title).getAllByText(/^(Suggested|Suggested, accepted|Your choice)$/).map((mark) => mark.textContent);
    press(MULTI_PAGE_TEXT.accept);
    expect(marks()).toEqual(Array(3).fill(MULTI_PAGE_TEXT.accepted));
    press("Open the questions of Other questions");
    const role = "Role (Staff / row 2)";
    pick(`Choice for ${role}`, "leave-out");
    type(`Reason not to build ${role}`, "Not used.");
    press("Do not build");
    expect(marks()).toEqual([MULTI_PAGE_TEXT.suggested, MULTI_PAGE_TEXT.accepted, MULTI_PAGE_TEXT.accepted]);
  });
});

describe("the focus after an action that removes its own control", () => {
  const focused = () => document.activeElement?.getAttribute("aria-label");

  it("goes to the control of the setting when the person uses the suggestion", () => {
    render(<Views source={propertyOwners} />);
    const part = "Core Premises Cover Sections";
    press(`Open the settings of ${part}`);
    type(`System id of ${part}`, "MP");
    press(`${MULTI_PAGE_TEXT.useSuggestion}: System id of ${part}`);
    expect(focused()).toBe(`System id of ${part}`);
  });

  it("goes to the control of the question when the person leaves it out, and when the person sets it back", () => {
    render(<Views source={sourceOf([{ question: "Trade" }])} />);
    press("Open the questions of Other questions");
    const trade = "Trade (Synth Product / row 2)";
    pick(`Choice for ${trade}`, "leave-out");
    type(`Reason not to build ${trade}`, "Not used.");
    press("Do not build");
    expect(focused()).toBe(`Choice for ${trade}`);
    act(() => document.body.focus());
    press(`${CHOICES_TEXT.setBack}: ${trade}`);
    expect(focused()).toBe(`Choice for ${trade}`);
  });

  it("goes to the other control of a row that failed", () => {
    render(<Views source={sourceOf([{ part: ["Safe", "Inner"], question: "Kind" }])} />);
    const name = 'Inner / Kind / row 2 of the sheet "Risk capture"';
    expect(document.activeElement).toBe(document.body);
    type(`Reason not to build ${name}`, "Not needed.");
    press("Do not build");
    expect(focused()).toBe(`${OUTCOME_TEXT.buildAgain}: ${name}`);
    press(`${OUTCOME_TEXT.buildAgain}: ${name}`);
    expect(focused()).toBe(`Reason not to build ${name}`);
  });
});

describe("a part that starts at the same row as another repeated part", () => {
  it("has its number inputs off, with the reason, and its other settings work", () => {
    render(<Views source={sourceOf([{ part: ["Premises", "Item"], max: 3, question: "Kind" }, { part: ["Premises"], max: 5, question: "Name" }])} />);
    press("Open the settings of Premises");
    for (const name of ["Row limit of Premises", "Number of Item of Premises"]) {
      const input = screen.getByRole<HTMLInputElement>("textbox", { name });
      expect(input.disabled).toBe(true);
      expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe(MULTI_PAGE_TEXT.ambiguous);
    }
    type("System id of Premises", "MP");
    expect(result.build.parts[0].systemId.value).toBe("MP");
  });
});

describe("a row that failed", () => {
  const REFUSED: FailedUnit = { id: "risk-capture:50", sheet: "risk-capture", questionRow: 50, answerRows: [900], code: "answer-type", reason: "The answer type is not one that the read knows.", part: "Money", question: "Sum", partPath: ["Synth Product", "Money"], triggers: ["Trade = Baker"] };
  // No row gives the repeat limit of the part "Safe", so the build fails the row.
  const source = sourceOf([{ question: "Trade" }, { part: ["Safe", "Inner"], question: "Kind" }], [REFUSED]);
  const REFUSED_NAME = 'Money / Sum / row 50 of the sheet "Risk capture"';
  const BUILD_NAME = 'Inner / Kind / row 3 of the sheet "Risk capture"';

  it("blocks the import until the person marks it as not built with a reason, and its triggers stay in the view", () => {
    render(<Views source={source} />);
    expect(status()).toContain(OUTCOME_TEXT.blocked(2));
    const row = item(REFUSED_NAME, OUTCOME_TEXT.failed);
    expect(row.getByText(OUTCOME_TEXT.triggers(1))).toBeTruthy();
    expect(row.queryByText("Trade = Baker")).toBeNull();
    press(`Open the triggers of ${REFUSED_NAME}`);
    expect(row.getByText("Trade = Baker")).toBeTruthy();
    for (const name of [REFUSED_NAME, BUILD_NAME]) {
      const reason = screen.getByRole("textbox", { name: `Reason not to build ${name}` });
      fireEvent.change(reason, { target: { value: "Not needed." } });
      fireEvent.submit(reason);
    }
    expect(status()).toContain(OUTCOME_TEXT.ready);
    expect(status()).toContain("1 of 3 rows built, 2 not built, 0 failed.");
    expect(within(screen.getByRole("list", { name: OUTCOME_TEXT.open })).getByText(/^Triggers, not built: 1\./)).toBeTruthy();
    press(`${OUTCOME_TEXT.buildAgain}: ${REFUSED_NAME}`);
    expect(status()).toContain(OUTCOME_TEXT.blocked(1));
  });

  it("does not show the list when each row is good", () => {
    render(<Views source={propertyOwners} />);
    expect(screen.queryByRole("list", { name: OUTCOME_TEXT.failed })).toBeNull();
  });
});

describe("the result", () => {
  it("shows a check that fails before the import", () => {
    render(<Views source={propertyOwners} reference={{ source: REFERENCE_SOURCE, set: { ...referenceSet(), riskGroups: [] } }} />);
    expect(reasons()).toEqual([expect.stringContaining("A check failed: The scheme has a risk group named Main.")]);
  });

  it("shows a default that Assist changed, also in the row of its question, and does not block", () => {
    render(<Views source={sourceOf([{ question: "Which", type: "Multiple Answers" }])} />);
    press("Open the questions of Multiple Answers");
    expect(within(screen.getByRole("list", { name: "Questions of Multiple Answers" })).getByText(/The workbook gives no answers for the question "Which"/)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Defaults that Assist changed" })).getByText(/The workbook gives no answers for the question "Which"/)).toBeTruthy();
    expect(status()).toContain(OUTCOME_TEXT.ready);
  });
});
