// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kennelSet, kennelSpec, kennelSpecOthers } from "../../../test/rating-kennel";
import { boats, boatSet, garage, garageSet, workshop, workshopSet } from "../../../test/rating-fixed";
import { kennel, kennelSet as proseSet } from "../../../test/rating-prose";
import { amountsSet, amountsSpec, limitedSpec } from "../../../test/rating-amounts";
import { givenCell, givenItem } from "../../../test/rating-read";
import { school, set as ridingSet } from "../../../test/rating-school";
import type { RatingSpec } from "../../domain/build/ratings/items";
import type { SpecReferrals } from "../../domain/build/rules/no-price-rules";
import { checkResult } from "../../domain/build/rules/result";
import { AMOUNTS_QUESTION } from "../../domain/build/ratings/rate-base";
import { useRatingEdits } from "../../jobs/build/useRatingEdits";
import type { ReportUnsent } from "../useUnsent";
import { RATING_TEXT } from "./rating-editor-words";
import { RatingEditor, type RuleOfCell } from "./RatingEditor";

// The editor of the rating items (slice 12 Part B Task 20b), with the made-up kennel specification. The hand prices of it are in
// src/domain/build/ratings/rating-kennel.test.ts.

afterEach(cleanup);

const set = kennelSet();
function Page({ read, onUnsent, ruleOf, rules }: { read: RatingSpec; onUnsent?: ReportUnsent; ruleOf?: RuleOfCell; rules?: SpecReferrals }) {
  return <RatingEditor job={useRatingEdits({ read, set, rules })} onUnsent={onUnsent} ruleOf={ruleOf} />;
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

describe("Adjustment and renewal", () => {
  const OTHERS = "Adjustment and renewal";
  const other = (name: string) => within(screen.getByRole("region", { name: OTHERS })).getByRole("row", { name: new RegExp(`^${name}`) });

  it("have their own values in one table, with an example price of each type", () => {
    render(<Page read={kennelSpecOthers()} />);
    expect(within(grid(OTHERS)).getAllByRole("row").slice(1).map((row) => [row.querySelector('[data-column="name"]')?.textContent, row.querySelector('[data-column="type"]')?.textContent])).toEqual([["Adjustment fee", "Adjustment"], ["Renewal fee", "Renewal"], ["Renewal uplift", "Renewal"]]);
    expect(within(grid("The policy")).queryByText("Renewal fee")).toBeNull();
    expect(screen.queryByRole("grid", { name: "Renewal uplift" })).toBeNull();
    expect(other("Adjustment: ").textContent).toContain("£95.00");
    expect(other("Renewal: ").textContent).toContain("£761.48");
    type(OTHERS, "Renewal uplift", "value", "10");
    // 528.00 + 137.50 = 665.50. IPT 79.86, fee 50.
    expect(other("Renewal: ").textContent).toContain("£795.36");
    expect(example(ONE).textContent).toContain("No change");
  });

  it("say that a change of a rate changes the three ratings, and why there is no uplift on the expiring premium", () => {
    render(<Page read={kennelSpecOthers()} />);
    expect(screen.getByRole("region", { name: OTHERS }).textContent).toContain("A change of a rate above changes the three ratings.");
    expect(within(screen.getByRole("region", { name: "Switches" })).getByText(/nobody proved that a rating can read that premium/)).toBeTruthy();
  });
});

describe("The covers with no price", () => {
  const read: RatingSpec = { ...start, noPrice: [{ name: "Liability", chosenBy: [{ question: "MP_Alarm", answer: "Monitored" }] }, { name: "Terrorism", chosenBy: [] }] };
  const ONE_LEVEL: SpecReferrals = { levels: [7] };
  const TWO_LEVELS: SpecReferrals = { levels: [4, 7] };
  const covers = () => within(screen.getByRole("region", { name: RATING_TEXT.referrals }));
  const level = () => covers().queryByRole<HTMLSelectElement>("combobox", { name: RATING_TEXT.noPriceLevel });

  it("say that a case refers with the level of the other referrals, and a switch gives a price without the cover", () => {
    render(<Page read={read} rules={ONE_LEVEL} />);
    expect(covers().getByText(/^A case with this cover or charge .*authority level 7/)).toBeTruthy();
    expect(level()).toBeNull();
    const group = within(covers().getByRole("group", { name: "Liability" }));
    expect(group.getByRole<HTMLInputElement>("radio", { name: RATING_TEXT.refer }).checked).toBe(true);
    fireEvent.click(group.getByRole("radio", { name: RATING_TEXT.without }));
    expect(covers().queryByText(/^A case with this cover or charge .*authority level 7/)).toBeNull();
    expect(screen.getByText("1 change")).toBeTruthy();
    fireEvent.click(group.getByRole("radio", { name: RATING_TEXT.refer }));
    expect(covers().getByText(/^A case with this cover or charge .*authority level 7/)).toBeTruthy();
    expect(screen.queryByText("1 change")).toBeNull();
  });

  it.each([["none", undefined], ["more than one", TWO_LEVELS]])("ask for the level when the rules have %s, as a problem of the rating", (_, rules) => {
    render(<Page read={read} rules={rules} />);
    expect(level()!.closest("[data-rating-problem]")).toBeTruthy();
    fireEvent.change(level()!, { target: { value: "4" } });
    expect(covers().getByText(/^A case with this cover or charge .*authority level 4/)).toBeTruthy();
    // The person can still change the level.
    expect(level()!.value).toBe("4");
    expect(level()!.closest("[data-rating-problem]")).toBeNull();
  });

  it("say that each case refers for a cover with no question, and have a switch for it", () => {
    render(<Page read={read} rules={ONE_LEVEL} />);
    expect(covers().getByText("Each case of this scheme refers to an underwriter with the authority level 7.")).toBeTruthy();
    expect(covers().getByRole("group", { name: "Terrorism" })).toBeTruthy();
  });

  it("are not there when each cover has a price", () => {
    open();
    expect(screen.queryByText(RATING_TEXT.noPrice)).toBeNull();
  });
});

describe("The cells that refer", () => {
  const ONE_LEVEL: SpecReferrals = { levels: [7] };
  const region = () => within(screen.getByRole("region", { name: RATING_TEXT.referrals }));
  const group = (name: string) => within(region().getByRole("group", { name }));
  const isOn = (name: string, cell: string) => group(name).getByRole<HTMLInputElement>("checkbox", { name: cell });

  it("have a switch each, and the rule is on by default", () => {
    render(<Page read={start} rules={ONE_LEVEL} ruleOf={() => undefined} />);
    expect(isOn("Kennel buildings", "Other").checked).toBe(true);
    expect(isOn("Number of dogs", "Over 100 dogs").checked).toBe(true);
    expect(region().getByText(/authority level 7/)).toBeTruthy();
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain(RATING_TEXT.madeRule);
    fireEvent.click(isOn("Kennel buildings", "Other"));
    expect(isOn("Kennel buildings", "Other").checked).toBe(false);
    expect(isOn("Number of dogs", "Over 100 dogs").checked).toBe(true);
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain(RATING_TEXT.noRule);
    expect(screen.getByText("1 change")).toBeTruthy();
    fireEvent.click(isOn("Kennel buildings", "Other"));
    expect(screen.queryByText("1 change")).toBeNull();
  });

  it("ask for the level when the rules have none, as a problem of the rating", () => {
    render(<Page read={start} />);
    const level = region().getByRole<HTMLSelectElement>("combobox", { name: RATING_TEXT.noPriceLevel });
    expect(level.closest("[data-rating-problem]")).toBeTruthy();
    fireEvent.change(level, { target: { value: "4" } });
    expect(region().getByText(/authority level 4/)).toBeTruthy();
    expect(level.closest("[data-rating-problem]")).toBeNull();
  });

  it("have no switch when no rule can refer them, and say why", () => {
    render(<Page read={start} rules={{ withoutRules: true }} />);
    expect(region().queryByRole("checkbox")).toBeNull();
    expect(region().getAllByText(/You import with no rules/).length).toBeGreaterThan(0);
  });
});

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
    expect(decisions.textContent).toContain("Your change of Alarm, Monitored alarm goes: 6, Discount. The specification no longer has this row.");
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
  it("show the rule of a cell that refers, or say that Assist adds one", () => {
    open({ ruleOf: ({ label }) => (label === "Other" ? "Refer other kennels" : undefined) });
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain("Refer other kennels");
    expect(cellOf("Number of dogs", "51 to 100 dogs", "referral").textContent).toContain(RATING_TEXT.madeRule);
  });

  it("make no statement when the rules are not known", () => {
    open();
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toBe("Refers");
  });
});

