import { caseRiskGroupIds, type CaseRead, type MatrixQuestion } from "./case";
import type { RecordField, RecordValue } from "./record-fields";
import { isOnSaveQuestionsStatus } from "../rules/status-groups";

export type { RecordField, RecordValue } from "./record-fields";

// The facts of one case that the rule test reads. The formula evaluator and the condition evaluators read facts only
// through the Facts interface, so a test can give a plain object. The case data stays in memory in this object.
// See "The formula subset" and "domain/rule-test" in docs/specs/done/slice-3-rules-view.md.

// A fact, or the reason that Assist has no single value:
// - missing: the case does not hold it.
// - conflict: the case holds two values, or two readings give two outcomes. Assist does not choose one.
// - not-read: Assist did not read the source of the fact, or cannot read it. reason, when given, says why.
export type Fact<T> =
  | { kind: "known"; value: T }
  | { kind: "missing" }
  | { kind: "conflict" }
  | { kind: "not-read"; reason?: string };

// Matrix fields: [Name_Cover], [Name_Result], [Name_Rate]. Cover is the JSON "value" of the matrix question.
export type MatrixField = "cover" | "result" | "rate";

export interface Facts {
  // The working answer of a question, from /answers or from a Set Answer of an earlier rule.
  answer(questionName: string): Fact<string | null>;
  // One cell of a multi-page or table question. name is "<Parent>_<Child>", as the formula parser gives it for
  // [<Parent>_<Child>_Row#N_Value]. Rows start at 0 (QuoteApi/BLL/MultiRowIterator.cs:112).
  rowAnswer(name: string, row: number): Fact<string | null>;
  // The number of rows that are not deleted, from the answer "<Parent>_RowCount". 0 when the case has no such answer
  // and no other answer of the table. Missing when the case has answers of the table and no count answer.
  rowCount(parent: string): Fact<number>;
  // The indexes of the rows that are not deleted, for the any-row and every-row readings. Empty and missing as for
  // rowCount.
  rowIndexes(parent: string): Fact<number[]>;
  // The value of a question that is not multi-row. A multi-row parent has no value of its own.
  matrixValue(questionName: string, field: MatrixField): Fact<number | null>;
  // The value of one cell of a multi-row question. name is "<Parent>_<Child>", as for rowAnswer.
  matrixRowValue(name: string, row: number, field: MatrixField): Fact<number | null>;
  // [Record.<Field>]: Status comes from the test inputs, except at On Save Questions. Each other field comes from the case record, with the
  // JSON type of its kind (record-fields.ts). Missing when the case record does not hold the field.
  record(field: RecordField): Fact<RecordValue>;
  // [RiskGroup_N.Insurer.Name]: the name of the test insurer, when risk group N is on the case.
  riskGroupInsurerName(riskGroupId: number): Fact<string>;
  // [Record].HasEndorsement("X"): true when the case has an endorsement with identifier X that is not deleted.
  hasEndorsement(identifier: string): Fact<boolean>;
  now(): Date;
}

// The facts and the working state of one run. Set Answer changes the working answer and records the rule.
// Include Endorsement and Remove Endorsement change the working endorsements and record the rule.
export interface WorkingFacts extends Facts {
  setAnswer(questionName: string, value: string | null, ruleId: number): void;
  // The rules that set the answer during this run, in order. Empty when no rule set it.
  answerSetBy(questionName: string): number[];
  // After this call, answer(questionName) is not-read with the reason, until a later setAnswer of the name.
  // The run calls it when an earlier rule may change the answer, and Assist does not know the new value.
  setAnswerUnknown(questionName: string, reason: string): void;
  includeEndorsement(identifier: string, ruleId: number): void;
  removeEndorsement(identifier: string, ruleId: number): void;
  // After this call, hasEndorsement of the identifier is not-read with the reason, until a later include or remove.
  setEndorsementUnknown(identifier: string, reason: string): void;
  // The rules that included or removed the identifier during this run, in order, under either reading of case.
  endorsementChangedBy(identifier: string): number[];
  // After this call, the cover, result, and rate of the question are not-read with the reason. For a multi-row
  // question, the cells of its rows are not-read too. Reading MATRIX_AFTER_ACTIONS.
  setMatrixUnknown(questionName: string, reason: string, ruleId: number): void;
  // After this call, every result value is not-read with the reason. Reading MATRIX_AFTER_ACTIONS.
  setResultsUnknown(reason: string, ruleId: number): void;
  // After this call, each field in fields of each matrix name that matches is not-read with the reason.
  setMatrixUnknownWhere(matches: (name: string) => boolean, fields: readonly MatrixField[], reason: string, ruleId: number): void;
  // The rules that made the matrix field of the name unknown during this run, in order. name is as for matrixValue
  // or matrixRowValue.
  matrixChangedBy(name: string, field: MatrixField): number[];
}

