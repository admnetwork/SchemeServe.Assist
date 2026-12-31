import { describe, expect, it } from "vitest";
import { itemOf, specItems, specSet } from "../../../../test/rating-items";
import { checkItems } from "./check-items";
import { agree, applyEdits, bandFromText, changeBand, changeCovers, changeResult, keepEdit, leaveOut, placeOf, resultFromText, undoEdit, type RatingEdit } from "./edits";
import type { RatingSpec } from "./items";

// The changes of a person to the rating items (slice 12 Part B Task 20).

const set = specSet();
const cellAt = (spec: RatingSpec, id: string, label: string) => itemOf(spec, id).cells.findIndex((cell) => cell.label === label);
const cellOf = (spec: RatingSpec, id: string, label: string) => itemOf(spec, id).cells[cellAt(spec, id, label)]!;
const toHouse = (value: string, edits: readonly RatingEdit[] = [], spec = specItems()) => changeResult(spec, edits, "buildings-rate", cellAt(spec, "buildings-rate", "House"), { state: "built", value });
const faultsOf = (spec: RatingSpec) => checkItems(spec, set).faults.map(({ kind }) => kind);

describe("A change of a value", () => {
  it("changes the applied items only, and holds the value of the specification", () => {
    const read = specItems();
    const edits = toHouse("0.95", [], read);
    const { spec, places } = applyEdits(read, edits);
    expect(cellOf(spec, "buildings-rate", "House")).toMatchObject({ state: "built", value: "0.95" });
    expect(cellOf(spec, "buildings-rate", "Flat")).toMatchObject({ value: "0.75" });
    expect(read).toEqual(specItems());
    expect(places).toMatchObject([{ state: "applied", edit: { was: { state: "built", value: "0.85" } } }]);
  });

  it("holds the value of the specification after a second change, and has one change for one value", () => {
    const edits = toHouse("0.99", toHouse("0.95"));
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ was: { value: "0.85" }, to: { value: "0.99" } });
  });

  it("goes when the person types the value of the specification", () => {
    expect(toHouse("0.85", toHouse("0.95"))).toEqual([]);
  });

  it("goes back one at a time", () => {
    const both = leaveOut(specItems(), toHouse("0.95"), "alarm");
    expect(both).toHaveLength(2);
    expect(undoEdit(both, placeOf(both[0]!))).toEqual([both[1]]);
  });

  it("needs no number in the source text, and each other check still runs", () => {
    const read = specItems();
    expect(faultsOf(applyEdits(read, toHouse("0.97")).spec)).toEqual([]);
    // The same number from the reader is a fault.
    const wrong = specItems();
    Object.assign(itemOf(wrong, "buildings-rate").cells[0]!, { value: "0.97" });
    expect(faultsOf(wrong)).toEqual(["not-in-source"]);
    const flatRoof = cellAt(read, "flat-roof", "Flat roof between 25% and 50%");
    expect(faultsOf(applyEdits(read, changeBand(read, [], "flat-roof", flatRoof, 0, "from", "60")).spec)).toEqual(["wrong-cell"]);
    const empty = cellAt(read, "unoccupied", "Unoccupied 31 to 90 days");
    expect(faultsOf(applyEdits(read, changeBand(read, [], "unoccupied", empty, 1, "to", "95")).spec)).toEqual(["overlap"]);
  });
});

describe("The other changes", () => {
  it("change a band end, and an empty end is open", () => {
    const read = specItems();
    const at = cellAt(read, "unoccupied", "Unoccupied 91 to 180 days");
    const longer = applyEdits(read, changeBand(read, [], "unoccupied", at, 1, "to", "200"));
    expect(cellOf(longer.spec, "unoccupied", "Unoccupied 91 to 180 days").when[1]).toEqual({ kind: "range", from: "91", to: "200" });
    expect(faultsOf(longer.spec)).toEqual([]);
    const open = applyEdits(read, changeBand(read, [], "unoccupied", at, 1, "to", null));
    expect(cellOf(open.spec, "unoccupied", "Unoccupied 91 to 180 days").when[1]).toEqual({ kind: "range", from: "91" });
    expect(open.places[0]!.edit).toMatchObject({ was: "180", to: null });
  });

  it("find the cell again when its band and its value both changed", () => {
    const read = specItems();
    const at = cellAt(read, "unoccupied", "Unoccupied 91 to 180 days");
    const edits = changeResult(read, changeBand(read, [], "unoccupied", at, 1, "to", "200"), "unoccupied", at, { state: "built", value: "60", alsoRefers: true });
    expect(cellOf(applyEdits(read, edits).spec, "unoccupied", "Unoccupied 91 to 180 days")).toMatchObject({ value: "60", when: [{}, { to: "200" }] });
  });

  it("change the covers of a loading", () => {
    const read = specItems();
    const { spec, places } = applyEdits(read, changeCovers(read, [], "claims", ["Contents"]));
    expect(itemOf(spec, "claims").covers).toEqual(["Contents"]);
    expect(places[0]!.edit).toMatchObject({ was: null });
  });

  it("answer an open decision", () => {
    const read = specItems();
    const { spec } = applyEdits(read, changeResult(read, [], "contents-rate", cellAt(read, "contents-rate", "Owner occupied"), { state: "built", value: "2.20" }));
    expect(checkItems(spec, set).decisions.map(({ item }) => item)).toEqual(checkItems(read, set).decisions.map(({ item }) => item).filter((item) => item !== "contents-rate"));
  });

  it("leave out an item, and the price then names it", () => {
    const read = specItems();
    const { spec } = applyEdits(read, leaveOut(read, [], "claims"));
    expect(spec.items.map(({ id }) => id)).not.toContain("claims");
    expect(spec.notBuilt).toEqual([{ label: "Claims history", reason: "You left it out." }]);
  });

  it("agree with a question of the checks", () => {
    const edits = agree(agree([], "claims", "Say if both apply."), "claims", "Say if both apply.");
    expect(edits).toHaveLength(1);
    expect(applyEdits(specItems(), edits).places).toMatchObject([{ state: "applied" }]);
  });
});

