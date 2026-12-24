import { describe, expect, it } from "vitest";
import { referenceSet } from "../../../test/acturis-reference";
import { builtPlan } from "../../../test/built-plan";
import { REFERENCE_LOOKUP_ID, referenceFile, referenceLookup } from "../../../test/reference-bundle";
import { PLAN, REPLIES, SPEC, addColumns, addPage, addQuestion, addTable, type SectionReplyJson } from "../../../test/spec-build";
import { checkBundle } from "../bundle/check";
import { bundleSummary } from "../bundle/summary";
import type { QuestionSet } from "../question-set/types";
import { builtBundle, builtContent } from "./built-bundle";
import { HAND_OVER_TEXT, handOver, notInBase, suggestedSpecName } from "./hand-over";
import { newSchemeSet } from "./new-scheme-set";
import { readReferenceBundle, type LoadedReference } from "./reference-bundle";
import { parseSectionReply, recordSection, startBuild, type SectionFailure, type SpecBuild } from "./spec-build";
import { refusedPageTitles } from "./spec-plan";
import { SPEC_REASON, specResult, specReview } from "./spec-result";
import { specSections } from "./spec-sections";

// The result of a specification build for the build view and the hand-over (slice 11 Task 22). Synthetic values only.

const SECTIONS = specSections(SPEC);

function record(build: SpecBuild, sectionId: string, reply: SectionReplyJson): SpecBuild {
  const parsed = parseSectionReply(reply);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordSection(build, sectionId, { reply: parsed.reply });
}

const start = (base: QuestionSet = newSchemeSet()) => startBuild(base, PLAN.pages);

function built(base?: QuestionSet): SpecBuild {
  return SECTIONS.slice(0, 3).reduce((build, { id, title }) => record(build, id, REPLIES[title]!), start(base));
}

const resultOf = (build: SpecBuild, leftOut: Record<string, string> = {}) => specResult({ sections: SECTIONS, plan: PLAN, build, leftOut });
const texts = (build: SpecBuild, leftOut?: Record<string, string>) => resultOf(build, leftOut).importState.reasons.map(({ text }) => text);
const FAILURE: { failure: SectionFailure } = { failure: { kind: "call-failed", error: "failed", code: 3046 } };

describe("specResult", () => {
  it("gives each section of the specification one state, and nothing blocks a build of each section", () => {
    const { coverage, importState } = resultOf(built());
    expect(coverage).toMatchObject({ total: 4, counts: { built: 3, merged: 0, "not-built": 1, failed: 0 }, errors: [] });
    expect(coverage.open).toEqual([{ unitId: "section-4", state: "not-built", reason: "It asks no question." }]);
    expect(importState).toEqual({ canImport: true, reasons: [] });
  });

  it("blocks for a section that failed and for a section that did not run, with their titles", () => {
    const build = recordSection(record(start(), "section-1", REPLIES["1. Proposer"]!), "section-2", FAILURE);
    expect(resultOf(build).coverage.counts).toEqual({ built: 1, merged: 0, "not-built": 1, failed: 2 });
    expect(texts(build)).toEqual([SPEC_REASON.failed(["2. Premises"]), SPEC_REASON.notRun(["3. Heating"])]);
    expect(texts(build)[0]).toContain('"2. Premises"');
  });

  it("does not block for a section that the person marked with a reason, and blocks for a blank reason", () => {
    const build = recordSection(record(start(), "section-1", REPLIES["1. Proposer"]!), "section-2", FAILURE);
    const { coverage, importState } = resultOf(build, { "section-2": "By hand.", "section-3": "By hand too." });
    expect(importState.canImport).toBe(true);
    expect(coverage.units[1]).toEqual({ unitId: "section-2", state: "not-built", reason: "By hand." });
    expect(resultOf(build, { "section-2": " ", "section-3": "By hand." }).importState.canImport).toBe(false);
  });

  it("does not block for a section that the model did not build with a reason", () => {
    const build = record(built(), "section-3", REPLIES["3. Heating"]!);
    expect(resultOf(build).importState.canImport).toBe(true);
    const some = record(record(record(start(), "section-1", REPLIES["1. Proposer"]!), "section-2", { operations: [], notBuilt: "A rule." }), "section-3", { operations: [], notBuilt: "No table." });
    expect(resultOf(some).importState.canImport).toBe(true);
    expect(resultOf(some).coverage.units[1]).toEqual({ unitId: "section-2", state: "not-built", reason: "A rule." });
  });

  it("blocks a build in which no section gave a question", () => {
    const none = ["section-1", "section-2", "section-3"].reduce((build, id) => record(build, id, { operations: [], notBuilt: "A rule." }), start());
    expect(texts(none)).toEqual([SPEC_REASON.nothing]);
  });

  it("blocks for a fail check that the base set does not pass", () => {
    expect(texts(built({ ...newSchemeSet(), riskGroups: [] }))).toEqual([expect.stringContaining("A check failed: The scheme has a risk group named Main.")]);
  });

  it("blocks when the plan and the sections do not agree", () => {
    const { importState } = specResult({ sections: SECTIONS, plan: { ...PLAN, notUsed: [] }, build: built(), leftOut: {} });
    expect(importState.canImport).toBe(false);
  });
});