describe("A price in place of Refer", () => {
  const rule = checkResult({ unitId: "u", kind: "refer", anyOf: [[{ question: "MP_KennelType", measure: "answer", test: "is", answers: ["Other"] }]], reason: "Other kennel", authorityLevel: 7, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  if (!rule.ok) throw new Error("The rule has a fault.");
  const accepted: SpecReferrals = { levels: [7], accepted: [{ result: rule.result, reference: "R7" }] };

  it("does not refer, when no rule of the specification refers the case", () => {
    open({ ruleOf: () => undefined });
    type("Kennel buildings", "Other", "value", "2");
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toBe("");
  });

  it("names the rule that still refers the case", () => {
    render(<Page read={start} rules={accepted} />);
    type("Kennel buildings", "Other", "value", "2");
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toBe("RefersThe rule R7 still refers this case. Your price does not stop the referral.");
  });

  it("has no switch in the list of the referrals, because only the rule of the specification refers it", () => {
    render(<Page read={start} rules={accepted} />);
    type("Kennel buildings", "Other", "value", "2");
    const own = within(within(screen.getByRole("region", { name: RATING_TEXT.referrals })).getByRole("group", { name: "Kennel buildings" }));
    expect(own.queryByRole("checkbox")).toBeNull();
    expect(own.getByText("Other: The rule R7 still refers this case. Your price does not stop the referral.")).toBeTruthy();
  });

  it("has a switch for each part of a cell, when a rule of the specification refers only some of its answers", () => {
    const read = structuredClone(start);
    const { cells } = read.items.find(({ id }) => id === "kennel-buildings")!;
    const cell = cells.find(({ label }) => label === "Other")!;
    cells.splice(cells.findIndex(({ label }) => label === "Brick"), 1);
    cell.when[0] = { kind: "answers", answers: ["Brick", "Other"] };
    render(<Page read={read} rules={accepted} ruleOf={() => undefined} />);
    const own = within(within(screen.getByRole("region", { name: RATING_TEXT.referrals })).getByRole("group", { name: "Kennel buildings" }));
    const [box, ...more] = own.getAllByRole<HTMLInputElement>("checkbox");
    expect(more).toEqual([]);
    expect(box!.getAttribute("aria-label")).toMatch(/Brick/);
    expect(own.getByText(/R7.*already refers this case/)).toBeTruthy();
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain(RATING_TEXT.madeRule);
    fireEvent.click(box!);
    expect(box!.checked).toBe(false);
    expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain(RATING_TEXT.noRule);
  });
});

describe("A new read that gives a row other answers", () => {
  it("shows the answers before and now", () => {
    const { rerender } = render(<Page read={start} />);
    type("Kennel buildings", "Brick", "value", "1.30");
    const next = structuredClone(start);
    const cell = next.items.find(({ id }) => id === "kennel-buildings")!.cells.find(({ label }) => label === "Brick")!;
    const [before] = cell.when;
    cell.when[0] = { kind: "answers", answers: [...(before!.kind === "answers" ? before!.answers : []), "Other"] };
    rerender(<Page read={next} />);
    expect(screen.getByRole("region", { name: "Decisions" }).textContent).toContain("Kennel buildings, Brick: this row was for Brick, and the specification now has it for Brick or Other. You have 1.30, and the specification has 1.20.");
    // It blocks the import, so "Go to the problem" stops at it.
    expect(screen.getByRole("button", { name: "Keep 1.30" }).closest("[data-rating-problem]")).not.toBeNull();
  });
});

describe("A cover with a fixed price", () => {
  const garageRead = garage().spec;
  const Garage = () => <RatingEditor job={useRatingEdits({ read: garageRead, set: garageSet() })} />;
  const row = () => screen.getByRole("group", { name: "The limit of the road liability" });
  const EACH = "One property, each cover";

  it("shows the default with its sentence, and the person can choose another row", () => {
    render(<Garage />);
    const radio = (name: RegExp) => within(row()).getByRole<HTMLInputElement>("radio", { name });
    expect(within(row()).getAllByRole("radio").map((one) => one.closest("label")!.textContent!.trim())).toEqual(["£1 million: £0", "£2 million: £85", "£5 million: Refer", "Refer each case"]);
    expect(radio(/£2 million/).checked).toBe(true);
    expect(row().textContent).toContain("The standard limit is £2m.");
    // 1,600.00 + 85.00 + 48.00 + 12.00 = 1,745.00. IPT 209.40, fee 30.00.
    expect(example(`${EACH}(?!,)`).textContent).toContain("£1,984.40");
    fireEvent.click(radio(/£1 million/));
    // 1,660.00. IPT 199.20, fee 30.00.
    expect(example(`${EACH}(?!,)`).textContent).toContain("£1,889.20");
    fireEvent.click(within(row()).getByRole("button", { name: "Go back to £2 million" }));
    expect(radio(/£2 million/).checked).toBe(true);
  });

  it("has no loading by default, and the person can tick it", () => {
    render(<Garage />);
    const covers = within(screen.getByRole("group", { name: "Covers that Previous claims changes" }));
    expect(covers.getAllByRole<HTMLInputElement>("checkbox").map(({ checked }) => checked)).toEqual([true, false, false, false, false]);
    fireEvent.click(covers.getByRole("checkbox", { name: "Breakdown" }));
    expect(covers.getByRole<HTMLInputElement>("checkbox", { name: "Breakdown" }).checked).toBe(true);
  });
});

describe("The amounts of the prices", () => {
  const read = amountsSpec();
  const own = amountsSet();
  const Amounts = () => <RatingEditor job={useRatingEdits({ read, set: own, rules: { levels: [7] } })} />;
  const list = () => screen.getByRole("list", { name: "The amount of each price" });
  const row = (cover: string) => within(list()).getAllByRole("listitem").find(({ textContent }) => textContent?.startsWith(`${cover}: `))!;
  const press = (name: string, where: HTMLElement = document.body) => fireEvent.click(within(where).getByRole("button", { name }));
  const pick = (name: string, text: string) => {
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name });
    fireEvent.change(select, { target: { value: [...select.options].find((option) => option.text === text)!.value } });
  };
  const price = () => example("One property, each cover").textContent;

  it("are one question that blocks, with the doubtful rows first", () => {
    render(<Amounts />);
    const question = list().closest<HTMLElement>("[data-decision]")!;
    expect(question.textContent).toContain(AMOUNTS_QUESTION);
    expect(question.textContent).toContain(RATING_TEXT.rowStates.blocks);
    expect(question.hasAttribute("data-rating-problem")).toBe(true);
    expect(within(list()).getAllByRole("listitem").map(({ textContent }) => textContent!.split(":")[0])).toEqual(["Hay", "Tack", "Saddles", "Vets"]);
    expect(row("Hay").textContent).toContain('"Hay at the yard" can also be the amount.');
    expect(within(row("Hay")).queryByRole("button")).toBeNull();
  });

  it("change with the choice of the person, and each change has a way back", () => {
    render(<Amounts />);
    // 400,000 x 0.5% + 50,000 x (0.5% + 0.5% + 0.8%) + 3 x 15 = 2,945.
    expect(price()).toContain("£2,945.00");
    const select = screen.getByRole("combobox", { name: "Amount of Hay" });
    select.focus();
    pick("Amount of Hay", "Value of the saddles");
    // The hay is 50,000 x 0.5% = 250 in place of 2,000.
    expect(price()).toContain("£1,195.00");
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Amount of Hay" }));
    press('Use only "Replacement value of the tack"', row("Tack"));
    // The tack is 400 in place of 650.
    expect(price()).toContain("£945.00");
    expect(row("Tack").textContent).not.toContain("These add up.");
    press("Add the amounts again: Tack");
    expect(price()).toContain("£1,195.00");
    press('Go back to "Hay in the open": Hay');
    expect(price()).toContain("£2,945.00");
    expect(row("Hay").querySelector("button")).toBeNull();
  });

  it("have a choice of the question for the limits of the rate after a change", () => {
    const limited = limitedSpec();
    const Limited = () => <RatingEditor job={useRatingEdits({ read: limited, set: own, rules: { levels: [7] } })} />;
    render(<Limited />);
    const limits = () => screen.queryByRole<HTMLSelectElement>("combobox", { name: "Limits of the rate of Saddles" });
    expect(limits()).toBeNull();
    pick("Amount of Saddles", "Value of the saddles");
    expect(row("Saddles").textContent).toContain('The limits of the rate are on "Value of the saddles".');
    pick("Limits of the rate of Saddles", "Hay at the yard");
    expect(row("Saddles").textContent).toContain('0.50% of "Value of the saddles". The limits of the rate are on "Hay at the yard".');
    expect(limits()!.selectedOptions[0]!.text).toBe("Hay at the yard");
    press('Go back to "Hay at the yard": Saddles');
    expect(limits()).toBeNull();
  });

  it("are closed after the answer, and open again on request", () => {
    render(<Amounts />);
    pick("Amount of Hay", "Hay at the yard");
    screen.getByRole("button", { name: "These amounts are correct" }).focus();
    press("These amounts are correct");
    expect(screen.queryByRole("list", { name: "The amount of each price" })).toBeNull();
    const again = screen.getByRole("button", { name: "Ask again: The amount of each price" });
    expect(document.activeElement).toBe(again);
    const answered = again.closest<HTMLElement>("[data-decision]")!;
    expect(answered.textContent).toContain("The amount of each price (4): You chose: These amounts are correct.");
    expect(answered.textContent).toContain(RATING_TEXT.rowStates.answered);
    expect(answered.querySelector("details")!.open).toBe(false);
    expect(answered.querySelector("details")!.textContent).toContain('Hay: 0.50% of "Hay at the yard".');
    fireEvent.click(again);
    expect(row("Hay").textContent).toContain('Hay: 0.50% of "Hay at the yard".');
  });
});

