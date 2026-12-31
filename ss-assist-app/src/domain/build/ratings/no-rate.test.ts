import { describe, expect, it } from "vitest";
import { PRICE_AMOUNTS } from "./rate-base";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { boats, boatSet } from "../../../../test/rating-fixed";
import { checkResult } from "../rules/result";
import type { RuleSource } from "../rules/record";
import type { RatingItem } from "./items";
import { referUnnamed } from "./no-rate";
import { changeResult, type RatingEdit } from "./edits";
import { ratingReferrals, ratingsPart, RATINGS_HAND_OVER_TEXT as TEXT } from "./hand-over-ratings";
import { withParts } from "../built-parts";
import { reviewRating, withTax, type ReviewInput } from "./review";
import { RATING_SETTINGS } from "./settings";

// An option of a question that no row of the rate table names (slice 12 Part B Task 24). The boat yard is a made-up scheme.

const set = boatSet();
const { spec } = boats();
const read = withTax(spec);
const [item] = read.items;
const at = (label: string) => item!.cells.findIndex((cell) => cell.label === label);
const type = (label: string, value: string, edits: RatingEdit[] = []) => changeResult(read, edits, item!.id, at(label), { state: "built", value });
const BARGE = type("Barge, wood", "2.50");
const priced = (kind: string, hull: string) => ({ id: `${kind} ${hull}`, label: "", priced: { answers: {}, properties: [{ MP_BoatSI: "100000", MP_Alarm: "None", MP_Kind: kind, MP_Hull: hull }] } });
const review = (more: Partial<ReviewInput> = {}) => reviewRating({ read, set, edits: [], settings: RATING_SETTINGS, cases: [priced("Sail", "Steel"), priced("Sail", "Other")], rules: { levels: [7] }, ...more });
const states = (own: ReturnType<typeof review>) => own.referCells.map(({ label, state }) => [label, state]);

describe("An option that no row of the table names", () => {
  it("refers with the reason in plain words, and the other rows stay", () => {
    expect(item!.cells.map(({ label, state }) => [label, state])).toEqual([["Sail, wood", "built"], ["Sail, steel", "built"], ["Motor, wood", "built"], ["Motor, steel", "built"], ["Barge, wood", "decision"], ["Barge, steel", "built"], ["Other hull", "refer"], ["Houseboat", "refer"]]);
    expect(item!.cells[at("Other hull")]!.noRate).toBe("The specification gives no rate for hull material Other.");
    expect(item!.cells[at("Houseboat")]!.noRate).toBe("The specification gives no rate for boat type Houseboat.");
    // 100 x 1.00.
    expect(review().examples.map(({ now }) => ("amounts" in now ? now.amounts.net : now.text))).toEqual(["100.00", "Refers, no price."]);
  });

  it("does not read the reason of the model", () => {
    const states = (reason: string) => boats(reason).spec.items[0]!.cells.map(({ state }) => state);
    expect(states("The text gives two different rates.")).toEqual(item!.cells.map(({ state }) => state));
  });

  it("does not block, and a row of the table with no rate still does", () => {
    const own = review();
    expect(own.faults).toEqual([]);
    expect(own.open.filter((one) => one.kind === "cell" || isOtherBlock(one)).map(({ label }) => label)).toEqual(["Barge, wood"]);
    expect(review({ edits: BARGE }).open.filter((one) => one.kind === "cell" || isOtherBlock(one))).toEqual([]);
  });

  it("has a rule with the reason, and the person can take it out", () => {
    const own = review();
    expect(states(own)).toEqual([["Other hull", "refers"], ["Houseboat", "refers"]]);
    expect(ratingReferrals(own).map(({ result }) => result.reason)).toEqual(["Boat rate, Other hull: The specification gives no rate for hull material Other.", "Boat rate, Houseboat: The specification gives no rate for boat type Houseboat."]);
    const [first] = own.referCells;
    expect(states(review({ settings: { ...RATING_SETTINGS, cellsWithoutRule: [first!.key] } }))).toEqual([["Other hull", "without"], ["Houseboat", "refers"]]);
  });

  it("gets a rate of the person, and the rule goes", () => {
    const own = review({ edits: type("Other hull", "4.00") });
    expect(own.examples[1]!.now).toMatchObject({ kind: "price", amounts: { net: "400.00" } });
    expect(states(own)).toEqual([["Houseboat", "refers"]]);
    expect(changeResult(read, type("Other hull", "4.00"), item!.id, at("Other hull"), { state: "refer" })).toEqual([]);
  });

  it("gets no second rule when a rule of the specification refers all the cases", () => {
    const rule = checkResult({ unitId: "u", kind: "refer", anyOf: [[{ question: "MP_Hull", measure: "answer", test: "is", answers: ["Other"] }]], reason: "r", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
    if (!rule.ok) throw new Error(JSON.stringify(rule.faults));
    const accepted: RuleSource[] = [{ result: rule.result, reference: "R3" }];
    const own = review({ rules: { levels: [7], accepted } });
    expect(states(own)).toEqual([["Other hull", "refers-already"], ["Houseboat", "refers"]]);
    expect(ratingReferrals(own)).toHaveLength(1);
  });
});

it("leaves the import open when the person gave the rate of the row", () => {
  const own = review({ edits: BARGE });
  const parts = { ratings: ratingsPart({ review: own, settings: RATING_SETTINGS, units: [] }) };
  const { reasons } = withParts({ set, lookups: [] }, parts).added;
  // The caller of this test gives no rules. Each other reason would be of the rating. The question about the amounts is in rate-base.test.ts.
  expect(reasons.filter((reason) => !reason.includes(PRICE_AMOUNTS))).toEqual([TEXT.noReferral(["Boat rate: Other hull and Houseboat"])]);
});

describe("The place that names an option", () => {
  const open = (kinds: string[], hulls: string[]): RatingItem => ({ ...item!, cells: [{ label: "Open", when: [{ kind: "answers", answers: kinds }, { kind: "answers", answers: hulls }], state: "decision", reason: "x" }] });
  const stateOf = (cell: RatingItem, texts: { text: string; header: string[] }[]) => referUnnamed(cell, texts, set).cells[0]!.state;

  it("is the header for one question and the rows for the other one", () => {
    const header = ["Boat", "Wood hull", "Steel hull"];
    const texts = [{ text: "| Sail | £2.00 | £1.00 |", header }, { text: "| Motor | £3.00 | £1.50 |", header }, { text: "| Other boat | Refer | Refer |", header }];
    // "Other boat" does not name the hull Other.
    expect(stateOf(open(["Sail", "Motor"], ["Other"]), texts)).toBe("refer");
    expect(stateOf(open(["Sail"], ["Wood"]), texts)).toBe("decision");
  });

  it("can be the second column of the rows", () => {
    const header = ["Boat", "Hull", "Rate"];
    const texts = [{ text: "| Sail | Wood | to be agreed |", header }, { text: "| Motor | Steel | £1.50 |", header }];
    expect(stateOf(open(["Sail"], ["Wood"]), texts)).toBe("decision");
    expect(stateOf(open(["Sail"], ["Other"]), texts)).toBe("refer");
  });
});