describe("specReview", () => {
  it("gives the settings of each new table, and each column that a section adds to a table of another section", () => {
    const review = specReview(built(), newSchemeSet());
    expect(review.tables).toEqual([
      {
        sectionId: "section-2",
        formName: "Premises",
        keyQuestion: { value: "Street", from: "suggestion" },
        linkText: { value: expect.any(String), from: "suggestion" },
        rowLimit: { value: 25, from: "specification" },
      },
    ]);
    expect(review.addedColumns).toEqual([{ sectionId: "section-3", table: "Premises", columns: ["Heating"], inBase: false }]);
  });

  it("says when the table is in the base set", () => {
    const build = record(start(referenceSet()), "section-1", { operations: [addColumns("SynthPeople", "Age")], notBuilt: null });
    expect(specReview(build, referenceSet()).addedColumns).toEqual([{ sectionId: "section-1", table: "SynthPeople", columns: ["Age"], inBase: true }]);
  });

  it("gives each page with no question, also a page that a section added, and not Core's own pages", () => {
    const build = record(start(), "section-2", { operations: [addPage("PagePremises", "Premises"), addQuestion("Page1", "Other")], notBuilt: null });
    expect(specReview(build, newSchemeSet()).emptyPages).toEqual([
      { pageId: "Page2", title: "General Questions" },
      { pageId: "PagePremises", title: "Premises" },
    ]);
  });
});

describe("refusedPageTitles", () => {
  it("gives the place of each title that a section call refuses", () => {
    const page = (title: string) => ({ title, sectionIds: ["section-1"] });
    expect(refusedPageTitles({ pages: [page("x".repeat(200)), page("x".repeat(201)), page("Two\nlines"), page("Good")], notUsed: [] })).toEqual([1, 2]);
  });
});

async function load(options?: Parameters<typeof referenceFile>[0]): Promise<LoadedReference> {
  const read = await readReferenceBundle([await referenceFile(options)]);
  if (!read.ok) throw new Error(JSON.stringify(read));
  return read.reference;
}

// The reference set with a question of a page that is not a fixed page on a lookup.
function setOnOwnLookup(): QuestionSet {
  const set = referenceSet();
  const [first, ...pages] = set.questionPages;
  return { ...set, questionPages: [{ ...first!, questions: first!.questions.map((question, index) => (index === 1 ? { ...question, controlType: "FileLookup", fileLookup: String(REFERENCE_LOOKUP_ID) } : question)) }, ...pages] };
}

