// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DecisionRow } from "./DecisionRow";
import type { DecisionView, PickRow } from "../../jobs/submission/decision-words";

// Task 9aa: the row of an Answers decision. Each answer of the fact has its own row with Accept and "Not this", or the
// question's own control. Synthetic rows only.

afterEach(cleanup);

const CONDITION = "No room is let, so no guestroom is available to let.";

function pick(overrides: Partial<PickRow> & Pick<PickRow, "key" | "name">): PickRow {
  return {
    text: null,
    formName: overrides.name,
    value: "0",
    conversion: null,
    state: "offer",
    issue: null,
    done: null,
    given: null,
    parts: [],
    ...overrides,
  };
}

function view(picks: PickRow[], open = true): DecisionView {
  return {
    name: "Number of bedrooms let",
    kind: "answers",
    text: null,
    formName: null,
    rowNumber: null,
    parts: picks.flatMap((item) => item.parts),
    noOptions: false,
    message: null,
    notes: ["This fact gives more than one answer, and code cannot prove them together. Accept or decline each answer."],
    status: open ? "needs-you" : "answered",
    open,
    quotes: [{ factId: "fr", text: "Number of bedrooms let 0", locator: "line 2" }],
    clef: null,
    picks,
  };
}

const YN = pick({ key: "k-yn", name: "Rooms_YN", text: "Are there any guestrooms available to let?", value: "No", conversion: CONDITION });
const NUM = pick({ key: "k-num", name: "Rooms_Num", text: "How many rooms are let?" });

function renderRow(rowView: DecisionView, values: Record<string, string> = {}) {
  const handlers = { accept: vi.fn(), decline: vi.fn(), undo: vi.fn(), acceptAll: vi.fn() };
  const onAnswer = vi.fn();
  render(<DecisionRow number={4} view={rowView} values={values} onAnswer={onAnswer} onPicks={handlers} />);
  return { handlers, onAnswer, row: within(screen.getByRole("group", { name: "D4 Number of bedrooms let" })) };
}

describe("DecisionRow: the answers of a fact (Task 9aa)", () => {
  it("lists each answer with its question, name, value, and conversion, with Accept and Not this", () => {
    const { row, handlers } = renderRow(view([YN, NUM]));
    expect(row.getByText("Answers")).toBeTruthy();
    const yn = within(row.getByRole("group", { name: "Answer to Rooms_YN" }));
    expect(yn.getByText("Are there any guestrooms available to let?")).toBeTruthy();
    expect(yn.getByText("Rooms_YN")).toBeTruthy();
    expect(yn.getByText("Value from the model: No.")).toBeTruthy();
    expect(yn.getByText(`Conversion: ${CONDITION}`)).toBeTruthy();
    fireEvent.click(yn.getByRole("button", { name: "Accept the answer to Rooms_YN" }));
    expect(handlers.accept).toHaveBeenCalledWith("k-yn");
    const num = within(row.getByRole("group", { name: "Answer to Rooms_Num" }));
    fireEvent.click(num.getByRole("button", { name: "Not this answer to Rooms_Num" }));
    expect(handlers.decline).toHaveBeenCalledWith("k-num");
    fireEvent.click(row.getByRole("button", { name: "Accept all 2 answers" }));
    expect(handlers.acceptAll).toHaveBeenCalled();
  });

  it("shows an answer whose question is not in play with no Accept", () => {
    const { row } = renderRow(view([YN, { ...NUM, state: "not-in-play" }]));
    const num = within(row.getByRole("group", { name: "Answer to Rooms_Num" }));
    expect(num.getByText("Not in play")).toBeTruthy();
    expect(num.queryByRole("button", { name: "Accept the answer to Rooms_Num" })).toBeNull();
    expect(row.getByRole("button", { name: "Accept all 1 answer" })).toBeTruthy();
  });

  it("shows the question's options in place of Accept for a value that fits no option", () => {
    const band = pick({
      key: "k-band",
      name: "Rooms_Band",
      text: "Band of rooms let",
      state: "choose",
      issue: "The value fits no option of the question.",
      parts: [{ name: "Rooms_Band", part: null, label: null, required: false, control: { kind: "options", options: ["None", "1 to 5"] } }],
    });
    const { row, onAnswer } = renderRow(view([NUM, band]));
    const item = within(row.getByRole("group", { name: "Answer to Rooms_Band" }));
    expect(item.getByText("The value fits no option of the question.")).toBeTruthy();
    expect(item.queryByRole("button", { name: "Accept the answer to Rooms_Band" })).toBeNull();
    fireEvent.click(item.getByRole("button", { name: "None" }));
    expect(onAnswer).toHaveBeenCalledWith("Rooms_Band", "None");
  });

  it("shows the state of a done answer with Undo", () => {
    const { row, handlers } = renderRow(view([{ ...YN, done: "accepted", given: "No" }, { ...NUM, done: "declined" }], false));
    const yn = within(row.getByRole("group", { name: "Answer to Rooms_YN" }));
    expect(yn.getByText("Accepted: No")).toBeTruthy();
    fireEvent.click(yn.getByRole("button", { name: "Undo the answer to Rooms_YN" }));
    expect(handlers.undo).toHaveBeenCalledWith("k-yn");
    const num = within(row.getByRole("group", { name: "Answer to Rooms_Num" }));
    expect(num.getByText("Not this")).toBeTruthy();
    expect(row.queryByRole("button", { name: /Accept all/ })).toBeNull();
  });
});
