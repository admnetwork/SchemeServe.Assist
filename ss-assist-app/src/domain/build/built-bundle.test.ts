import { describe, expect, it } from "vitest";
import { referenceSet } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits } from "../../../test/acturis-units";
import { builtPlan } from "../../../test/built-plan";
import { loadedFile, REFERENCE_LOOKUP, REFERENCE_LOOKUP_ID, referenceFile, referenceLookup, setOnLookup, zipOf } from "../../../test/reference-bundle";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { batchOverLimit, DEFAULT_BATCH_LIMITS } from "../bundle/batch";
import { checkBundle } from "../bundle/check";
import { addDoneBatch, addEntry, emptyImportMap } from "../bundle/import-map";
import { mappingKey } from "../bundle/mapping";
import { readBundleFiles } from "../bundle/read";
import { ZIP_MAX_BYTES } from "../bundle/shape";
import { bundleSummary } from "../bundle/summary";
import { acturisResult } from "./acturis-result";
import { buildIds, builtBundle, builtContent, contentKey } from "./built-bundle";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { readReferenceBundle, type LoadedReference } from "./reference-bundle";
import type { ActurisSource } from "./units";

// Slice 11 Task 15: the bundle of a build for the import, from the workbook to the import plan.

const FILE = "Synth.xlsx";
const ID = { bundleId: "b-15", builtAt: "2026-12-23T10:00:00.000Z" };
const LONG = Array.from({ length: 120 }, (_, index) => `Answer ${index}`);

function sourceOf(...rows: Parameters<typeof makeUnits>): ActurisSource {
  const units = makeUnits(...rows);
  return { cover: { category: null, policyType: null, productTarget: null }, units, failed: [], blank: [], counts: { questionRows: units.length, answerRows: units.reduce((sum, unit) => sum + unit.answerRows.length, 0) } };
}

const SOURCE = sourceOf({ question: "Trade", type: "Drop Down", answers: LONG }, { question: "Name" });

async function loadReference(options?: Parameters<typeof referenceFile>[0]): Promise<LoadedReference> {
  const read = await readReferenceBundle([await referenceFile(options)]);
  if (!read.ok) throw new Error(JSON.stringify(read));
  return read.reference;
}

function contentOf(source: ActurisSource, { reference, choices = ON_LOOKUPS, schemeName = "Synth" }: { reference?: LoadedReference; choices?: BuildChoices; schemeName?: string } = {}) {
  return builtContent({ build: acturisResult({ source, choices, reference }).build, reference, file: FILE, schemeName });
}

describe("builtContent and builtBundle", () => {
  it("marks each built lookup as held, and trims the scheme name", async () => {
    const { manifest, files } = await builtBundle(contentOf(SOURCE, { schemeName: " Synth " }), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.references.filter((item) => item.kind === "lookup")).toEqual([{ kind: "lookup", sourceId: 9_000_000_000_001, name: "Synth Product - Trade", held: true }]);
    expect(manifest.origin).toEqual({ kind: "built", file: FILE, fileKind: "acturis", schemeName: "Synth", builtAt: ID.builtAt });
    expect(manifest.scheme).toEqual({ primaryCategory: { sourceId: 0, name: "" }, insurers: [], fields: [{ name: "description", value: "" }, { name: "schemeRef", value: "" }, { name: "taxName", value: "" }] });
    expect(bundleSummary(manifest)).toContain("It has no reference bundle.");
  });

  it("holds a lookup that a copied page uses, and the scheme record of the reference", async () => {
    const reference = await loadReference({ set: setOnLookup(), lookups: [referenceLookup()] });
    const { manifest, files } = await builtBundle(contentOf(SOURCE, { reference }), ID);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(manifest.references).toContainEqual({ kind: "lookup", sourceId: REFERENCE_LOOKUP_ID, name: REFERENCE_LOOKUP, held: true });
    expect(manifest.scheme).toEqual(reference.scheme);
    expect(manifest.origin?.reference).toEqual({ bundleId: reference.source.bundleId, schemeId: reference.source.schemeId });
  });

  it("leaves out a lookup that only a page of the reference that the build does not copy uses", async () => {
    const set = referenceSet();
    const [first, ...pages] = set.questionPages;
    const onLookup = { ...first!, questions: first!.questions.map((question, index) => (index === 1 ? { ...question, controlType: "FileLookup", fileLookup: String(REFERENCE_LOOKUP_ID) } : question)) };
    const reference = await loadReference({ set: { ...set, questionPages: [onLookup, ...pages] }, lookups: [referenceLookup()] });
    expect(reference.setLookups).toHaveLength(1);
    expect(contentOf(SOURCE, { reference }).lookups.map(({ unit }) => unit.sourceId)).toEqual([9_000_000_000_001]);
  });

  it("names a lookup that the reference bundle does not hold, as not held", async () => {
    const reference = await loadReference({ set: setOnLookup() });
    const { manifest } = await builtBundle(contentOf(SOURCE, { reference }), ID);
    expect(manifest.references).toContainEqual({ kind: "lookup", sourceId: REFERENCE_LOOKUP_ID, name: "", held: false });
  });
});

