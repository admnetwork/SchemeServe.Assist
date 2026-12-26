import type { NoteMove } from "../notes/move";
import { contentHash } from "./content-hash";
import { ratingContentHash, type RatingChange, type RatingEdit } from "./rating-names";
import type { RuleTestValueEdit } from "./rule-test-values";
import type { TextField, TextFieldEdit, TextPlace, TextRecordEdit, TokenEdit } from "./text-tokens";

// The write of a scheme edit as a list of steps, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// "Architecture decisions" ("The write is a list of steps") and Task 6. Spec: docs/specs/doing/slice-15-system-id-change.md,
// "The write".
// Each step names its API, its records, and its read-back. A step reads its records before it writes, and it skips a
// record that already has the new values, so a step can run a second time.
// The plan holds no question set and no case or client data. The set that the save writes stays in memory (PendingSave).
// Slice 15 Task 12 keeps the stored form of the plan in browser storage (write-plan-store.ts). The stored form holds
// names, ids, content hashes, and the changed names and test values: each text field becomes a hash before and after,
// with its token edits (storedWriteRecord).
//
// The order: the set save of slice 2 with its read-back, then the rules, the ratings (Task 8), the endorsements, and the
// email templates (Task 9). The rating POST checks the names against the last saved set (spec, Core fact 9), so each
// step outside the set comes after the save. Task 13 gives the place of Publish (spec, "The write"):
// - "in-write", for a visible scheme: Publish runs directly after the set save, before the other steps.
// - "separate", for a hidden scheme and for each change that is not a system id change: Publish is the last step, as
//   step 6 of the spec says. The person can leave it out, as in slice 2.
// Each step depends on each step before it, because a failure stops the write. So on a visible scheme each step after
// Publish depends on Publish, and on a hidden scheme no other step depends on Publish.
// The endorsement and email template records of the plan in memory hold the text of each changed field before and
// after, for the proposal. Their stored form holds hashes only. A rating record holds no rating body.
// The notes move last of the steps outside the set (slice 13 Task 29), so a failed save of the set moves no note.

export type WriteOperation = "question-set.save" | "question-set.publish" | "rules.update" | "ratings.replace" | "endorsements.update" | "email-templates.update" | "notes.move";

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
  | { kind: "email-template"; emailTemplateId: number; fields: TextFieldEdit[] }
  // Keys and a hash only. It holds no text of a note.
  | NoteMove;

// api and readBack name the method and the route with the names of their ids. records give the ids.
export type WriteStep = {
  n: number;
  operation: WriteOperation;
  api: string;
  readBack: string;
  records: WriteRecord[];
  dependsOn: number[];
};

// The place of Publish in the write (slice 15 Task 13). See the order above.
export type PublishPlace = "in-write" | "separate";

// renames gives each old system id and its final system id. It is empty for an edit that changes no system id.
export type WritePlan = { schemeId: number; renames: { from: string; to: string }[]; publish: PublishPlace; steps: WriteStep[] };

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
  "notes.move": { api: "PUT /datalookups/{dataLookupId}", readBack: "GET /datalookups/{dataLookupId}" },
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
  noteMoves?: readonly NoteMove[];
  // The default is "separate", the Publish of slice 2.
  publish?: PublishPlace;
};

function ratingRecord({ ratingId, before, after, changes }: RatingEdit): WriteRecord {
  return {
    kind: "rating",
    ratingId,
    schemeId: before.schemeId,
    insurerId: before.insurerId,
    riskGroupId: before.riskGroupId,
    recordType: before.recordType,
    beforeHash: ratingContentHash(before),
    afterHash: ratingContentHash(after),
    changes: changes.map((change) => ({ ...change, slot: { ...change.slot } })),
  };
}