describe("A new read", () => {
  const change = () => toHouse("0.95");

  it("keeps the change when the specification says the same", () => {
    expect(applyEdits(specItems(), change()).places[0]!.state).toBe("applied");
  });

  it("keeps the change and asks when the value of the specification changed", () => {
    const next = specItems();
    Object.assign(itemOf(next, "buildings-rate").cells[0]!, { value: "0.90" });
    const { spec, places } = applyEdits(next, change());
    expect(cellOf(spec, "buildings-rate", "House")).toMatchObject({ value: "0.95" });
    expect(places).toMatchObject([{ state: "spec-changed", now: { state: "built", value: "0.90" } }]);
    const kept = keepEdit(next, change(), places[0]!.key);
    expect(applyEdits(next, kept).places).toMatchObject([{ state: "applied", edit: { was: { value: "0.90" }, to: { value: "0.95" } } }]);
  });

  it("does not drop a change with no place", () => {
    const noCell = specItems();
    itemOf(noCell, "buildings-rate").cells.shift();
    expect(applyEdits(noCell, change()).places).toMatchObject([{ state: "gone", edit: { to: { value: "0.95" } } }]);
    const noItem = { ...specItems(), items: specItems().items.filter(({ id }) => id !== "alarm") };
    expect(applyEdits(noItem, leaveOut(specItems(), [], "alarm")).places).toMatchObject([{ state: "gone" }]);
  });

  it("does not guess between two cells with the same label", () => {
    const next = specItems();
    const [house] = itemOf(next, "buildings-rate").cells;
    itemOf(next, "buildings-rate").cells.splice(0, 1, { ...house!, when: [{ kind: "answers", answers: ["Office"] }, { kind: "any" }] }, { ...house!, when: [{ kind: "answers", answers: ["Warehouse"] }, { kind: "any" }] });
    expect(applyEdits(next, change()).places[0]!.state).toBe("gone");
  });
});

describe("The text of a cell", () => {
  const rate = { state: "built", value: "0.85" } as const;
  const discount = { state: "built", value: "10", discount: true } as const;

  it.each([
    ["0.95", "per-1000", rate, { state: "built", value: "0.95" }],
    [" £1,250.50 ", "minimum", rate, { state: "built", value: "1250.50" }],
    ["7.5%", "loading", discount, { state: "built", value: "7.5", discount: true }],
    ["-5", "loading", { state: "built", value: "10", alsoRefers: true }, { state: "built", value: "5", discount: true, alsoRefers: true }],
    ["+5", "loading", discount, { state: "built", value: "5" }],
    ["refer", "per-1000", rate, { state: "refer" }],
    // The rule of the specification still refers the case.
    ["2", "per-1000", { state: "refer" }, { state: "built", value: "2", alsoRefers: true }],
    ["2", "per-1000", { state: "decision", reason: "No rate." }, { state: "built", value: "2" }],
  ] as const)("%s as %s", (text, basis, now, to) => {
    expect(resultFromText(text, basis, now)).toEqual({ ok: true, to });
  });

  it.each([
    ["", "per-1000", /number, or Refer/],
    ["abc", "per-1000", /number, or Refer/],
    ["-1", "per-1000", /number, or Refer/],
    ["0.5%", "per-1000", /not a percentage/],
    ["£5", "loading", /percentage/],
    ["£12", "tax", /percentage/],
    ["Refer", "fee", /^Enter a number\.$/],
    ["-101", "loading", /more than 100%/],
    ["1.2.3", "fee", /^Enter a number\.$/],
  ] as const)("refuses %s as %s", (text, basis, message) => {
    expect(resultFromText(text, basis, rate)).toMatchObject({ ok: false, message: expect.stringMatching(message) });
  });

  it("reads a band end", () => {
    expect(bandFromText("10,000")).toEqual({ ok: true, to: "10000" });
    expect(bandFromText(" ")).toEqual({ ok: true, to: null });
    expect(bandFromText("many")).toMatchObject({ ok: false });
  });
});
