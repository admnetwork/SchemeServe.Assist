import { caseRiskGroupIds, type CaseRead, type MatrixQuestion } from "./case";

// The facts of one case that the rule test reads. The formula evaluator and the condition evaluators read facts only
// through the Facts interface, so a test can give a plain object. The case data stays in memory in this object.
// See "The formula subset" and "domain/rule-test" in docs/specs/doing/slice-3-rules-view.md.

// A fact, or the reason that Assist has no single value:
// - missing: the case does not hold it.
// - conflict: the case holds two values, or two readings give two outcomes. Assist does not choose one.
// - not-read: Assist did not read the source of the fact.
export type Fact<T> = { kind: "known"; value: T } | { kind: "missing" } | { kind: "conflict" } | { kind: "not-read" };

// Matrix fields: [Name_Cover], [Name_Result], [Name_Rate]. Cover is the JSON "value" of the matrix question.
export type MatrixField = "cover" | "result" | "rate";

// Record fields: [Record.Type], [Record.Status], [Record.InceptionDate], and the expiry date.
export type RecordField = "Type" | "Status" | "InceptionDate" | "ExpiryDate";

export interface Facts {
  // The working answer of a question, from /answers or from a Set Answer of an earlier rule.
  answer(questionName: string): Fact<string | null>;
  // One cell of a multi-page or table question. row starts at 1, as in "_Row#1".
  rowAnswer(parent: string, child: string, row: number): Fact<string | null>;
  // The number of rows of a multi-page or table question. A question with no row has 0.
  rowCount(parent: string): Fact<number>;
  matrixValue(questionName: string, field: MatrixField): Fact<number | null>;
  matrixRowValue(parent: string, child: string, row: number, field: MatrixField): Fact<number | null>;
  // Type and dates come from the case record. Status comes from the test inputs.
  record(field: RecordField): Fact<string>;
  // [RiskGroup_N.Insurer.Name]: the name of the test insurer, when risk group N is on the case.
  riskGroupInsurerName(riskGroupId: number): Fact<string>;
  // [Record].HasEndorsement("X"): true when the case has an endorsement with identifier X that is not deleted.
  hasEndorsement(identifier: string): Fact<boolean>;
  now(): Date;
}

// The facts and the working state of one run. Set Answer changes the working answer and records the rule.
export interface WorkingFacts extends Facts {
  setAnswer(questionName: string, value: string | null, ruleId: number): void;
  // The rules that set the answer during this run, in order. Empty when no rule set it.
  answerSetBy(questionName: string): number[];
}

export type TestInputs = {
  status: string;
  // The insurer of the test. Null until the person chooses one.
  insurerId: number | null;
  // The name of the test insurer, or null when Assist did not read it.
  insurerName: string | null;
  now: Date;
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

export function rowAnswerName(parent: string, child: string, row: number): string {
  return `${parent}_${child}_Row#${row}`;
}

// Reading MATRIX_OTHER_INSURER, an assumption: a matrix question under another named insurer does not apply to the
// test insurer. A question with insurer 0 applies to every insurer. See src/domain/rules/readings.ts.
function forInsurer(question: MatrixQuestion, insurerId: number | null): boolean {
  return question.insurerId === 0 || insurerId === null || question.insurerId === insurerId;
}

// Build the facts of one run. The function does not change its input. Each call starts from the case again.
export function caseFacts(read: CaseRead, inputs: TestInputs): WorkingFacts {
  // The answers by name. A name can come more than once, for example once for each insurer.
  const answers = new Map<string, (string | null)[]>();
  for (const { questionName, value } of read.answers) {
    const list = answers.get(questionName);
    if (list) list.push(value);
    else answers.set(questionName, [value]);
  }
  const setBy = new Map<string, number[]>();
  const riskGroups = new Set(caseRiskGroupIds(read));

  function answer(name: string): Fact<string | null> {
    return single(answers.get(name) ?? []);
  }

  function matrixQuestions(name: string): MatrixQuestion[] | null {
    if (!read.matrix) return null;
    return read.matrix.riskGroups.flatMap((group) =>
      group.questions.filter((question) => question.name === name && forInsurer(question, inputs.insurerId)),
    );
  }

  return {
    answer,
    rowAnswer: (parent, child, row) => answer(rowAnswerName(parent, child, row)),
    rowCount(parent) {
      const prefix = `${parent}_`;
      const rows = new Set<number>();
      for (const name of answers.keys()) {
        if (!name.startsWith(prefix)) continue;
        const match = /_Row#(\d+)$/.exec(name);
        if (match) rows.add(Number(match[1]));
      }
      return known(rows.size);
    },
    matrixValue(name, field) {
      const questions = matrixQuestions(name);
      if (questions === null) return NOT_READ;
      return single(questions.map((question) => question[field]));
    },
    matrixRowValue(parent, child, row, field) {
      const questions = matrixQuestions(parent);
      if (questions === null) return NOT_READ;
      const cells = questions.flatMap((question) =>
        question.rows.filter((item) => item.rowIndex === row).flatMap((item) => item.questions.filter((cell) => cell.name === child)),
      );
      return single(cells.map((cell) => cell[field]));
    },
    record(field) {
      const value =
        field === "Status"
          ? inputs.status
          : field === "Type"
            ? read.record.type
            : field === "InceptionDate"
              ? read.record.inceptionDate
              : read.record.expiryDate;
      return value === null ? MISSING : known(value);
    },
    riskGroupInsurerName(riskGroupId) {
      if (!riskGroups.has(riskGroupId)) return MISSING;
      return inputs.insurerName === null ? NOT_READ : known(inputs.insurerName);
    },
    hasEndorsement(identifier) {
      if (read.endorsements === null) return NOT_READ;
      const current = read.endorsements.filter((item) => !item.deleted && item.identifier !== null);
      // Two readings of text case (spec open question 23): exact case, and case ignored.
      // When they give two outcomes, the fact is a conflict. Assist never chooses one reading.
      const exact = current.some((item) => item.identifier === identifier);
      const lower = identifier.toLowerCase();
      const ignored = current.some((item) => item.identifier?.toLowerCase() === lower);
      return exact === ignored ? known(exact) : CONFLICT;
    },
    now: () => inputs.now,
    setAnswer(name, value, ruleId) {
      answers.set(name, [value]);
      const list = setBy.get(name);
      if (list) list.push(ruleId);
      else setBy.set(name, [ruleId]);
    },
    answerSetBy: (name) => [...(setBy.get(name) ?? [])],
  };
}
