// The fields of the case record that GET /cases/caserecords/{id} returns, by their [Record.<Field>] name.
// This table is the one place that maps a Record field to its JSON key, its kind, and its words.
// The words are a noun phrase for the formula words, such as "the record's inception date".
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
  LCID: { json: "lcid", kind: "number", words: "the record's LCID" },
  Status: { json: "status", kind: "text", words: "the record's status" },
  Type: { json: "type", kind: "text", words: "the record's type" },
  InceptionDate: { json: "inceptionDate", kind: "date", words: "the record's inception date" },
  ExpiryDate: { json: "expiryDate", kind: "date", words: "the record's expiry date" },
  // CaseRecordInput (:23-32).
  QuestionSetId: { json: "questionSetId", kind: "number", words: "the record's question set id" },
  CaseId: { json: "caseId", kind: "number", words: "the record's case id" },
  CaseRecordRiskGroups: { json: "caseRecordRiskGroups", kind: "list", words: "the record's risk groups" },
  Tags: { json: "tags", kind: "list", words: "the record's tags" },
  // CaseRecord (:69-117).
  CaseRecordId: { json: "caseRecordId", kind: "number", words: "the record's case record id" },
  ClientId: { json: "clientId", kind: "number", words: "the record's client id" },
  SchemeId: { json: "schemeId", kind: "number", words: "the record's scheme id" },
  AgentId: { json: "agentId", kind: "number", words: "the record's agent id" },
  MasterAccountId: { json: "masterAccountId", kind: "number", words: "the record's master account id" },
  SchemeSiteId: { json: "schemeSiteId", kind: "number", words: "the record's scheme site id" },
  Referred: { json: "referred", kind: "boolean", words: "the record's referred value" },
  RenewalDueDate: { json: "renewalDueDate", kind: "date", words: "the record's renewal due date" },
  TotalPremiumNet: { json: "totalPremiumNet", kind: "number", words: "the record's total premium net" },
  Tax: { json: "tax", kind: "number", words: "the record's tax" },
  PolicyFee: { json: "policyFee", kind: "number", words: "the record's policy fee" },
  TotalPremium: { json: "totalPremium", kind: "number", words: "the record's total premium" },
  CommissionToAgent: { json: "commissionToAgent", kind: "number", words: "the record's commission to agent" },
  CommissionFromInsurer: { json: "commissionFromInsurer", kind: "number", words: "the record's commission from insurer" },
  CreatedByIp: { json: "createdByIp", kind: "text", words: "the IP address that created the record" },
  CreatedById: { json: "createdById", kind: "number", words: "the id of the user who created the record" },
  CreatedDate: { json: "createdDate", kind: "date", words: "the record's created date" },
  ModifiedLastByIp: { json: "modifiedLastByIp", kind: "text", words: "the IP address that last modified the record" },
  ModifiedLastById: { json: "modifiedLastById", kind: "number", words: "the id of the user who last modified the record" },
  ModifiedLastDate: { json: "modifiedLastDate", kind: "date", words: "the record's last modified date" },
  DeletedByIp: { json: "deletedByIp", kind: "text", words: "the IP address that deleted the record" },
  DeletedById: { json: "deletedById", kind: "number", words: "the id of the user who deleted the record" },
  DeletedDate: { json: "deletedDate", kind: "date", words: "the record's deleted date" },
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