describe("the hand-over of a specification build", () => {
  const ID = { bundleId: "b-22", builtAt: "2026-12-24T10:00:00.000Z" };
  const state = (build: SpecBuild, reference?: LoadedReference, running = false) => handOver({ result: resultOf(build), stopped: false, running, schemeName: "Synth", reference, fileKind: "specification" });

  it("uses the one hand-over decision, and says where the base comes from", async () => {
    const without = state(built());
    expect(without).toMatchObject({ canGo: true, reasons: [], notes: [HAND_OVER_TEXT.newSchemeBase, HAND_OVER_TEXT.noSchemeRecord, HAND_OVER_TEXT.questionsOnly] });
    const reference = await load();
    const withOne = state(built(reference.set), reference);
    expect(withOne).toMatchObject({ canGo: true, notes: [HAND_OVER_TEXT.referenceBase("Synth Reference"), HAND_OVER_TEXT.notCopied, HAND_OVER_TEXT.chargeCover(["Row charge"]), HAND_OVER_TEXT.questionsOnly] });
    expect(state(built(), undefined, true)).toMatchObject({ canGo: false, reasons: [HAND_OVER_TEXT.running] });
  });

  it("says that no rule, endorsement, document, or rating comes from the reference, and names only the charges that start with a cover of 0", async () => {
    expect(HAND_OVER_TEXT.notCopied).toMatch(/rule.*endorsement.*document.*rating/);
    expect(HAND_OVER_TEXT.chargeCover(["A"])).toMatch(/starts this charge with a cover of 0: A\..*needs its own rating/);
    const set = referenceSet();
    const own = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((question) => ({ ...question, charges: question.charges.map((charge) => ({ ...charge, coverSourceColumnName: "RowRequestedSum" })) })) })) };
    const reference = await load({ set: own });
    expect(state(built(reference.set), reference).notes).toEqual([HAND_OVER_TEXT.referenceBase("Synth Reference"), HAND_OVER_TEXT.notCopied, HAND_OVER_TEXT.questionsOnly]);
    // Core finds the column with no regard to case. A name that no column has gives 0 too.
    const named = (coverSourceColumnName: string | null) => {
      const pages = own.questionPages.map((page) => ({ ...page, questions: page.questions.map((question) => ({ ...question, charges: question.charges.map((charge) => ({ ...charge, coverSourceColumnName })) })) }));
      const { notes } = state(built(reference.set), { ...reference, set: { ...own, questionPages: pages } });
      return notes.includes(HAND_OVER_TEXT.chargeCover(["Row charge"]));
    };
    expect([named("ROWREQUESTEDSUM"), named("Gone"), named(null)]).toEqual([false, true, true]);
  });

  it("names each page of the reference scheme that its bundle does not hold", async () => {
    const unmoved = [
      { kind: "page" as const, sourceId: 2, reason: "The page has no page id, so the bundle cannot name it." },
      { kind: "page" as const, sourceId: 4, name: "Page12", reason: "An earlier page has the same page id, so the bundle cannot name it." },
      { kind: "page" as const, sourceId: "Page12", item: "question-trigger" as const, name: "Gone", reason: "Lost." },
    ];
    const reference = await load({ unmoved });
    expect(notInBase(reference)).toEqual([
      "Page 3 of the reference scheme: The page has no page id, so the bundle cannot name it.",
      'Page 5 of the reference scheme, with the page id "Page12": An earlier page has the same page id, so the bundle cannot name it.',
    ]);
    expect(state(built(reference.set), reference).notes).toContain(HAND_OVER_TEXT.notInBase(notInBase(reference)));
    expect(notInBase(await load())).toEqual([]);
  });

  it("gives a bundle that the import takes, from the set of a new scheme", async () => {
    const { manifest, files } = await builtBundle(builtContent({ build: resultOf(built()).build, fileKind: "specification", file: "spec.txt", schemeName: "Synth" }), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.origin).toEqual({ kind: "built", file: "spec.txt", fileKind: "specification", schemeName: "Synth", builtAt: ID.builtAt });
    expect(bundleSummary(manifest)).toContain("a specification");
    expect(builtPlan(files, manifest)).toMatchObject({ ready: true, blocked: [], broken: [] });
  });

  it("gives a bundle with the whole reference set, and each lookup that it uses", async () => {
    const reference = await load({ set: setOnOwnLookup(), lookups: [referenceLookup()] });
    expect(reference.lookups).toEqual([]);
    const { manifest, files } = await builtBundle(builtContent({ build: resultOf(built(reference.set)).build, fileKind: "specification", reference, file: "spec.txt", schemeName: "Synth" }), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.references).toContainEqual(expect.objectContaining({ kind: "lookup", sourceId: REFERENCE_LOOKUP_ID, held: true }));
    expect(manifest.origin?.reference).toEqual({ bundleId: reference.source.bundleId, schemeId: reference.source.schemeId });
    expect(builtPlan(files, manifest)).toMatchObject({ ready: true, blocked: [], broken: [] });
  });
});

