// Types for score-tier.mjs, so that the tests can import it.
export type KeyItem = { value: string; state: "agreed" | "ask" | "open"; note?: string };
export type ScoreSignature = { body: { name: string; value: string; source: string }[]; decisions: { name: string; value: string | null; answers?: { name: string; value: string; state: string }[] }[] };
export type ScoreResult = { result: "right" | "asked" | "proposed" | "wrong"; value: string; source?: string | null; waits?: true };
export type ScoreRow = ScoreResult & { name: string; wanted: string; state: KeyItem["state"] };
export type Score = { total: number; right: number; waits: number; asked: number; proposed: ScoreRow[]; wrong: ScoreRow[]; open: ScoreRow[] };

export const KEY_FILE: string;
export function normal(value: unknown): string;
export function parseKey(json: unknown): Record<string, KeyItem>;
export function resultOf(signature: ScoreSignature, name: string, wanted: string): ScoreResult;
export function scoreOf(key: Record<string, KeyItem>, signature: ScoreSignature): Score;
export function reportOf(entryId: string, runs: { name: string; score: Score }[]): string;
export function parseScoreArgs(args: string[]): { entryId: string; runs: string; from: number };
export function mainScore(deps: { args: string[]; env: Record<string, string | undefined>; corpusDir: string; gitCommonDir: () => string; cwd: string; log: (text: string) => void; error: (text: string) => void }): number;
