import { describe, expect, it } from "vitest";
import { MATRIX_OTHER_INSURER, READINGS } from "../rules/readings";
import type { CaseRead } from "./case";
import { caseFacts, type TestInputs } from "./facts";

// Synthetic data only. No value comes from inputs/.
function read(fields: Partial<CaseRead> = {}): CaseRead {
  return {
    record: {
      caseRecordId: 1,
      schemeId: 55,
      riskGroupIds: [1721],
      values: {
        CaseRecordId: 1,
        SchemeId: 55,
        Status: "On Cover",
        Type: "First Premium",
        InceptionDate: "2026-01-01T00:00:00",
        ExpiryDate: "2026-12-31T00:00:00",
        Referred: false,
        TotalPremium: 1250.5,
      },
    },
    answers: [
      { questionName: "ShopType", value: "Bakery" },
      { questionName: "Empty", value: null },
      // Rows start at 0. Row 1 is deleted, so the row count is 2 of 3 rows.
      { questionName: "Stock_Value_Row#0", value: "100" },
      { questionName: "Stock_Value_Row#1", value: "999" },
      { questionName: "Stock_Value_Row#2", value: "250" },
      { questionName: "Stock_Kind_Row#2", value: "Flour" },
      { questionName: "Stock_DeletedTableRow_Row#1", value: "true" },
      { questionName: "Stock_DeletedTableRow_Row#2", value: "false" },
      { questionName: "Stock_RowCount", value: "2" },
      { questionName: "Stock_DeletedRowCount", value: "1" },
      // A parent whose name starts with "Stock_". Its rows must not count for Stock.
      { questionName: "Stock_Extra_Item_Row#0", value: "1" },
      { questionName: "Stock_Extra_RowCount", value: "1" },
      { questionName: "Bad_RowCount", value: "two" },
      // Row answers with no count answer. Assist does not know the rows of Orphan.
      { questionName: "Orphan_Item_Row#0", value: "1" },
      // A question that is not a row cell, with a name that starts with "Premises_".
      { questionName: "Premises_Total", value: "3" },
      { questionName: "Twice", value: "A" },
      { questionName: "Twice", value: "B" },
    ],
    matrix: {
      riskGroups: [
        {
          riskGroupId: 1721,
          insurerId: 41,
          questions: [
            { name: "BuildingSI", insurerId: 0, cover: 10000, result: 50, rate: 0.5, rows: [] },
            {
              name: "Stock",
              insurerId: 0,
              cover: 0,
              result: 0,
              rate: null,
              rows: [{ rowIndex: 0, questions: [{ name: "Value", insurerId: 0, cover: 100, result: 1, rate: 0.01, rows: [] }] }],
            },
          ],
        },
        {
          riskGroupId: 1800,
          insurerId: 41,
          questions: [
            { name: "Split", insurerId: 0, cover: 1, result: 1, rate: null, rows: [] },
          ],
        },
        {
          riskGroupId: 1801,
          insurerId: 41,
          questions: [
            { name: "Split", insurerId: 0, cover: 2, result: 1, rate: null, rows: [] },
          ],
        },
      ],
    },
    endorsements: [
      { endorsementId: 1, identifier: "084A", deleted: false },
      { endorsementId: 2, identifier: "061A", deleted: true },
      { endorsementId: 3, identifier: "abc1", deleted: false },
    ],
    ...fields,
  };
}

const NOW = new Date("2026-11-26T10:00:00Z");

function inputs(fields: Partial<TestInputs> = {}): TestInputs {
  return { status: "Quotation", insurerId: 41, insurerName: "Synthetic Re", now: NOW, ...fields };
}

