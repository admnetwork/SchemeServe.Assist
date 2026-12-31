import { readRecordValues, RECORD_FIELDS, type RecordValues } from "./record-fields";

// The parts of one case that the rule test reads. Source: ../SchemeServe.Core at 247c7db46. CA is SchemeServe.CasesApi.
// Each type keeps only the fields that the test needs. The values stay in memory. Nothing here goes to browser storage.

// GET /cases/caserecords/{id} (BaseApi/Controllers/CrudController.cs:47-72, CA/Models/CaseRecord.cs:14-32, :69-117).
// The record has no insurer field.
export type CaseRecord = {
  caseRecordId: number;
  schemeId: number;
  // The risk groups of caseRecordRiskGroups (CA/Models/CaseRecord.cs:30, CaseRecordRiskGroup.cs:8-11).
  riskGroupIds: number[];
  // Each scalar field of the case record, by its [Record.<Field>] name, in memory only (record-fields.ts).
  // The status, the type, the dates, and the referral come from here only, through recordText and isReferred.
  values: RecordValues;
};

// The text of a text or date field of the record, or null when the record does not hold a text.
export function recordText(record: CaseRecord, field: "Status" | "Type" | "InceptionDate" | "ExpiryDate"): string | null {
  const value = record.values[field];
  return typeof value === "string" ? value : null;
}

// True when the case has a referral that is not deleted (CA/Models/CaseRecord.cs:64-66, :79).
// The rule test needs it for an email action without "(Even if Referred)". A value that is not true is false.
export function isReferred(record: CaseRecord): boolean {
  return record.values.Referred === true;
}

// One row of GET /cases/caserecords/{id}/answers (CA/Controllers/CaseRecordsController.cs:54-74, CA/Models/Answer.cs:8-44).
// A multi-page or table answer comes as one row for each cell, named <Parent>_<Child>_Row#<n>. Rows start at 0
// (QuoteApi/BLL/MultiRowIterator.cs:112).
export type CaseAnswer = { questionName: string; value: string | null };

// A question of GET /cases/caserecords/{id}/matrix (CA/Models/MatrixQuestions.cs:13-27, :76-102).
// cover is the JSON "value". insurerId is 0 when Core leaves it out (DefaultValueHandling.Ignore, :95-96).
// rows is empty for a question that is not multi-row.
export type MatrixQuestion = {
  name: string;
  insurerId: number;
  cover: number | null;
  result: number | null;
  rate: number | null;
  rows: MatrixRow[];
};

// A row of a multi-row question (CA/Models/MatrixQuestions.cs:61-74). Its questions have the child names.
export type MatrixRow = { rowIndex: number; questions: MatrixQuestion[] };

// CA/Models/MatrixRiskGroup.cs:10-14, :29-51. The risk groups of the case, with the insurer of each.
export type MatrixRiskGroup = { riskGroupId: number; insurerId: number; questions: MatrixQuestion[] };

// CA/Models/Matrix.cs:151-153. Core leaves risk group 0 out of riskGroups.
export type CaseMatrix = { riskGroups: MatrixRiskGroup[] };

// One item of GET /cases/caserecords/{id}/endorsements (CA/Models/Endorsement.cs:8-50).
// endorsementId is the id of the row on the case (CA/BLL/CaseRecordsTranslationService.cs:65-69).
// Core does not filter deleted rows (CA/DAL/CaseRecordsDb.cs:95-119). A row with a deletedDate is deleted.
export type CaseEndorsement = { endorsementId: number; identifier: string | null; deleted: boolean };

// What one open of a case read. A null part was not read.
export type CaseRead = {
  record: CaseRecord;
  answers: CaseAnswer[];
  matrix: CaseMatrix | null;
  endorsements: CaseEndorsement[] | null;
  // The answers that the case holds and that the rule test must not read, by name, each with the reason.
  unread?: ReadonlyMap<string, string>;
};

