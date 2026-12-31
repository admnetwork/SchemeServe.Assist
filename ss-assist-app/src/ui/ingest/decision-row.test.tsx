// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManualRow } from "../../domain/ingest/manual-rows";
import { DecisionRow } from "./DecisionRow";
import { DECISION_TEXT, manualRowView, type LookupState } from "../../jobs/submission/decision-words";

// Slice 5 Task 3: the "Required" decision row and its controls. Synthetic rows only.

afterEach(cleanup);

function makeRow(overrides: Partial<ManualRow> = {}): ManualRow {
  const name = overrides.name ?? "YearBuilt";
  return {
    name,
    formName: name,
    row: null,
    rowNumber: null,
    parent: null,
    pageId: "Page1",
    text: "In what year was the building built?",
    controlType: "Number",
    control: { kind: "number" },
    parts: overrides.parts ?? [{ name, part: null, label: null, required: true, control: overrides.control ?? { kind: "number" } }],
    inPlay: "yes",
    missing: [name],
    byPerson: false,
    kind: "required",
    message: null,
    open: true,
    ...overrides,
  };
}

function renderRow(row: ManualRow, values: Record<string, string> = {}, lookup?: LookupState) {
  const onAnswer = vi.fn();
  render(<DecisionRow number={3} row={row} values={values} lookup={lookup} onAnswer={onAnswer} />);
  return { onAnswer, row: within(screen.getByRole("group", { name: `D3 ${row.name}` })) };
}

