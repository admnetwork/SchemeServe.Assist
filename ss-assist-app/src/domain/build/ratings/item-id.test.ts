import { describe, expect, it } from "vitest";
import { specSet, STANDARD } from "../../../../test/rating-items";
import { answers, givenCell, givenItem, unitsIn } from "../../../../test/rating-read";
import { specSections } from "../spec-sections";
import { applyEdits, changeResult, leaveOut, resultFromText, type RatingEdit } from "./edits";
import { itemIds, nameWords } from "./item-id";
import { ratingSpecOf, recordRead, startRead } from "./read";
import type { GivenItem } from "./reply";

// The id of an item must not depend on what else Assist read, because each change of the person holds it. All values are made up.

const set = specSet();
const FILLER = "Words about the price of a property for this scheme, with nothing to rate. ".repeat(400);
const SPEC = `# S\n\n## 1. A\n\nThe rate is £1.\n\n- Timber costs 10% more\n\n${FILLER}\n\n## 2. B\n\nThe rate is £2.\n\n- Listed costs 10% more\n\n- Grade I: refer\n\n${FILLER}\n`;
const start = startRead(specSections(SPEC));
const idOf = (text: string) => unitsIn(start).find((unit) => unit.text.includes(text))!.id;
const groupOf = (id: string) => start.groups.find(({ unitIds }) => unitIds.includes(id))!.id;
const [TIMBER, LISTED, GRADE] = [idOf("Timber costs"), idOf("Listed costs"), idOf("Grade I")];
const loading = (question: string, cells: GivenItem["cells"]) => givenItem("Loading", "loading", cells, { factors: [{ question, fact: "f" }] });
const noChange = (unit: string, ...rest: string[]) => givenCell(unit, "Each other answer", null, [answers(...rest)], { result: "no-change" });
const first = loading("MP_Construction", [givenCell(TIMBER, "Yes", "10", [answers("Timber frame")]), noChange(TIMBER, STANDARD, "Flat roof", "Non-standard", "Other")]);
const second = loading("MP_Listed", [givenCell(LISTED, "Yes", "10", [answers("Grade II", "Grade II*")]), givenCell(GRADE, "No", null, [answers("Grade I")]), noChange(LISTED, "Not listed")]);
const record = (read: typeof start, unit: string, ...items: GivenItem[]) => recordRead(read, groupOf(unit), { reply: { covers: [], items, noRate: [] } }, set);

describe("the change of a person when Assist reads another group later", () => {
  const late = record(start, LISTED, second);
  const spec = ratingSpecOf(late, set).spec;
  const item = spec.items[0]!;
  const now = ratingSpecOf(record(late, TIMBER, first), set).spec;

  it("has the two items in the order of the specification", () => {
    expect(groupOf(TIMBER)).not.toBe(groupOf(LISTED));
    expect(now.items.map(({ factors }) => factors[0]!.question)).toEqual(["MP_Construction", "MP_Listed"]);
  });

  it.each<[string, () => RatingEdit[]]>([
    ["a new number", () => changeResult(spec, [], item.id, 0, { state: "built", value: "15" })],
    ["a number in place of a referral", () => {
      const typed = resultFromText("20", "loading", { state: "refer" });
      if (!typed.ok) throw new Error(typed.message);
      return changeResult(spec, [], item.id, 1, typed.to);
    }],
    ["a leave-out", () => leaveOut(spec, [], item.id)],
  ])("stays on its item: %s", (_, make) => {
    const edits = make();
    const wanted = applyEdits(spec, edits).spec.items;
    const { spec: changed, places } = applyEdits(now, edits);
    expect(places).toMatchObject([{ state: "applied" }]);
    expect(changed.items.filter(({ factors }) => factors[0]!.question === "MP_Listed")).toEqual(wanted);
    expect(changed.items[0]).toEqual(now.items[0]);
  });

  it("stays on its item after a new read of the same group", () => {
    const again = ratingSpecOf(record(record(start, TIMBER, first), LISTED, givenItem("Another", "loading", [givenCell(GRADE, "x", "3")], { factors: [] }), second), set).spec;
    expect(again.items.find(({ factors }) => factors[0]?.question === "MP_Listed")?.id).toBe(item.id);
  });
});

describe("itemIds", () => {
  const ids = (...items: GivenItem[]) => itemIds(items, "group-1");

  it("starts with the words of the label and a letter, and the names of SchemeServe have only the words", () => {
    const [one, two] = ids(givenItem("Buildings base rate (new)", "loading", []), givenItem("25% to 50%", "loading", []));
    expect([nameWords(one!), nameWords(two!)]).toEqual(["buildings-base-rate-new", "item-25-to-50"]);
    expect(nameWords("flat-roof")).toBe("flat-roof");
  });

  it("gives two items of one unit with one label their own ids, in each order", () => {
    const other = { ...first, cells: [givenCell(TIMBER, "Flat", "20", [answers("Flat roof")])] };
    const [a, b] = ids(first, other);
    expect(a).not.toBe(b);
    expect(ids(other, first)).toEqual([b, a]);
    expect(new Set(ids(first, first)).size).toBe(2);
  });

  it("gives IPT the id of the question for the IPT rate", () => expect(ids(givenItem("Insurance tax", "tax", []))).toEqual(["ipt"]));
});
