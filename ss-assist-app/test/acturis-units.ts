import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readActurisWorkbook, type ActurisSource } from "../src/domain/build/acturis-read";
import { unitId, type QuestionUnit } from "../src/domain/build/units";
import { readWorkbook } from "../src/domain/build/xlsx";
import { question, setWithPages } from "./question-set-builder";
import type { QuestionSet } from "../src/domain/question-set/types";

// Source units for the tests of the Acturis build (slice 11 Task 10).

export const ACTURIS_FIXTURES = { propertyOwners: "Property Owners.xlsx", commercialCombined: "Commercial Combined Package.xlsx" } as const;

// vitest runs from ss-assist-app/. In jsdom, import.meta.url is not a file URL, so the path starts at that folder.
export function loadActurisFixture(file: string): ActurisSource {
  const workbook = readWorkbook(new Uint8Array(readFileSync(resolve("test/fixtures/acturis", file))));
  if (!workbook.ok) throw new Error(`refused: ${workbook.refusal}`);
  const result = readActurisWorkbook(workbook.workbook);
  if (!result.ok) throw new Error(`refused: ${result.refusal}`);
  return result.source;
}

export type UnitFields = {
  // The part path below the top part "Synth Product". An empty list gives a question of the top part.
  part?: string[];
  question?: string;
  type?: QuestionUnit["answerType"];
  answers?: string[];
  triggers?: string[];
  // PART_MAX_INSTANCES of the part of the row.
  max?: number;
};

// A list of units with the ids of the rows 2, 3, and so on. Each one is a Text question of the top part by default.
export function makeUnits(...rows: UnitFields[]): QuestionUnit[] {
  return rows.map((fields, index): QuestionUnit => {
    const row = index + 2;
    const partPath = ["Synth Product", ...(fields.part ?? [])];
    const answers = fields.answers ?? [];
    const triggers = fields.triggers ?? [];
    return {
      id: unitId("risk-capture", row),
      row,
      partPath,
      depth: partPath.length - 1,
      questionDepth: triggers.length > 0 ? 1 : 0,
      question: fields.question ?? "",
      repeat: { min: 0, max: fields.max ?? 1 },
      answerType: fields.type === undefined ? "Text" : fields.type,
      answerRows: (answers.length > 0 ? answers : [""]).map((answer, at) => ({ row: row * 1000 + at, answer, follows: triggers[0] ?? "" })),
      answers,
      triggers,
    };
  });
}

// A synthetic reference set: one page with a Text question and an Address, and a page trigger that hides the page. The
// risk groups hold "Main".
export function baseSet(): QuestionSet {
  const base = setWithPages([question("SynthReferenceNumber"), question("SynthReferenceAddress", "Address")]);
  const [trigger] = base.pageTriggers;
  const rules = trigger.rules.map((rule) => ({ ...rule, testQuestionName: "SynthReferenceNumber" }));
  return { ...base, pageTriggers: [{ ...trigger, rules, pageName: base.questionPages[0].questionPageId }] };
}
