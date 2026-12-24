import { buildIds } from "../src/domain/build/built-bundle";
import type { BuildHandOver } from "../src/ui/build/BuildPanel";

// The model calls of a build panel that must make none (slice 11 Task 22).
export const NO_CALLS = {
  send: () => Promise.reject(new Error("The test expects no call.")),
  onSessionEnded: () => {},
};

// The hand-over of a build panel that no test of it uses (slice 11 Task 15).
export function noHandOver(): BuildHandOver {
  return { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} };
}
