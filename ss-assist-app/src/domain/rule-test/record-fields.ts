// The fields of the case record that GET /cases/caserecords/{id} returns, by their [Record.<Field>] name.
// This table is the one place that maps a Record field to its JSON key, its kind, and its words.
// Source: ../SchemeServe.Core at 247c7db46, SchemeServe.CasesApi/Models/CaseRecord.cs. Core writes the JSON in
// camelCase. AccountId and SharedToMasterAccountId are JsonIgnore (:115-116), so they are not fields here.
// Core leaves RenewalDueDate and the ModifiedLast and Deleted fields out when they hold the default value (:82-113).
//
// The kinds:
// - "date": a DateTime. The value is the JSON text.
// - "number": an int or a decimal. The value is the JSON number.
// - "text": a string.
// - "boolean": a bool.
// - "list": a list. A formula cannot read one value from it.
export type RecordFieldKind = "date" | "number" | "text" | "boolean" | "list";

type FieldDefinition = { json: string; kind: RecordFieldKind; words: string };

const FIELDS = {
  // CaseRecordBase (:14-21).
  LCID: { json: "lcid", kind: "number", words: "LCID" },
  Status: { json: "status", kind: "text", words: "status" },
  Type: { json: "type", kind: "text", words: "type" },
  InceptionDate: { json: "inceptionDate", kind: "date", words: "inception date" },
  ExpiryDate: { json: "expiryDate", kind: "date", words: "expiry date" },
  // CaseRecordInput (:23-32).
  QuestionSetId: { json: "questionSetId", kind: "number", words: "question set id" },
  CaseId: { json: "caseId", kind: "number", words: "case id" },
  CaseRecordRiskGroups: { json: "caseRecordRiskGroups", kind: "list", words: "risk groups" },
  Tags: { json: "tags", kind: "list", words: "tags" },
  // CaseRecord (:69-117).
  CaseRecordId: { json: "caseRecordId", kind: "number", words: "case record id" },
  ClientId: { json: "clientId", kind: "number", words: "client id" },
  SchemeId: { json: "schemeId", kind: "number", words: "scheme id" },
  AgentId: { json: "agentId", kind: "number", words: "agent id" },
  MasterAccountId: { json: "masterAccountId", kind: "number", words: "master account id" },
  SchemeSiteId: { json: "schemeSiteId", kind: "number", words: "scheme site id" },
  Referred: { json: "referred", kind: "boolean", words: "referred value" },
  RenewalDueDate: { json: "renewalDueDate", kind: "date", words: "renewal due date" },
  TotalPremiumNet: { json: "totalPremiumNet", kind: "number", words: "total premium net" },
  Tax: { json: "tax", kind: "number", words: "tax" },
  PolicyFee: { json: "policyFee", kind: "number", words: "policy fee" },
  TotalPremium: { json: "totalPremium", kind: "number", words: "total premium" },
  CommissionToAgent: { json: "commissionToAgent", kind: "number", words: "commission to agent" },
  CommissionFromInsurer: { json: "commissionFromInsurer", kind: "number", words: "commission from insurer" },
  CreatedByIp: { json: "createdByIp", kind: "text", words: "created by IP" },
  CreatedById: { json: "createdById", kind: "number", words: "created by id" },
  CreatedDate: { json: "createdDate", kind: "date", words: "created date" },
  ModifiedLastByIp: { json: "modifiedLastByIp", kind: "text", words: "modified last by IP" },
  ModifiedLastById: { json: "modifiedLastById", kind: "number", words: "modified last by id" },
  ModifiedLastDate: { json: "modifiedLastDate", kind: "date", words: "modified last date" },
  DeletedByIp: { json: "deletedByIp", kind: "text", words: "deleted by IP" },
  DeletedById: { json: "deletedById", kind: "number", words: "deleted by id" },
  DeletedDate: { json: "deletedDate", kind: "date", words: "deleted date" },
} as const satisfies Record<string, FieldDefinition>;

export type RecordField = keyof typeof FIELDS;

export const RECORD_FIELDS: Readonly<Record<RecordField, FieldDefinition>> = FIELDS;

// A Map, so that a name of the JavaScript object prototype, such as constructor, is not a field.
const BY_NAME: ReadonlyMap<string, FieldDefinition> = new Map(Object.entries(FIELDS));

// True when name is a field of the case record, with exact case.
export function isRecordField(name: string): name is RecordField {
  return BY_NAME.has(name);
}

// One value of a field that is not a list.
export type RecordValue = string | number | boolean;

export type RecordValues = Partial<Record<RecordField, RecordValue>>;

// The value of a field when it has the JSON type of its kind. Otherwise undefined.
function fieldValue(value: unknown, kind: RecordFieldKind): RecordValue | undefined {
  switch (kind) {
    case "date":
    case "text":
      return typeof value === "string" ? value : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "list":
      return undefined;
  }
}

// The value of each field that is not a list, from the JSON of the case record. A field that the record does not
// hold, or that holds a value of another kind, is left out.
export function readRecordValues(data: Readonly<Record<string, unknown>>): RecordValues {
  const values: RecordValues = {};
  for (const [field, definition] of BY_NAME) {
    const value = fieldValue(data[definition.json], definition.kind);
    if (value !== undefined) values[field as RecordField] = value;
  }
  return values;
}