describe("The words that are not in the rating", () => {
  const lost = garage(garageSet(), null, { "- Breakdown": "- Breakdown costs £48 for the policy in Wales", "- A policy": "- A policy has a fee of £30 unless we agree another one" }).spec;
  const Lost = () => <RatingEditor job={useRatingEdits({ read: lost, set: garageSet() })} />;

  it("are one list, and the person can open one price or agree with all", () => {
    render(<Lost />);
    const decisions = within(screen.getByRole("region", { name: "Decisions" }));
    const list = within(decisions.getByRole("list", { name: "These words are not in the rating" }));
    expect(list.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([expect.stringContaining("unless we agree another one"), expect.stringContaining("Breakdown costs £48 for the policy in Wales")]);
    expect(list.getAllByRole("listitem")[0]!.textContent).toContain("3. Premiums");
    fireEvent.click(list.getByRole("button", { name: "Go to Breakdown" }));
    expect(document.activeElement?.closest("tr")?.textContent).toContain("Breakdown");
    fireEvent.click(decisions.getByRole("button", { name: "Use the prices without these words" }));
    expect(decisions.queryByRole("list", { name: "These words are not in the rating" })).toBeNull();
  });

  it("are in one open question that blocks when Assist thinks that they change no price", () => {
    const { spec } = garage(garageSet(), null, { "- Breakdown": "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow" });
    const Idle = () => <RatingEditor job={useRatingEdits({ read: spec, set: garageSet() })} />;
    render(<Idle />);
    const list = () => screen.queryByRole("list", { name: "Texts that change no price" });
    expect(within(list()!).getByRole("listitem").textContent).toBe('Breakdown: "The limit is £8,000 for any one tow". It is a limit of the cover. This changes the price');
    expect(list()!.closest("details")).toBeNull();
    const question = list()!.closest("li")!;
    expect(question.textContent).toContain("Assist thinks that this text changes no price. Is that correct?");
    expect(question.hasAttribute("data-rating-problem")).toBe(true);
    fireEvent.click(within(question).getByRole("button", { name: "They change no price" }));
    expect(list()).toBeNull();
    // After the answer, the list is closed, with its count.
    const answered = screen.getByRole("button", { name: "Ask again: Texts that change no price" }).closest("li")!;
    expect(answered.textContent).toContain("Texts that change no price (1): You chose: They change no price.");
    expect(answered.querySelector("details")!.open).toBe(false);
    expect(answered.querySelector("details")!.textContent).toContain("The limit is £8,000 for any one tow");
    fireEvent.click(screen.getByRole("button", { name: "Ask again: Texts that change no price" }));
    fireEvent.click(within(list()!).getByRole("button", { name: /^This changes the price/ }));
    expect(list()).toBeNull();
    expect(screen.getByRole("button", { name: "Use the price without these words" })).toBeTruthy();
  });

  it("have no button for a sentence that is about no price of the rating", () => {
    const { spec } = kennel();
    const Prose = () => <RatingEditor job={useRatingEdits({ read: spec, set: proseSet() })} />;
    render(<Prose />);
    const [river] = within(screen.getByRole("list", { name: "These words are not in the rating" })).getAllByRole("listitem");
    expect(river!.textContent).toBe('1. Charges: "We add 12% for a kennel near a river". The rating does not use this sentence. ');
    expect(within(river!).queryByRole("button")).toBeNull();
    // The sentences with no number and no word of a price are a second list, with nothing in bold.
    const others = screen.getByRole("list", { name: "Other sentences of this section" });
    expect(within(others).getAllByRole("listitem").map(({ textContent }) => textContent)).toContain('1. Charges: "Here is the money part"');
    expect(others.querySelector("mark, strong, button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use the prices without these words" }));
    expect(screen.queryByRole("list", { name: "Other sentences of this section" })).toBeNull();
  });

  it("say that each case refers when no question chooses a cover with no rates", () => {
    const { spec } = kennel();
    const Prose = () => <RatingEditor job={useRatingEdits({ read: spec, set: proseSet(), rules: { levels: [7] } })} />;
    render(<Prose />);
    // The boarding has no rates yet, and the walkers have no price.
    expect(screen.getAllByText("Each case of this scheme refers to an underwriter with the authority level 7.")).toHaveLength(2);
  });

  it("are bold, and each entry has the price of the rating", () => {
    render(<Lost />);
    const list = screen.getByRole("list", { name: "These words are not in the rating" });
    const [fee, breakdown] = within(list).getAllByRole("listitem");
    expect([...breakdown!.querySelectorAll("mark")].map(({ textContent }) => textContent)).toEqual(["Wales"]);
    expect(breakdown!.textContent).toContain("The rating uses £48.");
    expect(fee!.textContent).toContain("The rating uses £30.");
  });

  it("show the notes of a table with one line for each row", () => {
    const { spec } = garage(garageSet(), null, { "| Limit": "| Limit | Premium | Notes |", "| ---": "| --- | --- | --- |", "| £1": "| £1 million | Included | Sheds only |", "| £2": "| £2 million | £85 | Wales only |", "| £5": "| £5 million | Refer | - |" });
    const Notes = () => <RatingEditor job={useRatingEdits({ read: spec, set: garageSet() })} />;
    render(<Notes />);
    const rows = within(screen.getByRole("list", { name: "Notes of Road liability" })).getAllByRole("listitem");
    expect(rows.map(({ textContent }) => textContent)).toEqual(["£1 million: Sheds only. The rating uses £0.", "£2 million: Wales only. The rating uses £85."]);
  });

  it("are beside the price when they are above it or in its header", () => {
    const { spec } = garage(garageSet(), null, { "## 3.": "## 3. Premiums\n\nFor taxis:", "| Limit": "| Limit | Premium with an alarm |" });
    const Around = () => <RatingEditor job={useRatingEdits({ read: spec, set: garageSet() })} />;
    render(<Around />);
    const row = (table: string, name: string) => within(screen.getByRole("grid", { name: table })).getByRole("rowheader", { name }).closest("tr")!.textContent;
    expect(row("The policy", "Policy fee")).toContain("For taxis:");
    expect(row("The policy", "Smallest premium")).toContain("For taxis:");
    expect(row("Breakdown", "Breakdown")).toContain("For taxis:");
    expect(row("Previous claims", "Previous claims")).toContain("For taxis:");
    expect(row("Road liability", "£2 million")).toContain("Premium with an alarm");
  });

  it("come with a line that IPT is open and assumed", () => {
    render(<Lost />);
    expect(screen.getByText("IPT is open. These prices assume 12%.")).toBeTruthy();
  });
});

