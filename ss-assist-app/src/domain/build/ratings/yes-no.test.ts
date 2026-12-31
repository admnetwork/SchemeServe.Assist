import { describe, expect, it } from "vitest";
import { kennel, list, q } from "../../../../test/spec-kennel";
import { addTable, item } from "../../../../test/spec-build";
import { answers, givenCell, givenItem } from "../../../../test/rating-read";
import type { QuestionSet } from "../../question-set/types";
import { specSections } from "../spec-sections";
import { buildRating } from "./build-rating";
import { expectedPrice } from "./expected-price";
import { prepareSet } from "./prepare-set";
import { priceRating } from "./price";
import { ratedQuestions } from "./questions";
import { ratingSpecOf, readInput, recordRead, startRead } from "./read";
import type { GivenItem, GivenMatch, RatingsReply } from "./reply";

// The answers of a question with no options of its own, in a set that the build of a specification made. Such a set has a YesNo
// question with an empty list of options. The first model run of the ratings (2026-12-31) refused each item with such a question.

const columns = [
  item("KennelCoverYN", { controlType: "YesNo", required: true }),
  item("KennelSum", { controlType: "Money" }),
  item("KennelType", { controlType: "DropDown", required: true, ...list("Brick", "Timber") }),
  item("FencedYN", { controlType: "YesNoDropDown", required: true }),
  item("HeatedBox", { controlType: "CheckBox" }),
];
const builtSet = (): QuestionSet => kennel({ operations: [q("LicenceYN", "Do you have a licence?", "YesNo"), addTable("PageKennel", "Sites", [], { columns })] }).set;

const SPEC = [
  "## 1. Prices",
  "",
  "The rate for each £1,000 of the kennels:",
  "",
  "| Kind | Rate |",
  "| --- | --- |",
  "| Brick | £1.20 |",
  "| Timber | £2.40 |",
  "",
  "## 2. Changes to the price",
  "",
  "- No fence: a loading of 10%",
  "- No licence: a loading of 20%",
  "",
].join("\n");

const set = builtSet();
const start = startRead(specSections(SPEC));
const id = (words: string) => [...start.units.values()].find(({ unit }) => unit.text.startsWith(words))!.unit.id;
const RATE = (more: Partial<GivenItem> = {}): GivenItem => ({
  ...givenItem("Kennel rate", "rate-per-1000", [givenCell(id("| Brick"), "Brick", "1.20", [answers("Brick"), answers("Yes")]), givenCell(id("| Timber"), "Timber", "2.40", [answers("Timber"), answers("Yes")])], {
    target: "cover",
    cover: "Kennels",
    factors: [{ question: "Sites_KennelType", fact: "The kind" }, { question: "Sites_KennelCoverYN", fact: "The cover" }],
    alsoFrom: [id("The rate")],
  }),
  ...more,
});
const yesNo = (label: string, question: string, words: string, no: GivenMatch, yes: GivenMatch, value: string): GivenItem =>
  givenItem(label, "loading", [givenCell(id(words), `No ${label}`, value, [no]), givenCell(id(words), `With ${label}`, null, [yes], { result: "no-change" })], { covers: ["Kennels"], factors: [{ question, fact: label }] });
const FENCE = yesNo("fence", "Sites_FencedYN", "- No fence", answers("No"), answers("Yes"), "10");
const LICENCE = yesNo("licence", "LicenceYN", "- No licence", answers("No"), answers("Yes"), "20");
const reply = (...items: GivenItem[]): RatingsReply => ({ covers: [{ name: "Kennels", sumInsured: "Sites_KennelSum", chosenBy: { question: "Sites_KennelCoverYN", answer: "Yes" } }], items, noRate: [] });
const readOf = (...items: GivenItem[]) => ratingSpecOf(start.groups.reduce((read, group) => recordRead(read, group.id, { reply: group.id === start.groups[0]!.id ? reply(...items) : { covers: [], items: [], noRate: [] } }, set), start), set);
const answerSet = ({ groups }: typeof start) => groups[0]!.id;

