import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { acturisResult } from "./acturis-result";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { repeatedTexts } from "./repeated-texts";
import type { ActurisSource, FailedUnit } from "./units";

// The one result of a build with the choices of the person, and the answer to "can the import go on" (slice 11 Task 25).

const id = (row: number) => `risk-capture:${row}`;

function sourceOf(rows: UnitFields[], failed: FailedUnit[] = []): ActurisSource {
  const units = makeUnits(...rows);
  const cover = { category: null, policyType: null, productTarget: null };
  const answerRows = [...units.flatMap((unit) => unit.answerRows), ...failed.flatMap((unit) => unit.answerRows)].length;
  return { cover, units, failed, blank: [], counts: { questionRows: units.length + failed.length, answerRows } };
}

const REFUSED: FailedUnit = { id: id(50), sheet: "risk-capture", questionRow: 50, answerRows: [900], code: "answer-type", reason: "The answer type is not one that the read knows.", part: "Money", question: "Sum", partPath: ["Synth Product", "Money"], triggers: ["Trade = Baker"] };

describe("the import state", () => {
  it.each([ACTURIS_FIXTURES.propertyOwners, ACTURIS_FIXTURES.commercialCombined])("lets the import of %s go on with every default, with and without a reference", (file) => {
    const source = loadActurisFixture(file);
    expect(acturisResult({ source, choices: NO_CHOICES }).importState).toEqual({ canImport: true, reasons: [] });
    const { importState, build } = acturisResult({ source, choices: NO_CHOICES, reference: { source: REFERENCE_SOURCE, set: referenceSet() } });
    expect(importState).toEqual({ canImport: true, reasons: [] });
    expect(build.fixedPages?.pages).toHaveLength(8);
    // It builds the largest workbook twice, so it needs more than 5 s when the computer is busy.
  }, 30_000);

  it("gives a row that Assist cannot read as a reason, until the person marks it as not built", () => {
    const source = sourceOf([{ question: "Trade" }], [REFUSED]);
    const { importState } = acturisResult({ source, choices: NO_CHOICES });
    expect(importState).toEqual({ canImport: false, reasons: [{ from: "coverage", text: expect.stringContaining("row 50") }] });
    const marked = acturisResult({ source, choices: { ...NO_CHOICES, refusedRows: { [id(50)]: "Not needed." } } });
    expect(marked.importState).toEqual({ canImport: true, reasons: [] });
    expect(marked.coverage.triggers.counts["not-built"]).toBe(1);
  });

  it("blocks for a choice that the build cannot use, and gives its text", () => {
    const source = sourceOf([{ question: "Trade" }]);
    const choices: BuildChoices = { ...NO_CHOICES, questions: { [id(2)]: { kind: "leave-out", reason: "" } }, refusedRows: { [id(9)]: "x" } };
    const { importState, problems } = acturisResult({ source, choices });
    expect(problems.map((problem) => problem.kind)).toEqual(["no-reason", "unknown-row"]);
    expect(importState).toEqual({ canImport: false, reasons: problems.map(({ message }) => ({ from: "choice", text: message })) });
  });

  it("shows a default that the build cannot use, and does not block", () => {
    const { importState, problems } = acturisResult({ source: sourceOf([{ question: "Which", type: "Multiple Answers" }]), choices: NO_CHOICES });
    expect(problems.map((problem) => problem.kind)).toEqual(["needs-answers"]);
    expect(importState).toEqual({ canImport: true, reasons: [] });
  });

  it("blocks when a check of SchemeServe fails", () => {
    const reference = { source: REFERENCE_SOURCE, set: { ...referenceSet(), riskGroups: [] } };
    const { importState, failedChecks } = acturisResult({ source: sourceOf([{ question: "Trade" }]), choices: NO_CHOICES, reference });
    expect(failedChecks.map((check) => check.id)).toEqual(["main-risk-group"]);
    expect(importState.canImport).toBe(false);
    expect(importState.reasons).toEqual([{ from: "check", text: expect.stringMatching(/^A check failed: The scheme has a risk group named Main\. /) }]);
  });
});

describe("repeatedTexts", () => {
  const facts = (part: string[], question: string): UnitFields => ({ part, max: part.length === 1 ? 5 : 1, question, type: "Multiple Answers", answers: ["None", question] });
  const source = sourceOf([facts(["Premises"], "Facts"), facts(["Premises"], "Covers"), { part: ["Money"], question: "Excess" }]);
  const texts = (choices: BuildChoices) => repeatedTexts(acturisResult({ source, choices }).build);

  it("names each text that two shown CheckBoxes of one page have, with their questions", () => {
    expect(texts({ ...NO_CHOICES, groups: { "multiple-answers": "check-boxes-on" } })).toEqual([{ place: "Premises", text: "None", unitIds: [id(2), id(3)] }]);
  });

  it("does not count a CheckBox that is off", () => {
    expect(texts(NO_CHOICES)).toEqual([]);
  });

  it("finds the three CheckBoxes None of the premises of Property Owners", () => {
    const { build } = acturisResult({ source: loadActurisFixture(ACTURIS_FIXTURES.propertyOwners), choices: { ...NO_CHOICES, groups: { "multiple-answers": "check-boxes-on" } } });
    const none = repeatedTexts(build).filter((item) => item.text === "None" && item.place === "Core Premises Cover Sections");
    expect(none.map((item) => new Set(item.unitIds).size)).toEqual([3]);
  });
});
