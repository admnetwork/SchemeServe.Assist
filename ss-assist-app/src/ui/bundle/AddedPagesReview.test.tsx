// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADD_PAGES_TEXT, type QuestionClash } from "../../domain/bundle/add-pages";
import { AddedPagesReview } from "./AddedPagesReview";

// Slice 10 Task 18: the new names of the questions of added pages whose name the target set has. Synthetic data.

afterEach(cleanup);

const CLASHES: QuestionClash[] = [
  { page: "p2", pageLabel: "PageNew2", name: "Limit" },
  { page: "p3", pageLabel: "PageNew3", name: "Roof", newName: "Town", problem: ADD_PAGES_TEXT.badName("Roof", "Town", ADD_PAGES_TEXT.why.inTarget(1501)) },
  { page: "p4", pageLabel: "PageNew4", name: "Wall", newName: "WallNew" },
];

function renderReview(clashes = CLASHES) {
  const onRename = vi.fn();
  const onLeaveOut = vi.fn();
  render(<AddedPagesReview schemeId={1501} clashes={clashes} onRename={onRename} onLeaveOut={onLeaveOut} />);
  return { onRename, onLeaveOut };
}

describe("AddedPagesReview", () => {
  it("shows nothing when no question clashes", () => {
    renderReview([]);
    expect(screen.queryByRole("heading", { name: ADD_PAGES_TEXT.title })).toBeNull();
  });

  it("lists each question with its page, its state, and its problem", () => {
    renderReview();
    const limit = within(screen.getByRole("listitem", { name: "Question Limit" }));
    expect(limit.getByText(ADD_PAGES_TEXT.onPage("PageNew2"))).toBeTruthy();
    expect(limit.getByText(ADD_PAGES_TEXT.clash("Limit", 1501))).toBeTruthy();
    const roof = within(screen.getByRole("listitem", { name: "Question Roof" }));
    expect(roof.getByText(CLASHES[1].problem as string)).toBeTruthy();
    expect((roof.getByRole("textbox", { name: ADD_PAGES_TEXT.field("Roof") }) as HTMLInputElement).value).toBe("Town");
    const wall = within(screen.getByRole("listitem", { name: "Question Wall" }));
    expect(wall.getByText("WallNew")).toBeTruthy();
  });

  it("sends each new name, and leaves out a page", () => {
    const { onRename, onLeaveOut } = renderReview();
    fireEvent.change(screen.getByRole("textbox", { name: ADD_PAGES_TEXT.field("Limit") }), { target: { value: "LimitNew" } });
    expect(onRename).toHaveBeenCalledWith("Limit", "LimitNew");
    fireEvent.click(screen.getByRole("button", { name: ADD_PAGES_TEXT.leaveOut("PageNew2") }));
    expect(onLeaveOut).toHaveBeenCalledWith(["p2"]);
  });
});
