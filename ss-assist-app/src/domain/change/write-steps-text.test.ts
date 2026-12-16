import { describe, expect, it } from "vitest";
import type { TextRecordEdit } from "./text-tokens";
import { buildWritePlan, textTokenKey } from "./write-steps";

// The endorsement step and the email template step of the write, slice 15 Task 9. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 9. All names are synthetic.

const ENDORSEMENT: TextRecordEdit = {
  place: "endorsements",
  recordId: 41,
  fields: [{ field: "body", before: "<p>[Shop]</p>", after: "<p>[Trading]</p>", tokens: [{ at: 3, before: "[Shop]", after: "[Trading]" }] }],
};
const EMAIL: TextRecordEdit = {
  place: "email-templates",
  recordId: 61,
  fields: [{ field: "subject", before: "Quote [Shop]", after: "Quote [Trading]", tokens: [{ at: 6, before: "[Shop]", after: "[Trading]" }] }],
};
const RULE = { ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" };

describe("buildWritePlan with the endorsements and the email templates", () => {
  it("adds the endorsement step and then the email template step after the set save, with the routes and the records", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], textEdits: [EMAIL, ENDORSEMENT], publish: "in-write" });
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "endorsements.update", [1, 2]],
      [4, "email-templates.update", [1, 2, 3]],
    ]);
    expect(plan.steps[2]).toMatchObject({
      api: "PATCH /endorsements/{endorsementLibId}",
      readBack: "GET /endorsements/{endorsementLibId}",
      records: [{ kind: "endorsement", endorsementLibId: 41, fields: ENDORSEMENT.fields }],
    });
    expect(plan.steps[3]).toMatchObject({
      api: "PATCH /emails/templates/{emailTemplateId}",
      readBack: "GET /emails/templates/{emailTemplateId}",
      records: [{ kind: "email-template", emailTemplateId: 61, fields: EMAIL.fields }],
    });
  });

  it("puts the steps after the rules step, and each one depends on each step before it", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [], ruleEdits: [RULE], textEdits: [ENDORSEMENT, EMAIL], publish: "in-write" });
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1, 2]],
      [4, "endorsements.update", [1, 2, 3]],
      [5, "email-templates.update", [1, 2, 3, 4]],
    ]);
  });

  it("has no text step when no token changes", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [], ruleEdits: [], textEdits: [] });
    expect(plan.steps.map((step) => step.operation)).toEqual(["question-set.save", "question-set.publish"]);
  });

  it("holds ids, names, and scheme configuration only, so that the plan can be stored as JSON", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], textEdits: [ENDORSEMENT, EMAIL] });
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
    const keys = new Set<string>();
    const visit = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (typeof value === "object" && value !== null) {
        for (const [key, item] of Object.entries(value)) {
          keys.add(key);
          visit(item);
        }
      }
    };
    visit(plan);
    expect([...keys].sort()).toEqual(
      [
        "after",
        "api",
        "at",
        "before",
        "dependsOn",
        "emailTemplateId",
        "endorsementLibId",
        "field",
        "fields",
        "from",
        "kind",
        "n",
        "operation",
        "publish",
        "readBack",
        "records",
        "renames",
        "schemeId",
        "steps",
        "to",
        "tokens",
        "version",
      ].sort(),
    );
  });
});

describe("textTokenKey", () => {
  it("names the record, the field, and the token", () => {
    expect(textTokenKey("endorsements", 41, "body", 1)).toBe("Endorsement 41 / body / token 1");
    expect(textTokenKey("email-templates", 61, "subject", 2)).toBe("Email template 61 / subject / token 2");
  });
});
