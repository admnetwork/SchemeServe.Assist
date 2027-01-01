import { describe, expect, it } from "vitest";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { readOf } from "../../../../test/rating-fixed";
import { caseOf, COVERS, rate, set } from "../../../../test/rating-school";
import { reviewRating, withTax } from "./review";
import type { GivenCover, GivenItem, GivenMatch } from "./reply";
import { noPriceReferrals } from "../rules/no-price-rules";
import { remapRecord } from "../../bundle/remap";
import { bundleRules } from "../rules/record";
import { noPriceLine } from "../../../ui/build/rating-editor-words";
import { RATING_SETTINGS } from "./settings";
import { chargesThatRefer, shownBy } from "./absent-charges";
import { hasCover, unpricedViews } from "./unpriced";

// A loading for more than one cover, when one of these covers has a fault (slice 12 Part B Task 24). The other covers keep the loading. A
// charge that Assist cannot build gives a question, because the price of its covers is then wrong with no word.

const TEXT = `# Riding School Scheme

## 1. Rates

- The stables: £2.00 for each £1,000 of the value
- Saddles: 0.50% of the value of the saddles
- Tickets: £3.00 for each £1,000 of the ticket sales
- Previous claims: 10% loading on stables, saddles and tickets
- The least we charge for saddles is £25

## 2. Premiums

- A policy has a fee of £30
- Commission is 20% of the premium
`;
const claims = (id: UnitId, question: string | null, covers = ["Stables", "Saddles", "Tickets"]): GivenItem =>
  givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers, factors: [{ question, fact: "How the horses are kept" }] });
const read = (covers: GivenCover[], more: (id: UnitId) => GivenItem[]) =>
  readOf(TEXT, set, (id) => ({
    covers,
    items: [
      rate("Stables", "rate-per-1000", id("- The stables"), "2.00"),
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
      rate("Tickets", "rate-per-1000", id("- Tickets"), "3.00"),
      ...more(id),
      givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
      givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
    ],
  }));
