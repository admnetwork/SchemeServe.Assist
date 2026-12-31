import { describe, expect, it } from "vitest";
import { itemOf, specItems, specSet, STANDARD } from "../../../../test/rating-items";
import { checkItems } from "./check-items";
import type { QuestionSet, Rule } from "../../question-set/types";
import type { RatingItem, RatingSpec } from "./items";

// Slice 12 Task 15: the checks of the rating items.

const checked = (change: (spec: RatingSpec) => void) => {
  const spec = specItems();
  change(spec);
  return checkItems(spec, specSet());
};
const kinds = (change: (spec: RatingSpec) => void) => checked(change).faults.map(({ kind, item }) => `${item}: ${kind}`);
const item = (spec: RatingSpec, id: string): RatingItem => itemOf(spec, id);

describe("checkItems", () => {
  it("finds no fault in the items of the test specification", () => {
    expect(checked(() => {}).faults).toEqual([]);
  });

  it("gives each cell with no answer from the specification as an open decision", () => {
    expect(checked(() => {}).decisions.map(({ item: id, label }) => [id, label])).toEqual([["contents-rate", "Owner occupied"], ["tax", "IPT"]]);
  });

  it("refuses an unknown question and an unknown answer", () => {
    expect(kinds((spec) => void (item(spec, "contents-rate").factors[0].question = "MP_Nothing"))).toEqual(["contents-rate: unknown-question"]);
    expect(kinds((spec) => void (item(spec, "contents-rate").cells[0].when[0] = { kind: "answers", answers: ["Let residential", "Castle"] }))).toEqual(["contents-rate: unknown-answer"]);
  });

  it("refuses an unknown cover, sum insured, and cover question", () => {
    expect(kinds((spec) => void (item(spec, "contents-rate").target = { kind: "cover", cover: "Terrorism" }))).toEqual(["Contents: no-rate", "contents-rate: unknown-cover"]);
    expect(kinds((spec) => void (spec.covers[0].sumInsured = "MP_PropertyType"))).toEqual(["Buildings: bad-sum-insured"]);
    expect(kinds((spec) => void (spec.covers[1].selectedBy = { question: "MP_ContentsCover", answer: "Maybe" }))).toEqual(["Contents: unknown-answer"]);
  });

  it("refuses a factor that does not fit the type of its question", () => {
    expect(kinds((spec) => void (item(spec, "flat-roof").factors[0].question = "MP_Listed"))).toEqual(["flat-roof: wrong-factor"]);
  });

  it("refuses a rate that is not in the source text, also when it is a part of another number", () => {
    const rate = (value: string) => kinds((spec) => void Object.assign(item(spec, "buildings-rate").cells[0], { value }));
    expect(rate("0.86")).toEqual(["buildings-rate: not-in-source"]);
    expect(rate("0.8")).toEqual(["buildings-rate: not-in-source"]);
    expect(rate("0.850")).toEqual([]);
    expect(rate("1e2")).toEqual(["buildings-rate: bad-number"]);
  });

  it("refuses a band end that the source text does not give", () => {
    expect(kinds((spec) => void (item(spec, "unoccupied").cells[1].when[1] = { kind: "range", from: "31", to: "80" }))).toContain("unoccupied: not-in-source");
  });

  it("refuses two bands that overlap with different values", () => {
    expect(kinds((spec) => void (item(spec, "unoccupied").cells[2].when[1] = { kind: "range", from: "90", to: "180" }))).toEqual(["unoccupied: overlap"]);
  });

  it("allows two built cells that overlap with the same value, because an 'or' makes them", () => {
    // Two claims, or a total from 10,000 to 25,000: both cells match two claims with a total of 12,000.
    expect(kinds(() => {})).toEqual([]);
    expect(kinds((spec) => void Object.assign(item(spec, "claims").cells[3], { value: "10" }))).toEqual(["claims: overlap"]);
  });

  it("refuses an option with no cell", () => {
    const result = checked((spec) => void item(spec, "contents-rate").cells.splice(3, 1));
    expect(result.faults.map(({ kind, message }) => [kind, message])).toEqual([["no-cell", "No cell covers HMO."]]);
  });

  it("refuses a combination of two factors with no cell", () => {
    const { faults } = checked((spec) => void item(spec, "buildings-rate").cells.splice(1, 1));
    expect(faults.map(({ message }) => message)).toEqual([`No cell covers Flat, ${STANDARD}.`]);
  });

  it("makes a gap between two bands an open decision, not a fault and not a zero", () => {
    const { faults, decisions } = checked((spec) => {
      const claims = item(spec, "claims");
      claims.cells[1].when[1] = { kind: "range", from: "0", to: "9000" };
      claims.source.text += " 9,000";
    });
    expect(faults).toEqual([]);
    expect(decisions.find(({ item: id }) => id === "claims")?.reason).toBe("No row gives a loading for 1, 9000.01 to 9999.99.");
  });

  it("does not call the days below the first band of a loading a gap", () => {
    expect(checked(() => {}).decisions.some(({ item: id }) => id === "unoccupied")).toBe(false);
  });

  it("makes a number below the first band of a rate an open decision", () => {
    const { decisions } = checked((spec) => {
      const rate = item(spec, "contents-rate");
      rate.factors = [{ question: "MP_EmptyDays", kind: "range" }];
      rate.cells = [{ label: "a", when: [{ kind: "range", from: "1000", to: "1000" }], state: "built", value: "2.00" }];
    });
    expect(decisions.find(({ item: id }) => id === "contents-rate")?.reason).toBe("No row gives a rate for less than 1000 and more than 1000 in MP_EmptyDays.");
  });

  it("refuses an answer of zero, because SchemeServe matches it to each condition with no range", () => {
    const set = specSet();
    set.questionPages[0].questions[0].columns[5].options.push({ key: "0", value: "0" });
    expect(checkItems(specItems(), set).faults.map(({ kind }) => kind)).toContain("zero-answer");
  });

  it("refuses a cell whose matches do not agree with the factors, and an id that is there twice", () => {
    expect(kinds((spec) => void item(spec, "flat-roof").cells[0].when.push({ kind: "any" }))).toEqual(["flat-roof: wrong-cell"]);
    expect(kinds((spec) => void (item(spec, "listed").id = "security"))).toEqual(["security: same-id"]);
  });

  it("refuses two rate items for one cover, and a copy of a loading", () => {
    const copy = (id: string, change: (found: RatingItem) => void = () => {}) => (spec: RatingSpec) => {
      const made = { ...structuredClone(item(spec, id)), id: "copy", label: "Copy" };
      change(made);
      spec.items.push(made);
    };
    expect(kinds(copy("buildings-rate"))).toEqual(["copy: same-target"]);
    expect(kinds(copy("listed"))).toEqual(["copy: same-target"]);
    expect(kinds(copy("fee"))).toEqual(["copy: same-target"]);
    expect(kinds(copy("policy-minimum"))).toEqual(["copy: same-target"]);
    expect(checked(copy("listed")).faults[0].message).toBe("Listed building and Copy can change the same case. Keep one of them.");
    // The two never match the same case, or they change other covers.
    expect(kinds(copy("listed", (made) => void (made.cells = made.cells.map((cell) => ({ label: cell.label, when: cell.when, state: "refer" })))))).toEqual([]);
    expect(kinds((spec) => { item(spec, "listed").covers = ["Buildings"]; copy("listed", (made) => void (made.covers = ["Contents"]))(spec); })).toEqual([]);
  });

  it("asks the person about two loadings that share one of their questions", () => {
    const { faults, decisions } = checked((spec) => {
      const made = structuredClone(item(spec, "unoccupied"));
      Object.assign(made, { id: "empty", label: "Empty", factors: [made.factors[0]], cells: [{ label: "Empty", when: [{ kind: "answers", answers: ["Yes"] }], state: "built", value: "25" }, { label: "Not empty", when: [{ kind: "answers", answers: ["No"] }], state: "not-built", reason: "No loading." }] });
      spec.items.push(made);
    });
    expect(faults).toEqual([]);
    expect(decisions.filter(({ reason }) => reason.includes("apply together"))).toEqual([{ item: "Loadings and discounts that apply together", label: "Loadings and discounts that apply together", reason: "Some of these can apply together: Unoccupied property and Empty. If two of them never do, leave one of them out.", does: "Use all of them" }]);
  });

  it("refuses a cover with no rate, and a rate that is not for a cover", () => {
    expect(kinds((spec) => void (spec.items = spec.items.filter(({ id }) => id !== "contents-rate")))).toEqual(["Contents: no-rate"]);
    expect(kinds((spec) => void (item(spec, "contents-rate").target = { kind: "policy" }))).toEqual(["Contents: no-rate", "contents-rate: wrong-target"]);
    expect(kinds((spec) => void spec.covers.push({ ...spec.covers[0], name: "buildings" }))).toEqual(["buildings: same-cover", "buildings: no-rate"]);
  });

  it("refuses a number of the policy that has a cover or a factor, and a loading with a target cover", () => {
    expect(kinds((spec) => void (item(spec, "policy-minimum").target = { kind: "cover", cover: "Contents" }))).toEqual(["policy-minimum: wrong-target"]);
    expect(kinds((spec) => void (item(spec, "listed").target = { kind: "cover", cover: "Buildings" }))).toEqual(["listed: wrong-target"]);
    expect(kinds((spec) => {
      Object.assign(item(spec, "fee"), { factors: [{ question: "ClaimCount", kind: "range" }], source: { section: "6.8", text: "No claims GBP 50. One or more GBP 75" } });
      item(spec, "fee").cells = [{ label: "a", when: [{ kind: "range", from: "0", to: "0" }], state: "built", value: "50" }, { label: "b", when: [{ kind: "range", from: "1" }], state: "built", value: "75" }];
    })).toEqual(["fee: wrong-factor"]);
  });

  it.each([
    [0, { from: "32", to: "90" }, "32"],
    [1, { from: "91", to: "179" }, "179"],
  ])("refuses a band that is one step short of its text", (index, match, text) => {
    const { faults } = checked((spec) => void (item(spec, "unoccupied").cells[index + 1].when[1] = { kind: "range", ...match }));
    expect(faults.map(({ message }) => message)).toEqual([`The source text does not give ${text}.`]);
  });

  it("accepts one step for over and under in the text or its header, and not for not more than", () => {
    const roof = (text: string, header?: string[]) => kinds((spec) => {
      item(spec, "flat-roof").cells.splice(0, 1);
      item(spec, "flat-roof").source = { section: "6.7", text, ...(header === undefined ? {} : { header }) };
      Object.assign(item(spec, "flat-roof").cells[0], { state: "built", value: "10" });
    });
    expect(roof("Flat roof more than 50%: 10%")).toEqual([]);
    expect(roof("| 50 | 10% |", ["Over | Loading"])).toEqual([]);
    // A word far above the table is not beside the number.
    expect(kinds((spec) => { item(spec, "unoccupied").source.context = "Replace the rates before live use"; item(spec, "unoccupied").cells[2].when[1] = { kind: "range", from: "91", to: "179" }; })).toEqual(["unoccupied: not-in-source"]);
    expect(roof("Flat roof 50% or more: 10%")).toEqual(["flat-roof: not-in-source"]);
    expect(roof("Flat roof not more than 50%: 10%")).toEqual(["flat-roof: not-in-source"]);
  });

  it("refuses a band that ends before it starts", () => {
    expect(kinds((spec) => void (item(spec, "unoccupied").cells[1].when[1] = { kind: "range", from: "90", to: "31" }))).toEqual(["unoccupied: wrong-cell"]);
  });

  it("refuses a cover question with the stored answers 1 and 0", () => {
    const set = specSet();
    const cover = set.questionPages[0].questions[0].columns.find(({ formName }) => formName === "ContentsCover")!;
    cover.options = [{ key: "Yes", value: "1" }, { key: "No", value: "0" }];
    const spec = specItems();
    spec.covers[1].selectedBy!.answer = "1";
    expect(checkItems(spec, set).faults.map(({ item: name, kind }) => `${name}: ${kind}`)).toEqual(["Contents: zero-answer"]);
  });

  it.each<[string, string, Partial<RatingItem>, (text: string) => string]>([
    ["a rate for each 100 as one for each 1,000", "buildings-rate", {}, (text) => text.replace("GBP 1,000", "GBP 100")],
    ["a rate for each 1,000 as a percentage", "buildings-rate", { basis: "percent" }, (text) => text],
    ["a multiplier as a percentage", "listed", {}, () => "Listed Grade II: x 10. Listed Grade II* or Grade I: Referral"],
    ["a percentage as a fee", "fee", {}, () => "New business policy fee: 50%"],
  ])("refuses %s", (_name, id, change, text) => {
    expect(kinds((spec) => { const found = item(spec, id); Object.assign(found, change); found.source.text = text(found.source.text); })).toEqual([`${id}: wrong-unit`]);
  });

  it("reads the unit from the header too, and asks the person when no text gives it", () => {
    const listed = (context?: string) => checked((spec) => void (item(spec, "listed").source = { section: "6.7", text: "| Grade II | 10 |", ...(context === undefined ? {} : { context, header: [context] }) }));
    expect(listed("Loading %").decisions.some(({ item: id, reason }) => id === "listed" && reason.includes("percentages"))).toBe(false);
    expect(listed()).toMatchObject({ faults: [], decisions: expect.arrayContaining([{ item: "listed", label: "Listed building", reason: expect.stringMatching(/^The source text does not say that the numbers are percentages\. The rating uses 10% of the premium\./), blocks: true, does: "Use percentages of the premium" }]) });
  });

  it("refuses a factor and a cover on another table than the properties", () => {
    const set = specSet();
    const other = structuredClone(set.questionPages[0].questions[0]);
    other.formName = "CLM";
    set.questionPages[0].questions.push(other);
    const spec = specItems();
    item(spec, "listed").factors[0].question = "CLM_Listed";
    expect(checkItems(spec, set).faults.map(({ item: id, kind }) => `${id}: ${kind}`)).toEqual(["listed: other-table"]);
    const two = specItems();
    two.covers[1].sumInsured = "CLM_ContentsSI";
    expect(checkItems(two, set).faults.map(({ item: id, kind }) => `${id}: ${kind}`)).toContain("Contents: other-table");
  });
});

