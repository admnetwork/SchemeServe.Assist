import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkBundle } from "./check";
import { buildManifest } from "./manifest";
import { MANIFEST_FILE } from "./types";
import { zipBundle } from "./zip";

// The zip shape of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 2. Synthetic data only.

async function files() {
  const result = await buildManifest({
    bundleId: "b-zip-1",
    source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set"], riskGroups: [], insurers: [] },
    batches: [
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [{ unit: { kind: "question-set", sourceId: 501 }, sourceIds: [], body: { pageTriggers: [] } }],
      },
    ],
    references: [],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return result.files;
}

describe("zipBundle", () => {
  it("gives one zip with the manifest first and each batch file, byte for byte", async () => {
    const bundle = await files();
    const unzipped = unzipSync(zipBundle(bundle));
    expect(Object.keys(unzipped)).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    for (const [name, bytes] of bundle) expect(unzipped[name]).toEqual(bytes);
  });

  it("gives files that pass the whole-bundle check when loaded back", async () => {
    const unzipped = unzipSync(zipBundle(await files()));
    expect((await checkBundle(new Map(Object.entries(unzipped)))).problems).toEqual([]);
  });
});
