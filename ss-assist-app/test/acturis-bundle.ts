import { DEFAULT_BATCH_LIMITS, planBatches } from "../src/domain/bundle/batch";
import { buildManifest } from "../src/domain/bundle/manifest";
import { bundleRecords } from "../src/domain/bundle/mapping";
import { questionSetRecords, questionSetReferences, riskGroupIdsOf } from "../src/domain/bundle/question-set";
import type { BatchLimits } from "../src/domain/bundle/types";
import type { ActurisBuild } from "../src/domain/build/acturis-build";
import { builtInput, type BuiltBundle } from "./built-bundle";

// The bundle of an Acturis build (slice 11 Task 12): its lookups and its question set, in the batches of the export, with
// the synthetic scheme record of built-bundle.ts. The build view makes the real bundle in Task 15.
export async function acturisBundle(build: Pick<ActurisBuild, "set" | "lookups">, limits: BatchLimits = DEFAULT_BATCH_LIMITS): Promise<BuiltBundle> {
  const input = builtInput("b-acturis-1");
  const { records } = questionSetRecords(build.set);
  const names = new Map(build.lookups.map((lookup) => [lookup.sourceId, lookup.name]));
  const references = questionSetReferences(records, input.scheme).map((reference) => {
    const name = reference.kind === "lookup" && typeof reference.sourceId === "number" ? names.get(reference.sourceId) : undefined;
    return name === undefined ? reference : { ...reference, name, held: true };
  });
  const batches = planBatches({
    bundleId: input.bundleId,
    limits,
    lookups: build.lookups.map((lookup) => lookup.record),
    endorsements: [],
    questionSet: { records, riskGroups: [...riskGroupIdsOf(build.set)] },
    rules: [],
  });
  const result = await buildManifest({ ...input, batches, references, limits });
  if (!result.ok) throw new Error(`expected a manifest: ${JSON.stringify(result.problems)}`);
  const files = new Map(result.files);
  return { manifest: result.manifest, records: bundleRecords(files, result.manifest), files };
}