describe("An option that the table does not name", () => {
  const boatRead = boats().spec;
  const Boats = () => <RatingEditor job={useRatingEdits({ read: boatRead, set: boatSet() })} />;
  const choice = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Rate for Other hull" });
  const shown = () => choice().selectedOptions[0]!.textContent;

  it("refers, and the person can use the rate of another row in place", () => {
    render(<Boats />);
    expect(screen.getByText("The specification gives no rate for hull material Other.")).toBeTruthy();
    expect(shown()).toBe("Refer (default)");
    expect([...choice().options].map(({ textContent }) => textContent)).toEqual(["Refer (default)", "Sail, wood: 2.00", "Sail, steel: 1.00", "Motor, wood: 3.00", "Motor, steel: 1.50", "Barge, steel: 1.20"]);
    fireEvent.change(choice(), { target: { value: "2" } });
    expect(shown()).toBe("Motor, wood: 3.00");
    expect(screen.getByText("1 change")).toBeTruthy();
    fireEvent.change(choice(), { target: { value: "refer" } });
    expect(shown()).toBe("Refer (default)");
    expect(screen.queryByText("1 change")).toBeNull();
  });
});

describe("A number above the last band", () => {
  const { spec } = school((items, id) => [...items, givenItem("Extra", "loading", [givenCell(id("- Extra"), "Few", "10", [{ answers: null, from: "1", to: "5" }])], { factors: [{ question: "Horses", fact: "The number" }] })], "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. 1 to 5 adds 10%");
  const Above = () => <RatingEditor job={useRatingEdits({ read: spec, set: ridingSet })} />;

  it("refers, and the person can choose no loading at the note", () => {
    render(<Above />);
    const decisions = within(screen.getByRole("region", { name: "Decisions" }));
    const radio = (name: string) => decisions.getByRole<HTMLInputElement>("radio", { name });
    expect(radio("Refer above 5").checked).toBe(true);
    expect(radio("Refer above 5").closest("[data-rating-problem]")).toBeNull();
    fireEvent.click(radio("No loading above 5"));
    expect(radio("No loading above 5").checked).toBe(true);
    expect(decisions.getByText(/These cases get no loading/)).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Rate for 6 or more" }).selectedOptions[0]!.textContent).toBe("No loading above 5");
    fireEvent.click(radio("Refer above 5"));
    expect(screen.queryByText("1 change")).toBeNull();
  });
});

