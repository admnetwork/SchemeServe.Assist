import { describe, expect, it } from "vitest";
import { otherTextUses, questionReview, questionSuggestions, questionTargetsOf, rewriteQuestionNames } from "./question-map";

// Slice 10 Task 5: the question-name mapping of an import into an existing scheme. Every value is synthetic.

const PUBLISHED = ["Town", "Roof Type", "roof_type", "ROOFTYPE", "Zone"];

const ruleBody = () => ({
  insurerId: 7,
  conditions: [
    {
      conditionTypeId: 4,
      parameters: [
        { name: "QuestionName", value: "RoofType" },
        { name: "TestValue", value: "RoofType" },
        { name: "Expression", value: "[RoofType] = 'Flat'" },
      ],
    },
  ],
  actions: [{ actionTypeId: 9, parameters: [{ name: "QuestionName2", value: "RoofType" }, { name: "Message", value: "Check RoofType and Town" }] }],
});

describe("questionSuggestions", () => {
  it("gives an exact name first, then a case or whitespace variant, in the order of the published set", () => {
    expect(questionSuggestions("Town", PUBLISHED)).toEqual(["Town"]);
    expect(questionSuggestions("RoofType", PUBLISHED)).toEqual(["Roof Type", "ROOFTYPE"]);
    expect(questionSuggestions("roof type", PUBLISHED)).toEqual(["Roof Type", "ROOFTYPE"]);
  });

  it("suggests no other name, and nothing without a published set", () => {
    // roof_type differs by a character that is not whitespace.
    expect(questionSuggestions("RoofType", PUBLISHED)).not.toContain("roof_type");
    expect(questionSuggestions("Postcode", PUBLISHED)).toEqual([]);
    expect(questionSuggestions("Town", null)).toEqual([]);
  });
});

describe("questionTargetsOf", () => {
  it("keeps a choice only when its target is in the published set and its source is not", () => {
    expect(questionTargetsOf({ RoofType: "Roof Type", Wall: "Wall Type", Town: "Zone" }, PUBLISHED)).toEqual({ RoofType: "Roof Type" });
    expect(questionTargetsOf(undefined, PUBLISHED)).toEqual({});
    expect(questionTargetsOf({ RoofType: "Roof Type" }, null)).toEqual({});
  });
});

describe("rewriteQuestionNames", () => {
  it("changes a mapped name only in the QuestionName parameters, and no other text", () => {
    const body = ruleBody();
    const before = JSON.stringify(body);
    const after = rewriteQuestionNames(body, { RoofType: "Roof Type" });
    expect(after.conditions[0].parameters).toEqual([
      { name: "QuestionName", value: "Roof Type" },
      { name: "TestValue", value: "RoofType" },
      { name: "Expression", value: "[RoofType] = 'Flat'" },
    ]);
    expect(after.actions[0].parameters).toEqual([{ name: "QuestionName2", value: "Roof Type" }, { name: "Message", value: "Check RoofType and Town" }]);
    expect(after.insurerId).toBe(7);
    // The record body of the bundle does not change.
    expect(JSON.stringify(body)).toBe(before);
  });

  it("gives the body as it is with no mapped name", () => {
    const body = ruleBody();
    expect(rewriteQuestionNames(body, {})).toBe(body);
    expect(rewriteQuestionNames(body, { Wall: "Wall Type" })).toEqual(body);
  });
});

describe("otherTextUses", () => {
  it("names each other text parameter that holds a mapped source name", () => {
    expect(otherTextUses(ruleBody(), { RoofType: "Roof Type" })).toEqual([
      { parameter: "TestValue", name: "RoofType" },
      { parameter: "Expression", name: "RoofType" },
      { parameter: "Message", name: "RoofType" },
    ]);
  });

  it("does not match a name inside a longer word", () => {
    const body = { conditions: [{ parameters: [{ name: "Expression", value: "[RoofTypeOld] = 1" }] }], actions: [] };
    expect(otherTextUses(body, { RoofType: "Roof Type" })).toEqual([]);
  });
});

describe("questionReview", () => {
  const rules = [
    { key: "r47", label: "Rule 47", body: ruleBody() },
    { key: "r48", label: "Rule 48", body: { conditions: [{ parameters: [{ name: "QuestionName", value: "RoofType" }, { name: "QuestionName2", value: "Extra" }] }], actions: [] } },
  ];

  it("lists each tested name that the published set does not have, with its rules, suggestions, and target", () => {
    const review = questionReview({ rules, published: PUBLISHED, saved: [...PUBLISHED, "Extra"], targets: { RoofType: "Roof Type" } });
    expect(review.rows).toEqual([
      { name: "RoofType", rules: [{ key: "r47", label: "Rule 47" }, { key: "r48", label: "Rule 48" }], suggestions: ["Roof Type", "ROOFTYPE"], target: "Roof Type" },
      { name: "Extra", rules: [{ key: "r48", label: "Rule 48" }], suggestions: [] },
    ]);
  });

  it("names each tested question that is in one of the saved and published sets and not in the other", () => {
    const review = questionReview({ rules, published: PUBLISHED, saved: ["Town", "Extra"], targets: { RoofType: "Roof Type" } });
    // Roof Type, the target of RoofType, is in the published set only. Extra is in the saved set only.
    expect(review.differences).toEqual([
      { name: "Roof Type", in: "published", rules: ["Rule 47", "Rule 48"] },
      { name: "Extra", in: "saved", rules: ["Rule 48"] },
    ]);
  });

  it("gives no difference when Assist has no saved set", () => {
    expect(questionReview({ rules, published: PUBLISHED, saved: null, targets: {} }).differences).toEqual([]);
  });

  it("lists the other text uses of a mapped name per rule", () => {
    const review = questionReview({ rules, published: PUBLISHED, saved: null, targets: { RoofType: "Roof Type" } });
    expect(review.otherText).toEqual([
      { key: "r47", label: "Rule 47", parameter: "TestValue", name: "RoofType" },
      { key: "r47", label: "Rule 47", parameter: "Expression", name: "RoofType" },
      { key: "r47", label: "Rule 47", parameter: "Message", name: "RoofType" },
    ]);
  });
});
