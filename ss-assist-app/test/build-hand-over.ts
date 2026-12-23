import { buildIds } from "../src/domain/build/built-bundle";
import type { BuildHandOver } from "../src/ui/build/BuildPanel";

// The hand-over of a build panel that no test of it uses (slice 11 Task 15).
export function noHandOver(): BuildHandOver {
  return { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} };
}
