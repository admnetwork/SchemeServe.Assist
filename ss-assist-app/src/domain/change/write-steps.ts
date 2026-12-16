import { ratingContentHash, type RatingChange, type RatingEdit } from "./rating-names";
import type { RuleTestValueEdit } from "./rule-test-values";
import type { TextFieldEdit, TextPlace, TextRecordEdit } from "./text-tokens";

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
// Task 8 adds the ratings after the rules. Task 9 adds the endorsements and then the email templates. Each of these
// steps depends on the set save and on each step before it after Publish, because a failure stops the write (spec,
// "The write"). The endorsement and email template records hold the text of each changed field before and after. The
// text is scheme configuration, not case or client data. A rating record holds no rating body.

export type WriteOperation = "question-set.save" | "question-set.publish" | "rules.update" | "ratings.replace" | "endorsements.update" | "email-templates.update";

// One record of a step. A question set record names the version that the step writes. A rule record names each
// condition whose test value the step changes, with the value from the record before and the new value.
export type WriteRecord =
  | { kind: "question-set"; schemeId: number; version: "saved" | "published" }
  | { kind: "rule"; ruleId: number; conditions: { conditionId: number; before: string; after: string }[] }
  // Slice 15 Task 8: a rating names the old rating id, its scheme, insurer, risk group, and record type, a hash of its
  // content before and after the change, and each changed name. It holds no rating body, because a parameter can hold
  // a credential (RatingsApi/BLL/RatingsService.cs:521, :525). The step reads the rating again and applies the changes.
  | {
      kind: "rating";
      ratingId: number;
      schemeId: number;
      insurerId: number;
      riskGroupId: number;
      recordType: string;
      beforeHash: string;
      afterHash: string;
      changes: RatingChange[];
    }
  | { kind: "endorsement"; endorsementLibId: number; fields: TextFieldEdit[] }
  | { kind: "email-template"; emailTemplateId: number; fields: TextFieldEdit[] };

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
// CrudController.cs:48-49. Endorsement update: the same CrudController.Patch on EndorsementsApi/Controllers/
// EndorsementsController.cs:13-15. Email template update: EmailsApi/Controllers/EmailTemplatesController.cs:131-136,
// read-back :61-85.
export const WRITE_ROUTES_OF = {
  "question-set.save": { api: "POST /questionsets/scheme/{schemeId}/", readBack: "the set that the save returns" },
  "question-set.publish": { api: "POST /questionsets/scheme/{schemeId}:publish", readBack: "GET /questionsets/scheme/{schemeId}/published" },
  "rules.update": { api: "PATCH /rules/{ruleId}", readBack: "GET /rules/{ruleId}" },
  // Rating create: CrudController.cs:150-183 on RatingsApi/Controllers/RatingsController.cs, RatingsApi/BLL/
  // RatingsService.cs:31-60. Read-back: CrudController.cs:48-49.
  "ratings.replace": { api: "POST /ratings/", readBack: "GET /ratings/{newRatingId}" },
  "endorsements.update": { api: "PATCH /endorsements/{endorsementLibId}", readBack: "GET /endorsements/{endorsementLibId}" },
  "email-templates.update": { api: "PATCH /emails/templates/{emailTemplateId}", readBack: "GET /emails/templates/{emailTemplateId}" },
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

// One record for each endorsement or email template of the place, in the order of the edits.
function textRecords(edits: readonly TextRecordEdit[], place: TextPlace): WriteRecord[] {
  return edits
    .filter((edit) => edit.place === place)
    .map((edit): WriteRecord => {
      const fields = edit.fields.map((field) => ({ ...field, tokens: field.tokens.map((token) => ({ ...token })) }));
      return place === "endorsements" ? { kind: "endorsement", endorsementLibId: edit.recordId, fields } : { kind: "email-template", emailTemplateId: edit.recordId, fields };
    });
}

export type WritePlanInput = {
  schemeId: number;
  renames: readonly { from: string; to: string }[];
  ruleEdits: readonly RuleTestValueEdit[];
  ratingEdits?: readonly RatingEdit[];
  textEdits?: readonly TextRecordEdit[];
};

// The plan of a scheme edit with a set save. The rules step is present only when a rule test value changes. The ratings
// step (slice 15 Task 8) is present only when a rating changes. The endorsement step and the email template step are
// present only when a token of that place changes.
export function buildWritePlan({ schemeId, renames, ruleEdits, ratingEdits = [], textEdits = [] }: WritePlanInput): WritePlan {
  const steps = [
    step(1, "question-set.save", [{ kind: "question-set", schemeId, version: "saved" }], []),
    step(2, "question-set.publish", [{ kind: "question-set", schemeId, version: "published" }], [1]),
  ];
  if (ruleEdits.length > 0) steps.push(step(3, "rules.update", ruleRecords(ruleEdits), [1]));
  // Each later step depends on the set save and on each step before it after Publish. The ratings come before the text
  // steps, so a failure of the rules stops the ratings.
  const afterPublish = () => [1, ...steps.filter((item) => item.n > 2).map((item) => item.n)];
  if (ratingEdits.length > 0) {
    const records = ratingEdits.map(
      ({ ratingId, before, after, changes }): WriteRecord => ({
        kind: "rating",
        ratingId,
        schemeId: before.schemeId,
        insurerId: before.insurerId,
        riskGroupId: before.riskGroupId,
        recordType: before.recordType,
        beforeHash: ratingContentHash(before),
        afterHash: ratingContentHash(after),
        changes: changes.map((change) => ({ ...change, slot: { ...change.slot } })),
      }),
    );
    steps.push(step(steps.length + 1, "ratings.replace", records, afterPublish()));
  }
  for (const [place, operation] of [
    ["endorsements", "endorsements.update"],
    ["email-templates", "email-templates.update"],
  ] as const) {
    const records = textRecords(textEdits, place);
    if (records.length > 0) steps.push(step(steps.length + 1, operation, records, afterPublish()));
  }
  return { schemeId, renames: renames.map(({ from, to }) => ({ from, to })), steps };
}

// The key of a rule test value in the values of a step and in the read-back rows.
export function ruleTestValueKey(ruleId: number, conditionId: number): string {
  return `Rule ${ruleId} / condition ${conditionId} / test value`;
}

const TEXT_RECORD_LABEL: Readonly<Record<TextPlace, string>> = { endorsements: "Endorsement", "email-templates": "Email template" };

// The key of a token change in the values of a step: the record, the field, and the number of the token in the field.
export function textTokenKey(place: TextPlace, recordId: number, field: string, n: number): string {
  return `${TEXT_RECORD_LABEL[place]} ${recordId} / ${field} / token ${n}`;
}

// The key of a field in the read-back rows of a text step.
export function textFieldKey(place: TextPlace, recordId: number, field: string): string {
  return `${TEXT_RECORD_LABEL[place]} ${recordId} / ${field}`;
}
