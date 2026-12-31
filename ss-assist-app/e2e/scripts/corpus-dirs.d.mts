// Types for corpus-dirs.mjs, so that the Playwright config and the tests can import it.
type ProcessEnv = Record<string, string | undefined>;
export type Corpus = "synthetic" | "real";

export const ENTRY_ID: RegExp;
export function corporaOf(env: ProcessEnv): Corpus[];
export function inputsDirOf(gitCommonDir: string): string;
export function realCorpusDirOf(gitCommonDir: string): string;
export function bothCorporaText(entryId: string): string;
export function corpusDirOf(input: { entryId: string; env: ProcessEnv; syntheticDir: string; realDir: () => string }): { corpus: Corpus; dir: string };
export function inside(root: string, path: string): boolean;
export function checkIgnoredDir(input: { dir: string; workTreeRoots: string[]; isIgnored: (workTree: string, path: string) => boolean; what: string }): void;
export function gitCommonDirOf(packageDir: string): string;
export function workTreeRootsOf(packageDir: string): string[];
export function isIgnored(workTree: string, path: string): boolean;