// Tells the caller each fact name that the facts read, for the trace. The run uses it to name the earlier rule that
// changed a fact. answer gets each answer name, also the count and deleted-row names that the row reads use.
export type FactObserver = {
  answer?(name: string): void;
  endorsement?(identifier: string): void;
  matrix?(name: string, field: MatrixField): void;
};

// Why a matrix value is unknown, and the rules that made it unknown.
type MatrixUnknown = { reason: string; ruleIds: number[] };

// An unknown mark for each matrix name that matches, for some fields.
type MatrixUnknownWhere = { matches: (name: string) => boolean; fields: readonly MatrixField[]; mark: MatrixUnknown };

// One change to the working endorsements, in run order.
type EndorsementChange =
  | { identifier: string; kind: "include" | "remove"; ruleId: number }
  | { identifier: string; kind: "unknown"; reason: string };

// The outcome of one reading of case: true or false, null when Assist did not read the endorsements of the case,
// or the reason that an earlier rule makes the outcome unknown.
type EndorsementReading = boolean | null | { reason: string };

export type TestInputs = {
  status: string;
  // The insurer of the test. Null until the person chooses one.
  insurerId: number | null;
  // The name of the test insurer, or null when Assist did not read it.
  insurerName: string | null;
  now: Date;
  // The status that [Record.Status] reads, when it is not the status of the test. The consequences block gives the
  // target status for the rules filed under On Save Questions (reading ON_SAVE_QUESTIONS_ON_STATUS_CHANGE).
  recordStatus?: string;
};

const known = <T,>(value: T): Fact<T> => ({ kind: "known", value });
const MISSING = { kind: "missing" } as const;
const CONFLICT = { kind: "conflict" } as const;
const NOT_READ = { kind: "not-read" } as const;

// One value from a list of candidates: missing for none, conflict for two different values.
function single<T>(values: readonly T[]): Fact<T> {
  if (values.length === 0) return MISSING;
  return values.every((value) => value === values[0]) ? known(values[0]) : CONFLICT;
}

export function rowAnswerName(name: string, row: number): string {
  return `${name}_Row#${row}`;
}

// Core keys a multi-row parent in /matrix by Split("_")[0] and its cell by Split("_")[1] (CA/Models/Matrix.cs:79, :115).
// So Assist can match a cell only when "<Parent>_<Child>" has exactly one "_".
export const MATRIX_ROW_NAME_REASON =
  "The matrix keys a multi-row question by the text before the first underscore, and its cell by the text after it (CasesApi/Models/Matrix.cs:79, :115). Assist cannot find a cell whose name does not have exactly one underscore.";

// The count answer of a table, a whole number from 0. Core stores the count of rows that are not deleted in
// "<Parent>_RowCount", and the count of deleted rows in "<Parent>_DeletedRowCount"
// (QuoteApi/BLL/CaseRecordCreationService.cs:1236-1239, :1436-1445, :1500-1518).
function countFact(fact: Fact<string | null>, name: string): Fact<number> {
  if (fact.kind !== "known") return fact.kind === "not-read" ? fact : fact.kind === "missing" ? MISSING : CONFLICT;
  const text = fact.value?.trim() ?? "";
  if (!/^\d+$/.test(text)) return { kind: "not-read", reason: `The answer ${name} is not a whole number.` };
  return known(Number(text));
}

// Reading MATRIX_OTHER_INSURER, an assumption: a matrix question under another named insurer does not apply to the
// test insurer. A question with insurer 0 applies to every insurer. See src/domain/rules/readings.ts.
function forInsurer(question: MatrixQuestion, insurerId: number | null): boolean {
  return question.insurerId === 0 || insurerId === null || question.insurerId === insurerId;
}