describe("the bundle id", () => {
  const ids = () => {
    let count = 0;
    return buildIds(() => `id-${(count += 1)}`, () => "2026-12-23T10:00:00.000Z");
  };

  it("stays for the same content, so a double click goes on with the same import map", async () => {
    const made = ids();
    const first = made.idFor(await contentKey(contentOf(SOURCE)));
    const again = made.idFor(await contentKey(contentOf(sourceOf({ question: "Trade", type: "Drop Down", answers: LONG }, { question: "Name" }))));
    expect(again).toEqual(first);
    expect(made.all()).toEqual([first]);
  });

  it("is new for a changed choice, a changed name, and another reference", async () => {
    const made = ids();
    const contents = [
      contentOf(SOURCE),
      contentOf(SOURCE, { choices: { ...NO_CHOICES, groups: { "long-list": "text" } } }),
      contentOf(SOURCE, { schemeName: "Synth 2" }),
      contentOf(SOURCE, { reference: await loadReference() }),
    ];
    for (const content of contents) made.idFor(await contentKey(content));
    expect(new Set(made.all().map(({ bundleId }) => bundleId)).size).toBe(4);
  });

  it("makes the import of the same build go on with the scheme that it made, and a changed build start again", async () => {
    const made = ids();
    const first = await builtBundle(contentOf(SOURCE), made.idFor(await contentKey(contentOf(SOURCE))));
    const { bundleId, batches } = first.manifest;
    let map = addEntry(emptyImportMap(bundleId, "dev"), { key: mappingKey("scheme", bundleId), idKind: "scheme", sourceId: bundleId, name: "Synth", targetId: 77, how: "created" });
    for (const { file, sha256 } of batches) map = addDoneBatch(map, { file, sha256 });
    expect(builtPlan(first.files, first.manifest, map).later).toMatchObject({ schemeId: 77 });
    const changed = contentOf(SOURCE, { schemeName: "Synth 2" });
    const second = await builtBundle(changed, made.idFor(await contentKey(changed)));
    const plan = builtPlan(second.files, second.manifest, map);
    expect(plan.later).toBeUndefined();
    expect(plan.steps.find((step) => step.kind === "scheme")?.included).toBe(true);
  });
});

describe.each([
  { file: ACTURIS_FIXTURES.propertyOwners, name: "Property Owners", lookups: 3 },
  { file: ACTURIS_FIXTURES.commercialCombined, name: "Commercial Combined Package", lookups: 3 },
])("$file, from the workbook to the import plan", ({ file, name, lookups }) => {
  const source = loadActurisFixture(file);

  it.each([
    { withReference: false, choices: ON_LOOKUPS, count: lookups },
    { withReference: true, choices: ON_LOOKUPS, count: lookups },
    { withReference: true, choices: NO_CHOICES, count: 0 },
  ])("gives a plan that can go on, and the zip gives the same bundle and plan (reference: $withReference, lookups: $count)", async ({ withReference, choices, count }) => {
    const reference = withReference ? await loadReference() : undefined;
    const { build } = acturisResult({ source, choices, reference });
    const bundle = await builtBundle(builtContent({ build, reference, file, schemeName: name }), ID);
    const plan = builtPlan(bundle.files, bundle.manifest);
    expect(plan.blocked).toEqual([]);
    expect(plan.issues.filter((issue) => issue.blocking)).toEqual([]);
    expect(plan.ready).toBe(true);
    expect(plan.schemeName).toBe(name);
    expect(plan.primaryCategory?.id).toBe(withReference ? 4 : 9004);
    // A scheme step that fails also stops the lookups, so the import leaves no lookup without a scheme.
    const schemeStep = plan.steps.find((step) => step.kind === "scheme");
    for (const step of plan.steps.filter((item) => item.kind === "lookups")) expect(step.dependsOn).toContain(schemeStep?.n);
    expect(plan.steps.filter((step) => step.kind === "lookups").reduce((sum, step) => sum + step.count, 0)).toBe(count);

    const zip = await zipOf(bundle);
    const read = await readBundleFiles([loadedFile("built.zip", zip)]);
    if (!read.ok) throw new Error(read.refusal);
    const check = await checkBundle(read.files);
    expect(check.problems).toEqual([]);
    expect(check.manifest).toEqual(bundle.manifest);
    expect([...read.files].sort()).toEqual([...bundle.files].sort());
    expect(builtPlan(read.files, bundle.manifest)).toEqual(plan);

    // The limits of the export and of the import. The set is far below each one.
    expect(bundle.manifest.batches.some((batch) => batchOverLimit(batch, DEFAULT_BATCH_LIMITS))).toBe(false);
    expect(bundle.manifest.batches.reduce((sum, batch) => sum + batch.bytes, 0)).toBeLessThan(ZIP_MAX_BYTES / 10);
  });
});
