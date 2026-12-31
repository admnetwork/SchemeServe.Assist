import type { RuleItem } from "../bundle/batch";
import type { BundleRecord } from "../bundle/types";

// The parts of a built bundle beside the question set and the lookups (slice 18 Task 9). This is the one place for a new part, such as the
// ratings or the documents. Do these steps for a new part:
// 1. Add its records here and in NO_PARTS.
// 2. Give its kind and its records to planBatches in builtBundle (built-bundle.ts). partRecords gives the references of its slots.
// 3. Set it in HandOverBuild.bundleParts of the build (hand-over.ts). The import, the download, and the bundle id then use it.
//
// A record has the scheme id 0. builtBundle gives it the id of the bundle, because the content decides that id.
// - endorsements: in the order of the library.
// - rules: in the order of the priority. Each one has the source ids of the endorsements that it names.
export type BuiltParts = { endorsements: BundleRecord[]; rules: RuleItem[] };

export const NO_PARTS: BuiltParts = { endorsements: [], rules: [] };

export const partRecords = ({ endorsements, rules }: BuiltParts): BundleRecord[] => [...endorsements, ...rules.map(({ record }) => record)];
