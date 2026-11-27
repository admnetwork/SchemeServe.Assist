import { describe, expect, it } from "vitest";
import type { CaseAnswer } from "../rule-test/case";
import { adjustmentCheckAnswers, adjustmentDelta, adjustmentWriteAnswers, caseDraft } from "./adjustment-delta";
import type { DraftAnswer, QuoteAnswer } from "./quote-answers";

// The adjustment delta of slice 5 Task 16, and the two bodies of spec A13. Synthetic data only. No value comes from
// inputs/.

const TODAY = "2026-11-27";

function draftOf(entries: [string, string, DraftAnswer["source"]][]): Map<string, DraftAnswer> {
  return new Map(entries.map(([name, value, source]) => [name, { value, source }]));
}

// The answers of the latest record, as GET /cases/caserecords/{id}/answers gives them.
const RECORD: CaseAnswer[] = [
  { questionName: "Start_Date", value: "2026-10-01" },
  { questionName: "FlatCount", value: "12" },
  { questionName: "AlarmType", value: "Bells only" },
  { questionName: "BrokerName", value: "Synthetic Broker" },
  { questionName: "MP_BuildingSI_Row#0", value: "2400000" },
  { questionName: "MP_BuildingSI_Row#1", value: "800000" },
  { questionName: "MP_RowCount", value: "2" },
  { questionName: "MP_DeletedRowCount", value: "0" },
  { questionName: "TotalPremium", value: "512.50" },
  { questionName: "Notes", value: null },
];

// The defaults of :initialise with quoteType=Adjustment. A cell is _Row0, as Core sends it.
const DEFAULTS: QuoteAnswer[] = [
  { questionName: "Start_Date", value: "Today" },
  { questionName: "FlatCount", value: "" },
  { questionName: "AlarmType", value: "- Select -" },
  { questionName: "BrokerName", value: "Synthetic Default Broker" },
  { questionName: "MP_BuildingSI_Row0", value: "" },
  { questionName: "NewQuestion", value: "Synthetic new default" },
];

const RATING = new Set(["totalpremium"]);

describe("adjustmentDelta", () => {
  it("gives a changed answer with before from the record and after from the draft", () => {
    const delta = adjustmentDelta(RECORD, draftOf([["FlatCount", "14", "fact"]]));
    expect(delta).toEqual([{ questionName: "FlatCount", before: "12", after: "14", source: "fact" }]);
  });

  it("gives a changed table cell by its _Row# name, with before from the record cell", () => {
    const delta = adjustmentDelta(RECORD, draftOf([["MP_BuildingSI_Row#0", "2650000", "fact"]]));
    expect(delta).toEqual([{ questionName: "MP_BuildingSI_Row#0", before: "2400000", after: "2650000", source: "fact" }]);
  });

  it("renames a _Row<n> draft name to _Row#<n>, and matches the record name with no regard to case", () => {
    const delta = adjustmentDelta(RECORD, draftOf([["mp_buildingsi_Row1", "900000", "person"]]));
    expect(delta).toEqual([{ questionName: "mp_buildingsi_Row#1", before: "800000", after: "900000", source: "person" }]);
  });

  it("leaves out an unchanged answer, with no regard to the case of the name", () => {
    const delta = adjustmentDelta(
      RECORD,
      draftOf([
        ["alarmtype", "Bells only", "fact"],
        ["MP_BuildingSI_Row#1", "800000", "fact"],
        ["AlarmType", "Bells only", "person"],
        ["FlatCount", "14", "fact"],
      ]),
    );
    expect(delta.map((change) => change.questionName)).toEqual(["FlatCount"]);
  });

  it("gives before null for an answer that the record does not hold", () => {
    const delta = adjustmentDelta(RECORD, draftOf([["NewQuestion", "Yes", "person"]]));
    expect(delta).toEqual([{ questionName: "NewQuestion", before: null, after: "Yes", source: "person" }]);
  });

  it("reads a null record value as empty, so an empty draft value is no change", () => {
    expect(adjustmentDelta(RECORD, draftOf([["Notes", "", "person"]]))).toEqual([]);
    expect(adjustmentDelta(RECORD, draftOf([["Notes", "Synthetic note", "person"]]))).toEqual([
      { questionName: "Notes", before: null, after: "Synthetic note", source: "person" },
    ]);
  });
});

describe("caseDraft", () => {
  it("holds the record answers as a draft of source case, with no rating figure, row count, null, or placeholder", () => {
    const record: CaseAnswer[] = [...RECORD, { questionName: "Cover", value: "- Select -" }];
    const draft = caseDraft(record, RATING);
    expect([...draft.keys()]).toEqual(["Start_Date", "FlatCount", "AlarmType", "BrokerName", "MP_BuildingSI_Row#0", "MP_BuildingSI_Row#1"]);
    expect([...draft.values()].every((answer) => answer.source === "case")).toBe(true);
  });
});

// Spec A13: the check sends the case's answers over the defaults, then the changes. The write sends only the changes.
describe("the two bodies of an adjustment", () => {
  const draft = draftOf([
    ["FlatCount", "14", "fact"],
    ["MP_BuildingSI_Row#0", "2650000", "fact"],
    ["AlarmType", "Bells only", "fact"],
  ]);

  it("the check body: the defaults, then the case answers, then the changes", () => {
    const check = adjustmentCheckAnswers(DEFAULTS, RECORD, draft, { today: TODAY, ratingFigures: RATING });
    // A default that the record does not hold stays. Each name goes out once, in the _Row# form.
    expect(check).toEqual([
      { questionName: "NewQuestion", value: "Synthetic new default" },
      { questionName: "Start_Date", value: "2026-10-01" },
      { questionName: "BrokerName", value: "Synthetic Broker" },
      { questionName: "MP_BuildingSI_Row#1", value: "800000" },
      { questionName: "FlatCount", value: "14" },
      { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
      { questionName: "AlarmType", value: "Bells only" },
    ]);
  });

  it("the write body: only the answers that change", () => {
    expect(adjustmentWriteAnswers(RECORD, draft)).toEqual([
      { questionName: "FlatCount", value: "14" },
      { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
    ]);
  });
});