// The largest value of a C# int. Core binds an id of a route to an int.
const MAX_ID = 2_147_483_647;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_ID;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// The record, or undefined when it has no valid case record id or scheme id.
// The JSON keys come from RECORD_FIELDS only.
export function parseCaseRecord(data: unknown): CaseRecord | undefined {
  if (!isObject(data)) return undefined;
  const values = readRecordValues(data);
  const { CaseRecordId: caseRecordId, SchemeId: schemeId } = values;
  if (!isId(caseRecordId) || !isId(schemeId)) return undefined;
  const list = data[RECORD_FIELDS.CaseRecordRiskGroups.json];
  const groups = Array.isArray(list) ? list : [];
  const riskGroupIds = [
    ...new Set(groups.flatMap((group) => (isObject(group) && isId(group.riskGroupId) ? [group.riskGroupId] : []))),
  ];
  return { caseRecordId, schemeId, riskGroupIds, values };
}

// The answers, and the count of items with no text question name. Undefined when the data is not a list.
export function parseAnswers(data: unknown): { answers: CaseAnswer[]; unread: number } | undefined {
  if (!Array.isArray(data)) return undefined;
  const answers: CaseAnswer[] = [];
  let unread = 0;
  for (const item of data) {
    if (!isObject(item) || typeof item.questionName !== "string" || item.questionName === "") {
      unread += 1;
      continue;
    }
    answers.push({ questionName: item.questionName, value: text(item.value) });
  }
  return { answers, unread };
}

// Core names the parent of a multi-row question with the full name of its first cell, such as "Stock_Value_Row#1",
// and keys it by the part before the first "_" (CA/Models/Matrix.cs:77-92). Assist uses that key as the name.
function toMatrixQuestion(value: unknown): MatrixQuestion | undefined {
  if (!isObject(value) || typeof value.name !== "string") return undefined;
  const rows: MatrixRow[] = [];
  if (Array.isArray(value.rows)) {
    for (const row of value.rows) {
      if (!isObject(row) || !isInteger(row.rowIndex) || !Array.isArray(row.questions)) return undefined;
      const questions: MatrixQuestion[] = [];
      for (const cell of row.questions) {
        const question = toMatrixQuestion(cell);
        if (!question) return undefined;
        questions.push(question);
      }
      rows.push({ rowIndex: row.rowIndex, questions });
    }
  }
  return {
    name: Array.isArray(value.rows) ? value.name.split("_")[0] : value.name,
    insurerId: isInteger(value.insurerId) ? value.insurerId : 0,
    cover: numberOrNull(value.value),
    result: numberOrNull(value.result),
    rate: numberOrNull(value.rate),
    rows,
  };
}

// The matrix, or undefined when its risk groups do not have the shape that Core sends.
export function parseMatrix(data: unknown): CaseMatrix | undefined {
  if (!isObject(data) || !Array.isArray(data.riskGroups)) return undefined;
  const riskGroups: MatrixRiskGroup[] = [];
  for (const group of data.riskGroups) {
    if (!isObject(group) || !isInteger(group.riskGroupId) || !isInteger(group.insurerId)) return undefined;
    const list = Array.isArray(group.questions) ? group.questions : [];
    const questions: MatrixQuestion[] = [];
    for (const item of list) {
      const question = toMatrixQuestion(item);
      if (!question) return undefined;
      questions.push(question);
    }
    riskGroups.push({ riskGroupId: group.riskGroupId, insurerId: group.insurerId, questions });
  }
  return { riskGroups };
}

// One case endorsement, or undefined when it has no valid id.
export function toCaseEndorsement(value: unknown): CaseEndorsement | undefined {
  if (!isObject(value) || !isId(value.endorsementId)) return undefined;
  if (value.identifier !== undefined && value.identifier !== null && typeof value.identifier !== "string") return undefined;
  return {
    endorsementId: value.endorsementId,
    identifier: text(value.identifier),
    deleted: typeof value.deletedDate === "string" && value.deletedDate !== "",
  };
}

// The named insurers of the case's risk groups in /matrix, without repeats. Insurer 0 is not a named insurer.
export function matrixInsurerIds(matrix: CaseMatrix): number[] {
  return [...new Set(matrix.riskGroups.map((group) => group.insurerId).filter((id) => id > 0))];
}

// The risk groups on the case: those of the record and those of the matrix.
export function caseRiskGroupIds(read: Pick<CaseRead, "record" | "matrix">): number[] {
  const fromMatrix = read.matrix ? read.matrix.riskGroups.map((group) => group.riskGroupId) : [];
  return [...new Set([...read.record.riskGroupIds, ...fromMatrix])];
}
