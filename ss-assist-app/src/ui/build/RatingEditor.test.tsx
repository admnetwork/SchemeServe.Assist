// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kennelSet, kennelSpec } from "../../../test/rating-kennel";
import type { RatingSpec } from "../../domain/build/ratings/items";
import { useRatingEdits } from "../../jobs/build/useRatingEdits";
import type { ReportUnsent } from "../useUnsent";
import { RatingEditor, type RuleOfCell } from "./RatingEditor";

// The editor of the rating items (slice 12 Part B Task 20b), with the made-up kennel specification. The hand prices of it are in
// src/domain/build/ratings/rating-kennel.test.ts.

afterEach(cleanup);

const set = kennelSet();
function Page({ read, onUnsent, ruleOf }: { read: RatingSpec; onUnsent?: ReportUnsent; ruleOf?: RuleOfCell }) {
  return <RatingEditor job={useRatingEdits({ read, set })} onUnsent={onUnsent} ruleOf={ruleOf} />;
}
const start = kennelSpec();
const open = (more: { onUnsent?: ReportUnsent; ruleOf?: RuleOfCell } = {}) => render(<Page read={start} {...more} />);

const grid = (name: string) => screen.getByRole("grid", { name });
const rowOf = (table: string, name: string) => within(grid(table)).getAllByRole("row").find((row) => row.querySelector('[data-column="name"]')?.textContent === name)!;
const cellOf = (table: string, name: string, column: string) => rowOf(table, name).querySelector<HTMLElement>(`[data-column="${column}"]`)!;
function type(table: string, name: string, column: string, value: string) {
  fireEvent.doubleClick(cellOf(table, name, column));
  const box = within(cellOf(table, name, column)).getByRole("textbox");
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
}
const prices = () => screen.getByRole("region", { name: "Example prices" });
const example = (name: string) => within(prices()).getByRole("row", { name: new RegExp(`^${name}`) });
const ONE = "One property, Buildings only";

describe("The tables", () => {
  it("have one table for each part, and each rate is beside its source", () => {
    open();
    expect(screen.getAllByRole("grid").map((one) => one.getAttribute("aria-label"))).toEqual(["Kennel buildings", "Kennel contents", "Number of dogs", "Alarm", "The policy"]);
    const heads = within(grid("Kennel buildings")).getAllByRole("columnheader").map(({ textContent }) => textContent);
    expect(heads.indexOf("In the specification")).toBe(heads.indexOf("Rate for each £1,000") + 1);
    expect(cellOf("Kennel buildings", "Timber", "value").textContent).toBe("2.40");
    expect(cellOf("Kennel buildings", "Timber", "source").textContent).toBe("Timber | £2.40");
  });

  it("take a value, and show the mark, the value of the specification, and the change in pounds", () => {
    open();
    type("Kennel buildings", "Brick", "value", "1.30");
    // 400 x 1.30 = 520.00. IPT 62.40, fee 35.00. The old total is 572.60.
    expect(example(ONE).textContent).toContain("£617.40");
    expect(example(ONE).textContent).toContain("£572.60");
    expect(example(ONE).textContent).toContain("+£44.80");
    expect(cellOf("Kennel buildings", "Brick", "value").textContent).toContain("was 1.20");
    fireEvent.click(screen.getByRole("button", { name: "Go back to 1.20 for Brick" }));
    expect(example(ONE).textContent).toContain("No change");
  });

  it("take a band end, a discount, and the covers of a loading", () => {
    open();
    type("Number of dogs", "21 to 50 dogs", "from-0", "11");
    expect(cellOf("Number of dogs", "21 to 50 dogs", "from-0").textContent).toContain("was 21");
    fireEvent.doubleClick(cellOf("Alarm", "Monitored alarm", "effect"));
    fireEvent.change(screen.getByRole("combobox", { name: "Loading or discount of Monitored alarm" }), { target: { value: "loading" } });
    expect(cellOf("Alarm", "Monitored alarm", "effect").textContent).toContain("was Discount");
    fireEvent.click(within(screen.getByRole("group", { name: "Covers that Number of dogs changes" })).getByRole("checkbox", { name: "Contents" }));
    expect(within(screen.getByRole("group", { name: "Covers that Number of dogs changes" })).getByRole("button", { name: /^Go back/ })).toBeTruthy();
    expect(screen.getByText("3 changes")).toBeTruthy();
  });

  it("take a discount that the person makes a loading, with no question about the words of the source", () => {
    open();
    fireEvent.doubleClick(cellOf("Alarm", "Monitored alarm", "effect"));
    fireEvent.change(screen.getByRole("combobox", { name: "Loading or discount of Monitored alarm" }), { target: { value: "loading" } });
    type("Alarm", "Monitored alarm", "value", "6");
    expect(screen.queryByRole("alert")).toBeNull();
    // Each column has its own way back, and it keeps the change of the other column.
    fireEvent.click(screen.getByRole("button", { name: "Go back to 5 for Monitored alarm" }));
    expect(cellOf("Alarm", "Monitored alarm", "value").textContent).toBe("5");
    expect(cellOf("Alarm", "Monitored alarm", "effect").textContent).toContain("was Discount");
    fireEvent.click(screen.getByRole("button", { name: "Go back to Discount for Monitored alarm" }));
    expect(cellOf("Alarm", "Monitored alarm", "effect").textContent).toBe("Discount");
    expect(screen.queryByText(/^\d+ changes?$/)).toBeNull();
  });

  it("leave out an item, and put it back", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Leave out Alarm" }));
    expect(screen.queryByRole("grid", { name: "Alarm" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Not in the rating" })).getByText(/Alarm: You left it out\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put Alarm back" }));
    expect(grid("Alarm")).toBeTruthy();
  });
});

