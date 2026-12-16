import type { RuleTestValueEdit } from "./rule-test-values";

// The write of a scheme edit as a list of steps, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// "Architecture decisions" ("The write is a list of steps") and Task 6. Spec: docs/specs/doing/slice-15-system-id-change.md,
// "The write".
// Each step names its API, its records, and its read-back. A step reads its records before it writes, and it skips a
// record that already has the new values, so a step can run a second time.
// The plan holds names, ids, and rule test values only. It holds no question set and no case or client data, so slice 15
// Task 12 can keep it in browser storage as JSON. The set that the save writes stays in memory (PendingSave).
//
// The order: the set save of slice 2 with its read-back, then the Publish of slice 2, then the rules. The rating POST
// checks the names against the last saved set (spec, Core fact 9), so each step outside the set depends on the save.
// Publish stays step 2, as in slice 2, and the person can leave it out. Task 13 changes the order for a visible scheme.
// Ratings, endorsements, and email templates come in Tasks 8 and 9.

export type WriteOperation = "question-set.save" | "question-set.publish" | "rules.update";

// One record of a step. A question set record names the version that the step writes. A rule record names each
// condition whose test value the step changes, with the value from the record before and the new value.
export type WriteRecord =
  | { kind: "question-set"; schemeId: number; version: "saved" | "published" }
  | { kind: "rule"; ruleId: number; conditions: { conditionId: number; before: string; after: string }[] };

// api and readBack name the method and the route with the names of their ids. records give the ids.
export type WriteStep = {
  n: number;
  operation: WriteOperation;
  api: string;
  readBack: string;
  records: WriteRecord[];
  dependsOn: number[];
};

// renames gives each old system id and its final system id. It is empty for an edit that changes no system id.
export type WritePlan = { schemeId: number; renames: { from: string; to: string }[]; steps: WriteStep[] };

// The routes of each step. Save: QSA/Controllers/QuestionSetsController.cs:164-184. Publish: :192-221, read-back :39-54.
// Rule update: BaseApi/Controllers/CrudController.cs:188-212 on RulesApi/Controllers/RulesController.cs:16-18, read-back
// CrudController.cs:48-49.
export const WRITE_ROUTES_OF = {
  "question-set.save": { api: "POST /questionsets/scheme/{schemeId}/", readBack: "the set that the save returns" },
  "question-set.publish": { api: "POST /questionsets/scheme/{schemeId}:publish", readBack: "GET /questionsets/scheme/{schemeId}/published" },
  "rules.update": { api: "PATCH /rules/{ruleId}", readBack: "GET /rules/{ruleId}" },
} as const satisfies Record<WriteOperation, { api: string; readBack: string }>;

function step(n: number, operation: WriteOperation, records: WriteRecord[], dependsOn: number[]): WriteStep {
  return { n, operation, ...WRITE_ROUTES_OF[operation], records, dependsOn };
}

// One record for each rule, in the order of its first edit, with its conditions in the order of the edits.
function ruleRecords(edits: readonly RuleTestValueEdit[]): WriteRecord[] {
  const byRule = new Map<number, { conditionId: number; before: string; after: string }[]>();
  for (const { ruleId, conditionId, before, after } of edits) byRule.set(ruleId, [...(byRule.get(ruleId) ?? []), { conditionId, before, after }]);
  return [...byRule].map(([ruleId, conditions]) => ({ kind: "rule", ruleId, conditions }));
}

export type WritePlanInput = { schemeId: number; renames: readonly { from: string; to: string }[]; ruleEdits: readonly RuleTestValueEdit[] };

// The plan of a scheme edit with a set save. The rules step is present only when a rule test value changes.
export function buildWritePlan({ schemeId, renames, ruleEdits }: WritePlanInput): WritePlan {
  const steps = [
    step(1, "question-set.save", [{ kind: "question-set", schemeId, version: "saved" }], []),
    step(2, "question-set.publish", [{ kind: "question-set", schemeId, version: "published" }], [1]),
  ];
  if (ruleEdits.length > 0) steps.push(step(3, "rules.update", ruleRecords(ruleEdits), [1]));
  return { schemeId, renames: renames.map(({ from, to }) => ({ from, to })), steps };
}

// The key of a rule test value in the values of a step and in the read-back rows.
export function ruleTestValueKey(ruleId: number, conditionId: number): string {
  return `Rule ${ruleId} / condition ${conditionId} / test value`;
}