describe("suggestedSpecName", () => {
  it("is the first heading of a text file, or the file name", () => {
    expect(suggestedSpecName({ file: "spec.md", kind: "text", text: "\n# Synth  Scheme #\n\n## 1. Purpose" })).toBe("Synth Scheme");
    expect(suggestedSpecName({ file: "Synth spec.v2.txt", kind: "text", text: "1. Purpose" })).toBe("Synth spec.v2");
    expect(suggestedSpecName({ file: "Synth.docx", kind: "docx", text: "# submission.docx\n\nText" })).toBe("Synth");
  });
});

it("lists no added column for a table that the same section made", () => {
  const build = record(start(), "section-2", { operations: [addPage("PageA", "Premises"), addTable("PageA", "Sites", ["Street"]), addColumns("Sites", "Use")], notBuilt: null });
  expect(specReview(build, newSchemeSet()).addedColumns).toEqual([]);
});

describe("the items that are not where the plan put them", () => {
  const otherPages = (build: SpecBuild) => specReview(build, newSchemeSet()).otherPages;

  it("lists no item of a section that builds on the page of the plan", () => {
    expect(otherPages(built())).toEqual([]);
  });

  it("lists a page that the plan does not have, and the questions on it", () => {
    const build = record(start(), "section-2", { operations: [addPage("PageA", "Premises"), addTable("PageA", "Sites", ["Street"]), addPage("PageB", "Spare"), addQuestion("PageB", "Extra")], notBuilt: null });
    expect(otherPages(build)).toEqual([{ sectionId: "section-2", planned: "Premises", page: "Spare", isNew: true, names: ["Extra"] }]);
  });

  it("lists a question that a section puts on another page, also a page of the base set", () => {
    const build = record(start(), "section-2", { operations: [addPage("PageA", "Premises"), addTable("PageA", "Sites", ["Street"]), addQuestion("Page2", "Extra"), addQuestion("Page2", "More")], notBuilt: null });
    expect(otherPages(build)).toEqual([{ sectionId: "section-2", planned: "Premises", page: "General Questions", isNew: false, names: ["Extra", "More"] }]);
  });

  it("lists each item when the model gave the page another title", () => {
    const build = record(start(), "section-2", { operations: [addPage("PageA", "Sites of the client"), addTable("PageA", "Sites", ["Street"])], notBuilt: null });
    expect(otherPages(build)).toEqual([{ sectionId: "section-2", planned: "Premises", page: "Sites of the client", isNew: true, names: ["Sites"] }]);
  });
});

it("lists each option that a section adds to a question that it did not make", () => {
  const options = [{ key: "Gas", value: "Gas" }];
  const addOption = (formName: string, key: string) => ({ op: "add-option", formName, option: { key, value: key } });
  const first = record(start(), "section-1", { operations: [addQuestion("Page1", "Fuel", { controlType: "DropDown", options }), addOption("Fuel", "Oil")], notBuilt: null });
  expect(specReview(first, newSchemeSet()).addedOptions).toEqual([]);
  const second = record(first, "section-2", { operations: [addOption("Fuel", "Wood"), addOption("Fuel", "Coal")], notBuilt: null });
  expect(specReview(second, newSchemeSet()).addedOptions).toEqual([{ sectionId: "section-2", formName: "Fuel", options: ["Wood", "Coal"], inBase: false }]);
  expect(specReview(second, first.set).addedOptions).toEqual([{ sectionId: "section-2", formName: "Fuel", options: ["Wood", "Coal"], inBase: true }]);
});