describe("The prices", () => {
  it("say who calculated them, and show the case of the row in use", () => {
    open();
    expect(within(prices()).getByText("Calculated by Assist")).toBeTruthy();
    fireEvent.focus(cellOf("Kennel buildings", "Timber", "value"));
    // 400 x 2.40 = 960.00 and contents of 125.00: 1,085.00. IPT 130.20, fee 35.00.
    expect(example("The row Timber").textContent).toContain("£1,250.20");
  });

  it("show Refers, no price with no amount", () => {
    open();
    type("Kennel buildings", "Brick", "value", "Refer");
    const row = example(ONE);
    expect(row.textContent).toContain("Refers, no price.");
    expect(row.querySelector('[data-column="now"]')!.textContent).not.toContain("£");
  });

  it("show that Assist has no price, with the reason", () => {
    open();
    type("Number of dogs", "21 to 50 dogs", "to-0", "60");
    expect(example(ONE).textContent).toContain("Assist has no price for this.");
    expect(within(screen.getByRole("region", { name: "Number of dogs" })).getByRole("alert").textContent).toMatch(/match the same answers/);
  });
});

describe("The decisions", () => {
  it("come before the prices and the tables, with the missing IPT rate and its default first", () => {
    open();
    const decisions = screen.getByRole("region", { name: "Decisions" });
    expect(decisions.compareDocumentPosition(prices()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const [ipt, rescue] = within(decisions).getAllByRole("listitem");
    expect(ipt!.textContent).toContain("The example prices use 12%, the standard rate in the UK.");
    expect(rescue!.textContent).toContain("The table gives no rate for Rescue.");
    fireEvent.click(within(ipt!).getByRole("button", { name: "Use 12%" }));
    expect(cellOf("The policy", "IPT", "value").textContent).toContain("12");
    expect(within(decisions).queryByText(/standard rate/)).toBeNull();
  });

  it("go to the cell of the decision", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Go to Rescue" }));
    expect(document.activeElement).toBe(cellOf("Kennel contents", "Rescue", "value"));
    type("Kennel contents", "Rescue", "value", "2.80");
    expect(screen.queryByRole("button", { name: "Go to Rescue" })).toBeNull();
  });

  it("ask which value to use when a new read changes a value that the person changed, and show a change with no place", () => {
    const view = open();
    type("Kennel buildings", "Brick", "value", "1.30");
    type("Alarm", "Monitored alarm", "value", "6");
    const next = kennelSpec();
    const brick = next.items[0]!.cells[0]!;
    Object.assign(brick, { value: "1.25", source: "Brick | £1.25" });
    next.items[0]!.source.text = next.items[0]!.source.text.replace("1.20", "1.25");
    next.items = next.items.filter(({ id }) => id !== "alarm");
    view.rerender(<Page read={next} />);
    const decisions = screen.getByRole("region", { name: "Decisions" });
    expect(decisions.textContent).toContain("Kennel buildings, Brick: you have 1.30, and the specification now has 1.25.");
    expect(decisions.textContent).toContain("Your change of alarm, Monitored alarm has no place now: 6, Discount.");
    fireEvent.click(within(decisions).getByRole("button", { name: "Use 1.25" }));
    expect(cellOf("Kennel buildings", "Brick", "value").textContent).toBe("1.25");
    fireEvent.click(within(decisions).getByRole("button", { name: "Remove the change" }));
    expect(screen.queryByText(/^\d+ changes?$/)).toBeNull();
  });
});

describe("The switches", () => {
  it("show the default, the effect of the other choice in pounds, and a way back", () => {
    open();
    const switches = screen.getByRole("region", { name: "Switches" });
    const ipt = within(switches).getByRole("group", { name: "IPT" });
    expect(within(ipt).getByRole<HTMLInputElement>("radio", { name: "On the premium only (default)" }).checked).toBe(true);
    // 12% of the fee of 35.00.
    expect(ipt.textContent).toContain("The other choice: +£4.20");
    fireEvent.click(within(ipt).getByRole("radio", { name: "On the premium and the policy fee" }));
    expect(example(ONE).textContent).toContain("+£4.20");
    expect(screen.getByText("1 change")).toBeTruthy();
    expect(within(switches).getByRole<HTMLInputElement>("radio", { name: "Multiply (default)" }).checked).toBe(true);
    const theft = within(switches).getByRole("group", { name: "Covers of an alarm discount" });
    expect(within(theft).getAllByRole<HTMLInputElement>("checkbox").map(({ checked }) => checked)).toEqual([false, true]);
  });
});

describe("The referrals", () => {
  it("show the rule of a cell that refers, or say that no rule does", () => {
    open({ ruleOf: ({ label }) => (label === "Other" ? "Refer other kennels" : undefined) });
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain("Refer other kennels");
    expect(cellOf("Number of dogs", "51 to 100 dogs", "referral").textContent).toContain("No rule refers this case.");
  });

  it("make no statement when the rules are not known", () => {
    open();
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toBe("Refers");
  });
});

describe("Work in progress", () => {
  it("tells the page, also of a text that is not kept yet", () => {
    const onUnsent = vi.fn();
    open({ onUnsent });
    expect(onUnsent).toHaveBeenLastCalledWith(false);
    fireEvent.doubleClick(cellOf("Kennel buildings", "Brick", "value"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1.3" } });
    expect(onUnsent).toHaveBeenLastCalledWith(true, 1);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onUnsent).toHaveBeenLastCalledWith(true, 1);
  });

  it("asks before it drops all of the changes", () => {
    open();
    type("Kennel buildings", "Brick", "value", "1.30");
    fireEvent.click(screen.getByRole("button", { name: "Go back to the specification" }));
    const box = screen.getByRole("alertdialog");
    expect(box.textContent).toContain("You have a rating with 1 change. Remove it?");
    fireEvent.click(within(box).getByRole("button", { name: "Stay here" }));
    expect(screen.getByText("1 change")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go back to the specification" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, remove it" }));
    expect(cellOf("Kennel buildings", "Brick", "value").textContent).toBe("1.20");
  });
});
