import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { builtBundle } from "../../../test/built-bundle";
import { loadedFile, REFERENCE_LOOKUP_ID, REFERENCE_SCHEME, referenceBundle, referenceFile, referenceLookup, setOnLookup, zipOf } from "../../../test/reference-bundle";
import { DEFAULT_BATCH_LIMITS } from "../bundle/batch";
import { readReferenceBundle, REFERENCE_READ_TEXT } from "./reference-bundle";

// The read of a reference scheme from a bundle that Assist exported (slice 11 Task 15).

async function read(options?: Parameters<typeof referenceFile>[0]) {
  const result = await readReferenceBundle([await referenceFile(options)]);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.reference;
}

describe("readReferenceBundle", () => {
  it("gives the set of the export with its ids, apart from the account and the ids that Core sets", async () => {
    const { source, set } = await read();
    expect(source).toEqual(REFERENCE_SOURCE);
    const { questionSetId: _id, ...expected } = { ...referenceSet(), schemeId: REFERENCE_SOURCE.schemeId, masterAccountId: 0 };
    const { questionSetId: _own, ...own } = set;
    expect(own).toEqual(expected);
  });

  it("gives the scheme record without the insurers of templates, because the build copies no template", async () => {
    const { templateInsurers: _none, ...scheme } = REFERENCE_SCHEME;
    expect((await read()).scheme).toEqual(scheme);
  });

  it("keeps each lookup that a copied page uses, whole, and no other lookup", async () => {
    const lookups = [referenceLookup(5), referenceLookup(2, 813, "Synth Other")];
    const reference = await read({ set: setOnLookup(), lookups, limits: { ...DEFAULT_BATCH_LIMITS, maxLookupRows: 2 } });
    expect(reference.lookups).toEqual([lookups[0]]);
    expect(reference.lookups[0].unit.sourceId).toBe(REFERENCE_LOOKUP_ID);
  });

  it("names the risk groups of a cut export", async () => {
    expect((await read({ cut: ["Contents"] })).riskGroupCut).toEqual(["Contents"]);
    expect((await read()).riskGroupCut).toEqual([]);
  });

  it("gives the refusal of the file read, and the problems of the check", async () => {
    expect(await readReferenceBundle([loadedFile("reference.txt", new Uint8Array())])).toEqual({ ok: false, kind: "files", refusal: "kind" });
    const bundle = await referenceBundle();
    bundle.files.delete("question-set-1.json");
    const files = [...bundle.files].map(([name, bytes]) => loadedFile(name, bytes));
    const result = await readReferenceBundle(files);
    expect(result).toMatchObject({ ok: false, kind: "bundle", checked: { check: { problems: [{ kind: "missing-file", file: "question-set-1.json" }] } } });
  });

  it("refuses a built bundle, because it has no reference scheme", async () => {
    const file = loadedFile("built.zip", await zipOf(await builtBundle()));
    expect(await readReferenceBundle([file])).toEqual({ ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.built });
  });

  it("refuses a bundle with no question set", async () => {
    const { buildManifest } = await import("../bundle/manifest");
    const result = await buildManifest({
      bundleId: "b-lookups",
      source: { environment: "labs", schemeId: 1, schemeName: "Synth", questionSetVersion: "saved", readAt: "2026-12-20T10:00:00.000Z" },
      scheme: REFERENCE_SCHEME,
      cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
      batches: [{ file: "lookups-1.json", dependsOn: [], records: [referenceLookup()] }],
      references: [],
      unmoved: [],
    });
    if (!result.ok) throw new Error("expected a manifest");
    expect(await readReferenceBundle([...result.files].map(([name, bytes]) => loadedFile(name, bytes)))).toEqual({ ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.noSet });
  });
});
