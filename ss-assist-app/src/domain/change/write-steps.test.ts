import { describe, expect, it } from "vitest";
import { ratingContentHash, type RatingBody } from "./rating-names";
import { buildWritePlan, type WritePlan } from "./write-steps";
import type { TextRecordEdit } from "./text-tokens";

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
      publish: "separate",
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

  it("adds the rules step after the set save and Publish, with one record for each rule and its conditions", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS, publish: "in-write" });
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
      dependsOn: [1, 2],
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
      ["after", "api", "before", "conditionId", "conditions", "dependsOn", "from", "kind", "n", "operation", "publish", "readBack", "records", "renames", "ruleId", "schemeId", "steps", "to", "version"].sort(),
    );
  });
});

// Slice 15 Task 8: the ratings step. The rating POST checks the names against the last saved set (spec, Core fact 9), so
// the step depends on the set save. It comes after the rules, as in the spec, "The write", and it depends on the rules
// step too, so that a failure stops the write.
describe("buildWritePlan: the ratings step", () => {
  const BODY: RatingBody = {
    schemeId: 55,
    insurerId: 3,
    riskGroupId: 0,
    recordType: "FirstPremium",
    tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Shop|Yes", value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] }] }],
  };
  const AFTER = structuredClone(BODY);
  AFTER.tables[0].rows[0].conditions[0].parameter = "Trading|Yes";
  const CHANGES = [{ table: 0, row: 0, item: "condition" as const, index: 0, field: "parameter" as const, slot: { kind: "part" as const, part: 0 }, before: "Shop", after: "Trading" }];
  const RATING_EDITS = [{ ratingId: 801, before: BODY, after: AFTER, changes: CHANGES }];

  it("adds the ratings step after the set save when no rule changes, with the ids, the content hashes, and the changes of each rating", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], ratingEdits: RATING_EDITS, publish: "in-write" });
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "ratings.replace", [1, 2]],
    ]);
    expect(plan.steps[2]).toEqual({
      n: 3,
      operation: "ratings.replace",
      api: "POST /ratings/",
      readBack: "GET /ratings/{newRatingId}",
      records: [
        {
          kind: "rating",
          ratingId: 801,
          schemeId: 55,
          insurerId: 3,
          riskGroupId: 0,
          recordType: "FirstPremium",
          beforeHash: ratingContentHash(BODY),
          afterHash: ratingContentHash(AFTER),
          changes: CHANGES,
        },
      ],
      dependsOn: [1, 2],
    });
    expect(ratingContentHash(BODY)).not.toBe(ratingContentHash(AFTER));
  });

  it("puts the ratings step after the rules step, and makes it depend on the rules step", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS, ratingEdits: RATING_EDITS, publish: "in-write" });
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1, 2]],
      [4, "ratings.replace", [1, 2, 3]],
    ]);
  });

  it("puts the ratings step before the endorsement and email template steps, and each later step depends on the ratings step", () => {
    const endorsement: TextRecordEdit = {
      place: "endorsements",
      recordId: 41,
      fields: [{ field: "body", before: "[Shop]", after: "[Trading]", tokens: [{ at: 0, before: "[Shop]", after: "[Trading]" }] }],
    };
    const email: TextRecordEdit = { ...endorsement, place: "email-templates", recordId: 61 };
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS, ratingEdits: RATING_EDITS, textEdits: [endorsement, email], publish: "in-write" });
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1, 2]],
      [4, "ratings.replace", [1, 2, 3]],
      [5, "endorsements.update", [1, 2, 3, 4]],
      [6, "email-templates.update", [1, 2, 3, 4, 5]],
    ]);
  });

  it("holds no rating body, so that the plan can be stored as JSON", () => {
    const plan = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], ratingEdits: RATING_EDITS });
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
    expect(JSON.stringify(plan)).not.toContain("tables");
  });
});