it("offers the order of a percentage of other premiums only when the specification does not say it", () => {
  const Workshop = ({ order }: { order?: string }) => <RatingEditor job={useRatingEdits({ read: orders[order ?? ""]!, set: workshopSet() })} />;
  const orders: Record<string, RatingSpec> = { "": workshop().spec, " after the loadings": workshop(" after the loadings").spec };
  const { unmount } = render(<Workshop />);
  const order = within(screen.getByRole("group", { name: "A percentage of the premium of other covers" }));
  expect(order.getByRole<HTMLInputElement>("radio", { name: /default/ }).checked).toBe(true);
  fireEvent.click(order.getByRole("radio", { name: "On the premium without its loadings" }));
  expect(within(screen.getByRole("region", { name: "Decisions" })).getByRole("button", { name: "Use the premium without its loadings" })).toBeTruthy();
  unmount();
  render(<Workshop order=" after the loadings" />);
  expect(screen.queryByRole("group", { name: "A percentage of the premium of other covers" })).toBeNull();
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

// The review of the editor (2026-12-31).
const TWO_COVERS = "Contents";
const refused = (table: string, name: string) => {
  fireEvent.doubleClick(cellOf(table, name, "value"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "abc" } });
  fireEvent.blur(screen.getByRole("textbox"));
};
const decisions = () => screen.getByRole("region", { name: "Decisions" });
const button = (name: string) => screen.getByRole("button", { name });

describe("Going back after Refer", () => {
  it("removes the change, so that a discount is a discount and nothing refers", () => {
    open();
    type("Alarm", "Monitored alarm", "value", "Refer");
    fireEvent.click(button("Go back to 5 for Monitored alarm"));
    expect(cellOf("Alarm", "Monitored alarm", "effect").textContent).toBe("Discount");
    type("Kennel buildings", "Brick", "value", "Refer");
    fireEvent.click(button("Go back to 1.20 for Brick"));
    expect(cellOf("Kennel buildings", "Brick", "value").textContent).toBe("1.20");
    expect(cellOf("Kennel buildings", "Brick", "referral").textContent).toBe("");
    expect(screen.queryByText(/^\d+ changes?$/)).toBeNull();
  });
});

describe("The effect of a change", () => {
  it("stays in view when Enter moves to the next row, and a live region says it", () => {
    open();
    cellOf("Kennel contents", "Boarding", "value").focus();
    type("Kennel contents", "Boarding", "value", "5.00");
    expect(document.activeElement).toBe(cellOf("Kennel contents", "Breeding", "value"));
    // 50 x 2.50 = 125.00 more, and IPT of 15.00.
    expect(example("The row Boarding").textContent).toContain("+£140.00");
    expect(within(prices()).getByRole("status").textContent).toContain("+£140.00");
    // 22.5% of 480.00.
    expect(example(ONE).textContent).toContain("commission £108.00");
  });

  it("says that no example uses a switch, and has an example with a loading and a discount", () => {
    const read = kennelSpec();
    read.items = read.items.filter(({ id }) => id !== "alarm");
    const { unmount } = render(<Page read={read} />);
    expect(screen.getByRole("group", { name: "Two loadings on one case" }).textContent).toContain("No example uses this");
    unmount();
    open();
    expect(example("One property, each cover, with loadings and a discount").textContent).toContain("£806.19");
    expect(screen.getByRole("group", { name: "Covers of an alarm discount" }).textContent).not.toContain("No example");
    expect(screen.getByRole("group", { name: "Two loadings on one case" }).textContent).toContain("25% and then 10% give 37.5%");
  });
});

describe("The questions", () => {
  it("say what Assist does, use the text of a question, and have a way back for each answer", () => {
    const read = kennelSpec();
    delete read.covers[1]!.selectedBy;
    render(<Page read={read} />);
    expect(decisions().textContent).toContain(`No question says that the client wants ${TWO_COVERS}`);
    fireEvent.click(button("Price it in each case"));
    expect(decisions().textContent).not.toContain("no longer has this row");
    expect(screen.queryByRole("button", { name: "Price it in each case" })).toBeNull();
    fireEvent.click(button("Ask again: Contents"));
    expect(button("Price it in each case")).toBeTruthy();
    expect(screen.queryByText(/^\d+ changes?$/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/MP_/);
  });

  it("name a gap between two bands, and a very high rate", () => {
    open();
    type("Number of dogs", "21 to 50 dogs", "to-0", "45");
    expect(decisions().textContent).toContain('No row gives a loading for 46 to 50 in "Number of dogs".');
    expect(button("Give no loading")).toBeTruthy();
    type("Kennel buildings", "Brick", "value", "850");
    expect(decisions().textContent).toContain("850 is very high");
    fireEvent.click(button("Use the rate"));
    expect(decisions().textContent).toContain("Kennel buildings, Brick");
    expect(screen.queryByRole("button", { name: "Use the rate" })).toBeNull();
  });

  it("refer a cover when the person leaves out its only rate, and give the rate back", () => {
    open();
    fireEvent.click(button("Leave out Kennel contents"));
    expect(decisions().textContent).not.toContain("No rate item gives the price of Contents.");
    expect(screen.getByRole("heading", { name: RATING_TEXT.referrals }).parentElement!.textContent).toContain("Contents");
    fireEvent.click(button("Put Kennel contents back"));
    expect(grid("Kennel contents")).toBeTruthy();
  });
});

describe("What is not in the rating", () => {
  it("has the source text of each item that Assist did not build", () => {
    const read = kennelSpec();
    read.notBuilt = [{ label: "Hot tubs", reason: "The question set has no question for it.", source: "A hot tub: 10% loading" }];
    render(<Page read={read} />);
    expect(screen.getByRole("region", { name: "Not in the rating" }).textContent).toContain("A hot tub: 10% loading");
  });

  it("names the sections that Assist did not send, and a table that no item uses", () => {
    const read = kennelSpec();
    read.notSent = ["7. Areas", "8. Kinds"];
    read.noItemTexts = [{ section: "4. Tools", text: 'The table "Kind | Premium" has 2 rows.', words: ["£6.50"], cells: [], table: { unitIds: ["u1"] } }];
    render(<Page read={read} />);
    expect(screen.getByRole("region", { name: "Not in the rating" }).textContent).toContain('"7. Areas" and "8. Kinds"');
    const [line] = within(screen.getByRole("list", { name: "These words are not in the rating" })).getAllByRole("listitem");
    expect(line!.textContent!.trim()).toBe('4. Tools: The table "Kind | Premium" has 2 rows.');
  });

  it("puts the right item back when two items have one label", () => {
    const read = kennelSpec();
    read.items[5]!.label = "Alarm";
    render(<Page read={read} />);
    screen.getAllByRole("button", { name: "Leave out Alarm" }).forEach((one) => fireEvent.click(one));
    fireEvent.click(screen.getAllByRole("button", { name: "Put Alarm back" })[1]!);
    expect(screen.queryByRole("grid", { name: "Alarm" })).toBeNull();
    expect(cellOf("The policy", "Policy fee", "value").textContent).toContain("35");
  });
});

describe("The focus after an answer", () => {
  const press = (name: string) => {
    const button = within(decisions()).getByRole("button", { name });
    button.focus();
    fireEvent.click(button);
  };

  it("goes to the new button of the same row, and back after Ask again", () => {
    const { spec } = garage(garageSet(), null, { "- Breakdown": "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow" });
    const Idle = () => <RatingEditor job={useRatingEdits({ read: spec, set: garageSet() })} />;
    render(<Idle />);
    press("They change no price");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ask again: Texts that change no price" }));
    press("Ask again: Texts that change no price");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "They change no price" }));
  });

  it("goes to the row in its place when the row goes away", async () => {
    open();
    press("Use 12%");
    await waitFor(() => expect(within(decisions()).queryByRole("button", { name: "Use 12%" })).toBeNull());
    expect(document.activeElement).toBe(within(decisions()).getByRole("button", { name: "Go to Rescue" }).closest("li"));
  });

  it("stays in the cell after Go to", () => {
    open();
    press("Go to Rescue");
    expect(document.activeElement?.closest("tr")?.textContent).toContain("Rescue");
  });
});

