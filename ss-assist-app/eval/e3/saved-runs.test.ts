import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import { E3_DEFAULT_CONFIGURATIONS, E3_DEFAULT_LOOKUPS, E3_DEFAULT_QUESTION_SET, e3Plan, loadE3, readLines, readLookupsFile, summarizeE3 } from "../runner";
import * as score from "./score";
import { mayBeEmpty } from "../../test/no-empty-tables";

// The scores of the saved E3 runs do not change when the comparison code moves (slice 13 Task 39). SAVED holds a hash of the
// input of the scorer and a hash of its result, from the scorer of 5c05cb5f, before the move. It has no text of a run.
// The runs are in inputs/, which Git ignores, so the test skips where they are absent. ASSIST_INPUTS names another folder,
// such as the one of the primary checkout. When the input of a run is not the saved one, because a case, the question set, or
// the join of the units changed, the test skips that run. It then proves nothing for the run.
const INPUTS = process.env.ASSIST_INPUTS ?? resolve(import.meta.dirname, "../../../inputs");
const RUNS = join(INPUTS, "eval-runs");
const isHere = [RUNS, join(INPUTS, E3_DEFAULT_QUESTION_SET), join(INPUTS, E3_DEFAULT_LOOKUPS)].every((path) => existsSync(path));

const SAVED: Readonly<Record<string, { cases: number; input: string; result: string }>> = {
  "2026-11-27-e3-dev-effort-high": { cases: 6, input: "c572b460c62d595a", result: "46538c2298f66ff8" },
  "2026-11-27-e3-dev-high-v2": { cases: 6, input: "8cb773d407fc6bc1", result: "0f5a239511461a53" },
  "2026-11-27-e3-dev-high-v3": { cases: 6, input: "dd63d42e00c4c820", result: "e6503ea1e7ad6e04" },
  "2026-11-27-e3-dev-high-v4": { cases: 6, input: "2153a3f0d6e9bb52", result: "1bd244836ca86ff1" },
  "2026-11-27-e3-dev-high-v5": { cases: 7, input: "87539803f0ec4f9f", result: "2b6a5dd7fb679149" },
  "2026-11-27-e3-dev-low-v1": { cases: 6, input: "1508cb96d07f14c1", result: "f1386c5e4cc4211b" },
  "2026-11-27-e3-dev-units": { cases: 2, input: "842a11182af39a65", result: "00825b4d3a823541" },
  "2026-11-28-e3-dev-high-v6": { cases: 7, input: "b69f841ec3fd3c73", result: "3a717641ca631732" },
  "2026-11-28-e3-dev-high-v7": { cases: 7, input: "b96e14f5099a5dc9", result: "ca115c9ff69bc95c" },
  "2026-12-02-e3-dev-high": { cases: 9, input: "3ccb840d77446d09", result: "1b1356c882562da3" },
  "e3-2026-11-29-t9k": { cases: 7, input: "f0362d48c9529f9b", result: "3c6d61a2ec50d2b5" },
  "e3-2026-11-29-t9k-b": { cases: 7, input: "e5b6da616489414b", result: "4a81df17dfdc2929" },
  "e3-2026-11-29-t9m": { cases: 7, input: "595f26d391ba7e8e", result: "338613bd72966d83" },
  "e3-2026-11-29-t9m-2": { cases: 7, input: "ed0fba17279c7f0e", result: "e5940a1646a53f0c" },
  "e3-2026-11-30-all": { cases: 9, input: "ede7ff1f35ef4731", result: "f86cde722bbbf209" },
  "e3-2026-11-30-main-02ecdfe": { cases: 9, input: "57b91186945ab17e", result: "f68ead880a8497ec" },
  "e3-2026-11-30-t9n": { cases: 8, input: "23a76b82f250eb5f", result: "768c843548ee2a3c" },
  "e3-2026-11-30-t9p": { cases: 8, input: "ae36befbb4604fd6", result: "d79120687e298e8e" },
  "e3-2026-11-30-t9r": { cases: 8, input: "980e27b495861bc3", result: "27dcdfa490b2cc8a" },
  "e3-2026-11-30-t9t": { cases: 9, input: "147d52293bd885e8", result: "d1bb2c0dd6e16652" },
};

vi.mock("./score", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./score")>();
  return { ...actual, scoreRun: vi.fn(actual.scoreRun) };
});

const plain = (_: string, value: unknown) => (value instanceof Map ? [...value] : value);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value, plain)).digest("hex").slice(0, 16);

// Score each case of a run by itself, in the units of at most 40 questions of these runs. An older run has no reply for a case that came later, and the scorer then leaves that
// case out.
function scored(run: string) {
  const parsed = parseQuestionSet(JSON.parse(readFileSync(join(INPUTS, E3_DEFAULT_QUESTION_SET), "utf8")));
  if (!parsed.ok) throw new Error("The question set does not parse.");
  const { cases, submissions } = loadE3();
  const lookups = readLookupsFile(readFileSync(join(INPUTS, E3_DEFAULT_LOOKUPS), "utf8"));
  const lines = readLines(readFileSync(join(RUNS, run, "e3.jsonl"), "utf8"));
  const spy = vi.mocked(score.scoreRun);
  spy.mockClear();
  for (const one of cases.cases) {
    const input = { cases: { ...cases, cases: [one] }, submissions };
    summarizeE3(lines, E3_DEFAULT_CONFIGURATIONS, input, e3Plan(input, parsed.set, lookups, undefined, 40));
  }
  return { cases: spy.mock.calls.length, input: hash(spy.mock.calls), result: hash(spy.mock.results.map(({ value }) => value)) };
}

describe.skipIf(!isHere)("the saved E3 runs", () => {
  // The saved runs are in inputs/, which git ignores. A worktree has none, so the table can be empty.
  it.for(mayBeEmpty(Object.entries(SAVED).filter(([run]) => existsSync(join(RUNS, run, "e3.jsonl")))))("%s keeps its scores", { timeout: 20_000 }, ([run, saved], context) => {
    const now = scored(run);
    context.skip(now.input !== saved.input, "The input of the scorer is not the saved one.");
    expect(now).toEqual(saved);
  });
});
