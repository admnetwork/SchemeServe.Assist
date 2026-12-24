import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { builtBundle, builtInput } from "../../../test/built-bundle";
import { changedJson } from "../../../test/bundle";
import { loadedFile, referenceBundle, referenceFile } from "../../../test/reference-bundle";
import { readComparedBundle } from "./compare-read";
import { buildManifest } from "./manifest";

// Synthetic bundles only.

const filesOf = (files: ReadonlyMap<string, Uint8Array>) => [...files].map(([name, bytes]) => loadedFile(name, bytes));

describe("readComparedBundle", () => {
  it("gives the records and the source of an export", async () => {
    const read = await readComparedBundle([await referenceFile()]);
    if (!read.ok) throw new Error(read.kind);
    expect(read.bundle.source).toMatchObject({ environment: "labs", questionSetVersion: "saved" });
    expect(read.bundle.origin).toBeUndefined();
    expect(read.bundle.records.filter(({ unit }) => unit.kind === "page")).toHaveLength(referenceSet().questionPages.length);
    expect(read.bundle).toMatchObject({ bundleId: REFERENCE_SOURCE.bundleId, riskGroupCut: [], unmoved: [] });
  });

  it("takes a bundle that Assist built, with its origin", async () => {
    const read = await readComparedBundle(filesOf((await builtBundle()).files));
    if (!read.ok) throw new Error(read.kind);
    expect(read.bundle.origin?.kind).toBe("built");
    expect(read.bundle.source).toBeUndefined();
  });

  it("gives the risk group cut, and each item of the question set that the export left out", async () => {
    const page = { kind: "page" as const, sourceId: 2, name: "Page1", reason: "An earlier page has the same page id, so the bundle cannot name it." };
    const read = await readComparedBundle([await referenceFile({ cut: ["Buildings"], unmoved: [page, { kind: "rule", sourceId: 9, reason: "Synthetic." }] })]);
    if (!read.ok) throw new Error(read.kind);
    expect(read.bundle.riskGroupCut).toEqual(["Buildings"]);
    expect(read.bundle.unmoved).toEqual([page]);
  });

  it("gives the problems of a bundle that fails the check", async () => {
    const { files } = await referenceBundle();
    const batch = [...files.keys()].find((name) => name.startsWith("question-set"))!;
    files.set(batch, changedJson(files.get(batch), (value) => void (value.extra = 1)));
    const read = await readComparedBundle(filesOf(files));
    expect(read).toMatchObject({ ok: false, kind: "bundle", checked: { check: { problems: [{ kind: "changed-hash", file: batch }] } } });
  });

  it("refuses files that are not a bundle, and a bundle with no question set", async () => {
    expect(await readComparedBundle([loadedFile("a.txt", new Uint8Array())])).toEqual({ ok: false, kind: "files", refusal: "kind" });
    const input = builtInput();
    const noSet = await buildManifest({ ...input, cut: { ...input.cut, kinds: ["lookups"] }, batches: [input.batches[0]], references: [] });
    if (!noSet.ok) throw new Error("expected a manifest");
    expect(await readComparedBundle(filesOf(new Map(noSet.files)))).toEqual({ ok: false, kind: "no-question-set" });
  });
});
