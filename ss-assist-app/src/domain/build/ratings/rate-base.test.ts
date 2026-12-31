import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { readOf } from "../../../../test/rating-fixed";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, netsOf, rate, review, schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { AcceptedQuestion } from "../spec-suggest";
import type { RuleSource } from "../rules/record";
import type { GivenItem } from "./reply";
import { LIMITED_AMOUNTS } from "./rate-base";

// The amount that a rate multiplies (slice 12 Part B Task 24). Each text is made up. The hand calculations are in the comments.

const money = (name: string, text: string) => ({ ...question(name, "Money"), text });
function setWith(...own: QuestionSet["questionPages"][number]["questions"]): QuestionSet {
  const base = schoolSet();
  return { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) };
}
const ANY = { answers: null, from: null, to: null };
const LIMIT = money("LessonLimit", "What limit of lessons cover does the school want?");
const GROUP = money("GroupIncome", "Income of the coming year: group lessons");
const PRIVATE = money("PrivateIncome", "Income of the coming year: private lessons on the road");
const reasonsOf = (found: ReturnType<typeof review>, does: string) => found.open.filter((one) => one.does === does && one.blocks).map(({ reason }) => reason);

describe("Rates of one cover, each with a question for its amount", () => {
  const set = setWith(LIMIT, GROUP, PRIVATE);
  const TABLE = "| Kind of lesson | Percentage of income |\n| --- | --- |\n| Group lessons | 0.50% |\n| Private lessons, on the road | 1.20% |";
  const LINES = "- Group lessons cost 0.50% of the income\n- On top, private lessons cost 1.20% of the income";
  const lessons = (text: string, starts: [string, string], second = "PrivateIncome", own = set) => readOf(`# Riding School Scheme\n\n## 1. Lesson premiums\n\n${text}\n\n## 2. Premiums\n\n- Previous claims: 10% loading on lessons\n`, own, (id) => ({
    covers: [cover("Lessons", null, "TicketsYN"), cover("Lessons", "LessonLimit", null)],
    items: [
      ...([["Rate for group lessons", starts[0], "0.50", "GroupIncome"], ["Rate for private lessons", starts[1], "1.20", second]] as const).map(([name, start, value, amount]) =>
        givenItem(name, "percent-of-sum-insured", [givenCell(id(start), "Yes", value, [answers("Yes"), ANY]), givenCell(id(start), "No", null, [answers("No"), ANY], { result: "no-change" })], { target: "cover", cover: "Lessons", factors: [{ question: "SaddlesYN", fact: "A" }, { question: amount, fact: "B" }] })),
      givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Lessons"], factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
    ],
  }));
  const cases = [caseOf({ GroupIncome: "10000", PrivateIncome: "5000", LessonLimit: "9000000" }), caseOf({ GroupIncome: "10000", PrivateIncome: "5000", LessonLimit: "9000000", ClaimsYN: "Yes" })];

  it("adds the rows of a table, each on its own amount, and never uses the limit", () => {
    const got = lessons(TABLE, ["| Group", "| Private"]);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    expect(got.spec.covers.map(({ name, sumInsured, partOf }) => [name, sumInsured, partOf])).toEqual([["Lessons: Group lessons", "GroupIncome", "Lessons"], ["Lessons: Private lessons, on the road", "PrivateIncome", "Lessons"]]);
    const found = review(cases, got, undefined, set);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 10,000 x 0.5% + 5,000 x 1.2% = 110. With the loading: 121.
    expect(netsOf(found)).toEqual(["110.00", "121.00"]);
    expect(reasonsOf(found, "Use this amount")).toEqual([]);
    expect(reasonsOf(found, "Add them")).toEqual([]);
  });

  it("asks if two rates in different texts add", () => {
    const found = review(cases, lessons(LINES, ["- Group", "- On top"]), undefined, set);
    expect(netsOf(found)).toEqual(["110.00", "121.00"]);
    expect(reasonsOf(found, "Add them")).toEqual([
      'The rating adds these rates of Lessons: "Rate for group lessons" on the answer of "Income of the coming year: group lessons", and "Rate for private lessons" on the answer of "Income of the coming year: private lessons on the road". Each loading of Lessons changes each of them. Say if this is correct.',
    ]);
  });

  it("asks about the limit when the two rates have one amount", () => {
    const found = review(cases, lessons(TABLE, ["| Group", "| Private"], "GroupIncome"), undefined, set);
    expect(reasonsOf(found, "Use this amount")).toEqual([
      'The specification says: "Percentage of income". The rate is for "income". The rating multiplies it by the answer of "What limit of lessons cover does the school want?". Say if it is the same amount.',
      'The rate is beside the question "Income of the coming year: group lessons". The rating multiplies it by the answer of "What limit of lessons cover does the school want?", and it does not use the other answer. Say if this is the correct amount.',
    ]);
  });
});

