// Types for update-recordings.mjs, so that update-recordings.test.ts can import it.
export type RejectedRun = { name: string; reason: string };

export function sameSignature(a: unknown, b: unknown): boolean;
export function matchingRun(input: { entryId: string; runsDir: string; baseline: unknown; runs?: number[] }): { run: string | null; rejected: RejectedRun[] };
export function updateRecordings(input: {
  entryId: string;
  corpusDir: string;
  runsDir: string;
  runs?: number[];
  fs?: { renameSync?: (from: string, to: string) => void };
}): { from: string; files: string[]; rejected: RejectedRun[] };
