import { describe, expect, it } from "vitest";
import { column } from "../../../../test/question-set-builder";
import { answers, givenCell, givenItem } from "../../../../test/rating-read";
import { list, readOf, yesNo } from "../../../../test/rating-fixed";
import { COVERS, rate, review, schoolSet } from "../../../../test/rating-school";
import type { Question, QuestionSet } from "../../question-set/types";
import { requiredInPlace } from "./same-question";

// The build asks one fact two times: the specification has a required question, and Assist suggested an optional one.

const optional = (question: Question): Question => ({ ...question, required: false });
const required = (question: Question): Question => ({ ...question, required: true });
function setWith(own: Question[], columns: [string, string, boolean][] = []): QuestionSet {
  const set = schoolSet();
  const [first, ...rest] = set.questionPages;
  const questions = first!.questions.map((question) =>
    question.formName !== "Yard" ? question : { ...question, columns: [...question.columns, ...columns.map(([name, text, isRequired]) => ({ ...column(name, "YesNo"), text, required: isRequired, options: [] }))] },
  );
  return { ...set, questionPages: [{ ...first!, questions: [...questions, ...own] }, ...rest] };
}
const placesOf = (set: QuestionSet) => [...requiredInPlace(set)];

describe("The required question in place of an optional one", () => {
  it.each([
    ["Is storm cover taken at this yard?", "Storm cover for the yard?"],
    ["Do you want storm cover?", "Storm cover required"],
    ["Storm cover", "Is storm cover needed?"],
  ])("is used for: %s", (free, asked) => {
    expect(placesOf(setWith([optional(yesNo("Free", free)), required(yesNo("Asked", asked))]))).toEqual([["Free", "Asked"]]);
  });

  it.each([
    ["Is storm cover taken?", "Is storm cover not taken?"],
    ["Is storm cover taken?", "Is storm and flood cover taken?"],
    ["Is extra storm cover taken?", "Is storm cover taken?"],
  ])("is not used when the words differ: %s", (free, asked) => {
    expect(placesOf(setWith([optional(yesNo("Free", free)), required(yesNo("Asked", asked))]))).toEqual([]);
  });

  it("is not used with other answers, with two required ones, or between a yard and the policy", () => {
    const free = optional(list("Free", "Low", "High"));
    expect(placesOf(setWith([{ ...free, text: "Fence" }, { ...required(list("Asked", "Low", "Middle", "High")), text: "Fence" }]))).toEqual([]);
    expect(placesOf(setWith([optional(yesNo("Free", "Storm cover")), required(yesNo("One", "Storm cover?")), required(yesNo("Two", "Is storm cover taken?"))]))).toEqual([]);
    expect(placesOf(setWith([required(yesNo("Asked", "Storm cover"))], [["Storm", "Storm cover", false]]))).toEqual([]);
  });
});

describe("A swap of a question", () => {
  const set = setWith([optional(yesNo("SaddlesTaken", "Is saddle cover taken?")), required(yesNo("SaddlesWanted", "Saddle cover?")), optional(yesNo("GateHave", "Do you have a gate lock?")), required(yesNo("GateNeeded", "Is a gate lock required?"))]);
  const got = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Saddles: 0.50% of the value of the saddles\n- No gate lock: 10% loading\n", set, (id) => ({
    covers: [{ ...COVERS[1]!, chosenBy: { question: "SaddlesTaken", answer: "Yes" } }],
    items: [
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
      givenItem("Gate lock", "loading", [givenCell(id("- No gate"), "No lock", "10", [answers("No")]), givenCell(id("- No gate"), "Lock", null, [answers("Yes")], { result: "no-change" })], { covers: ["Saddles"], factors: [{ question: "GateHave", fact: "A lock" }] }),
    ],
  }));

  it("gives the required question to the choice of a cover and to a loading", () => {
    expect([got.wrong, got.aside]).toEqual([[], []]);
    expect(got.spec.covers.map(({ selectedBy }) => selectedBy?.question)).toEqual(["SaddlesWanted"]);
    expect(got.spec.items.find(({ label }) => label === "Gate lock")?.factors).toEqual([{ question: "GateNeeded", kind: "answers" }]);
  });

  // A lock that a client has and a lock that a client must have are two things, and no word list finds each such pair.
  it("asks about each swap with the two questions, and blocks", () => {
    const found = review([], got, undefined, set);
    expect(found.open.filter(({ blocks }) => blocks).filter(({ reason }) => reason.includes("in place of")).map(({ label, reason, does }) => [label, reason, does])).toEqual([
      ["Saddles", 'The rating uses the required question "Saddle cover?" in place of the optional question "Is saddle cover taken?". Say if the two questions ask the same thing.', "Use the required question"],
      ["Gate lock", 'The rating uses the required question "Is a gate lock required?" in place of the optional question "Do you have a gate lock?". Say if the two questions ask the same thing.', "Use the required question"],
    ]);
  });
});

it("refers a cover with no price for each of the two questions", () => {
  const set = setWith([optional(yesNo("SaddlesTaken", "Is saddle cover taken?")), required(yesNo("SaddlesWanted", "Saddle cover?"))]);
  const { spec } = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Saddles: an underwriter gives the price of the saddles\n", set, () => ({ covers: [{ ...COVERS[1]!, chosenBy: { question: "SaddlesTaken", answer: "Yes" } }], items: [] }));
  expect(spec.noPrice?.map(({ chosenBy }) => chosenBy)).toEqual([[{ question: "SaddlesTaken", answer: "Yes" }, { question: "SaddlesWanted", answer: "Yes" }]]);
});
