import { describe, expect, it } from "vitest";
import { buildWritePlan, type WritePlan } from "./write-steps";

// The write as a list of steps, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// "Architecture decisions" ("The write is a list of steps") and Task 6. All names are synthetic.

const EDITS = [
  { ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" },
  { ruleId: 12, conditionId: 121, before: "[Shop_Value]", after: "[Trading_Value]" },
  { ruleId: 15, conditionId: 150, before: "Shop", after: "Trading" },
];

describe("buildWritePlan", () => {
  it("gives the set save and the Publish of slice 2 as steps 1 and 2, each with its API, its records, and its read-back", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [], ruleEdits: [] });
    expect(plan).toEqual<WritePlan>({
      schemeId: 55,
      renames: [],
      steps: [
        {
          n: 1,
          operation: "question-set.save",
          api: "POST /questionsets/scheme/{schemeId}/",
          readBack: "the set that the save returns",
          records: [{ kind: "question-set", schemeId: 55, version: "saved" }],
          dependsOn: [],
        },
        {
          n: 2,
          operation: "question-set.publish",
          api: "POST /questionsets/scheme/{schemeId}:publish",
          readBack: "GET /questionsets/scheme/{schemeId}/published",
          records: [{ kind: "question-set", schemeId: 55, version: "published" }],
          dependsOn: [1],
        },
      ],
    });
  });

  it("adds the rules step after the set save, with one record for each rule and its conditions", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS });
    expect(plan.renames).toEqual([{ from: "Shop", to: "Trading" }]);
    expect(plan.steps.map((step) => step.operation)).toEqual(["question-set.save", "question-set.publish", "rules.update"]);
    expect(plan.steps[2]).toEqual({
      n: 3,
      operation: "rules.update",
      api: "PATCH /rules/{ruleId}",
      readBack: "GET /rules/{ruleId}",
      records: [
        {
          kind: "rule",
          ruleId: 12,
          conditions: [
            { conditionId: 120, before: "Shop", after: "Trading" },
            { conditionId: 121, before: "[Shop_Value]", after: "[Trading_Value]" },
          ],
        },
        { kind: "rule", ruleId: 15, conditions: [{ conditionId: 150, before: "Shop", after: "Trading" }] },
      ],
      dependsOn: [1],
    });
  });

  it("holds names, ids, and rule test values only, so that the plan can be stored as JSON", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS });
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
      ["after", "api", "before", "conditionId", "conditions", "dependsOn", "from", "kind", "n", "operation", "readBack", "records", "renames", "ruleId", "schemeId", "steps", "to", "version"].sort(),
    );
  });
});