const review = ({ spec }: ReturnType<typeof read>, edits: Parameters<typeof reviewRating>[0]["edits"] = []) => reviewRating({ read: withTax(spec), set, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
const absent = (found: ReturnType<typeof review>) => found.open.filter(({ does }) => does === "Use the price without it");
// Horses is a number question, so it is no sum insured.
const BAD = COVERS.map((cover) => (cover.name === "Tickets" ? { ...cover, sumInsured: "Horses" } : cover));

describe("A loading for three covers", () => {
  it("stays on the good covers when one cover has a fault", () => {
    const got = read(BAD, (id) => [claims(id, "ClaimsYN")]);
    expect(got.wrong.map(({ given }) => given.label)).toEqual(["Tickets"]);
    expect(got.spec.items.find(({ label }) => label === "Previous claims")?.covers).toEqual(["Stables", "Saddles"]);
    expect(review(got).noPrice.map(({ cover, state }) => [cover, state])).toEqual([["Tickets", "refers"]]);
  });

  it("has the fault when each of its covers has one", () => {
    const got = read(BAD, (id) => [claims(id, "ClaimsYN", ["Tickets"])]);
    expect(got.wrong.map(({ given }) => given.label)).toEqual(["Tickets", "Previous claims"]);
    // The case with the cover refers, so there is no wrong price to ask about.
    expect(absent(review(got))).toEqual([]);
  });

  it("asks with a block when Assist cannot build it, and names the covers that have a price", () => {
    const got = read(BAD, (id) => [claims(id, null)]);
    const [one, ...more] = absent(review(got));
    expect([more, one?.label, one?.blocks]).toEqual([[], "Previous claims", true]);
    expect(one?.reason).toContain("The price of Stables and Saddles does not have it.");
    expect(one?.reason).toContain("No question asks this: How the horses are kept");
    const agreed = review(got, [{ kind: "agree", item: one!.item, reason: one!.agreeTo!, label: one!.label }]);
    expect([absent(agreed), agreed.agreed.map(({ label }) => label)]).toEqual([[], ["Previous claims"]]);
  });
});

describe("Another charge that is not in the rating", () => {
  it("asks about the smallest premium of a cover", () => {
    const got = read(COVERS, (id) => [givenItem("Smallest saddles premium", "minimum", [givenCell(id("- The least"), "Smallest", "25")], { target: "cover", cover: "Saddles" })]);
    expect(absent(review(got)).map(({ label, blocks }) => [label, blocks])).toEqual([["Smallest saddles premium", true]]);
  });

  it("asks about a second rate of a cover, and not about a repeat", () => {
    const second = (value: string) => read(COVERS, (id) => [rate("Saddles", "percent-of-sum-insured", id("- Saddles"), value, { label: "Saddles again" })]);
    expect(absent(review(second("0.50")))).toEqual([]);
    const other = read(COVERS, (id) => [rate("Saddles", "rate-per-1000", id("- Tickets"), "3.00", { label: "Saddles at shows" })]);
    expect(absent(review(other)).map(({ label }) => label)).toEqual(["Saddles at shows"]);
  });
});

describe("A case with a charge that is not in the rating", () => {
  // The value has no plain number, so the loading is not in the rating.
  const bad = (id: UnitId, question: string, when: GivenMatch, more: GivenItem["cells"] = []) => givenItem("Extra", "loading", [givenCell(id("- Previous"), "Extra", "half as much again", [when]), ...more], { covers: ["Stables"], factors: [{ question, fact: "The extra" }] });
  const byAnswer = (id: UnitId) => bad(id, "ClaimsYN", answers("Yes"), [givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })]);
  const byAmount = (id: UnitId) => bad(id, "Horses", { answers: null, from: null, to: null });
  const cases = (own: Record<string, string>[]) => own.map((one, index) => ({ id: String(index), label: "", priced: caseOf(one) }));
  const reviewOf = (more: (id: UnitId) => GivenItem, own: Record<string, string>[] = [], pricedWithout: string[] = []) =>
    reviewRating({ read: withTax(read(COVERS, (id) => [more(id)]).spec), set, edits: [], settings: { ...RATING_SETTINGS, pricedWithout }, cases: cases(own), rules: { levels: [7] } });
  const viewsOf = (found: ReturnType<typeof reviewOf>) => found.noPrice.map(({ cover, chosenBy, state }) => [cover, chosenBy, state]);

  it("refers when an answer shows it", () => {
    const found = reviewOf(byAnswer, [{ ClaimsYN: "Yes" }, { ClaimsYN: "No" }]);
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(found.examples.map(({ now }) => now.reasons)).toEqual([["Extra has no price."], []]);
    const [one] = absent(found);
    expect([one?.blocks, one?.reason.endsWith("A case with it refers to an underwriter.")]).toEqual([true, true]);
  });

  it("refers when its amount is above 0", () => {
    const found = reviewOf(byAmount, [{ Horses: "4" }, { Horses: "0" }]);
    expect(viewsOf(found)).toEqual([["Extra", [], "refers"]]);
    expect(found.examples.map(({ now }) => now.reasons)).toEqual([["Extra has no price."], []]);
  });

  it("has a price with no referral after the choice of the person, and keeps the answer", () => {
    const first = absent(reviewOf(byAnswer))[0]!;
    const found = reviewOf(byAnswer, [{ ClaimsYN: "Yes" }], ["Extra"]);
    expect(viewsOf(found)[0]![2]).toBe("without");
    expect(found.examples[0]!.now.reasons).toEqual([]);
    expect(absent(found)[0]).toMatchObject({ agreeTo: first.agreeTo, reason: expect.stringContaining("You chose to price a case with it, with no referral.") });
  });

  it("says so when no question shows it", () => {
    const found = reviewOf((id) => claims(id, null));
    expect(found.noPrice).toEqual([]);
    expect(absent(found)[0]?.reason).toContain("Assist cannot see which cases have it, so none refers for it.");
  });

  const loading = (id: UnitId, label: string, question: string | null, cells: GivenItem["cells"]) => givenItem(label, "loading", cells, { covers: ["Stables"], factors: [{ question, fact: "The extra" }] });
  const BAD_VALUE = "half as much again";
  const two = (first: (id: UnitId) => GivenItem, second: (id: UnitId) => GivenItem) =>
    reviewRating({ read: withTax(read(COVERS, (id) => [first(id), second(id)]).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });

  it("gives each of two charges with one label its own words", () => {
    const hidden = (id: UnitId) => loading(id, "Extra", "Horses", [givenCell(id("- Previous"), "Ten or more", BAD_VALUE, [{ answers: null, from: "10", to: null }])]);
    const found = two(byAnswer, hidden);
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(absent(found).map(({ reason }) => /none refers for it\.$/.test(reason))).toEqual([false, true]);
    expect(new Set(absent(found).map(({ item, label }) => `${item} ${label}`)).size).toBe(2);
  });

  it("refers a charge that has the name of a cover with a price", () => {
    const found = reviewOf((id) => ({ ...byAnswer(id), label: "Saddles" }), [{ ClaimsYN: "Yes" }]);
    expect(viewsOf(found)).toEqual([["Saddles (2)", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(found.examples[0]!.now.reasons).toEqual(["Saddles (2) has no price."]);
    expect(absent(found).map(({ label, reason }) => [label, reason.endsWith("A case with it refers to an underwriter.")])).toEqual([["Saddles (2)", true]]);
  });

  const refer = (id: UnitId, label: string, when: GivenMatch[]) => givenCell(id("- Previous"), label, null, when, { result: "refer" });
  it("also refers the rows of the charge that refer", () => {
    const found = reviewOf((id) => loading(id, "Extra", "Discipline", [givenCell(id("- Previous"), "Dressage", BAD_VALUE, [answers("Dressage")]), refer(id, "Jumping", [answers("Jumping")])]), [{ Discipline: "Jumping" }]);
    expect(viewsOf(found)).toEqual([["Extra", ["Dressage", "Jumping"].map((answer) => ({ question: "Discipline", answer })), "refers"]]);
    expect(found.examples[0]!.now.reasons).toEqual(["Extra has no price."]);
  });

  it("names a row that refers on another question, because no rule refers it", () => {
    const ANY = { answers: null, from: null, to: null };
    const found = reviewOf((id) => ({
      ...loading(id, "Extra", "Discipline", [givenCell(id("- Previous"), "Dressage", BAD_VALUE, [answers("Dressage"), ANY]), refer(id, "Claims before", [ANY, answers("Yes")])]),
      factors: [{ question: "Discipline", fact: "The kind" }, { question: "ClaimsYN", fact: "Claims" }],
    }));
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "Discipline", answer: "Dressage" }], "refers"]]);
    expect(absent(found)[0]?.reason).toMatch(/A case with it refers to an underwriter\. The specification also refers "Claims before", and this rule does not\.$/);
  });

  it("asks one question for an import with no rules", () => {
    const found = reviewRating({ read: withTax(read(COVERS, (id) => [byAnswer(id)]).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { withoutRules: true } });
    expect(found.open.filter(({ label, blocks }) => blocks && label === "Extra").map(({ reason }) => reason)).toEqual([expect.stringContaining("No rule refers a case with it.")]);
  });
});

