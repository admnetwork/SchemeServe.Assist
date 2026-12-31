// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditTable, type EditTableRow } from "./EditTable";

// The table that a person edits in place (slice 12 Part B Task 20b). It knows no rating, so another view can use it.

afterEach(cleanup);

const SPEC = [["A", "1"], ["B", "2"], ["C", "3"]] as const;

function Demo({ onDraft, onBack = () => {} }: { onDraft?: (rows: readonly string[], refused: readonly string[]) => void; onBack?: () => void }) {
  const [values, setValues] = useState<string[]>(SPEC.map(([, value]) => value));
  const [effect, setEffect] = useState("loading");
  const rows: EditTableRow[] = SPEC.map(([name, was], index) => ({
    id: name,
    cells: [
      { text: name },
      {
        text: values[index]!,
        edit: {
          label: `Rate of ${name}`,
          start: values[index]!,
          onCommit: (text) => {
            if (!/^\d+$/.test(text)) return "Enter a number.";
            setValues((old) => old.map((one, at) => (at === index ? text : one)));
            return undefined;
          },
        },
        ...(values[index] === was ? {} : { change: { was, backLabel: `Go back to ${was} for ${name}`, onBack: () => { setValues((old) => old.map((one, at) => (at === index ? was : one))); onBack(); } } }),
      },
      index === 0
        ? { text: effect, edit: { label: "Effect of A", start: effect, choices: [{ value: "loading", label: "Loading" }, { value: "discount", label: "Discount" }], onCommit: (text) => void setEffect(text) } }
        : { text: "" },
    ],
  }));
  return <EditTable label="Rates" columns={[{ id: "name", head: "Name", isHead: true }, { id: "rate", head: "Rate", isNumber: true }, { id: "effect", head: "Effect" }]} rows={rows} onDraft={onDraft} />;
}

const cell = (row: number, column: number) => screen.getByRole("grid").querySelectorAll("tbody tr")[row]!.querySelectorAll<HTMLElement>("[data-column]")[column]!;
const key = (name: string, more = {}) => fireEvent.keyDown(document.activeElement!, { key: name, ...more });
const input = () => screen.getByRole<HTMLInputElement>("textbox");

describe("The keys of the table", () => {
  it("have one stop, and the arrow keys move to each cell", () => {
    render(<Demo />);
    expect(document.querySelectorAll('[data-column][tabindex="0"]')).toHaveLength(1);
    cell(0, 0).focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(cell(0, 1));
    key("ArrowDown");
    expect(document.activeElement).toBe(cell(1, 1));
    key("ArrowUp");
    key("ArrowUp");
    expect(document.activeElement).toBe(cell(0, 1));
    key("End");
    expect(document.activeElement).toBe(cell(0, 2));
    key("Home");
    expect(document.activeElement).toBe(cell(0, 0));
  });

  it("edit with Enter, keep with Enter, and go down", () => {
    render(<Demo />);
    cell(0, 1).focus();
    key("Enter");
    expect(input().value).toBe("1");
    expect(document.activeElement).toBe(input());
    fireEvent.change(input(), { target: { value: "7" } });
    key("Enter");
    expect(cell(0, 1).textContent).toContain("7");
    expect(document.activeElement).toBe(cell(1, 1));
  });

  it("start with a typed character, and Escape gives the value back", () => {
    render(<Demo />);
    cell(1, 1).focus();
    key("9");
    expect(input().value).toBe("9");
    key("Escape");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(cell(1, 1).textContent).toBe("2");
    expect(document.activeElement).toBe(cell(1, 1));
    // A shortcut of the browser does not start an edit.
    key("c", { ctrlKey: true });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keep with Tab and go to the next cell that the person can edit, and leave the table after the last one", () => {
    render(<Demo />);
    cell(0, 1).focus();
    key("5");
    key("Tab");
    expect(cell(0, 1).textContent).toContain("5");
    // The way back is the next stop, because the value changed.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Go back to 1 for A" }));
    key("Tab");
    expect(document.activeElement).toBe(cell(0, 2));
    key("Tab");
    expect(document.activeElement).toBe(cell(1, 1));
    key("Tab", { shiftKey: true });
    expect(document.activeElement).toBe(cell(0, 2));
    cell(2, 1).focus();
    // The browser then moves the focus out of the table.
    expect(key("Tab")).toBe(true);
  });
});

describe("A value of the table", () => {
  it("stays open with its message when it is wrong, also when the person clicks away", () => {
    const onDraft = vi.fn();
    render(<Demo onDraft={onDraft} />);
    fireEvent.doubleClick(cell(0, 1));
    fireEvent.change(input(), { target: { value: "x" } });
    expect(onDraft).toHaveBeenLastCalledWith(["A"], []);
    fireEvent.blur(input());
    expect(onDraft).toHaveBeenLastCalledWith(["A"], ["A"]);
    expect(screen.getByRole("alert").textContent).toBe("Enter a number.");
    expect(input().value).toBe("x");
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(input().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(screen.getAllByRole("rowheader").map(({ textContent }) => textContent)).toEqual(["A", "B", "C"]);
    fireEvent.change(input(), { target: { value: "4" } });
    fireEvent.blur(input());
    expect(cell(0, 1).textContent).toContain("4");
    expect(onDraft).toHaveBeenLastCalledWith([], []);
  });

  it("has a mark, the old value, and a way back after a change", () => {
    render(<Demo />);
    cell(2, 1).focus();
    key("8");
    key("Enter");
    expect(cell(2, 1).getAttribute("data-changed")).toBe("true");
    expect(cell(2, 1).textContent).toContain("Changed");
    expect(cell(2, 1).textContent).toContain("was 3");
    fireEvent.click(screen.getByRole("button", { name: "Go back to 3 for C" }));
    expect(cell(2, 1).textContent).toBe("3");
    // The button is gone, and the focus stays in the table.
    expect(document.activeElement).toBe(cell(2, 1));
  });

  it("gives a list for a cell with a few choices", () => {
    render(<Demo />);
    fireEvent.doubleClick(cell(0, 2));
    fireEvent.change(screen.getByRole("combobox", { name: "Effect of A" }), { target: { value: "discount" } });
    expect(cell(0, 2).textContent).toContain("discount");
    expect(document.activeElement).toBe(cell(0, 2));
  });
});
