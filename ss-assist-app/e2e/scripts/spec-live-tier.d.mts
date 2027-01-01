// Types for spec-live-tier.mjs, so that spec-live-tier.test.ts can import it.
import type { LiveDeps } from "./live-tier.mjs";

export type SpecLiveDeps = Omit<LiveDeps, "corpusDir"> & { cwd: string };

export const SPEC_LIVE_USAGE: string;
export function parseSpecArgs(args: string[]): { files: string[]; hasRatings: boolean; policy: "careful" | "first"; isQueued: boolean; replies?: string };
export function defaultFiles(inputs: string, packageDir: string): string[];
export function nextFolder(names: string[], date: string): string;
export function mainSpecLive(deps: SpecLiveDeps): Promise<number>;
