import { describe, expect, it } from "vitest";
import type { CaseAnswer } from "../rule-test/case";
import { adjustmentCheckAnswers, adjustmentDelta, adjustmentWriteAnswers, caseDraft, effectiveDateFact } from "./adjustment-delta";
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
  it("gives one change for two draft names of one cell, and the last one counts", () => {
    const both = draftOf([["MP_BuildingSI_Row1", "1", "request"], ["MP_BuildingSI_Row#1", "2", "person"]]);
    expect(adjustmentDelta(RECORD, TODAY, both).map((change) => change.after)).toEqual(["2"]);
    expect(adjustmentDelta(RECORD, TODAY, draftOf([["MP_BuildingSI_Row1", "1", "request"], ["MP_BuildingSI_Row#1", "800000", "person"]]))).toEqual([]);
  });

  it("sends an empty answer over a default that the record does not hold, and not over a placeholder or an empty default", () => {
    const empty = draftOf([["NewQuestion", "", "person"], ["AlarmType2", "", "person"], ["Notes", "", "person"]]);
    const defaults = [...DEFAULTS, { questionName: "AlarmType2", value: "- Select -" }];
    expect(adjustmentDelta(RECORD, TODAY, empty, defaults)).toEqual([{ questionName: "NewQuestion", before: null, after: "", source: "person" }]);
  });

  it("gives a changed answer with before from the record and after from the draft", () => {
    const delta = adjustmentDelta(RECORD, TODAY, draftOf([["FlatCount", "14", "fact"]]));
    expect(delta).toEqual([{ questionName: "FlatCount", before: "12", after: "14", source: "fact" }]);
  });

  it("gives a changed table cell by its _Row# name, with before from the record cell", () => {
    const delta = adjustmentDelta(RECORD, TODAY, draftOf([["MP_BuildingSI_Row#0", "2650000", "fact"]]));
    expect(delta).toEqual([{ questionName: "MP_BuildingSI_Row#0", before: "2400000", after: "2650000", source: "fact" }]);
  });

  it("renames a _Row<n> draft name to _Row#<n>, and matches the record name with no regard to case", () => {
    const delta = adjustmentDelta(RECORD, TODAY, draftOf([["mp_buildingsi_Row1", "900000", "person"]]));
    expect(delta).toEqual([{ questionName: "mp_buildingsi_Row#1", before: "800000", after: "900000", source: "person" }]);
  });

  it("leaves out an unchanged answer, with no regard to the case of the name", () => {
    const delta = adjustmentDelta(
      RECORD,
      TODAY,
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
    const delta = adjustmentDelta(RECORD, TODAY, draftOf([["NewQuestion", "Yes", "person"]]));
    expect(delta).toEqual([{ questionName: "NewQuestion", before: null, after: "Yes", source: "person" }]);
  });

  it("reads a null record value as empty, so an empty draft value is no change", () => {
    expect(adjustmentDelta(RECORD, TODAY, draftOf([["Notes", "", "person"]]))).toEqual([]);
    expect(adjustmentDelta(RECORD, TODAY, draftOf([["Notes", "Synthetic note", "person"]]))).toEqual([
      { questionName: "Notes", before: null, after: "Synthetic note", source: "person" },
    ]);
  });
});

// The same normalisation as the read-back (quote-read-back.ts, comparable).
describe("adjustmentDelta, values that read the same", () => {
  const record: CaseAnswer[] = [
    { questionName: "Excess", value: "250.00" },
    { questionName: "Start_Date", value: TODAY },
  ];

  it("counts no change for a number with zeros at the end of its fraction", () => {
    expect(adjustmentDelta(record, TODAY, draftOf([["Excess", "250", "fact"]]))).toEqual([]);
  });

  it("counts no change for a date token that gives the stored date", () => {
    expect(adjustmentDelta(record, TODAY, draftOf([["Start_Date", "Today", "fact"]]))).toEqual([]);
  });

  it("still counts a number that differs", () => {
    expect(adjustmentDelta(record, TODAY, draftOf([["Excess", "500", "fact"]]))).toEqual([
      { questionName: "Excess", before: "250.00", after: "500", source: "fact" },
    ]);
  });
});

// The effective date from the facts (review R1). A fact fills the date control only when it changes the case: it is in
// the delta, or it is after the inception date of the latest record.
describe("effectiveDateFact", () => {
  const INCEPTION = "2026-10-01T00:00:00";

  it("gives no date for a fact that repeats the start of the cover", () => {
    expect(effectiveDateFact([{ value: "2026-10-01", inDelta: false }], INCEPTION)).toBeNull();
  });

  it("gives no date for a fact before the start of the cover that is not in the delta", () => {
    expect(effectiveDateFact([{ value: "2026-09-01", inDelta: false }], INCEPTION)).toBeNull();
  });

  it("gives a date after the start of the cover", () => {
    expect(effectiveDateFact([{ value: "2026-12-01", inDelta: false }], INCEPTION)).toBe("2026-12-01");
  });

  it("gives a date that is in the delta", () => {
    expect(effectiveDateFact([{ value: "2026-09-15", inDelta: true }], INCEPTION)).toBe("2026-09-15");
  });

  it("gives no date for a date fact with no record inception and not in the delta", () => {
    expect(effectiveDateFact([{ value: "2026-12-01", inDelta: false }], null)).toBeNull();
  });

  it("takes the first candidate that qualifies", () => {
    const candidates = [
      { value: "2026-10-01", inDelta: false },
      { value: "2026-12-01", inDelta: false },
    ];
    expect(effectiveDateFact(candidates, INCEPTION)).toBe("2026-12-01");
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
    expect(adjustmentWriteAnswers(RECORD, draft, TODAY)).toEqual([
      { questionName: "FlatCount", value: "14" },
      { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
    ]);
  });
});