describe("The smallest premium of a cover", () => {
  const smallest = (id: UnitId) => givenItem("Smallest saddles premium", "minimum", [givenCell(id("- The least"), "Smallest", "25")], { target: "cover", cover: "Saddles" });
  const found = (item: (id: UnitId) => GivenItem = smallest, pricedWithout: string[] = [], rules = { levels: [7] }) =>
    reviewRating({ read: withTax(read(COVERS, (id) => [item(id)]).spec), set, edits: [], settings: { ...RATING_SETTINGS, pricedWithout }, cases: [], rules });
  const rulesOf = (review: ReturnType<typeof found>) => bundleRules(noPriceReferrals(review.noPrice), { set, authorityLevel: 7 });

  it("refers a new policy and a renewal below it, by the premium of the risk group of the cover", () => {
    const review = found();
    const id = review.prepared!.groups.find(({ cover }) => cover === "Saddles")!.id;
    const rules = rulesOf(review);
    expect(rules.map(({ rule }) => rule.caseRecordType)).toEqual(["First Premium", "Renewal"]);
    for (const { rule, record } of rules) {
      expect(rule.conditions.map(({ conditionTypeName, testValue, parameters }) => [conditionTypeName, testValue, parameters[0]!.value])).toEqual([["Formula", "True", `([Net_${id}_Result])>0`], ["Formula", "True", `([Net_${id}_Result])<25`]]);
      // The import puts the id of the target in place of the source id.
      expect(record.sourceIds.filter(({ idKind }) => idKind === "risk-group").map(({ sourceId }) => sourceId)).toEqual([id, id]);
    }
    expect(absent(review)[0]?.reason).toContain("A case with a lower premium for this cover refers to an underwriter.");
  });

  it("adds the premiums of the parts of a cover", () => {
    const names = new Map([[{ label: "Least", reason: "", shownBy: { chosenBy: [], minimum: { cover: "Wages", amount: "185" } } }, "Least"]]);
    const covers = [{ name: "Wages, office", partOf: "Wages" }, { name: "Wages, yard", partOf: "Wages" }];
    const groups = [{ cover: "Wages, office", id: 11 }, { cover: "Wages, yard", id: 12 }];
    const views = (own: typeof groups) => unpricedViews(chargesThatRefer(names, { covers }, own), { set, rules: { levels: [7] }, pricedWithout: [], level: undefined });
    const [rule] = bundleRules(noPriceReferrals(views(groups)), { set, authorityLevel: 7 });
    expect(rule!.rule.conditions[1]!.parameters[0]!.value).toBe("([Net_11_Result]+[Net_12_Result])<185");
    expect(rule!.record.sourceIds.flatMap(({ idKind, sourceId, match, at }) => (idKind === "risk-group" ? [[sourceId, match, at]] : []))).toEqual([[11, "Net_11", 2], [12, "Net_12", 18], [11, "Net_11", 2], [12, "Net_12", 18]]);
    // A part with no risk group has no premium to add.
    expect(views(groups.slice(1))).toEqual([]);
  });

  it("gets the id of the target scheme at the import", () => {
    const review = found();
    const id = review.prepared!.groups.find(({ cover }) => cover === "Saddles")!.id;
    const { record } = rulesOf(review)[0]!;
    const moved = remapRecord(record, (idKind, sourceId) => (idKind === "risk-group" ? (sourceId === id ? 9501 : undefined) : 1));
    expect(JSON.stringify(moved)).toContain("([Net_9501_Result])<25");
    expect(JSON.stringify(moved)).not.toContain(String(id));
  });

  it("uses the own amount of a renewal", () => {
    const review = reviewRating({ read: withTax(read(COVERS, (id) => [smallest(id), { ...smallest(id), label: "At renewal", appliesTo: "renewal" as const, cells: [{ ...smallest(id).cells[0]!, value: "15" }] }]).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(rulesOf(review).map(({ rule }) => [rule.caseRecordType, rule.conditions[1]!.parameters[0]!.value?.split("<")[1]])).toEqual([["First Premium", "25"], ["Renewal", "15"]]);
  });

  it("gives no rule when the smallest premium has a condition", () => {
    expect(found((id) => ({ ...smallest(id), factors: [{ question: null, fact: "Whether the saddles are in the open" }], cells: [{ ...smallest(id).cells[0]!, when: [answers("Yes")] }] })).noPrice).toEqual([]);
  });

  it("has a switch", () => {
    const review = found(smallest, ["Smallest saddles premium"]);
    expect([review.noPrice[0]?.state, rulesOf(review)]).toEqual(["without", []]);
    expect(absent(review)[0]?.reason).toContain("You chose to give a lower premium with no referral.");
  });

  it("gives no rule for each property, or for more than one amount", () => {
    expect(found((id) => ({ ...smallest(id), target: "property" as const })).noPrice).toEqual([]);
    const cell = givenCell("", "Other", "30");
    expect(found((id) => { const one = smallest(id); return { ...one, cells: [...one.cells, { ...cell, unitId: one.cells[0]!.unitId }] }; }).noPrice).toEqual([]);
  });

  it("refers an example only when its premium is above 0 and below the amount", () => {
    const cover = { name: "Smallest", chosenBy: [], minimum: { cover: "Saddles", amount: "25", groups: [{ cover: "Saddles, old", id: 1 }, { cover: "Saddles, new", id: 2 }] } };
    expect(["0.00", "14.99", "15.00"].map((premium) => hasCover(cover, caseOf({}), { "Saddles, old": premium, "Saddles, new": premium === "0.00" ? "0.00" : "10.00" }))).toEqual([false, true, false]);
  });
});

describe("A charge for a time from a date", () => {
  const date = (formName: string, text: string) => ({ ...set.questionPages.flatMap(({ questions }) => questions)[0]!, formName, text, controlType: "DatePicker", columns: [], options: [] });
  const withDates = (...dates: ReturnType<typeof date>[]) => ({ ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...dates] } : page)) });
  const TRADING = date("TradingStartDate", "The date the firm started trading.");
  const SURVEY = date("SurveyDate", "Date of the last survey of the firm");
  const FACT = "Whether the firm has been trading for less than three years on the day cover starts";
  const any = [{ answers: null, from: null, to: null }];
  const young = (own: typeof set, fact: string, label = "Young", more: (id: UnitId) => GivenItem["cells"] = () => []) => {
    const item = (id: UnitId) => givenItem("Young firms", "loading", [givenCell(id("- Previous"), label, "10", any), ...more(id)], { covers: ["Stables"], factors: [{ question: null, fact }] });
    const got = readOf(TEXT, own, (id) => ({ covers: COVERS, items: [rate("Stables", "rate-per-1000", id("- The stables"), "2.00"), item(id), givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")])] }));
    return reviewRating({ read: withTax(got.spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
  };

  it("refers by the date question that the text means", () => {
    const own = withDates(SURVEY, TRADING);
    const view = young(own, FACT).noPrice.find(({ cover }) => cover === "Young firms");
    expect(view?.state).toBe("refers");
    const [rule] = bundleRules(noPriceReferrals([view!]), { set: own, authorityLevel: 7 });
    expect(rule!.rule.conditions.map(({ operator, testValue, parameters }) => [operator, testValue, parameters[0]!.value])).toEqual([
      [{ known: true, name: "Greater_Than_Or_EqualTo" }, '[Policy.InceptionDate].AddMonths(-36).AddDays(1).ToString("yyyy-MM-dd")', "TradingStartDate"],
    ]);
  });

  it("names the question and the period on the page", () => {
    const review = young(withDates(SURVEY, TRADING), FACT);
    const words = 'The rule tests the question "The date the firm started trading": the date is less than 3 years before the start of the policy.';
    expect(absent(review).find(({ label }) => label === "Young firms")?.reason).toContain(words);
    expect(noPriceLine(review.noPrice.find(({ cover }) => cover === "Young firms")!)).toContain(words);
  });

  it("gives no rule when a second row can have the charge, or when the row is for the other cases", () => {
    const own = withDates(TRADING);
    const views = [young(own, FACT, "No", (id) => [givenCell(id("- Previous"), "Yes", null, any, { result: "no-change" })]), young(own, FACT, "Three years or more")];
    // A discount is no charge, and its one row can be for the older firms.
    const discount = givenItem("Young firms", "loading", [givenCell("unit-1" as never, "Established firms", "5", any, { isDiscount: true })], { covers: ["Stables"], factors: [{ question: null, fact: FACT }] });
    expect(shownBy(discount, own, new Set())).toBeUndefined();
    expect(views.flatMap(({ noPrice }) => noPrice.filter(({ cover }) => cover === "Young firms"))).toEqual([]);
  });

  it("counts an example from today", () => {
    const cover = { name: "Young firms", chosenBy: [], period: { question: "TradingStartDate", text: "", measure: "years-since" as const, count: "3", measuredAt: "start" as const } };
    const yearsAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
    expect([yearsAgo(1), yearsAgo(5), ""].map((day) => hasCover(cover, caseOf({ TradingStartDate: day })))).toEqual([true, false, false]);
  });

  it.each([
    ["the only date is a date of birth", withDates(date("ProposerDOB", "Date of birth of the trading partner")), FACT],
    ["the only date is the date of an inspection", withDates(date("LastInspection", "When was the company last inspected?")), "Whether the company has traded for less than three years"],
    ["the text has a second case", withDates(TRADING), `${FACT} or had a claim`],
    ["the text has a second condition", withDates(TRADING), "Whether the firm has been trading for less than three years and has no manager"],
    ["no date question has its words", withDates(SURVEY), FACT],
    ["two date questions have its words", withDates(TRADING, date("TradingNameStart", "The date the trading name started")), FACT],
    ["the text gives no period", withDates(TRADING), "Whether the firm is new to trading"],
    ["the text turns the period round", withDates(TRADING), "Whether the firm has not been trading for less than three years"],
  ])("gives no rule when %s", (_, own, fact) => {
    const review = young(own, fact);
    expect(review.noPrice.filter(({ cover }) => cover === "Young firms")).toEqual([]);
    expect(absent(review).find(({ label }) => label === "Young firms")?.reason).toContain("Assist cannot see which cases have it");
  });
});
