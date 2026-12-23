import type { ActurisBuild } from "./acturis-build";
import { countParts, coverageOf, type Coverage, type PartCount, type UnitRecord } from "./coverage";
import { triggerCoverage, triggerIds } from "./triggers";
import { rowAccount, unitId, type ActurisSource, type QuestionUnit, type UnitSheet } from "./units";

// The coverage of a whole Acturis build (slice 11 Task 14): the questions, the answer rows of the lookups, and the
// triggers, each with its own counts. The build view (Task 15) and the choices view (Task 25) show it.
//
// A row that the reader refused is a failed unit of the questions. The read gives no triggers for such a row, so only the
// failed unit shows that triggers can be missing. It blocks the import.

export type CoverageKind = "question" | "answer" | "trigger";

// The place and the text of a source unit, for a view.
type SourceUnit = {
  kind: CoverageKind;
  unitId: string;
  // The first row of the unit. For a trigger, it is the row of its question.
  sheet: UnitSheet;
  row: number;
  // Empty when the read does not know the place of the part. part is then the name in the row, which can be empty.
  partPath: string[];
  part: string;
  // Empty for a row with no question.
  question: string;
  // The text of the answer or of the trigger. A question has none.
  text?: string;
};

// A unit that is not built or failed.
export type OpenUnit = SourceUnit & Pick<UnitRecord, "state" | "reason">;

export type KindCoverage = Coverage & { parts: PartCount[] };

export type ActurisCoverage = {
  // One unit for each question row, and one for each group of answer rows that match no question row.
  questions: KindCoverage;
  // The answer rows of the questions on a lookup. The answers of another question have no unit of their own.
  answers: KindCoverage;
  triggers: KindCoverage;
  // Each open unit of the three kinds, in the order of the source. The answer rows and the triggers of a question come
  // after it. The answer rows that match no question row come last.
  open: OpenUnit[];
  // The answer to "does coverage block the import". Each failed unit and each error blocks. A unit that is not built with
  // a reason does not. The reasons are texts for the person, and equal reasons are one text with a count.
  importBlock: { blocked: boolean; reasons: string[] };
};

const NOUNS: Readonly<Record<CoverageKind, readonly [string, string]>> = {
  question: ["unit", "units"],
  answer: ["answer row", "answer rows"],
  trigger: ["trigger", "triggers"],
};

// Give it the units of the source that made the build.
export function acturisCoverage(source: ActurisSource, build: Pick<ActurisBuild, "records" | "answers" | "lookups" | "triggers">): ActurisCoverage {
  const units = sourceUnits(source, new Set(build.lookups.flatMap((lookup) => lookup.unitIds)));
  const idsOf = (kind: CoverageKind) => units.filter((unit) => unit.kind === kind).map((unit) => unit.unitId);
  // The refused rows come first, because coverageOf keeps the first record of a unit.
  const refused = source.failed.map(({ id, reason }): UnitRecord => ({ unitId: id, state: "failed", reason }));
  const questions = withParts(coverageOf(idsOf("question"), [...refused, ...build.records]), "question", units);
  const answers = withParts(coverageOf(idsOf("answer"), build.answers), "answer", units);
  const triggers = withParts(triggerCoverage(source.units, build.triggers), "trigger", units);

  const openRecords = { question: openById(questions), answer: openById(answers), trigger: openById(triggers) };
  const open = units.flatMap((unit): OpenUnit[] => {
    const record = openRecords[unit.kind].get(unit.unitId);
    return record === undefined ? [] : [{ ...unit, state: record.state, reason: record.reason }];
  });
  // The account proves that the units hold each row of the sheets. coverageOf proves that each unit has a state.
  const errors = [...rowAccount(source).problems, ...questions.errors, ...answers.errors, ...triggers.errors];
  const reasons = [...failedReasons(open), ...errors];
  return { questions, answers, triggers, open, importBlock: { blocked: reasons.length > 0, reasons } };
}

function withParts(coverage: Coverage, kind: CoverageKind, units: readonly SourceUnit[]): KindCoverage {
  const paths = new Map(units.filter((unit) => unit.kind === kind).map((unit) => [unit.unitId, unit.partPath]));
  return { ...coverage, parts: countParts(coverage.units, (record) => paths.get(record.unitId) ?? []) };
}

function openById(coverage: Coverage): Map<string, UnitRecord> {
  return new Map(coverage.open.map((record) => [record.unitId, record]));
}

// Each different reason of the failed units of a kind, with the count of the units. The kinds are in the order of NOUNS.
function failedReasons(open: readonly OpenUnit[]): string[] {
  return (Object.keys(NOUNS) as CoverageKind[]).flatMap((kind) => {
    const counts = new Map<string, number>();
    for (const unit of open) if (unit.kind === kind && unit.state === "failed") counts.set(unit.reason ?? "", (counts.get(unit.reason ?? "") ?? 0) + 1);
    return [...counts].map(([reason, count]) => `${count} ${NOUNS[kind][count === 1 ? 0 : 1]} failed: ${reason}`);
  });
}

// Every unit of the source, in the order of the source.
function sourceUnits(source: ActurisSource, onLookup: ReadonlySet<string>): SourceUnit[] {
  const read = source.units.map((unit) => ({ sheet: "risk-capture" as const, row: unit.row, units: unitsOf(unit, onLookup.has(unit.id)) }));
  const refused = source.failed.map(({ id, sheet, questionRow, answerRows, partPath, part, question }) => {
    const row = questionRow ?? answerRows[0];
    return { sheet, row, units: [{ kind: "question", unitId: id, sheet, row, partPath, part, question } satisfies SourceUnit] };
  });
  const sheetOrder = (sheet: UnitSheet) => (sheet === "risk-capture" ? 0 : 1);
  return [...read, ...refused].sort((a, b) => sheetOrder(a.sheet) - sheetOrder(b.sheet) || a.row - b.row).flatMap((item) => item.units);
}

// A question, its answer rows when it uses a lookup, and its triggers.
function unitsOf(unit: QuestionUnit, onLookup: boolean): SourceUnit[] {
  const place = { partPath: unit.partPath, part: unit.partPath[unit.partPath.length - 1] ?? "", question: unit.question };
  const own = { sheet: "risk-capture", row: unit.row, ...place } as const;
  const answerRows = onLookup ? unit.answerRows : [];
  return [
    { kind: "question", unitId: unit.id, ...own },
    ...answerRows.map(({ row, answer }): SourceUnit => ({ kind: "answer", unitId: unitId("with-answers", row), sheet: "with-answers", row, ...place, text: answer.trim() })),
    ...triggerIds(unit).map((id, index): SourceUnit => ({ kind: "trigger", unitId: id, ...own, text: unit.triggers[index] })),
  ];
}
