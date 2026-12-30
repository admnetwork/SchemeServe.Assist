import { describe, expect, it } from "vitest";
import { BUILT_ORIGIN, builtBundle } from "../../../test/built-bundle";
import { syntheticBundle } from "../../../test/bundle";
import { checkBundle } from "../../domain/bundle/check";
import { manifestFormat } from "../../domain/bundle/read";
import type { BundleProblem } from "../../domain/bundle/types";
import { problemView } from "../../jobs/import/problem-words";
import type { ImportChecked } from "../../jobs/import/useImport";

// Slice 11 Task 15: a built bundle has no scheme to export again, so each problem says to build it again.

async function checked(files: Map<string, Uint8Array>): Promise<ImportChecked> {
  return { status: "checked", files, check: await checkBundle(files, { subset: true }), format: manifestFormat(files), readAt: "2026-12-23T10:00:00.000Z" };
}

const UNIT = { kind: "page" as const, sourceId: "Page1" };
const file = "question-set-1.json";
const PROBLEMS: BundleProblem[] = [
  { kind: "unknown-format" },
  { kind: "malformed-manifest" },
  { kind: "duplicate-file", file },
  { kind: "changed-hash", file },
  { kind: "size-mismatch", file },
  { kind: "malformed-batch", file },
  { kind: "other-bundle", file },
  { kind: "unknown-dependency", file, dependsOn: "x.json" },
  { kind: "dependency-order", file, dependsOn: "x.json" },
  { kind: "unit-without-batch", unit: UNIT },
  { kind: "unit-in-two-batches", unit: UNIT, batches: [file] },
  { kind: "unlisted-unit", file, unit: UNIT },
  { kind: "slot-mismatch", file, unit: UNIT, path: "a" },
  { kind: "slot-overlap", file, unit: UNIT, path: "a" },
  { kind: "unit-parts", unit: UNIT },
  { kind: "batch-mismatch", file },
];

describe("problemView", () => {
  it.each(PROBLEMS)("names the build and no export for $kind of a built bundle", async (problem) => {
    const { files } = await builtBundle();
    const { detail } = problemView(problem, await checked(files));
    expect(detail).not.toMatch(/export/i);
  });

  it("knows a built bundle also when its manifest is malformed", async () => {
    const { files, manifest } = await builtBundle();
    files.set("manifest.json", new TextEncoder().encode(JSON.stringify({ ...manifest, origin: { ...BUILT_ORIGIN, file: "" } })));
    const state = await checked(files);
    expect(state.check.manifest).toBeUndefined();
    expect(problemView({ kind: "malformed-manifest" }, state).detail).toContain("Build the bundle again from the source file.");
  });

  it("keeps the text of an exported bundle", async () => {
    expect(problemView({ kind: "malformed-batch", file }, await checked(await syntheticBundle())).detail).toContain("Export the scheme again.");
  });
});
