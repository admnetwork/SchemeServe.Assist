import { isNumberControl } from "../ingest/check-mapping";
import type { QuoteType } from "../ingest/set-behaviour";
import { upper } from "../ingest/rule-match";
import { isMultiRow, parseControlType, storedParts } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { QuoteAnswer } from "../quote/quote-answers";
import type { CaseAnswer, CaseRead } from "../rule-test/case";
import { PASSWORD_PARTS } from "./passwords";
import type { Scenario } from "./scenario";

// The case that Core makes from a quote request, for the rule test. No case exists, so the parts that only Core can
// work out are not read, and the rule test then gives "not evaluated".
// Source: ../SchemeServe.Core at 8274e3ec7, SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs (CRS).

export const RECORD_TYPE: Readonly<Record<QuoteType, string>> = { FirstPremium: "First Premium", Adjustment: "Adjustment", Renewal: "Renewal" };

const PASSWORD_REASON = "The answer is a password, so the rule test does not read it.";
const isPasswordPart = (part: string): boolean => PASSWORD_PARTS.some((item) => item === part);

// The sum of plain decimal numbers with no loss, as Core adds decimals. An empty cell counts as 0. Null when a cell has
// another form, because Core can read some of those forms as a number.
function exactSum(cells: readonly string[]): string | null {
  const numbers = cells.map((cell) => cell.trim()).filter((cell) => cell !== "").map((cell) => /^(-?)(\d+)(?:\.(\d+))?$/.exec(cell));
  const places = Math.max(0, ...numbers.map((match) => match?.[3]?.length ?? 0));
  let sum = 0n;
  for (const match of numbers) {
    if (match === null) return null;
    const [, sign, whole, fraction = ""] = match;
    const value = BigInt(`${whole}${fraction.padEnd(places, "0")}`);
    sum += sign === "-" ? -value : value;
  }
  const digits = (sum < 0n ? -sum : sum).toString().padStart(places + 1, "0");
  const fraction = digits.slice(digits.length - places).replace(/0+$/, "");
  return `${sum < 0n ? "-" : ""}${digits.slice(0, digits.length - places)}${places > 0 && fraction !== "" ? `.${fraction}` : ""}`;
}

// Core stores the answer of the request, or else the default of the question set, also for a question that is not in play
// (CRS:498-545, CRS:1345-1371). It also stores the counts of the rows of each table (CRS:1523-1550).
// An adjustment and a renewal take the other answers from the earlier record. Here they have the defaults.
// It stores the total of each numeric column, and a cell with no number counts as 0 (CRS:1475-1521, CRS:1985-2031). Reading
// COLUMN_TOTAL_REFERENCE.
export function syntheticCase(set: QuestionSet, answers: readonly QuoteAnswer[], scenario: Pick<Scenario, "schemeId" | "questionSetId" | "quoteType" | "today">, status: string): CaseRead {
  const sent = new Map(answers.map(({ questionName, value }) => [upper(questionName), value]));
  const names = [...sent.keys()];
  const stored: CaseAnswer[] = [];
  const unread = new Map<string, string>();
  let inception = scenario.today;
  // Core makes an answer for each cell of each row (CRS:1345-1433, CRS:2063-2126). It saves the answers before the rating
  // (CRS:709), and the save turns a null value into an empty text (Answer.IsOkToSave, docs/rule-engine.md).
  const storeCell = (questionName: string, fallback: string | null | undefined) => {
    stored.push({ questionName, value: sent.get(upper(questionName)) ?? fallback ?? "" });
  };
  const store = (questionName: string, fallback: string | null | undefined) => {
    const value = sent.get(upper(questionName)) ?? fallback;
    if (value !== null && value !== undefined) stored.push({ questionName, value });
  };
  const storePart = (questionName: string, part: string) => {
    if (isPasswordPart(part)) unread.set(questionName, PASSWORD_REASON);
    else store(questionName, null);
  };
  for (const question of set.questionPages.flatMap((page) => page.questions)) {
    const name = question.formName;
    if (name === null) continue;
    store(name, question.defaultValue);
    for (const suffix of storedParts(question.controlType)) storePart(`${name}_${suffix}`, suffix);
    if (parseControlType(question.controlType) === "InceptionDate") inception = sent.get(upper(name)) || inception;
    if (!isMultiRow(question.controlType)) continue;
    const prefix = upper(`${name}_`);
    const rows = Math.max(0, ...names.flatMap((item) => (item.startsWith(prefix) ? [Number(/_ROW#(\d+)$/.exec(item)?.[1] ?? -1) + 1] : [])));
    for (let row = 0; row < rows; row += 1) {
      for (const column of question.columns) {
        if (column.formName === null) continue;
        storeCell(`${name}_${column.formName}_Row#${row}`, column.defaultValue);
        for (const suffix of storedParts(column.controlType)) storePart(`${name}_${column.formName}_${suffix}_Row#${row}`, suffix);
      }
    }
    for (const column of question.columns) {
      if (column.formName === null || !isNumberControl(column.controlType)) continue;
      const cells = Array.from({ length: rows }, (_, row) => sent.get(upper(`${name}_${column.formName}_Row#${row}`)) ?? column.defaultValue ?? "");
      const total = exactSum(cells);
      if (total === null) unread.set(`${name}_${column.formName}_Total`, "A cell of the column is not a plain number, so Assist does not know the total.");
      else stored.push({ questionName: `${name}_${column.formName}_Total`, value: total });
    }
    stored.push({ questionName: `${name}_RowCount`, value: String(rows) }, { questionName: `${name}_DeletedRowCount`, value: "0" });
  }
  return {
    record: {
      caseRecordId: 0,
      schemeId: scenario.schemeId,
      riskGroupIds: [],
      values: {
        Status: status,
        Type: RECORD_TYPE[scenario.quoteType],
        InceptionDate: inception,
        SchemeId: scenario.schemeId,
        ...(scenario.questionSetId === null ? {} : { QuestionSetId: scenario.questionSetId }),
      },
    },
    answers: stored,
    unread,
    matrix: null,
    // A new case has no endorsement before the rules run. An adjustment and a renewal keep those of the earlier record.
    endorsements: scenario.quoteType === "FirstPremium" ? [] : null,
  };
}
