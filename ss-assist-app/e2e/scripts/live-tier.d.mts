// Types for live-tier.mjs, so that live-tier.test.ts can import it.
type ProcessEnv = Record<string, string | undefined>;

export const NO_TOKEN_TEXT: string;

export type LiveDeps = {
  args: string[];
  env: ProcessEnv;
  lookup: () => string | null;
  gitCommonDir: () => string;
  workTreeRoots: () => string[];
  isIgnored: (workTree: string, path: string) => boolean;
  now: () => Date;
  packageDir: string;
  corpusDir: string;
  // The folder of the shell, for a relative --from-runs folder. The default is process.cwd().
  cwd?: string;
  run: (command: string, args: string[], env: ProcessEnv) => Promise<number>;
  log: (text: string) => void;
  error: (text: string) => void;
};

export type BaselineDeps = { args: string[]; corpusDir: string; env?: ProcessEnv; gitCommonDir?: () => string; cwd?: string; log: (text: string) => void; error: (text: string) => void };

export function parseLiveArgs(args: string[]): { entryId: string; runs: number | undefined; update?: { fromRuns: string | undefined } };
export function parseBaselineArgs(args: string[]): { entryId: string; from: string };
export function runsRootOf(input: { env: ProcessEnv; gitCommonDir: string }): string;
export function localDate(date: Date): string;
export function nextRunNumber(names: string[]): number;
export function childEnv(env: ProcessEnv): Record<string, string>;
export function mainLive(deps: LiveDeps): Promise<number>;
export function writeBaseline(input: { entryId: string; from: string; corpusDir: string }): string;
export function mainBaseline(deps: BaselineDeps): number;
export function checkRunsDir(input: { dir: string; workTreeRoots: string[]; isIgnored: (workTree: string, path: string) => boolean }): void;
