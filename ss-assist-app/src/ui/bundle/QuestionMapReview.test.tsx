// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUESTION_MAP_TEXT, type QuestionNameRow } from "../../domain/bundle/question-map";
import { QuestionMapReview } from "./QuestionMapReview";

// Slice 10 Task 5: the review of the question names that the published set of the target scheme does not have. The
// person maps each name to a question of the published set, or leaves out the rules that test it. Synthetic data.

afterEach(cleanup);

const PUBLISHED = ["Town", "Zone", "Roof Type", "ROOFTYPE"];
const ROWS: QuestionNameRow[] = [
  { name: "RoofType", rules: [{ key: "r47", label: "Rule 47" }, { key: "r48", label: "Rule 48" }], suggestions: ["Roof Type", "ROOFTYPE"] },
  { name: "Wall", rules: [{ key: "r49", label: "Rule 49" }], suggestions: [], target: "Zone" },
];

function renderReview(rows = ROWS) {
  const onMap = vi.fn();
  const onLeaveOut = vi.fn();
  render(<QuestionMapReview schemeId={1501} rows={rows} published={PUBLISHED} onMap={onMap} onLeaveOut={onLeaveOut} />);
  return { onMap, onLeaveOut };
}

describe("QuestionMapReview", () => {
  it("lists each name with its rules and its state", () => {
    renderReview();
    const roof = within(screen.getByRole("listitem", { name: "Question RoofType" }));
    expect(roof.getByText(QUESTION_MAP_TEXT.testedBy(["Rule 47", "Rule 48"]))).toBeTruthy();
    expect(roof.getByText(QUESTION_MAP_TEXT.notMapped)).toBeTruthy();
    const wall = within(screen.getByRole("listitem", { name: "Question Wall" }));
    expect(wall.getByText(QUESTION_MAP_TEXT.mapped("Zone"))).toBeTruthy();
    expect((wall.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("Wall") }) as HTMLSelectElement).value).toBe("Zone");
  });

  it("offers the suggestions first, then every question of the published set", () => {
    renderReview();
    const picker = screen.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("RoofType") });
    expect(within(picker).getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "Roof Type", "ROOFTYPE", "Town", "Zone", "Roof Type", "ROOFTYPE"]);
    expect(within(picker).getByRole("group", { name: QUESTION_MAP_TEXT.suggested })).toBeTruthy();
  });

  it("sends the choice of the person, and no choice for Not mapped", () => {
    const { onMap } = renderReview();
    fireEvent.change(screen.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("RoofType") }), { target: { value: "Roof Type" } });
    expect(onMap).toHaveBeenLastCalledWith("RoofType", "Roof Type");
    fireEvent.change(screen.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("Wall") }), { target: { value: "" } });
    expect(onMap).toHaveBeenLastCalledWith("Wall", undefined);
  });

  it("leaves out every rule that tests the name", () => {
    const { onLeaveOut } = renderReview();
    fireEvent.click(screen.getByRole("button", { name: QUESTION_MAP_TEXT.leaveOut("RoofType") }));
    expect(onLeaveOut).toHaveBeenCalledWith(["r47", "r48"]);
  });

  it("shows nothing when no name needs a choice", () => {
    renderReview([]);
    expect(screen.queryByRole("heading", { name: QUESTION_MAP_TEXT.title })).toBeNull();
  });
});