describe("DecisionRow", () => {
  it("shows the number, the kind, the question text, the form name, and that it needs the person", () => {
    const { row } = renderRow(makeRow());
    expect(row.getByText("D3")).toBeTruthy();
    expect(row.getByText("Required")).toBeTruthy();
    expect(row.getByText("Needs you")).toBeTruthy();
    expect(row.getByText("YearBuilt")).toBeTruthy();
    expect(row.getAllByText("In what year was the building built?").length).toBeGreaterThan(0);
  });

  it("shows the question text once, as the title, with the form name beside it", () => {
    const { row } = renderRow(makeRow());
    expect(row.getAllByText("In what year was the building built?")).toHaveLength(1);
    expect(row.getByText("YearBuilt").tagName).toBe("CODE");
    cleanup();
    // A tick shows the question text once too.
    const { row: tick } = renderRow(makeRow({ name: "Declaration", text: "I agree", controlType: "CheckBox", control: { kind: "tick" } }));
    expect(tick.getAllByText("I agree")).toHaveLength(1);
    expect(tick.getByRole("checkbox", { name: "I agree" })).toBeTruthy();
  });

  it("shows question text as plain text, never as HTML", () => {
    const { row } = renderRow(makeRow({ text: "<p>Year <b>built</b><script>x()</script></p>" }));
    expect(row.getAllByText("Year built").length).toBeGreaterThan(0);
    expect(document.querySelector("b")).toBeNull();
  });

  it("gives a number answer by name", () => {
    const { row, onAnswer } = renderRow(makeRow());
    fireEvent.change(row.getByLabelText("In what year was the building built?"), { target: { value: "1990" } });
    expect(onAnswer).toHaveBeenCalledWith("YearBuilt", "1990");
  });

  it("connects a form error to its box, and waits while the answer can still become a number", () => {
    const view = (value: string) => <DecisionRow number={3} row={makeRow()} values={{ YearBuilt: value }} onAnswer={() => {}} />;
    const { rerender } = render(view(""));
    const box = screen.getByLabelText("In what year was the building built?");
    const type = (value: string) => {
      fireEvent.change(box, { target: { value } });
      rerender(view(value));
      return screen.queryByText(DECISION_TEXT.badForm.number);
    };
    act(() => box.focus());
    expect([type("-"), box.getAttribute("aria-invalid")]).toEqual([null, null]);
    const note = type("about")!;
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(box.getAttribute("aria-describedby")!)!.contains(note)).toBe(true);
    expect(type("-")).toBeNull();
    act(() => box.blur());
    expect(screen.getByText(DECISION_TEXT.badForm.number)).toBeTruthy();
  });

  it("gives a refused conflict a free box beside the values of the facts, and keeps it while the person types", () => {
    const base = manualRowView(makeRow({ message: "Too low" }));
    const view = (value: string, status: "refused" | "answered") => <DecisionRow number={3} view={{ ...base, kind: "conflict", choices: ["4200", "4500"], status, open: status === "refused" }} values={{ YearBuilt: value }} onAnswer={onAnswer} />;
    const onAnswer = vi.fn();
    const { rerender } = render(view("4200", "answered"));
    expect(screen.queryByRole("textbox")).toBeNull();
    rerender(view("4200", "refused"));
    expect(screen.getByRole("button", { name: "4500" })).toBeTruthy();
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "45" } });
    expect(onAnswer).toHaveBeenCalledWith("YearBuilt", "45");
    rerender(view("4500", "answered"));
    expect(screen.getByRole("textbox")).toBe(box);
    rerender(view("4500 or so", "refused"));
    expect(screen.getByText(DECISION_TEXT.badForm.number)).toBeTruthy();
  });

  it("gives a date answer as yyyy-MM-dd", () => {
    const { row, onAnswer } = renderRow(makeRow({ name: "CoverEnd", text: "Cover end", controlType: "DatePicker", control: { kind: "date" } }));
    const input = row.getByLabelText("Cover end") as HTMLInputElement;
    expect(input.type).toBe("date");
    fireEvent.change(input, { target: { value: "2027-01-31" } });
    expect(onAnswer).toHaveBeenCalledWith("CoverEnd", "2027-01-31");
  });

  it("gives text in a text area for a TextArea question", () => {
    const { row, onAnswer } = renderRow(makeRow({ name: "Detail", text: "Detail", controlType: "TextArea", control: { kind: "text", multiline: true } }));
    const input = row.getByLabelText("Detail");
    expect(input.tagName).toBe("TEXTAREA");
    fireEvent.change(input, { target: { value: "Synthetic detail" } });
    expect(onAnswer).toHaveBeenCalledWith("Detail", "Synthetic detail");
  });

  it("gives a short option list as buttons, and marks the person's choice", () => {
    const row = makeRow({ name: "RolloverYN", text: "Rollover?", controlType: "Radio", control: { kind: "options", options: ["Yes", "No"] } });
    const { row: shown, onAnswer } = renderRow(row, { RolloverYN: "No" });
    expect(shown.getByRole("button", { name: "No" }).getAttribute("aria-pressed")).toBe("true");
    expect(shown.getByRole("button", { name: "Yes" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(shown.getByRole("button", { name: "Yes" }));
    expect(onAnswer).toHaveBeenCalledWith("RolloverYN", "Yes");
  });

  it("gives a long option list as a drop-down", () => {
    const options = ["A1", "A2", "A3", "A4", "A5", "A6", "A7"];
    const { row, onAnswer } = renderRow(makeRow({ name: "Trade", text: "Trade", controlType: "DropDown", control: { kind: "options", options } }));
    const select = row.getByLabelText("Trade") as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");
    fireEvent.change(select, { target: { value: "A6" } });
    expect(onAnswer).toHaveBeenCalledWith("Trade", "A6");
  });

  it("says while the options of a data lookup are read, and then gives them", () => {
    const row = makeRow({ name: "PropertyType", text: "Property type", controlType: "FileLookup", control: { kind: "lookup", lookupId: 9001 } });
    renderRow(row, {}, { kind: "reading" });
    expect(screen.getByText("Reading the options of data lookup 9001.").closest(".working-line--small")).not.toBeNull();
    cleanup();
    const { row: shown, onAnswer } = renderRow(row, {}, { kind: "read", options: ["Residential - Flat", "Commercial - Shop"] });
    fireEvent.click(shown.getByRole("button", { name: "Commercial - Shop" }));
    expect(onAnswer).toHaveBeenCalledWith("PropertyType", "Commercial - Shop");
  });

  it("says why a lookup was not read, and offers a text answer that the check decides", () => {
    const row = makeRow({ name: "PropertyType", text: "Property type", controlType: "FileLookup", control: { kind: "lookup", lookupId: 9001 } });
    const { row: shown, onAnswer } = renderRow(row, {}, { kind: "failed", text: "Data lookup 9001 not read. SchemeServe returned status 403." });
    expect(shown.getByText("Data lookup 9001 not read. SchemeServe returned status 403.")).toBeTruthy();
    fireEvent.change(shown.getByLabelText("Property type"), { target: { value: "Residential - Flat" } });
    expect(onAnswer).toHaveBeenCalledWith("PropertyType", "Residential - Flat");
  });

  it("says when the question names no lookup id that Assist can read", () => {
    const row = makeRow({ name: "PropertyType", text: "Property type", controlType: "FileLookup", control: { kind: "lookup", lookupId: null } });
    const { row: shown } = renderRow(row);
    expect(shown.getByText("The question names no data lookup that Assist can read. Type the answer.")).toBeTruthy();
  });

  it("gives one input for each required part of an address", () => {
    const row = makeRow({
      name: "MP_InsuredAddress_Row#0",
      formName: "MP_InsuredAddress",
      row: "_Row#0",
      rowNumber: 1,
      parent: "MP",
      text: "Insured address",
      controlType: "Address",
      control: { kind: "text", multiline: false },
      parts: [
        { name: "MP_InsuredAddress_AddressLine1_Row#0", part: "AddressLine1", label: "Address line 1", required: true, control: { kind: "text", multiline: false } },
        { name: "MP_InsuredAddress_AddressLine2_Row#0", part: "AddressLine2", label: "Address line 2", required: false, control: { kind: "text", multiline: false } },
        { name: "MP_InsuredAddress_TownCity_Row#0", part: "TownCity", label: "Town or city", required: false, control: { kind: "text", multiline: false } },
        { name: "MP_InsuredAddress_County_Row#0", part: "County", label: "County", required: false, control: { kind: "text", multiline: false } },
        { name: "MP_InsuredAddress_Postcode_Row#0", part: "Postcode", label: "Postcode", required: true, control: { kind: "text", multiline: false } },
      ],
      missing: ["MP_InsuredAddress_Postcode_Row#0"],
    });
    const { row: shown, onAnswer } = renderRow(row, { "MP_InsuredAddress_AddressLine1_Row#0": "1 Synthetic Street" });
    expect(shown.getByText("row 1")).toBeTruthy();
    expect((shown.getByLabelText("Insured address, row 1, Address line 1") as HTMLInputElement).value).toBe("1 Synthetic Street");
    fireEvent.change(shown.getByLabelText("Insured address, row 1, Postcode"), { target: { value: "ZZ1 1ZZ" } });
    expect(onAnswer).toHaveBeenCalledWith("MP_InsuredAddress_Postcode_Row#0", "ZZ1 1ZZ");
    // Each part has a visible label, not only an aria label. The parts that Core requires carry a mark.
    expect(shown.getAllByRole("textbox")).toHaveLength(5);
    for (const label of ["Address line 1", "Address line 2", "Town or city", "County", "Postcode"]) expect(shown.getByText(label)).toBeTruthy();
    expect(shown.getAllByText("Required part")).toHaveLength(2);
    expect(shown.getAllByText("Optional")).toHaveLength(3);
    // Assistive technology reads the label and the mark too.
    for (const mark of [...shown.getAllByText("Required part"), ...shown.getAllByText("Optional")]) expect(mark.closest("[aria-hidden]")).toBeNull();
    fireEvent.change(shown.getByLabelText("Insured address, row 1, Town or city"), { target: { value: "Synthetic Town" } });
    expect(onAnswer).toHaveBeenCalledWith("MP_InsuredAddress_TownCity_Row#0", "Synthetic Town");
  });

  it("gives a name composite one option control for the title and a labelled text control for each name part", () => {
    const row = makeRow({
      name: "Contact_Name",
      text: "Contact name",
      controlType: "Client.ContactName",
      control: { kind: "options", options: ["Mr", "Ms"] },
      parts: [
        { name: "Contact_Name_Title", part: "Title", label: "Title", required: true, control: { kind: "options", options: ["Mr", "Ms"] } },
        { name: "Contact_Name_Firstname", part: "Firstname", label: "First name", required: true, control: { kind: "text", multiline: false } },
        { name: "Contact_Name_Surname", part: "Surname", label: "Surname", required: true, control: { kind: "text", multiline: false } },
      ],
      missing: ["Contact_Name_Title", "Contact_Name_Firstname", "Contact_Name_Surname"],
    });
    const { row: shown, onAnswer } = renderRow(row);
    // One option control, for the title only.
    expect(shown.getAllByRole("button", { name: "Mr" })).toHaveLength(1);
    expect(shown.getAllByRole("textbox")).toHaveLength(2);
    for (const label of ["Title", "First name", "Surname"]) expect(shown.getByText(label)).toBeTruthy();
    fireEvent.click(shown.getByRole("button", { name: "Ms" }));
    fireEvent.change(shown.getByLabelText("Contact name, First name"), { target: { value: "Synthetic" } });
    fireEvent.change(shown.getByLabelText("Contact name, Surname"), { target: { value: "Person" } });
    expect(onAnswer.mock.calls).toEqual([
      ["Contact_Name_Title", "Ms"],
      ["Contact_Name_Firstname", "Synthetic"],
      ["Contact_Name_Surname", "Person"],
    ]);
  });

  it("gives an email composite one box, and sends its value under the email and its confirmation", () => {
    const row = makeRow({
      name: "ContactEmail",
      text: "Contact email",
      controlType: "Client.Email",
      control: { kind: "text", multiline: false },
      parts: [
        { name: "ContactEmail_Email", part: "Email", label: "Email", required: true, control: { kind: "text", multiline: false }, copies: ["ContactEmail_ConfirmEmail"] },
      ],
    });
    const { row: shown, onAnswer } = renderRow(row);
    expect(shown.getAllByRole("textbox")).toHaveLength(1);
    fireEvent.change(shown.getByLabelText("Contact email, Email"), { target: { value: "a@example.invalid" } });
    expect(onAnswer.mock.calls).toEqual([
      ["ContactEmail_Email", "a@example.invalid"],
      ["ContactEmail_ConfirmEmail", "a@example.invalid"],
    ]);
  });

  it("shows an Invalid multi-page cell with its question text, its row, and a number control", () => {
    const row = makeRow({
      name: "MP_YearOfConstruction_Row#0",
      formName: "MP_YearOfConstruction",
      row: "_Row#0",
      rowNumber: 1,
      parent: "MP",
      text: "Year of construction",
      kind: "invalid",
      message: "Please enter a year",
      missing: [],
    });
    const { row: shown, onAnswer } = renderRow(row);
    expect(shown.getByText("Invalid")).toBeTruthy();
    expect(shown.getByText("Year of construction")).toBeTruthy();
    expect(shown.getByText("row 1")).toBeTruthy();
    expect(shown.getByText("Please enter a year")).toBeTruthy();
    const input = shown.getByLabelText("Year of construction, row 1") as HTMLInputElement;
    expect(input.inputMode).toBe("decimal");
    fireEvent.change(input, { target: { value: "1990" } });
    expect(onAnswer).toHaveBeenCalledWith("MP_YearOfConstruction_Row#0", "1990");
  });

  it("marks a row that the person answered", () => {
    const { row } = renderRow(makeRow({ missing: [], byPerson: true, open: false }), { YearBuilt: "1990" });
    expect(row.getByText("Answered by you")).toBeTruthy();
    expect(row.queryByText("Needs you")).toBeNull();
  });

  it("says that the check decides a question that is possibly in play", () => {
    const { row } = renderRow(makeRow({ inPlay: "possibly" }));
    expect(row.getByText("Possibly in play. Assist cannot work out a trigger of this question. The check decides.")).toBeTruthy();
  });

  it("gives a CheckBox a tick that sends Core's stored form \"checked\", and empty when not ticked", () => {
    const row = makeRow({ name: "Declaration", text: "I agree", controlType: "CheckBox", control: { kind: "tick" } });
    const { row: shown, onAnswer } = renderRow(row);
    const box = shown.getByRole("checkbox", { name: "I agree" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(shown.queryByRole("textbox")).toBeNull();
    fireEvent.click(box);
    expect(onAnswer).toHaveBeenLastCalledWith("Declaration", "checked");
    cleanup();
    const { row: ticked, onAnswer: onTicked } = renderRow(row, { Declaration: "checked" });
    const tickedBox = ticked.getByRole("checkbox", { name: "I agree" }) as HTMLInputElement;
    expect(tickedBox.checked).toBe(true);
    fireEvent.click(tickedBox);
    expect(onTicked).toHaveBeenLastCalledWith("Declaration", "");
  });
});

describe("DecisionRow with Clef in a drop-down", () => {
  const options = ["A1", "A2", "A3", "A4", "A5", "A6", "A7"];
  function view(preselected: boolean) {
    const row = makeRow({ name: "Trade", text: "Trade", controlType: "DropDown", control: { kind: "options", options } });
    return { ...manualRowView(row), kind: "misfit" as const, status: "clef-chose" as const, clef: { option: "A5", score: 0.9, preselected } };
  }

  it("marks Clef's option with a dashed outline, the word Clef, and its score, as S04 does", () => {
    render(<DecisionRow number={1} view={view(true)} values={{}} onAnswer={vi.fn()} />);
    const select = screen.getByLabelText("Trade") as HTMLSelectElement;
    expect(select.className).toContain("decision-row__select--clef");
    const option = within(select).getByRole("option", { name: "A5, Clef 90%" });
    expect(option).toBeTruthy();
    // The shown option carries the mark, so no second mark shows beside the drop-down (S04 shows it once).
    expect(screen.queryByText("Clef 90%")).toBeNull();
  });

  it("gives no dashed outline below the threshold, and none after the person answers", () => {
    render(<DecisionRow number={1} view={view(false)} values={{}} onAnswer={vi.fn()} />);
    expect((screen.getByLabelText("Trade") as HTMLSelectElement).className).not.toContain("decision-row__select--clef");
    cleanup();
    render(<DecisionRow number={1} view={view(true)} values={{ Trade: "A2" }} onAnswer={vi.fn()} />);
    expect((screen.getByLabelText("Trade") as HTMLSelectElement).className).not.toContain("decision-row__select--clef");
  });

  it("above the threshold, shows Clef's option as the selected value, and gives no answer", () => {
    const onAnswer = vi.fn();
    const onAcceptClef = vi.fn();
    render(<DecisionRow number={1} view={view(true)} values={{}} onAnswer={onAnswer} onAcceptClef={onAcceptClef} />);
    const select = screen.getByLabelText("Trade") as HTMLSelectElement;
    expect(select.value).toBe("A5");
    expect(select.selectedOptions[0].textContent).toBe("A5, Clef 90%");
    // The first entry stays, so the list still reads as a choice.
    expect(within(select).getByRole("option", { name: "Choose an option" })).toBeTruthy();
    expect(screen.getByText("Clef chose. Not accepted yet.")).toBeTruthy();
    expect(onAnswer).not.toHaveBeenCalled();
    expect(onAcceptClef).not.toHaveBeenCalled();
  });

  it("above the threshold, the Accept button beside the drop-down accepts Clef's choice, not an answer of the person", () => {
    const onAnswer = vi.fn();
    const onAcceptClef = vi.fn();
    render(<DecisionRow number={1} view={view(true)} values={{}} onAnswer={onAnswer} onAcceptClef={onAcceptClef} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept Clef's choice A5" }));
    expect(onAcceptClef).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("below the threshold, shows Choose an option with the Clef mark beside it, and no Accept button", () => {
    render(<DecisionRow number={1} view={{ ...view(false), status: "needs-you" }} values={{}} onAnswer={vi.fn()} onAcceptClef={vi.fn()} />);
    const select = screen.getByLabelText("Trade") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(select.selectedOptions[0].textContent).toBe("Choose an option");
    expect(screen.getByText("Clef 90%").className).toContain("clef-mark");
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
  });

  it("above the threshold, a pick of another option is the person's answer", () => {
    const onAnswer = vi.fn();
    render(<DecisionRow number={1} view={view(true)} values={{}} onAnswer={onAnswer} onAcceptClef={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Trade"), { target: { value: "A2" } });
    expect(onAnswer).toHaveBeenCalledWith("Trade", "A2");
  });

  it("shows the person's answer, with no Accept button, after the person answers", () => {
    render(<DecisionRow number={1} view={{ ...view(true), status: "changed", open: false }} values={{ Trade: "A2" }} onAnswer={vi.fn()} onAcceptClef={vi.fn()} />);
    expect((screen.getByLabelText("Trade") as HTMLSelectElement).value).toBe("A2");
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
  });
});

// T9f (Nic, 2026-11-27): code works out a value from a date. The row shows the value preselected, the calculation, and
// a status that waits for the accept. The person can change it.
describe("DecisionRow with a derived value", () => {
  const options = ["1", "2", "3"];
  const labels = new Map([
    ["1", "18 to 49"],
    ["2", "50 to 59"],
    ["3", "60+"],
  ]);
  function view(status: "derived-chose" | "accepted" | "changed") {
    const row = makeRow({ name: "AgeofInsured", text: "Proposer's Date of Birth", controlType: "DropDown", control: { kind: "options", options } });
    return {
      ...manualRowView(row),
      kind: "misfit" as const,
      status,
      open: status === "derived-chose",
      labels,
      notes: ["Age 54 on 2026-12-01, from the date of birth."],
      derived: { value: "2", computed: 54, note: "Age 54 on 2026-12-01, from the date of birth.", preselected: true },
    };
  }

  it("marks the derived option with a dashed outline and the word Derived, shows the calculation, and waits for the accept", () => {
    render(<DecisionRow number={1} view={view("derived-chose")} values={{}} onAnswer={vi.fn()} />);
    const row = within(screen.getByRole("group", { name: "D1 AgeofInsured" }));
    expect(row.getByText("Worked out by code. Not accepted yet.")).toBeTruthy();
    expect(row.getByText("Age 54 on 2026-12-01, from the date of birth.")).toBeTruthy();
    expect(row.getByRole("button", { name: "50 to 59" }).className).toContain("decision-option--clef");
    expect(row.getByText("Derived").className).toContain("clef-mark");
  });

  it("lets the person pick another option, and then says what code had worked out", () => {
    const onAnswer = vi.fn();
    render(<DecisionRow number={1} view={view("derived-chose")} values={{}} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole("button", { name: "60+" }));
    expect(onAnswer).toHaveBeenCalledWith("AgeofInsured", "3");
    cleanup();
    render(<DecisionRow number={1} view={view("changed")} values={{ AgeofInsured: "3" }} onAnswer={vi.fn()} />);
    expect(screen.getByText("Code had worked out 50 to 59.")).toBeTruthy();
  });
});

// Task 9x, sub-task 2: a value that code worked out for a number question shows in the number box before the accept,
// marked as not accepted. An edit of the box is the person's own value.
describe("DecisionRow with a worked-out number", () => {
  function view(status: "derived-chose" | "accepted" | "changed") {
    const row = makeRow({ name: "ContentsSum", text: "Contents sum insured" });
    return {
      ...manualRowView(row),
      kind: "misfit" as const,
      status,
      open: status === "derived-chose",
      notes: ["40,000 less the \"of which\" part 12,000 = 28000."],
      derived: { value: "28000", computed: 28000, note: "40,000 less the \"of which\" part 12,000 = 28000.", preselected: true },
    };
  }

  it("shows the value in the box with a dashed outline and the mark Derived, and gives no answer", () => {
    const onAnswer = vi.fn();
    render(<DecisionRow number={1} view={view("derived-chose")} values={{}} onAnswer={onAnswer} onAcceptClef={vi.fn()} />);
    const row = within(screen.getByRole("group", { name: "D1 ContentsSum" }));
    const input = row.getByLabelText("Contents sum insured") as HTMLInputElement;
    expect(input.value).toBe("28000");
    expect(input.className).toContain("decision-row__input--clef");
    expect(row.getByText("Derived").className).toContain("clef-mark");
    expect(row.getByText("Worked out by code. Not accepted yet.")).toBeTruthy();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("accepts the value with its Accept button, not as an answer of the person", () => {
    const onAnswer = vi.fn();
    const onAcceptClef = vi.fn();
    render(<DecisionRow number={1} view={view("derived-chose")} values={{}} onAnswer={onAnswer} onAcceptClef={onAcceptClef} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept the value that code worked out, 28000" }));
    expect(onAcceptClef).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("gives an edit of the box as the person's own value", () => {
    const onAnswer = vi.fn();
    render(<DecisionRow number={1} view={view("derived-chose")} values={{}} onAnswer={onAnswer} onAcceptClef={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Contents sum insured"), { target: { value: "27000" } });
    expect(onAnswer).toHaveBeenCalledWith("ContentsSum", "27000");
  });

  it("shows the person's value with no dashed outline and no Accept button", () => {
    render(<DecisionRow number={1} view={view("changed")} values={{ ContentsSum: "27000" }} onAnswer={vi.fn()} onAcceptClef={vi.fn()} />);
    const input = screen.getByLabelText("Contents sum insured") as HTMLInputElement;
    expect(input.value).toBe("27000");
    expect(input.className).not.toContain("decision-row__input--clef");
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
    expect(screen.getByText("Code had worked out 28000.")).toBeTruthy();
  });
});

// Task 9s (Nic, 2026-11-30): the row says which answer puts its question in play, with a link to the fact.
describe("DecisionRow: the answer that puts the question in play", () => {
  it("shows the line, and the fact link shows the fact without a select of the row", () => {
    const view = {
      ...manualRowView(makeRow({ name: "RefNumber", text: "Reference number" })),
      because: [[{ name: "Exempt", text: "Are all paid below the threshold?", value: "No", source: { kind: "fact" as const, factId: "f2", label: "Below threshold", line: 2 } }]],
    };
    const onShowFact = vi.fn();
    const onSelect = vi.fn();
    render(<DecisionRow number={4} view={view} values={{}} onAnswer={vi.fn()} onSelect={onSelect} onShowFact={onShowFact} />);
    const row = within(screen.getByRole("group", { name: "D4 RefNumber" }));
    const line = row.getByText((_, element) => element?.tagName === "P" && element.textContent === "Shown because Are all paid below the threshold? (Exempt) is No, from the fact Below threshold (line 2).");
    expect(line).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: "Show the fact Below threshold" }));
    expect(onShowFact).toHaveBeenCalledWith("f2");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("names the file of the fact line in a bundle (Task 18f)", () => {
    const view = {
      ...manualRowView(makeRow({ name: "RefNumber" })),
      because: [[{ name: "Exempt", text: null, value: "No", source: { kind: "fact" as const, factId: "f2", label: "Below threshold", line: 9, file: "notes.txt" } }]],
    };
    render(<DecisionRow number={4} view={view} values={{}} onAnswer={vi.fn()} />);
    const row = within(screen.getByRole("group", { name: "D4 RefNumber" }));
    expect(row.getByText((_, element) => element?.tagName === "P" && element.textContent === "Shown because Exempt is No, from the fact Below threshold (line 9 of notes.txt).")).toBeTruthy();
  });

  it("shows the fact as plain text when the row has no fact link", () => {
    const view = {
      ...manualRowView(makeRow({ name: "RefNumber" })),
      because: [[{ name: "Exempt", text: null, value: "No", source: { kind: "fact" as const, factId: "f2", label: "Below threshold", line: null } }]],
    };
    render(<DecisionRow number={4} view={view} values={{}} onAnswer={vi.fn()} />);
    const row = within(screen.getByRole("group", { name: "D4 RefNumber" }));
    expect(row.getByText((_, element) => element?.tagName === "P" && element.textContent === "Shown because Exempt is No, from the fact Below threshold.")).toBeTruthy();
    expect(row.queryByRole("button", { name: /Show the fact/ })).toBeNull();
  });
});

// Task 9l: a value that code cannot prove shows in the box of its own control, preselected, with its own state. It is
// not an answer until the person accepts or changes it.
describe("DecisionRow with a value that code cannot prove", () => {
  function view(control: "number" | "date" | "text") {
    const row = makeRow({ name: "Unproven", text: "A synthetic question", control: control === "text" ? { kind: "text", multiline: false } : { kind: control } });
    return {
      ...manualRowView(row),
      kind: "conversion" as const,
      status: "derived-chose" as const,
      open: true,
      notes: ["The model's conversion: A synthetic step."],
      derived: { value: control === "date" ? "2026-12-01" : "27000", computed: null, note: "The model's conversion: A synthetic step.", preselected: true, by: "model" as const },
    };
  }

  it.each(["number", "date", "text"] as const)("shows the model's value in a %s box with the state, and gives no answer", (control) => {
    const onAnswer = vi.fn();
    const onAcceptClef = vi.fn();
    render(<DecisionRow number={1} view={view(control)} values={{}} onAnswer={onAnswer} onAcceptClef={onAcceptClef} />);
    const row = within(screen.getByRole("group", { name: "D1 Unproven" }));
    expect(row.getByText("Conversion")).toBeTruthy();
    expect(row.getByText("Value from the model. Not accepted yet.")).toBeTruthy();
    expect(row.getByText("The model's conversion: A synthetic step.")).toBeTruthy();
    const input = row.getByLabelText("A synthetic question") as HTMLInputElement;
    expect(input.value).toBe(control === "date" ? "2026-12-01" : "27000");
    expect(input.className).toContain("decision-row__input--clef");
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(row.getByRole("button", { name: `Accept the model's value, ${input.value}` }));
    expect(onAcceptClef).toHaveBeenCalledTimes(1);
  });
});

// Review of Task 9l: a composite question shows the model's value of each part and one Accept. A lookup that Assist
// cannot read shows the model's value in its text box.
describe("DecisionRow with a value that code cannot prove: composite and lookup", () => {
  it("shows each part dashed and one Accept for all parts", () => {
    const parts = [
      { name: "CN_Firstname", part: "Firstname", label: "First name", required: true, control: { kind: "text" as const, multiline: false } },
      { name: "CN_Surname", part: "Surname", label: "Surname", required: true, control: { kind: "text" as const, multiline: false } },
    ];
    const row = makeRow({ name: "CN", text: "Contact name", parts });
    const onAcceptClef = vi.fn();
    const view = {
      ...manualRowView(row),
      kind: "conversion" as const,
      status: "derived-chose" as const,
      open: true,
      derived: { value: "Firstname: Jane, Surname: Doe", computed: null, note: "n", preselected: true, by: "model" as const, parts: [{ name: "CN_Firstname", value: "Jane" }, { name: "CN_Surname", value: "Doe" }] },
    };
    render(<DecisionRow number={1} view={view} values={{}} onAnswer={vi.fn()} onAcceptClef={onAcceptClef} />);
    expect((screen.getByLabelText("Contact name, First name") as HTMLInputElement).value).toBe("Jane");
    expect((screen.getByLabelText("Contact name, Surname") as HTMLInputElement).value).toBe("Doe");
    const accepts = screen.getAllByRole("button", { name: /^Accept/ });
    expect(accepts).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Accept the model's values, Firstname: Jane, Surname: Doe" }));
    expect(onAcceptClef).toHaveBeenCalledTimes(1);
  });

  it("names the other parts on the Accept when a part holds the person's answer", () => {
    const parts = [
      { name: "CN_Firstname", part: "Firstname", label: "First name", required: true, control: { kind: "text" as const, multiline: false } },
      { name: "CN_Surname", part: "Surname", label: "Surname", required: true, control: { kind: "text" as const, multiline: false } },
    ];
    const row = makeRow({ name: "CN", text: "Contact name", parts });
    const view = {
      ...manualRowView(row),
      kind: "conversion" as const,
      status: "derived-chose" as const,
      open: true,
      derived: { value: "Firstname: Jane, Surname: Doe", computed: null, note: "n", preselected: true, by: "model" as const, parts: [{ name: "CN_Firstname", value: "Jane" }, { name: "CN_Surname", value: "Doe" }] },
    };
    render(<DecisionRow number={1} view={view} values={{ CN_Firstname: "Janet" }} onAnswer={vi.fn()} onAcceptClef={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Accept the model's values for the other parts, Firstname: Jane, Surname: Doe" })).toBeTruthy();
  });

  it("shows the model's value in the text box of a lookup with no id", () => {
    const row = makeRow({ name: "Trade", text: "Trade", control: { kind: "lookup", lookupId: null } });
    const view = { ...manualRowView(row), kind: "conversion" as const, status: "derived-chose" as const, open: true, derived: { value: "Bakery", computed: null, note: "n", preselected: true, by: "model" as const } };
    const onAcceptClef = vi.fn();
    render(<DecisionRow number={1} view={view} values={{}} onAnswer={vi.fn()} onAcceptClef={onAcceptClef} />);
    expect((screen.getByLabelText("Trade") as HTMLInputElement).value).toBe("Bakery");
    fireEvent.click(screen.getByRole("button", { name: "Accept the model's value, Bakery" }));
    expect(onAcceptClef).toHaveBeenCalledTimes(1);
  });
});
