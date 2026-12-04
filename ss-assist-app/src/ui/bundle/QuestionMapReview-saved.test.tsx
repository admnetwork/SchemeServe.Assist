// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUESTION_MAP_TEXT, type QuestionNameRow } from "../../domain/bundle/question-map";
import { QuestionMapReview } from "./QuestionMapReview";

// Slice 10 Task 16: the review shows a choice that the import map saved in an earlier run. The person can change it.
// A saved target name that the published set does not have gives no choice, and the review says why. Synthetic data.

afterEach(cleanup);

const PUBLISHED = ["Town", "Zone", "roof"];
const ROWS: QuestionNameRow[] = [
  { name: "Roof", rules: [{ key: "r47", label: "Rule 47" }], suggestions: ["roof"], target: "roof", earlier: { target: "roof", usable: true } },
  { name: "Wall", rules: [{ key: "r48", label: "Rule 48" }], suggestions: [], target: "Zone", earlier: { target: "Town", usable: true } },
  { name: "Door", rules: [{ key: "r49", label: "Rule 49" }], suggestions: [], earlier: { target: "Door Type", usable: false } },
];

function renderReview() {
  const onMap = vi.fn();
  render(<QuestionMapReview schemeId={1501} rows={ROWS} published={PUBLISHED} onMap={onMap} onLeaveOut={vi.fn()} />);
  return { onMap };
}

describe("QuestionMapReview: saved choices", () => {
  it("shows a saved choice as saved, with the picker set to it", () => {
    renderReview();
    const roof = within(screen.getByRole("listitem", { name: "Question Roof" }));
    expect(roof.getByText(QUESTION_MAP_TEXT.savedUsed("roof"))).toBeTruthy();
    expect((roof.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("Roof") }) as HTMLSelectElement).value).toBe("roof");
  });

  it("says that a changed choice replaces the saved one", () => {
    renderReview();
    const wall = within(screen.getByRole("listitem", { name: "Question Wall" }));
    expect(wall.getByText(QUESTION_MAP_TEXT.savedReplaced("Town"))).toBeTruthy();
  });

  it("says why a saved target name gives no choice", () => {
    renderReview();
    const door = within(screen.getByRole("listitem", { name: "Question Door" }));
    expect(door.getByText(QUESTION_MAP_TEXT.savedGone("Door Type", 1501))).toBeTruthy();
    expect(door.getByText(QUESTION_MAP_TEXT.notMapped)).toBeTruthy();
    expect(QUESTION_MAP_TEXT.savedGone("Door Type", 1501)).toBe(
      "An earlier run saved Door Type as the choice. The published question set of scheme 1501 has no question of that name, so Assist does not use it. Choose again.",
    );
  });

  it("says that the person set a saved name to Not mapped", () => {
    render(<QuestionMapReview schemeId={1501} rows={[{ name: "Roof", rules: [{ key: "r47", label: "Rule 47" }], suggestions: ["roof"], earlier: { target: "roof", usable: true } }]} published={PUBLISHED} onMap={vi.fn()} onLeaveOut={vi.fn()} />);
    expect(screen.getByText(QUESTION_MAP_TEXT.savedCleared("roof"))).toBeTruthy();
  });

  it("lets the person change a saved choice", () => {
    const { onMap } = renderReview();
    fireEvent.change(screen.getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("Roof") }), { target: { value: "Town" } });
    expect(onMap).toHaveBeenLastCalledWith("Roof", "Town");
  });

  it("says that a new choice replaces a saved choice that the published set does not have", () => {
    render(<QuestionMapReview schemeId={1501} rows={[{ name: "Door", rules: [{ key: "r49", label: "Rule 49" }], suggestions: [], target: "Zone", earlier: { target: "Door Type", usable: false } }]} published={PUBLISHED} onMap={vi.fn()} onLeaveOut={vi.fn()} />);
    expect(screen.getByText(QUESTION_MAP_TEXT.savedReplaced("Door Type"))).toBeTruthy();
    expect(screen.queryByText(QUESTION_MAP_TEXT.savedGone("Door Type", 1501))).toBeNull();
  });
});