// Build the facts of one run. The function does not change its input. Each call starts from the case again.
export function caseFacts(read: CaseRead, inputs: TestInputs, observer: FactObserver = {}): WorkingFacts {
  // The answers by name. A name can come more than once, for example once for each insurer.
  const answers = new Map<string, (string | null)[]>();
  for (const { questionName, value } of read.answers) {
    const list = answers.get(questionName);
    if (list) list.push(value);
    else answers.set(questionName, [value]);
  }
  const setBy = new Map<string, number[]>();
  // The value is undefined after a later rule sets the answer.
  const unknownAnswers = new Map<string, string | undefined>(read.unread);
  const endorsementChanges: EndorsementChange[] = [];
  const unknownMatrix = new Map<string, MatrixUnknown>();
  const unknownWhere: MatrixUnknownWhere[] = [];
  const riskGroups = new Set(caseRiskGroupIds(read));

  function answer(name: string): Fact<string | null> {
    observer.answer?.(name);
    const reason = unknownAnswers.get(name);
    if (reason !== undefined) return { kind: "not-read", reason };
    return single(answers.get(name) ?? []);
  }

  // One reading of case for hasEndorsement: the endorsements of the case, then each change of this run in order.
  function endorsementReading(matches: (identifier: string) => boolean): EndorsementReading {
    let state: EndorsementReading =
      read.endorsements === null
        ? null
        : read.endorsements.some((item) => !item.deleted && item.identifier !== null && matches(item.identifier));
    for (const change of endorsementChanges) {
      if (!matches(change.identifier)) continue;
      state = change.kind === "unknown" ? { reason: change.reason } : change.kind === "include";
    }
    return state;
  }

  // Two readings of text case (spec open question 23): exact case, and case ignored.
  function sameIdentifier(identifier: string): [(other: string) => boolean, (other: string) => boolean] {
    const lower = identifier.toLowerCase();
    return [(other) => other === identifier, (other) => other.toLowerCase() === lower];
  }

  // The unknown marks that apply to a matrix name: the name, its parent for a cell, and each mark by a match.
  // Reading MATRIX_AFTER_ACTIONS: the parent is the text before the first "_", as Core keys a multi-row question
  // (CA/Models/Matrix.cs:79). So a mark on Stock also marks a question named Stock_Total. This errs toward unknown.
  function matrixMarks(name: string, field: MatrixField): MatrixUnknown[] {
    const parent = name.split("_")[0];
    const marks = [unknownMatrix.get(name), parent === name ? undefined : unknownMatrix.get(parent)];
    for (const where of unknownWhere) {
      if (where.fields.includes(field) && where.matches(name)) marks.push(where.mark);
    }
    return marks.filter((mark): mark is MatrixUnknown => mark !== undefined);
  }

  function matrixUnknown(name: string, field: MatrixField): Fact<number | null> | null {
    observer.matrix?.(name, field);
    const [mark] = matrixMarks(name, field);
    return mark ? { kind: "not-read", reason: mark.reason } : null;
  }

  function markMatrix(mark: MatrixUnknown | undefined, reason: string, ruleId: number): MatrixUnknown {
    if (!mark) return { reason, ruleIds: [ruleId] };
    if (!mark.ruleIds.includes(ruleId)) mark.ruleIds.push(ruleId);
    return mark;
  }

  function matrixQuestions(name: string): MatrixQuestion[] | null {
    if (!read.matrix) return null;
    return read.matrix.riskGroups.flatMap((group) =>
      group.questions.filter((question) => question.name === name && forInsurer(question, inputs.insurerId)),
    );
  }

  // Core writes "<Parent>_RowCount" only when the request holds row answers of the table
  // (QuoteApi/BLL/CaseRecordCreationService.cs:1247, :1498-1520). So a missing count with no answer of the table,
  // and no answer of it that this run set or made unknown, is a table with no rows. An answer of the table is an
  // answer whose name starts with "<Parent>_", with case ignored, as Core matches it (:1243-1244). So a question such
  // as "<Parent>_Total" also counts. Reading ROW_COUNT_MISSING.
  function tableCount(parent: string): Fact<number> {
    const name = `${parent}_RowCount`;
    const count = countFact(answer(name), name);
    if (count.kind !== "missing") return count;
    const prefix = `${parent}_`.toLowerCase();
    const ofTable = (key: string) => key.toLowerCase().startsWith(prefix);
    if (read.answers.some(({ questionName }) => ofTable(questionName))) return MISSING;
    // An earlier rule of this run set an answer of the table, or may set one. The observer gets each name, so the
    // trace names the rule.
    const changed = [...new Set([...setBy.keys(), ...unknownAnswers.keys()])].filter(ofTable).sort();
    if (changed.length === 0) return known(0);
    for (const key of changed) observer.answer?.(key);
    return {
      kind: "not-read",
      reason: `An earlier rule set or may set an answer of ${parent}, and the case has no answer ${name}. So Assist does not know the rows of ${parent}.`,
    };
  }

  return {
    answer,
    rowAnswer: (name, row) => answer(rowAnswerName(name, row)),
    rowCount: tableCount,
    rowIndexes(parent) {
      const count = tableCount(parent);
      if (count.kind !== "known") return count;
      // The platform walks rows 0 to RowCount + DeletedRowCount - 1, and skips each deleted row
      // (QuoteApi/BLL/MultiRowIterator.cs:83-87, :100-115). A row is deleted when its answer
      // "<Parent>_DeletedTableRow_Row#n" is true (CaseRecordCreationService.cs:1312-1321, :1460-1466).
      // With no deleted-row count on the case, no row is deleted. An unknown count stays unknown.
      const deletedFact = answer(`${parent}_DeletedRowCount`);
      const deletedCount = deletedFact.kind === "missing" ? known(0) : countFact(deletedFact, `${parent}_DeletedRowCount`);
      if (deletedCount.kind !== "known") return deletedCount;
      const indexes: number[] = [];
      for (let row = 0; row < count.value + deletedCount.value; row += 1) {
        const deleted = answer(rowAnswerName(`${parent}_DeletedTableRow`, row));
        if (deleted.kind === "conflict") return CONFLICT;
        if (deleted.kind === "known" && deleted.value?.trim().toLowerCase() === "true") continue;
        indexes.push(row);
      }
      return known(indexes);
    },
    matrixValue(name, field) {
      const unknown = matrixUnknown(name, field);
      if (unknown) return unknown;
      const questions = matrixQuestions(name);
      if (questions === null) return NOT_READ;
      return single(questions.filter((question) => question.rows.length === 0).map((question) => question[field]));
    },
    matrixRowValue(name, row, field) {
      const unknown = matrixUnknown(name, field);
      if (unknown) return unknown;
      if (!read.matrix) return NOT_READ;
      const parts = name.split("_");
      if (parts.length !== 2) return { kind: "not-read", reason: MATRIX_ROW_NAME_REASON };
      const [parent, child] = parts;
      const questions = (matrixQuestions(parent) ?? []).filter((question) => question.rows.length > 0);
      const cells = questions.flatMap((question) =>
        question.rows.filter((item) => item.rowIndex === row).flatMap((item) => item.questions.filter((cell) => cell.name === child)),
      );
      return single(cells.map((cell) => cell[field]));
    },
    record(field) {
      // Reading ON_SAVE_QUESTIONS_TESTED: On Save Questions is not a case status, so the case keeps its own status.
      // Reading ON_SAVE_QUESTIONS_ON_STATUS_CHANGE: the consequences block gives the target status as recordStatus.
      const status = inputs.recordStatus ?? (isOnSaveQuestionsStatus(inputs.status) ? undefined : inputs.status);
      const value = field === "Status" && status !== undefined ? status : read.record.values[field];
      return value === null || value === undefined ? MISSING : known(value);
    },
    riskGroupInsurerName(riskGroupId) {
      if (!riskGroups.has(riskGroupId)) return MISSING;
      return inputs.insurerName === null ? NOT_READ : known(inputs.insurerName);
    },
    hasEndorsement(identifier) {
      observer.endorsement?.(identifier);
      // When the two readings of case give two outcomes, the fact is a conflict. Assist never chooses one reading.
      const [exact, ignored] = sameIdentifier(identifier).map(endorsementReading);
      if (typeof exact === "object" && exact !== null) return { kind: "not-read", reason: exact.reason };
      if (typeof ignored === "object" && ignored !== null) return { kind: "not-read", reason: ignored.reason };
      if (exact === null || ignored === null) return NOT_READ;
      return exact === ignored ? known(exact) : CONFLICT;
    },
    now: () => inputs.now,
    setAnswer(name, value, ruleId) {
      answers.set(name, [value]);
      unknownAnswers.set(name, undefined);
      const list = setBy.get(name);
      if (list) list.push(ruleId);
      else setBy.set(name, [ruleId]);
    },
    answerSetBy: (name) => [...(setBy.get(name) ?? [])],
    setAnswerUnknown(name, reason) {
      unknownAnswers.set(name, reason);
    },
    includeEndorsement(identifier, ruleId) {
      endorsementChanges.push({ identifier, kind: "include", ruleId });
    },
    removeEndorsement(identifier, ruleId) {
      endorsementChanges.push({ identifier, kind: "remove", ruleId });
    },
    setEndorsementUnknown(identifier, reason) {
      endorsementChanges.push({ identifier, kind: "unknown", reason });
    },
    endorsementChangedBy(identifier) {
      // A change that matches with exact case also matches with case ignored.
      const [, ignored] = sameIdentifier(identifier);
      return endorsementChanges.flatMap((change) => (change.kind !== "unknown" && ignored(change.identifier) ? [change.ruleId] : []));
    },
    setMatrixUnknown(name, reason, ruleId) {
      unknownMatrix.set(name, markMatrix(unknownMatrix.get(name), reason, ruleId));
    },
    setResultsUnknown(reason, ruleId) {
      unknownWhere.push({ matches: () => true, fields: ["result"], mark: { reason, ruleIds: [ruleId] } });
    },
    setMatrixUnknownWhere(matches, fields, reason, ruleId) {
      unknownWhere.push({ matches, fields, mark: { reason, ruleIds: [ruleId] } });
    },
    matrixChangedBy: (name, field) => [...new Set(matrixMarks(name, field).flatMap((mark) => mark.ruleIds))],
  };
}