describe("The way to the problem", () => {
  const problems = () => [...document.querySelectorAll<HTMLElement>("[data-rating-problem]")];

  it("goes to the fault of a table", () => {
    open();
    const before = problems().length;
    type("Number of dogs", "21 to 50 dogs", "from-0", "60");
    const alert = within(screen.getByRole("region", { name: "Number of dogs" })).getByRole("alert");
    expect(problems()).toHaveLength(before + 1);
    expect(problems()).toContain(alert);
    alert.focus();
    expect(document.activeElement).toBe(alert);
  });

  it("goes to a text that the rating did not take, and stops there no more after the correction", () => {
    open();
    const before = problems().length;
    refused("Kennel buildings", "Brick");
    const line = within(decisions()).getByText(/did not take/).closest("li")!;
    expect(line.textContent).toContain("Kennel buildings, Brick");
    expect(problems()[0]).toBe(line);
    fireEvent.click(within(line).getByRole("button", { name: /^Go to / }));
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1.30" } });
    expect(problems()).toHaveLength(before);
  });
});

describe("A text that the rating does not have yet", () => {
  it("asks before its table or its row goes, and then no longer counts", () => {
    const onUnsent = vi.fn();
    open({ onUnsent });
    refused("Alarm", "Monitored alarm");
    fireEvent.click(button("Leave out Alarm"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stay here" }));
    expect(grid("Alarm")).toBeTruthy();
    fireEvent.click(button("Leave out Alarm"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, leave it out" }));
    expect(onUnsent).toHaveBeenLastCalledWith(true, 1);
    fireEvent.click(button("Put Alarm back"));
    expect(onUnsent).toHaveBeenLastCalledWith(false);
    refused("The policy", "Policy fee");
    fireEvent.click(button("Leave out Smallest premium"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(button("Leave out Policy fee"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes, leave it out" }));
    expect(onUnsent).toHaveBeenLastCalledWith(true, 2);
  });
});

it("names the other table that still refers the case, beside a cleared mark and in the table", () => {
  const item = start.items.find(({ id }) => id === "kennel-buildings")!;
  const two = { ...start, items: [...start.items, { ...item, id: "second", label: "Second rate" }] };
  const Two = () => <RatingEditor job={useRatingEdits({ read: two, set, rules: { levels: [7] } })} ruleOf={() => undefined} />;
  render(<Two />);
  const marks = within(screen.getByRole("region", { name: RATING_TEXT.referrals }));
  const mark = (table: string) => within(marks.getByRole("group", { name: table })).getByRole("checkbox", { name: "Other" });
  fireEvent.click(mark("Kennel buildings"));
  expect(marks.getByRole("group", { name: "Kennel buildings" }).textContent).toContain("Second rate still refers this case.");
  expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain("Second rate still refers this case.");
  fireEvent.click(mark("Second rate"));
  expect(marks.getByRole("group", { name: "Kennel buildings" }).textContent).not.toContain("still refers");
  expect(cellOf("Kennel buildings", "Other", "referral").textContent).toContain(RATING_TEXT.noRule);
});