describe("The answers of a question with no options", () => {
  it("come from the type, because a built set has an empty list", () => {
    const built = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Sites")!.columns;
    expect(built.filter(({ controlType }) => controlType !== "DropDown").map(({ options }) => options)).toEqual([[], [], [], []]);
    const found = ratedQuestions(set);
    const of = (name: string) => found.get(name)!.answers;
    expect([of("LicenceYN"), of("Sites_KennelCoverYN"), of("Sites_FencedYN")]).toEqual([["Yes", "No"], ["Yes", "No"], ["Yes", "No"]]);
    // A tick box holds "checked" for a tick, and an empty answer for no tick.
    expect(of("Sites_HeatedBox")).toEqual(["checked"]);
    expect(of("Sites_KennelType")).toEqual(["Brick", "Timber"]);
    expect(of("Sites_KennelSum")).toEqual([]);
  });

  it("are in the call of the model", () => {
    const { pages } = readInput(start, answerSet(start), set)!;
    const fields = pages.flatMap(({ questions }) => questions).flatMap((one) => [one, ...(one.columns ?? [])]);
    const options = Object.fromEntries(fields.map((field) => [field.name, field.options]));
    expect(options).toMatchObject({ LicenceYN: ["Yes", "No"], Sites_FencedYN: ["Yes", "No"], Sites_HeatedBox: ["checked"], Sites_KennelType: ["Brick", "Timber"] });
    expect(options.Sites_KennelSum).toBeUndefined();
  });
});

describe("An item with a Yes or No question", () => {
  it("builds, and both calculations give the hand price", () => {
    const { spec, wrong } = readOf(RATE(), FENCE, LICENCE);
    expect(wrong).toEqual([]);
    expect(spec.items.map(({ label }) => label)).toEqual(["Kennel rate", "fence", "licence"]);
    const made = prepareSet(set, spec);
    if (!made.ok) throw new Error(made.reason);
    const rating = buildRating(spec, made.prepared);
    if (!rating.ok) throw new Error(rating.reasons.join(" "));
    expect(rating.noRow).toEqual([]);
    const site = (more: Record<string, string>) => ({ Sites_KennelCoverYN: "Yes", Sites_KennelSum: "100000", Sites_KennelType: "Timber", Sites_FencedYN: "Yes", ...more });
    const net = (licence: string, more: Record<string, string>) => {
      const priced = { answers: { LicenceYN: licence }, properties: [site(more)] };
      const [direct, calculated] = [expectedPrice(spec, priced), priceRating(rating.built.body, made.prepared.set, priced)];
      return [direct.ok && direct.price.net, calculated.ok && calculated.price.net];
    };
    // 100 x 2.40 = 240.00. With 10% it is 264.00, and with 20% on that it is 316.80.
    expect(net("Yes", {})).toEqual(["240.00", "240.00"]);
    expect(net("Yes", { Sites_FencedYN: "No" })).toEqual(["264.00", "264.00"]);
    expect(net("No", { Sites_FencedYN: "No" })).toEqual(["316.80", "316.80"]);
    // A cover that the client does not want has no price, also with a sum insured.
    expect(net("Yes", { Sites_KennelCoverYN: "No" })).toEqual(["0.00", "0.00"]);
  });

  it("still needs a cell for each answer that is not the choice of its cover", () => {
    const fenced = RATE({ factors: [{ question: "Sites_KennelType", fact: "The kind" }, { question: "Sites_FencedYN", fact: "The fence" }] });
    expect(readOf(fenced).wrong[0]!.faults).toEqual(["No cell covers Brick, No.", "No cell covers Timber, No."]);
  });

  // 1 and 0 are not answers of the question, and nothing says which answer they are. The next call gets the answers.
  it("is wrong with a range such as 1 to 1, and the fault gives the answers", () => {
    const number = (value: string): GivenMatch => ({ answers: null, from: value, to: value });
    const { wrong } = readOf(yesNo("fence", "Sites_FencedYN", "- No fence", number("0"), number("1"), "10"));
    expect(wrong[0]!.faults).toEqual(["The cell No fence gives a range for Sites_FencedYN. Its answers are: Yes, No.", "The cell With fence gives a range for Sites_FencedYN. Its answers are: Yes, No."]);
  });

  it("asks about a rate that no cell gives when a box has no tick", () => {
    const { spec, wrong } = readOf(RATE({ factors: [{ question: "Sites_KennelType", fact: "The kind" }, { question: "Sites_HeatedBox", fact: "Heat" }], cells: RATE().cells.map((cell) => ({ ...cell, when: [cell.when[0]!, answers("checked")] })) }));
    expect(wrong).toEqual([]);
    const made = prepareSet(set, spec);
    const rating = made.ok ? buildRating(spec, made.prepared) : undefined;
    expect(rating?.ok && rating.decisions).toEqual([{ item: spec.items[0]!.id, label: "Kennel rate", reason: "No cell gives a rate when Sites_HeatedBox has no tick.", does: "Give no rate" }]);
  });
});
