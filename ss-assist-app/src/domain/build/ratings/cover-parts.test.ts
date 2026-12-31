import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { list, readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, COVERS, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { agree, changeResult, leaveOut, type RatingEdit } from "./edits";
import type { GivenItem } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A rate for each kind of a thing with an amount for each kind, and a cover with the rate of another cover (slice 12 Part B Task 24). Each
// text is made up. The hand calculations are in the comments.

const money = (name: string, text: string) => ({ ...question(name, "Money"), text });
function setWith(...own: QuestionSet["questionPages"][number]["questions"]): QuestionSet {
  const base = schoolSet();
  return { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}
const GROUP = money("GroupIncome", "Income of the coming year: group lessons");
const PRIVATE = money("PrivateIncome", "Income of the coming year: private lessons on the road");
const LESSONS = `# Riding School Scheme

## 1. Lessons

| Kind of lesson | Percentage of the income |
| --- | --- |
| Group lessons | 0.50% |
| Private lessons, on the road | 1.20% |

The least we charge for lessons is £40.

## 2. Premiums

- Previous claims: 10% loading on lessons
`;
const byKind = (id: UnitId): GivenItem => givenItem("Lessons", "percent-of-sum-insured", [["| Group", "0.50"], ["| Private", "1.20"]].map(([row, value]) => givenCell(id(row!), row!, value!, [{ answers: null, from: null, to: null }])), { target: "cover", cover: "Lessons", factors: [{ question: null, fact: "The kind of lesson" }] });
const claims = (id: UnitId): GivenItem => givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Lessons"], factors: [{ question: "ClaimsYN", fact: "Claims" }] });
const lessons = (set: QuestionSet, sum: string | null = null) => readOf(LESSONS, set, (id) => ({
  covers: [cover("Lessons", sum, "TicketsYN")],
  items: [byKind(id), givenItem("Least for lessons", "minimum", [givenCell(id("The least"), "Least", "40")], { target: "cover", cover: "Lessons" }), claims(id)],
}));

describe("A rate for each kind, with an amount for each kind", () => {
  const set = setWith(GROUP, PRIVATE);

  it.each([null, "Discipline"])("gives each row its own amount, and keeps the loading of the cover: %s", (sum) => {
    const got = lessons(set, sum);
    expect(got.wrong).toEqual([]);
    expect(got.spec.covers.map(({ name, sumInsured, partOf }) => [name, sumInsured, partOf])).toEqual([["Lessons: Group lessons", "GroupIncome", "Lessons"], ["Lessons: Private lessons, on the road", "PrivateIncome", "Lessons"]]);
    expect(got.spec.noPrice).toBeUndefined();
    const own = { SaddlesYN: "No", GroupIncome: "10000", PrivateIncome: "5000" };
    const found = review([caseOf(own), caseOf({ ...own, ClaimsYN: "Yes" }), caseOf({ ...own, PrivateIncome: "0" })], got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 10,000 x 0.5% + 5,000 x 1.2% = 110. With the loading: 121. With group lessons only: 50.
    expect(netsOf(found)).toEqual(["110.00", "121.00", "50.00"]);
    const reasons = found.open.filter(({ blocks }) => blocks).map(({ reason }) => reason);
    expect(reasons).toContainEqual(expect.stringMatching(/£40\."\. The price of Lessons does not have it\.$/));
    expect(found.open.filter(({ reason }) => reason.includes("the same choice"))).toEqual([]);
  });

  it("asks when the questions are different in more than the kind", () => {
    const own = setWith(GROUP, money("PrivateIncome", "Income of last year: private lessons on the road"));
    const found = review([], lessons(own), undefined, own);
    expect(found.open.filter(({ does }) => does === "Use this amount").map(({ reason, blocks }) => [reason, blocks])).toEqual([
      ['The specification gives a rate for "Group lessons". The rating multiplies it by the answer of "Income of the coming year: group lessons". Say if it is the same amount.', true],
      ['The specification gives a rate for "Private lessons, on the road". The rating multiplies it by the answer of "Income of last year: private lessons on the road". Say if it is the same amount.', true],
    ]);
  });

  it.each<[string, QuestionSet]>([
    ["one row has no amount", setWith(GROUP)],
    ["one row has two amounts", setWith(GROUP, PRIVATE, money("OldGroup", "Income of last year: group lessons"))],
  ])("refers when %s", (_, own) => {
    const got = lessons(own);
    expect(got.spec.covers).toEqual([]);
    expect(got.spec.noPrice?.map(({ name }) => name)).toEqual(["Lessons"]);
    expect(got.aside.flatMap(({ reasons }) => reasons)).toContain("No question asks this: The kind of lesson");
  });
});

describe("A cover with the rate of another cover", () => {
  const set = setWith(money("CafeSales", "Sales of the cafe in one year"), list("Season", "Summer", "Winter", "All year"));
  const read = (sentence: string) => readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n- Saddles: 0.60% of the value of the saddles\n\n## 2. Cafe rates\n\n${sentence}\n\n| Season | Factor |\n| --- | --- |\n| Summer | 60% |\n| Winter | 100% |\n| All year | 130% |\n`, set, (id) => ({
    covers: [COVERS[1]!, cover("Cafe", "CafeSales", "TicketsYN")],
    items: [
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.60"),
      givenItem("Season", "loading", [["Summer", "60"], ["Winter", "100"], ["All year", "130"]].map(([season, value]) => givenCell(id(`| ${season}`), season!, value!, [answers(season!)])), { covers: ["Cafe"], factors: [{ question: "Season", fact: "The season" }] }),
    ],
  }));
  const SENTENCE = "The cafe has the saddles rate, on its sales of one year.";
  const own = { SaddleValue: "10000", CafeSales: "20000" };
  const cases = ["Summer", "Winter", "All year"].map((Season) => caseOf({ ...own, Season }));
  const asked = (found: ReturnType<typeof review>) => found.open.filter(({ does }) => does === "Use this rate").map(({ reason, blocks }) => [reason, blocks]);
  const ASK = 'The specification says: "The cafe has the saddles rate, on its sales of one year". The rating uses the rate of Saddles on the answer of "Sales of the cafe in one year". Say if this is correct.';

  it("gets that rate on its own amount, with a factor for the season, and asks", () => {
    const got = read(SENTENCE);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const found = review(cases, got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // The saddles are 60. The cafe is 20,000 x 0.6% = 120, x 0.60 = 72, and x 1.30 = 156.
    expect(netsOf(found)).toEqual(["132.00", "180.00", "216.00"]);
    expect(asked(found)).toEqual([[ASK, true]]);
  });

  describe("after a change of the person", () => {
    const { spec } = read(SENTENCE);
    const idOf = (cover: string) => spec.items.find(({ target }) => target.kind === "cover" && target.cover === cover)!.id;
    const to = (value: string) => ({ state: "built" as const, value });
    const after = (change: (edits: RatingEdit[]) => RatingEdit[]) => {
      const tax = withTax(spec);
      const edits = change(agree(changeResult(tax, [], "ipt", 0, to("12")), idOf("Cafe"), ASK, spec.items.find(({ id }) => id === idOf("Cafe"))!.label));
      return reviewRating({ read: tax, set, edits, settings: RATING_SETTINGS, cases: cases.map((priced, index) => ({ id: `${index}`, label: "", priced })), rules: { levels: [7] } });
    };

    it("follows the rate of the other cover, and asks again", () => {
      const found = after((edits) => changeResult(spec, edits, idOf("Saddles"), 0, to("0.90")));
      expect([found.faults, found.notEqual]).toEqual([[], []]);
      // The saddles are 90. The cafe is 20,000 x 0.9% = 180, x 0.60 = 108, and x 1.30 = 234.
      expect(netsOf(found)).toEqual(["198.00", "270.00", "324.00"]);
      expect(asked(found)).toEqual([[`${ASK} You changed the rate of Saddles, and this rate changed with it.`, true]]);
    });

    it("keeps a rate that the person gave it, and says that it does not follow", () => {
      const found = after((edits) => changeResult(spec, changeResult(spec, edits, idOf("Cafe"), 0, to("0.30")), idOf("Saddles"), 0, to("0.90")));
      // 90, and 20,000 x 0.3% = 60, x 0.60 = 36, and x 1.30 = 78.
      expect(netsOf(found)).toEqual(["126.00", "150.00", "168.00"]);
      expect(asked(found)).toEqual([[`${ASK} You gave this cover a number of its own, and that number does not change with the rate of Saddles.`, true]]);
    });

    it("says that the rate stays when the person leaves out the other one", () => {
      const found = after((edits) => leaveOut(spec, edits, idOf("Saddles")));
      expect(asked(found)).toEqual([[`${ASK} You left out the rate of Saddles. This rate stays as the specification gives it.`, true]]);
    });
  });

  it.each(["The cafe pays for its sales of one year.", "The cafe does not have the saddles rate."])("has no price when the text does not name one: %s", (sentence) => {
    const got = read(sentence);
    expect(got.spec.noPrice?.map(({ name }) => name)).toEqual(["Cafe"]);
  });
});
