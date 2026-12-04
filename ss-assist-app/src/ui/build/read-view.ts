import { readActurisWorkbook } from "../../domain/build/acturis-read";
import type { ActurisSource, AnswerType, QuestionUnit } from "../../domain/build/units";
import { readWorkbook } from "../../domain/build/xlsx";

// The model of the read view of an Acturis workbook (slice 11 Task 7). Pure code. The read runs in the browser and
// makes no request.

// One part of the workbook, with the parts that it holds.
// - repeats: each distinct pair of repeat limits of the rows of the part, in row order. Empty when no row names the
//   part as its own part, only as a part above.
// - questions: the units of the part that have a question. A part-header unit (question "") is not a question.
export type PartNode = {
  name: string;
  depth: number;
  repeats: { min: number; max: number }[];
  questions: QuestionUnit[];
  children: PartNode[];
};

// The parts of the units as a tree, in the order of the rows. A part path that occurs again later joins its first node.
export function partTree(units: readonly QuestionUnit[]): PartNode[] {
  const roots: PartNode[] = [];
  for (const unit of units) {
    let level = roots;
    let node: PartNode | undefined;
    unit.partPath.forEach((name, depth) => {
      node = level.find((candidate) => candidate.name === name);
      if (node === undefined) {
        node = { name, depth, repeats: [], questions: [], children: [] };
        level.push(node);
      }
      level = node.children;
    });
    if (node === undefined) continue;
    const { min, max } = unit.repeat;
    if (!node.repeats.some((repeat) => repeat.min === min && repeat.max === max)) node.repeats.push({ min, max });
    if (unit.question !== "") node.questions.push(unit);
  }
  return roots;
}

// The count of each answer type of the questions, in the order of first use. null is a row with no type.
export function typeCounts(questions: readonly QuestionUnit[]): { type: AnswerType | null; count: number }[] {
  const counts = new Map<AnswerType | null, number>();
  for (const question of questions) counts.set(question.answerType, (counts.get(question.answerType) ?? 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count }));
}

export function repeatText(repeat: { min: number; max: number }): string {
  return `${repeat.min} to ${repeat.max}`;
}

export type SourceRead = { ok: true; source: ActurisSource } | { ok: false; reason: string };

// The read of the bytes of a workbook into source units. A refusal gives its reason.
export function readSourceBytes(bytes: Uint8Array): SourceRead {
  const workbook = readWorkbook(bytes);
  if (!workbook.ok) return { ok: false, reason: workbook.reason };
  const read = readActurisWorkbook(workbook.workbook);
  if (!read.ok) return { ok: false, reason: read.reason };
  return { ok: true, source: read.source };
}