// Slice 15 Task 13: the place of Publish in the write. Spec: docs/specs/doing/slice-15-system-id-change.md, "The write".
// On a visible scheme, Publish runs in the write, directly after the set save, and each later step depends on it. On a
// hidden scheme, Publish stays a separate step after the other steps, and no other step depends on it.
describe("buildWritePlan: Publish in the write", () => {
  const endorsement: TextRecordEdit = {
    place: "endorsements",
    recordId: 41,
    fields: [{ field: "body", before: "[Shop]", after: "[Trading]", tokens: [{ at: 0, before: "[Shop]", after: "[Trading]" }] }],
  };
  const email: TextRecordEdit = { ...endorsement, place: "email-templates", recordId: 61 };
  const BODY: RatingBody = {
    schemeId: 55,
    insurerId: 3,
    riskGroupId: 0,
    recordType: "FirstPremium",
    tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Shop|Yes", value: "Yes", columnIndex: 0 }], actions: [] }] }],
  };
  const AFTER = structuredClone(BODY);
  AFTER.tables[0].rows[0].conditions[0].parameter = "Trading|Yes";
  const RATING_EDITS = [
    { ratingId: 801, before: BODY, after: AFTER, changes: [{ table: 0, row: 0, item: "condition" as const, index: 0, field: "parameter" as const, slot: { kind: "part" as const, part: 0 }, before: "Shop", after: "Trading" }] },
  ];
  const input = { schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: EDITS, ratingEdits: RATING_EDITS, textEdits: [endorsement, email] };

  it("on a visible scheme, publishes directly after the set save, before the rules, and each later step depends on Publish", () => {
    const plan = buildWritePlan({ ...input, publish: "in-write" });
    expect(plan.publish).toBe("in-write");
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1, 2]],
      [4, "ratings.replace", [1, 2, 3]],
      [5, "endorsements.update", [1, 2, 3, 4]],
      [6, "email-templates.update", [1, 2, 3, 4, 5]],
    ]);
  });

  it("on a hidden scheme, puts Publish after the other steps, and no other step depends on Publish", () => {
    const plan = buildWritePlan({ ...input, publish: "separate" });
    expect(plan.publish).toBe("separate");
    expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "rules.update", [1]],
      [3, "ratings.replace", [1, 2]],
      [4, "endorsements.update", [1, 2, 3]],
      [5, "email-templates.update", [1, 2, 3, 4]],
      [6, "question-set.publish", [1, 2, 3, 4, 5]],
    ]);
  });

  it("keeps the set save and the Publish of slice 2 for a change with no step outside the set", () => {
    for (const publish of ["in-write", "separate"] as const) {
      const plan = buildWritePlan({ schemeId: 55, renames: [], ruleEdits: [], publish });
      expect(plan.steps.map((step) => [step.n, step.operation, step.dependsOn])).toEqual([
        [1, "question-set.save", []],
        [2, "question-set.publish", [1]],
      ]);
    }
  });

  it("gives a separate Publish when the input does not name the place of Publish, as in slice 2", () => {
    expect(buildWritePlan({ schemeId: 55, renames: [], ruleEdits: [] }).publish).toBe("separate");
  });

  // Slice 13 Task 29. The notes move only after the set has the new system ids, and Publish stays last on a hidden scheme.
  it.each([
    ["in-write", ["question-set.save", "question-set.publish", "rules.update", "notes.move"]],
    ["separate", ["question-set.save", "rules.update", "notes.move", "question-set.publish"]],
  ] as const)("puts the notes after the set save and the other records, with Publish %s", (publish, order) => {
    const noteMoves = [{ kind: "note", n: 1, from: "question:Shop", to: "question:Trading", hash: "h-1" }] as const;
    const plan = buildWritePlan({ schemeId: 55, renames: [], ruleEdits: EDITS, noteMoves, publish });
    expect(plan.steps.map((step) => step.operation)).toEqual(order);
    const step = plan.steps.find((item) => item.operation === "notes.move");
    expect(step).toMatchObject({ records: noteMoves, api: "PUT /datalookups/{dataLookupId}" });
    expect(step?.dependsOn).toEqual(plan.steps.filter((item) => item.n < step!.n).map((item) => item.n));
    expect(buildWritePlan({ schemeId: 55, renames: [], ruleEdits: EDITS, noteMoves: [], publish }).steps.map((item) => item.operation)).not.toContain("notes.move");
  });
});