describe("The thing that the text gives the rate for", () => {
  const TAKINGS = money("Takings", "Takings of the cafe in one year");
  const set = setWith(TAKINGS, money("CafeLimit", "The most that the insurer pays for the cafe"));
  const cafe = (text: string, start: string, sum: string, basis: GivenItem["basis"] = "percent-of-sum-insured", value = "0.40") =>
    readOf(`# Riding School Scheme\n\n## 1. Premiums\n\n${text}\n`, set, (id: UnitId) => ({ covers: [cover("Cafe", sum, "TicketsYN")], items: [rate("Cafe", basis, id(start), value)] }));
  const asked = (...given: Parameters<typeof cafe>) => reasonsOf(review([], cafe(...given), undefined, set), "Use this amount");

  it.each<[string, string, string, string, GivenItem["basis"]?, string?]>([
    ["after the number", "- The cafe: 0.40% of the takings of the year", "- The cafe", "takings of the year"],
    ["for each £1,000", "- The cafe: £4.00 for each £1,000 of takings", "- The cafe", "takings", "rate-per-1000", "4.00"],
    ["in the header", "| Place | Percentage of takings |\n| --- | --- |\n| The cafe | 0.40% |", "| The cafe", "takings"],
    ["in the line above", "The premium is a percentage of the takings for the year:\n\n- The cafe: 0.40%", "- The cafe", "takings for the year"],
  ])("is not the question of the cover: %s", (_, text, start, thing, basis, value) => {
    const [first, ...more] = asked(text, start, "CafeLimit", basis, value);
    expect(more).toEqual([]);
    expect(first).toContain(`The rate is for "${thing === "takings of the year" || thing === "takings for the year" ? `the ${thing}` : thing}". The rating multiplies it by the answer of "The most that the insurer pays for the cafe".`);
    expect(asked(text, start, "Takings", basis, value)).toEqual([]);
  });

  it.each(["- The cafe: 0.40% of the sum insured", "- The cafe: 0.40%", "- The cafe: 0.40%. A claim of 5% of the profit is paid"])("asks nothing when the text names no thing: %s", (text) => {
    expect(asked(text, "- The cafe", "CafeLimit")).toEqual([]);
  });

  const rule = (operator: "Greater_Than" | "Less_Than"): RuleSource => ({
    reference: null,
    result: { unitId: "limit", kind: "refer", reason: "Look at it", authorityLevel: 1, endorsement: null, untested: null, untestedKinds: [], rules: [[{ measure: "answer", question: "CafeLimit", column: null, operator, testValue: "5000" }]] },
  });
  const limited = (found: ReturnType<typeof review>) => found.open.filter(({ item }) => item === LIMITED_AMOUNTS).map(({ reason, blocks }) => [reason, blocks]);

  it("asks one time about the amounts that have a limit in a rule", () => {
    const got = cafe("- The cafe: 0.40%", "- The cafe", "CafeLimit");
    expect(limited(review([], got, undefined, set, { accepted: [rule("Greater_Than")] }))).toEqual([
      ['The rating multiplies the rate of each of these covers by an answer that also has a limit in a rule. The specification does not say in the text of the rate that it is for this amount. Is each amount correct? Cafe: "The most that the insurer pays for the cafe".', true],
    ]);
    expect(limited(review([], got, undefined, set, { accepted: [rule("Less_Than")] }))).toEqual([]);
    expect(limited(review([], cafe("- The cafe: 0.40% of the most that the insurer pays", "- The cafe", "CafeLimit"), undefined, set, { accepted: [rule("Greater_Than")] }))).toEqual([]);
  });

  it("asks about a question that Assist suggested for a rule", () => {
    const added: AcceptedQuestion = { id: "s1", sectionId: "4", quote: "The most is £5,000", text: "The most that the insurer pays for the cafe", name: "CafeLimit", table: null, page: null };
    const found = review([], cafe("- The cafe: 0.40%", "- The cafe", "CafeLimit"), undefined, set, { accepted: [rule("Greater_Than")], required: { optional: [], choices: [], added: [added] } });
    expect(reasonsOf(found, "Use this amount")).toEqual(['The rating multiplies the rate by the answer of "The most that the insurer pays for the cafe". Assist suggested this question for a rule of the specification, so the answer can be a limit. Say if the rate is for this amount.']);
    expect(limited(found)).toEqual([]);
  });
});
