import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet, rule, withFixedPage } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { readReferenceBundle, type LoadedReference } from "./reference-bundle";
import { referenceFile, referenceLookup, setOnLookup } from "../../../test/reference-bundle";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { acturisResult } from "./acturis-result";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { handOver, HAND_OVER_TEXT, suggestedSchemeName } from "./hand-over";
import type { ActurisSource, FailedUnit } from "./units";
import type { QuestionSet } from "../question-set/types";

// The one answer to "can the build go to the import or to a file" (slice 11 Task 15).

const LONG = Array.from({ length: 120 }, (_, index) => `Answer ${index}`);

function sourceOf(rows: UnitFields[] = [{ question: "Trade" }], failed: FailedUnit[] = []): ActurisSource {
  const units = makeUnits(...rows);
  const answerRows = [...units, ...failed].reduce((sum, unit) => sum + unit.answerRows.length, 0);
  return { cover: { category: null, policyType: null, productTarget: null }, units, failed, blank: [], counts: { questionRows: units.length + failed.length, answerRows } };
}

const REFUSED: FailedUnit = { id: "risk-capture:50", sheet: "risk-capture", questionRow: 50, answerRows: [900], code: "answer-type", reason: "The type is unknown.", part: "Money", question: "Sum", partPath: ["Synth Product", "Money"], triggers: [] };

type Given = { source?: ActurisSource; set?: QuestionSet; loaded?: LoadedReference; choices?: BuildChoices; stopped?: boolean; schemeName?: string; reading?: boolean };

function state({ source = sourceOf(), set, loaded, choices = NO_CHOICES, stopped = false, schemeName = "Synth Product", reading = false }: Given = {}) {
  const reference = loaded ?? (set === undefined ? undefined : { source: REFERENCE_SOURCE, set });
  return handOver({ result: acturisResult({ source, choices, reference }), stopped, reading, schemeName, reference: loaded });
}

describe("what blocks the import and the download", () => {
  it("is nothing for a clean build", () => {
    expect(state({ set: referenceSet() })).toMatchObject({ canGo: true, reasons: [] });
  });

  it("is a build that stopped", () => {
    expect(state({ stopped: true })).toMatchObject({ canGo: false, reasons: [HAND_OVER_TEXT.stopped] });
  });

  it("is a reference bundle that Assist still reads", () => {
    expect(state({ reading: true })).toMatchObject({ canGo: false, reasons: [HAND_OVER_TEXT.reading] });
  });

  it("is a reference scheme with none of the fixed pages", () => {
    const base = referenceSet();
    const set = { ...base, questionPages: base.questionPages.slice(0, 3), pageTriggers: [] };
    expect(state({ set })).toMatchObject({ canGo: false, reasons: [HAND_OVER_TEXT.notActuris] });
    expect(HAND_OVER_TEXT.notActuris).toContain("not an Acturis scheme that Assist knows");
  });

  it("is a real condition of a copied page that loses its question, with the page and the question", () => {
    const set = referenceSet();
    set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [rule("SynthPartners", { testValue: "Yes" })] };
    const { canGo, reasons } = state({ set });
    expect(canGo).toBe(false);
    expect(reasons).toEqual([HAND_OVER_TEXT.lostTrigger("Underwriting", "SynthPartners")]);
    expect(reasons[0]).toMatch(/"Underwriting".*"SynthPartners"/);
  });

  it("is a failed row, a choice that the build cannot use, and a check that fails, each with its text", () => {
    const failed = state({ source: sourceOf(undefined, [REFUSED]) });
    expect(failed.canGo).toBe(false);
    expect(failed.reasons).toEqual([expect.stringContaining("row 50")]);
    const choice = state({ choices: { ...NO_CHOICES, questions: { "risk-capture:2": { kind: "leave-out", reason: "" } } } });
    expect(choice.canGo).toBe(false);
    const check = state({ set: { ...referenceSet(), riskGroups: [] } });
    expect(check.reasons).toEqual([expect.stringContaining("A check failed: The scheme has a risk group named Main.")]);
  });

  it.each([
    ["", HAND_OVER_TEXT.noName],
    ["   ", HAND_OVER_TEXT.noName],
    ["x".repeat(65), "The name has 65 characters. SchemeServe allows 64."],
    ["12345", HAND_OVER_TEXT.digits],
    ["[Synth", HAND_OVER_TEXT.bracket],
  ])("is the scheme name %j", (schemeName, reason) => {
    expect(state({ schemeName })).toMatchObject({ canGo: false, reasons: [reason], nameProblem: reason });
  });

  it("is no name of 64 characters, with spaces around it", () => {
    expect(state({ schemeName: ` ${"x".repeat(64)} ` })).toMatchObject({ canGo: true });
  });

  it("is a reference of a copied page to a question that the build does not copy", () => {
    const set = withFixedPage("Excess", (page) => ({ ...page, questionTriggers: [{ action: "Show", targetQuestion: "SynthPolicyExcess", rules: [rule("SynthCompanyName")] }] }));
    const { canGo, reasons } = state({ set });
    expect(canGo).toBe(false);
    expect(reasons).toEqual([HAND_OVER_TEXT.dangling("Excess", "SynthCompanyName")]);
  });

  it("is a lookup of the reference with the name of a built lookup", async () => {
    const source = sourceOf([{ question: "Trade", type: "Drop Down", answers: LONG }]);
    const read = await readReferenceBundle([await referenceFile({ set: setOnLookup(), lookups: [referenceLookup(2, 812, "synth product - trade")] })]);
    if (!read.ok) throw new Error("expected a reference");
    expect(state({ source, loaded: read.reference, choices: ON_LOOKUPS })).toMatchObject({ canGo: false, reasons: [HAND_OVER_TEXT.sameLookup("Synth Product - Trade")] });
  });
});