describe("caseFacts", () => {
  it("gives an answer from /answers, and missing for a name the case does not hold", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.answer("ShopType")).toEqual({ kind: "known", value: "Bakery" });
    expect(facts.answer("Empty")).toEqual({ kind: "known", value: null });
    expect(facts.answer("NoSuchQuestion")).toEqual({ kind: "missing" });
  });

  it("gives a conflict when the same name has two values", () => {
    expect(caseFacts(read(), inputs()).answer("Twice")).toEqual({ kind: "conflict" });
  });

  it("gives a row cell by the name <Parent>_<Child> and a row from 0", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowAnswer("Stock_Value", 0)).toEqual({ kind: "known", value: "100" });
    expect(facts.rowAnswer("Stock_Value", 2)).toEqual({ kind: "known", value: "250" });
    expect(facts.rowAnswer("Stock_Kind", 0)).toEqual({ kind: "missing" });
  });

  it("gives the row count from the <Parent>_RowCount answer, which leaves out deleted rows", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowCount("Stock")).toEqual({ kind: "known", value: 2 });
    expect(facts.rowCount("Stock_Extra")).toEqual({ kind: "known", value: 1 });
    expect(facts.rowCount("Bad").kind).toBe("not-read");
  });

  // Core writes <Parent>_RowCount only when the request holds row answers (QuoteApi/BLL/CaseRecordCreationService.cs:1247).
  it("gives 0 rows for a table with no count answer and no answer of its own", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowCount("NoSuchTable")).toEqual({ kind: "known", value: 0 });
    expect(facts.rowIndexes("NoSuchTable")).toEqual({ kind: "known", value: [] });
  });

  it("does not give 0 rows when the case holds an answer of the table and no count answer", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowCount("Orphan")).toEqual({ kind: "missing" });
    expect(facts.rowIndexes("orphan")).toEqual({ kind: "missing" });
  });

  it("does not give 0 rows when an earlier rule set or may set an answer of the table, and names the answer", () => {
    const seen: string[] = [];
    const set = caseFacts(read(), inputs(), { answer: (name) => seen.push(name) });
    set.setAnswer("NewTable_Item_Row#0", "1", 48310);
    const fact = set.rowIndexes("NewTable");
    expect(fact.kind).toBe("not-read");
    if (fact.kind === "not-read") expect(fact.reason).toMatch(/earlier rule .* NewTable/);
    expect(seen).toContain("NewTable_Item_Row#0");
    const unknown = caseFacts(read(), inputs());
    unknown.setAnswerUnknown("NewTable_Item_Row#0", "Rule 48311 may set NewTable_Item_Row#0.");
    expect(unknown.rowCount("NewTable").kind).toBe("not-read");
  });

  // Core matches the answers of a table by the prefix "<Parent>_" (QuoteApi/BLL/CaseRecordCreationService.cs:1243-1244).
  it("does not give 0 rows when the case holds an answer of another question whose name starts with the table name", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowCount("Premises")).toEqual({ kind: "missing" });
  });

  it("gives the indexes of the rows that are not deleted, for the any-row and every-row readings", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.rowIndexes("Stock")).toEqual({ kind: "known", value: [0, 2] });
    expect(facts.rowIndexes("Stock_Extra")).toEqual({ kind: "known", value: [0] });
  });

  it("gives cover, result, and rate from /matrix", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.matrixValue("BuildingSI", "cover")).toEqual({ kind: "known", value: 10000 });
    expect(facts.matrixValue("BuildingSI", "result")).toEqual({ kind: "known", value: 50 });
    expect(facts.matrixValue("BuildingSI", "rate")).toEqual({ kind: "known", value: 0.5 });
    // Stock is a multi-row parent, so it has no value of its own.
    expect(facts.matrixValue("Stock", "rate")).toEqual({ kind: "missing" });
    expect(facts.matrixRowValue("Stock_Value", 0, "cover")).toEqual({ kind: "known", value: 100 });
    expect(facts.matrixRowValue("Stock_Value", 1, "cover")).toEqual({ kind: "missing" });
    expect(facts.matrixValue("NoSuchQuestion", "cover")).toEqual({ kind: "missing" });
    expect(facts.matrixValue("Split", "cover")).toEqual({ kind: "conflict" });
  });

  it("leaves out a matrix question under a named insurer other than the test insurer, as reading MATRIX_OTHER_INSURER says", () => {
    const base = read();
    const group = { riskGroupId: 1900, insurerId: 0, questions: [
      { name: "Excess", insurerId: 41, cover: 250, result: 0, rate: null, rows: [] },
      { name: "Excess", insurerId: 42, cover: 500, result: 0, rate: null, rows: [] },
    ] };
    const withExcess = read({ matrix: { riskGroups: [...(base.matrix?.riskGroups ?? []), group] } });
    expect(caseFacts(withExcess, inputs({ insurerId: 41 })).matrixValue("Excess", "cover")).toEqual({ kind: "known", value: 250 });
    expect(caseFacts(withExcess, inputs({ insurerId: 42 })).matrixValue("Excess", "cover")).toEqual({ kind: "known", value: 500 });
    // With no test insurer, both questions apply, and they give two values.
    expect(caseFacts(withExcess, inputs({ insurerId: null })).matrixValue("Excess", "cover")).toEqual({ kind: "conflict" });
    expect(READINGS).toContain(MATRIX_OTHER_INSURER);
    expect(MATRIX_OTHER_INSURER.basis).toBe("assumption");
    expect(MATRIX_OTHER_INSURER.source).toMatch(/MatrixQuestions\.cs:95-96/);
  });

  it("gives not-read for a matrix value when Assist did not read the matrix", () => {
    const facts = caseFacts(read({ matrix: null }), inputs());
    expect(facts.matrixValue("BuildingSI", "cover")).toEqual({ kind: "not-read" });
    expect(facts.matrixRowValue("Stock_Value", 0, "cover")).toEqual({ kind: "not-read" });
  });

  it("gives not-read with a reason for a matrix row name that does not have exactly one underscore", () => {
    const facts = caseFacts(read(), inputs());
    for (const name of ["StockValue", "Stock_Extra_Item"]) {
      const fact = facts.matrixRowValue(name, 0, "cover");
      expect(fact.kind).toBe("not-read");
      expect(fact.kind === "not-read" && fact.reason).toMatch(/Matrix\.cs:79/);
    }
  });

  it("gives the record type and inception date from the case, and the status from the test inputs", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.record("Type")).toEqual({ kind: "known", value: "First Premium" });
    expect(facts.record("Status")).toEqual({ kind: "known", value: "Quotation" });
    expect(facts.record("InceptionDate")).toEqual({ kind: "known", value: "2026-01-01T00:00:00" });
    expect(facts.record("ExpiryDate")).toEqual({ kind: "known", value: "2026-12-31T00:00:00" });
    expect(facts.now()).toEqual(NOW);
  });

  // Reading ON_SAVE_QUESTIONS_TESTED. On Save Questions is a rule status, not a case status. The case keeps its own status.
  it("gives the status of the case record, not the test status, in a test at On Save Questions", () => {
    for (const status of ["On Save Questions", " on save questions "]) {
      const facts = caseFacts(read(), inputs({ status }));
      expect(facts.record("Status")).toEqual({ kind: "known", value: "On Cover" });
    }
  });

  it("gives each other field of the case record from the case read, and missing when the record does not hold it", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.record("TotalPremium")).toEqual({ kind: "known", value: 1250.5 });
    expect(facts.record("Referred")).toEqual({ kind: "known", value: false });
    expect(facts.record("CaseRecordId")).toEqual({ kind: "known", value: 1 });
    expect(facts.record("RenewalDueDate")).toEqual({ kind: "missing" });
  });

  it("gives the test insurer's name for a risk group on the case only", () => {
    expect(caseFacts(read(), inputs()).riskGroupInsurerName(1721)).toEqual({ kind: "known", value: "Synthetic Re" });
    expect(caseFacts(read(), inputs()).riskGroupInsurerName(9999)).toEqual({ kind: "missing" });
    expect(caseFacts(read(), inputs({ insurerName: null })).riskGroupInsurerName(1721)).toEqual({ kind: "not-read" });
  });

  it("checks an endorsement identifier on the case, and leaves out deleted endorsements", () => {
    const facts = caseFacts(read(), inputs());
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "known", value: true });
    expect(facts.hasEndorsement("061A")).toEqual({ kind: "known", value: false });
    expect(caseFacts(read({ endorsements: null }), inputs()).hasEndorsement("084A")).toEqual({ kind: "not-read" });
  });

  it("gives a conflict when case changes the endorsement match", () => {
    expect(caseFacts(read(), inputs()).hasEndorsement("ABC1")).toEqual({ kind: "conflict" });
  });

  it("changes the working answer with setAnswer and records the rule that set it, without a change to the input", () => {
    const source = read();
    const facts = caseFacts(source, inputs());
    facts.setAnswer("ShopType", "Butcher", 48207);
    facts.setAnswer("NewOne", "Yes", 48210);
    expect(facts.answer("ShopType")).toEqual({ kind: "known", value: "Butcher" });
    expect(facts.answer("NewOne")).toEqual({ kind: "known", value: "Yes" });
    expect(facts.answerSetBy("ShopType")).toEqual([48207]);
    expect(facts.answerSetBy("Empty")).toEqual([]);
    expect(source.answers[0]).toEqual({ questionName: "ShopType", value: "Bakery" });
    // A second facts object starts from the case again.
    expect(caseFacts(source, inputs()).answer("ShopType")).toEqual({ kind: "known", value: "Bakery" });
  });

  it("adds and removes an endorsement in the working state, and records the rule", () => {
    const facts = caseFacts(read(), inputs());
    facts.includeEndorsement("090A", 48300);
    facts.removeEndorsement("084A", 48301);
    expect(facts.hasEndorsement("090A")).toEqual({ kind: "known", value: true });
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "known", value: false });
    expect(facts.endorsementChangedBy("090A")).toEqual([48300]);
    expect(facts.endorsementChangedBy("084A")).toEqual([48301]);
    expect(facts.endorsementChangedBy("061A")).toEqual([]);
    // The last change wins.
    facts.includeEndorsement("084A", 48302);
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "known", value: true });
  });

  it("applies the two readings of case to an endorsement change", () => {
    const facts = caseFacts(read(), inputs());
    // abc1 is on the case. A remove of ABC1 removes it only when case is ignored.
    facts.removeEndorsement("ABC1", 48303);
    expect(facts.hasEndorsement("abc1")).toEqual({ kind: "conflict" });
    expect(facts.hasEndorsement("ABC1")).toEqual({ kind: "known", value: false });
  });

  it("knows an added endorsement when Assist did not read the endorsements of the case", () => {
    const facts = caseFacts(read({ endorsements: null }), inputs());
    facts.includeEndorsement("090A", 48300);
    expect(facts.hasEndorsement("090A")).toEqual({ kind: "known", value: true });
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "not-read" });
  });

  it("makes an answer and an endorsement unknown with a reason, until a rule sets them again", () => {
    const facts = caseFacts(read(), inputs());
    facts.setAnswerUnknown("ShopType", "Rule 48304 may set ShopType.");
    facts.setEndorsementUnknown("084A", "Rule 48304 may remove 084A.");
    expect(facts.answer("ShopType")).toEqual({ kind: "not-read", reason: "Rule 48304 may set ShopType." });
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "not-read", reason: "Rule 48304 may remove 084A." });
    expect(facts.hasEndorsement("084a")).toEqual({ kind: "not-read", reason: "Rule 48304 may remove 084A." });
    facts.setAnswer("ShopType", "Butcher", 48305);
    facts.includeEndorsement("084A", 48305);
    expect(facts.answer("ShopType")).toEqual({ kind: "known", value: "Butcher" });
    expect(facts.hasEndorsement("084A")).toEqual({ kind: "known", value: true });
  });

  it("gives an unknown row count when a rule may set the count answer", () => {
    const facts = caseFacts(read(), inputs());
    facts.setAnswerUnknown("Stock_RowCount", "Rule 48306 may set Stock_RowCount.");
    expect(facts.rowCount("Stock")).toEqual({ kind: "not-read", reason: "Rule 48306 may set Stock_RowCount." });
  });

  it("does not read an unknown <Parent>_DeletedRowCount as 0", () => {
    const facts = caseFacts(read(), inputs());
    // The case holds Stock_Extra_RowCount and no Stock_Extra_DeletedRowCount.
    expect(facts.rowIndexes("Stock_Extra")).toEqual({ kind: "known", value: [0] });
    facts.setAnswerUnknown("Stock_Extra_DeletedRowCount", "Rule 48307 may set Stock_Extra_DeletedRowCount.");
    expect(facts.rowIndexes("Stock_Extra")).toEqual({ kind: "not-read", reason: "Rule 48307 may set Stock_Extra_DeletedRowCount." });
  });

  it("makes the matrix values of one question unknown, with the reason and the rule", () => {
    const facts = caseFacts(read(), inputs());
    facts.setMatrixUnknown("BuildingSI", "Rule 48308 may change BuildingSI.", 48308);
    facts.setMatrixUnknown("Stock", "Rule 48309 may change Stock.", 48309);
    expect(facts.matrixValue("BuildingSI", "cover")).toEqual({ kind: "not-read", reason: "Rule 48308 may change BuildingSI." });
    expect(facts.matrixValue("BuildingSI", "rate")).toEqual({ kind: "not-read", reason: "Rule 48308 may change BuildingSI." });
    expect(facts.matrixRowValue("Stock_Value", 0, "cover")).toEqual({ kind: "not-read", reason: "Rule 48309 may change Stock." });
    expect(facts.matrixValue("Split", "cover").kind).not.toBe("not-read");
    expect(facts.matrixChangedBy("BuildingSI", "cover")).toEqual([48308]);
    expect(facts.matrixChangedBy("Stock_Value", "cover")).toEqual([48309]);
    expect(facts.matrixChangedBy("Split", "cover")).toEqual([]);
  });

  it("makes every later result value unknown after an action that can change the totals", () => {
    const facts = caseFacts(read(), inputs());
    facts.setResultsUnknown("Rule 48310 may change the totals.", 48310);
    expect(facts.matrixValue("BuildingSI", "result")).toEqual({ kind: "not-read", reason: "Rule 48310 may change the totals." });
    expect(facts.matrixRowValue("Stock_Value", 0, "result")).toEqual({ kind: "not-read", reason: "Rule 48310 may change the totals." });
    expect(facts.matrixValue("BuildingSI", "cover")).toEqual({ kind: "known", value: 10000 });
    expect(facts.matrixChangedBy("BuildingSI", "result")).toEqual([48310]);
    expect(facts.matrixChangedBy("BuildingSI", "cover")).toEqual([]);
  });

  it("tells an observer each fact name that it reads", () => {
    const answers: string[] = [];
    const endorsements: string[] = [];
    const matrix: string[] = [];
    const facts = caseFacts(read(), inputs(), {
      answer: (name) => answers.push(name),
      endorsement: (identifier) => endorsements.push(identifier),
      matrix: (name, field) => matrix.push(`${name}|${field}`),
    });
    facts.rowCount("Stock");
    expect(answers).toEqual(["Stock_RowCount"]);
    answers.length = 0;
    facts.rowIndexes("Stock");
    expect(answers).toEqual([
      "Stock_RowCount",
      "Stock_DeletedRowCount",
      "Stock_DeletedTableRow_Row#0",
      "Stock_DeletedTableRow_Row#1",
      "Stock_DeletedTableRow_Row#2",
    ]);
    facts.hasEndorsement("084A");
    facts.matrixValue("BuildingSI", "cover");
    facts.matrixRowValue("Stock_Value", 0, "rate");
    expect(endorsements).toEqual(["084A"]);
    expect(matrix).toEqual(["BuildingSI|cover", "Stock_Value|rate"]);
  });
});