// The replay of the three model runs of 2026-12-31.
describe("What a condition cannot show by itself", () => {
  it("refuses a cell that refers and has no condition, because it refers each case", () => {
    expect(kinds((spec) => void item(spec, "claims").cells.push({ label: "Over", when: [{ kind: "any" }, { kind: "any" }], state: "refer" }))).toEqual(["claims: wrong-cell"]);
  });

  it("asks about a question that shows only for some answers, when the item does not test the question that shows it", () => {
    const set = specSet();
    const [first, ...rest] = set.questionPages;
    const shows = { id: null, testQuestionName: "MP_Empty", testColumnName: null, testType: "EQUAL", testValue: "Yes" } as unknown as Rule;
    const gated: QuestionSet = { ...set, questionPages: [{ ...first!, questionTriggers: [{ targetQuestion: "MP_EmptyDays", action: "Show", rules: [shows] }] }, ...rest] };
    const spec = specItems();
    const reason = "MP_EmptyDays shows only for some answers of MP_Empty, and Unoccupied property does not test MP_Empty. A hidden question can be empty or keep an old answer.";
    expect(checkItems(spec, gated).decisions.map((one) => one.reason)).not.toContain(reason);
    const own = item(spec, "unoccupied");
    own.factors = own.factors.slice(1);
    own.cells = own.cells.slice(1).map((cell) => ({ ...cell, when: cell.when.slice(1) }));
    expect(checkItems(spec, gated).decisions).toContainEqual({ item: "unoccupied", label: "Unoccupied property", reason, does: "Use the answer as it is" });
    expect(checkItems(spec, set).decisions.map((one) => one.reason)).not.toContain(reason);
  });

  it("asks the same about a question of a page that shows only for some answers", () => {
    const set = specSet();
    const [first, ...rest] = set.questionPages;
    const shows = { id: null, testQuestionName: "MP_Empty", testColumnName: null, testType: "EQUAL", testValue: "Yes" } as unknown as Rule;
    const page = set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === "MP"))!;
    const gated = { ...set, questionPages: [first!, ...rest], pageTriggers: [{ action: "Show", pageName: page.questionPageId, rules: [shows] }] } as unknown as QuestionSet;
    const spec = specItems();
    const own = item(spec, "unoccupied");
    own.factors = own.factors.slice(1);
    own.cells = own.cells.slice(1).map((cell) => ({ ...cell, when: cell.when.slice(1) }));
    expect(checkItems(spec, gated).decisions.map((one) => one.reason)).toContain("MP_EmptyDays shows only for some answers of MP_Empty, and Unoccupied property does not test MP_Empty. A hidden question can be empty or keep an old answer.");
  });
});