describe("what does not block", () => {
  it("is a reference that did not work in the reference scheme", () => {
    const set = withFixedPage("Excess", (page) => ({ ...page, questionTriggers: [{ action: "Show", targetQuestion: "SynthPolicyExcess", rules: [rule("SynthNowhere")] }] }));
    const { canGo, notes } = state({ set });
    expect(canGo).toBe(true);
    expect(notes).toContain(HAND_OVER_TEXT.brokenBefore("Excess", "SynthNowhere"));
  });

  it("is a real condition of a copied page on a built question of the same name, with a note", () => {
    const set = referenceSet();
    set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [rule("SynthProductTrade", { testValue: "Yes" })] };
    const { canGo, notes } = state({ set });
    expect(canGo).toBe(true);
    expect(notes).toContain(HAND_OVER_TEXT.sameNameTest("Underwriting", "SynthProductTrade"));
    expect(HAND_OVER_TEXT.sameNameTest("Underwriting", "SynthProductTrade")).toMatch(/"Underwriting".*"SynthProductTrade".*same meaning/);
  });

  it("gives no such note for a trigger that tests a copied question, or never shows its page", () => {
    const set = referenceSet();
    set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [rule("SynthPolicyExcess", { testValue: "Yes" })] };
    expect(state({ set }).notes.filter((note) => note.includes("same meaning"))).toEqual([]);
  });

  it("is a reference with an insurer cut, with a note that names the insurers", async () => {
    const read = await readReferenceBundle([await referenceFile({ insurerCut: ["Synth Insurer"] })]);
    if (!read.ok) throw new Error("expected a reference");
    const { canGo, notes } = state({ loaded: read.reference });
    expect(canGo).toBe(true);
    expect(notes).toContain(HAND_OVER_TEXT.insurerCut(["Synth Insurer"]));
  });

  it("is a missing page, a repeated title, and a page that can show, each with its note", () => {
    const base = referenceSet();
    const missing = { ...base, questionPages: base.questionPages.filter((page) => page.pageTitle !== "Excess"), pageTriggers: base.pageTriggers.filter((trigger) => trigger.pageName !== "Page18") };
    expect(state({ set: missing })).toMatchObject({ canGo: true, notes: [expect.stringContaining('no page "Excess"')] });
    const shown = { ...base, pageTriggers: base.pageTriggers.filter((trigger) => trigger.pageName !== "Page18") };
    expect(state({ set: shown })).toMatchObject({ canGo: true, notes: [expect.stringContaining('"Excess" can show on a quote')] });
    const same = state({ set: base, source: sourceOf([{ question: "Trade" }, { part: ["Excess"], question: "Sum" }]) });
    expect(same.canGo).toBe(true);
    expect(same.notes).toContain(HAND_OVER_TEXT.sameTitle("Excess"));
  });

  it("is a build with no reference, and the notes say what the new scheme does not have", () => {
    const { canGo, notes } = state();
    expect(canGo).toBe(true);
    expect(notes).toEqual([HAND_OVER_TEXT.noFixedPages, HAND_OVER_TEXT.noSchemeRecord]);
    expect(notes[0]).toContain("Underwriting, Commercial Adjustments");
  });

  it("is a lookup. The warning gives the limits, and counts the answers with a slash", () => {
    const source = sourceOf([{ question: "Trade", type: "Drop Down", answers: [...LONG, "Bar / Grill"] }]);
    const { canGo, lookupWarning } = state({ source, choices: ON_LOOKUPS });
    expect(canGo).toBe(true);
    expect(lookupWarning?.lead).toMatch(/^This build has 1 lookup\./);
    expect(lookupWarning?.cases).toEqual([HAND_OVER_TEXT.lookupEmpty, HAND_OVER_TEXT.lookupOther, HAND_OVER_TEXT.lookupSlash(1)]);
    expect(state().lookupWarning).toBeUndefined();
    expect(state({ source, choices: NO_CHOICES }).lookupWarning).toBeUndefined();
  });
});

describe("suggestedSchemeName", () => {
  it("takes the product of the cover, then the policy type, then the top part", () => {
    expect(suggestedSchemeName(loadActurisFixture(ACTURIS_FIXTURES.propertyOwners))).toBe("Property Owners");
    expect(suggestedSchemeName(loadActurisFixture(ACTURIS_FIXTURES.commercialCombined))).toBe("Commercial Combined Package");
    expect(suggestedSchemeName({ ...sourceOf(), cover: { category: "A", policyType: "Synth Type", productTarget: " " } })).toBe("Synth Type");
    expect(suggestedSchemeName(sourceOf())).toBe("Synth Product");
    expect(suggestedSchemeName(sourceOf([]))).toBe("");
  });

  it("does not cut a name that is too long", () => {
    expect(suggestedSchemeName({ ...sourceOf(), cover: { category: null, policyType: null, productTarget: "x".repeat(70) } })).toHaveLength(70);
  });
});