// The plan of a scheme edit with a set save. The rules step is present only when a rule test value changes. The ratings
// step (slice 15 Task 8) is present only when a rating changes. The endorsement step and the email template step are
// present only when a token of that place changes. Each step depends on each step before it.
export function buildWritePlan({ schemeId, renames, ruleEdits, ratingEdits = [], textEdits = [], noteMoves = [], publish = "separate" }: WritePlanInput): WritePlan {
  const outside: [WriteOperation, WriteRecord[]][] = [
    ["rules.update", ruleRecords(ruleEdits)],
    ["ratings.replace", ratingEdits.map(ratingRecord)],
    ["endorsements.update", textRecords(textEdits, "endorsements")],
    ["email-templates.update", textRecords(textEdits, "email-templates")],
    ["notes.move", noteMoves.map((move) => ({ ...move }))],
  ];
  const published: [WriteOperation, WriteRecord[]] = ["question-set.publish", [{ kind: "question-set", schemeId, version: "published" }]];
  const later = outside.filter(([, records]) => records.length > 0);
  const steps = [step(1, "question-set.save", [{ kind: "question-set", schemeId, version: "saved" }], [])];
  for (const [operation, records] of publish === "in-write" ? [published, ...later] : [...later, published]) {
    steps.push(step(steps.length + 1, operation, records, steps.map((item) => item.n)));
  }
  return { schemeId, renames: renames.map(({ from, to }) => ({ from, to })), publish, steps };
}

// The number of the Publish step of the plan. Undefined when the plan has no Publish step.
export function publishStepNumber(plan: Pick<WritePlan, "steps">): number | undefined {
  return plan.steps.find((item) => item.operation === "question-set.publish")?.n;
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

// Slice 15 Task 12: one changed text field in the stored form. It holds a hash of the field before and after, and the
// token edits, never the field text. A step reads the record fresh, checks the hash, and applies the token edits.
export type HashedTextField = { field: TextField; beforeHash: string; afterHash: string; tokens: TokenEdit[] };

// A record in the stored form. Rules and ratings keep their form. The rule test values are short names, and a rating
// record holds ids, hashes, and the changed names only.
export type StoredWriteRecord =
  | Extract<WriteRecord, { kind: "question-set" | "rule" | "rating" | "note" }>
  | { kind: "endorsement"; endorsementLibId: number; fields: HashedTextField[] }
  | { kind: "email-template"; emailTemplateId: number; fields: HashedTextField[] };

export type StoredWriteStep = Omit<WriteStep, "records"> & { records: StoredWriteRecord[] };

function hashedField(field: TextFieldEdit | HashedTextField): HashedTextField {
  const tokens = field.tokens.map(({ at, before, after }) => ({ at, before, after }));
  if ("beforeHash" in field) return { field: field.field, beforeHash: field.beforeHash, afterHash: field.afterHash, tokens };
  return { field: field.field, beforeHash: contentHash(field.before), afterHash: contentHash(field.after), tokens };
}

// The stored form of a record: a copy, with a hash in place of each text field. A stored record gives a copy of itself.
export function storedWriteRecord(record: WriteRecord | StoredWriteRecord): StoredWriteRecord {
  switch (record.kind) {
    case "question-set":
    case "note":
      return { ...record };
    case "rule":
      return { kind: "rule", ruleId: record.ruleId, conditions: record.conditions.map(({ conditionId, before, after }) => ({ conditionId, before, after })) };
    case "rating":
      return { ...record, changes: record.changes.map((change) => ({ ...change, slot: { ...change.slot } })) };
    case "endorsement":
      return { kind: "endorsement", endorsementLibId: record.endorsementLibId, fields: record.fields.map(hashedField) };
    case "email-template":
      return { kind: "email-template", emailTemplateId: record.emailTemplateId, fields: record.fields.map(hashedField) };
  }
}

export function storedWriteStep(step: WriteStep | StoredWriteStep): StoredWriteStep {
  return { n: step.n, operation: step.operation, api: step.api, readBack: step.readBack, records: step.records.map(storedWriteRecord), dependsOn: [...step.dependsOn] };
}

// The text with each token edit applied at its position, in the order of the positions. Undefined when the text does not
// hold the token before at a position, or the edits overlap.
export function applyTokenEdits(text: string, tokens: readonly TokenEdit[]): string | undefined {
  let result = "";
  let from = 0;
  for (const token of [...tokens].sort((a, b) => a.at - b.at)) {
    if (token.at < from || text.slice(token.at, token.at + token.before.length) !== token.before) return undefined;
    result += text.slice(from, token.at) + token.after;
    from = token.at + token.before.length;
  }
  return result + text.slice(from);
}

// Slice 15 Task 12: what a step did to one record. "new names" is a record that had the new names already, so the step
// did not write it. "unknown" is a record that SchemeServe may have written. "differs" is a record that SchemeServe
// wrote, but that does not read back as the plan says.
export type RecordWrite = "written" | "new names" | "not written" | "unknown" | "differs";
export type RecordResult = { id: number; write: RecordWrite };
