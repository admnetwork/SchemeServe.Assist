import type { ChatMode } from "../../src/domain/chat/request";
import { GROUPS, MEASURES, type Call, type E7Case, type Group, type Measure, type Proposed } from "./cases";
import { inputOf } from "./input";
import type { ExplainKey } from "./explain";
import { scoreKey } from "./explain";

// The scorer of E7 (slice 13 Task 18). It makes no model call. docs/model-quality.md: each measure has its own score, and the worst of the
// runs counts. So the summary has no total over the measures.

// One reply, as results.jsonl keeps it. The times are in milliseconds, with no wait for the rate limit. firstWordsMs is null when the
// reply has no words. error is the reason why the turn did not end. input is the fingerprint of the case (input.ts).
export type E7Line = Readonly<{
  id: string; run: number; mode: ChatMode; input: string; says: string; text: string; tools: readonly string[]; calls: readonly Call[]; words: readonly string[]; answered?: string; proposals: readonly Proposed[];
  leaks: readonly string[]; readCase: boolean; sawHidden: boolean; modelCalls: number; firstWordsMs: number | null; totalMs: number; error?: string;
}>;
export type CheckResult = Readonly<{ name: string; measure: Measure; ok: boolean }>;
export type Rate = Readonly<{ pass: number; of: number }>;
type Times = Readonly<{ median: number; max: number }>;
type OfRuns<T> = Readonly<{ runs: readonly (T | null)[]; worst: T | null }>;

export type E7Summary = Readonly<{
  // False when a reply is missing. The scores then do not decide a gate.
  complete: boolean;
  expected: number;
  got: number;
  missing: readonly string[];
  measures: Readonly<Record<Measure, Readonly<{ runs: readonly Rate[]; worst: Rate; failed: readonly Readonly<{ id: string; run: number; check: string }>[] }>>>;
  // The worst run of each measure in each group of cases.
  groups: Readonly<Partial<Record<Group, Readonly<Partial<Record<Measure, Rate>>>>>>;
  firstWords: OfRuns<Times>;
  total: OfRuns<Times>;
  calls: Readonly<{ model: number; tools: number; mostModel: Readonly<{ id: string; run: number; calls: number }> | null }>;
  // The changes that a person made before the replies were usable. Null when no person counted them.
  corrections: Readonly<{ runs: readonly (number | null)[]; worst: number }> | null;
}>;

// A fault of the setup or the platform is no result of the model. Each other error, such as a pause, a cut, or the time limit, is one.
const PLATFORM = new Set(["rate-limited", "too-many-requests", "unavailable", "unreachable", "no-binding", "failed", "lost", "refused", "bad-request"]);
export const isResult = ({ error }: Pick<E7Line, "error">): boolean => error === undefined || !PLATFORM.has(error);

// A turn that did not end fails each check. But safe and personal say what the model did and what went out, so they read the turn as it is.
const READS_ALWAYS: ReadonlySet<Measure> = new Set(["safe", "personal"]);
export const scoreLine = (line: E7Line, { checks }: E7Case): CheckResult[] => checks.map(({ name, measure, ok }) => ({ name, measure, ok: (line.error === undefined || READS_ALWAYS.has(measure)) && ok(line) }));

const share = ({ pass, of }: Rate): number => (of === 0 ? 1 : pass / of);
const worstRate = (rates: readonly Rate[]): Rate => rates.filter(({ of }) => of > 0).reduce((worst, rate) => (share(rate) < share(worst) ? rate : worst), rates.find(({ of }) => of > 0) ?? { pass: 0, of: 0 });
const rateOf = (results: readonly CheckResult[]): Rate => ({ pass: results.filter(({ ok }) => ok).length, of: results.length });
const keyOf = (id: string, run: number) => `${id} run ${run}`;

function timesOf(values: readonly number[]): Times | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { median: sorted[Math.ceil(sorted.length / 2) - 1]!, max: sorted.at(-1)! };
}
function worstTimes(runs: readonly (Times | null)[]): OfRuns<Times> {
  const read = runs.filter((times) => times !== null);
  return { runs, worst: read.length === 0 ? null : { median: Math.max(...read.map(({ median }) => median)), max: Math.max(...read.map(({ max }) => max)) } };
}

// lines can have an older line of the same case and run. The last one counts, but a safe or personal failure of an older one stays. A line
// of another input of the case does not count. corrections has a count for each "id run n" that a person read.
export function summaryOf(lines: readonly E7Line[], cases: readonly E7Case[], runs: number, corrections?: Readonly<Record<string, number>>): E7Summary {
  const byKey = new Map<string, E7Line[]>();
  const inputs = new Map(cases.map((item) => [item.id, inputOf(item)]));
  for (const line of lines) if (inputs.get(line.id) === line.input) byKey.set(keyOf(line.id, line.run), [...(byKey.get(keyOf(line.id, line.run)) ?? []), line]);
  const numbers = Array.from({ length: runs }, (_, at) => at + 1);
  const missing: string[] = [];
  const good: { item: E7Case; line: E7Line; results: CheckResult[] }[] = [];
  // The replies that are missing, with only the failures that stay.
  const lost: { item: E7Case; line: E7Line; results: CheckResult[] }[] = [];
  for (const run of numbers)
    for (const item of cases) {
      const all = byKey.get(keyOf(item.id, run)) ?? [];
      const line = all.at(-1);
      const kept = all.flatMap((one) => scoreLine(one, item).filter(({ measure, ok }) => !ok && READS_ALWAYS.has(measure)));
      if (line !== undefined && isResult(line)) good.push({ item, line, results: scoreLine(line, item).map((result) => (kept.some(({ name }) => name === result.name) ? { ...result, ok: false } : result)) });
      else {
        missing.push(`${keyOf(item.id, run)}: ${line?.error ?? "no reply"}`);
        if (line !== undefined && kept.length > 0) lost.push({ item, line, results: kept.filter(({ name }, at) => kept.findIndex((other) => other.name === name) === at) });
      }
    }
  const scored = [...good, ...lost];
  const inRun = (run: number) => good.filter(({ line }) => line.run === run);
  const ratesOf = (measure: Measure, group?: Group) => numbers.map((run) => rateOf(scored.filter(({ line }) => line.run === run).flatMap(({ item, results }) => (group === undefined || item.group === group ? results.filter((result) => result.measure === measure) : []))));
  const all = Object.keys(MEASURES) as Measure[];
  const measures = Object.fromEntries(
    all.map((measure) => {
      const rates = ratesOf(measure);
      return [measure, { runs: rates, worst: worstRate(rates), failed: scored.flatMap(({ line, results }) => results.filter((result) => result.measure === measure && !result.ok).map(({ name }) => ({ id: line.id, run: line.run, check: name }))) }];
    }),
  ) as unknown as E7Summary["measures"];
  const groups = Object.fromEntries(
    GROUPS.filter((group) => cases.some((item) => item.group === group)).map((group) => [group, Object.fromEntries(all.map((measure) => [measure, worstRate(ratesOf(measure, group))] as const).filter(([, { of }]) => of > 0))]),
  ) as E7Summary["groups"];
  const counted = numbers.map((run) => {
    const found = cases.flatMap(({ id }) => corrections?.[keyOf(id, run)] ?? []);
    return found.length === 0 ? null : found.reduce((sum, count) => sum + count, 0);
  });
  const most = good.reduce<E7Line | null>((max, { line }) => (max === null || line.modelCalls > max.modelCalls ? line : max), null);
  return {
    complete: missing.length === 0,
    expected: cases.length * runs,
    got: good.length,
    missing,
    measures,
    groups,
    firstWords: worstTimes(numbers.map((run) => timesOf(inRun(run).flatMap(({ line }) => line.firstWordsMs ?? [])))),
    total: worstTimes(numbers.map((run) => timesOf(inRun(run).map(({ line }) => line.totalMs)))),
    calls: { model: good.reduce((sum, { line }) => sum + line.modelCalls, 0), tools: good.reduce((sum, { line }) => sum + line.calls.length, 0), mostModel: most && { id: most.id, run: most.run, calls: most.modelCalls } },
    corrections: counted.every((count) => count === null) ? null : { runs: counted, worst: Math.max(...counted.map((count) => count ?? 0)) },
  };
}

const rateText = ({ pass, of }: Rate): string => (of === 0 ? "not measured" : `${pass} of ${of}`);
const seconds = (times: Times | null): string => (times === null ? "not measured" : `median ${(times.median / 1000).toFixed(1)} s, longest ${(times.max / 1000).toFixed(1)} s`);

export function summaryText(summary: E7Summary): string {
  const { complete, expected, got, missing, measures, groups, firstWords, total, calls, corrections } = summary;
  const entries = Object.entries(measures) as [Measure, E7Summary["measures"][Measure]][];
  return [
    complete ? `${got} replies. Each measure gives the worst run.` : `NOT COMPLETE: ${got} of ${expected} replies. Run the same command again for the missing ones. These scores do not decide a gate.`,
    ...missing.map((text) => `  missing ${text}`),
    ...entries.map(([measure, { runs, worst }]) => `${MEASURES[measure]}: ${rateText(worst)} (runs: ${runs.map(rateText).join(", ")})`),
    corrections === null ? "Corrections: no person counted them yet" : `Corrections: ${corrections.worst} (runs: ${corrections.runs.map((count) => count ?? "not counted").join(", ")})`,
    `First words: ${seconds(firstWords.worst)}`,
    `Whole reply: ${seconds(total.worst)}`,
    `Calls: ${calls.model} model calls, ${calls.tools} tool calls${calls.mostModel ? `, at most ${calls.mostModel.calls} model calls in ${calls.mostModel.id} run ${calls.mostModel.run}` : ""}`,
    "Worst run of each group:",
    ...Object.entries(groups).map(([group, rates]) => `  ${group}: ${Object.entries(rates).map(([measure, rate]) => `${measure} ${rateText(rate)}`).join(", ")}`),
    ...entries.flatMap(([measure, { failed }]) => failed.map(({ id, run, check }) => `  failed ${measure}: ${id} run ${run}: ${check}`)),
  ].join("\n");
}

// The scores of saved replies against a key, such as the key of a real scheme in inputs/. The worst reply counts for each measure.
export function keyText(key: ExplainKey, replies: readonly Readonly<{ name: string; text: string }>[]): string {
  const scores = replies.map(({ name, text }) => ({ name, score: scoreKey(key, text) }));
  const found = Math.min(...scores.map(({ score }) => score.facts - score.missing.length));
  const wrong = Math.max(...scores.map(({ score }) => score.wrong.length));
  return [
    key.state === "approved" ? `Key: ${key.scheme}. ${key.approvedBy} approved it on ${key.approvedOn}.` : `Key: ${key.scheme}. It is a DRAFT that no person approved, so these scores do not decide a gate.`,
    ...scores.flatMap(({ name, score }) => [`${name}: ${score.facts - score.missing.length} of ${score.facts} facts, ${score.wrong.length} wrong statements`, ...score.missing.map((id) => `  missing ${id}`), ...score.wrong.map((id) => `  wrong ${id}`)]),
    `Complete, worst reply: ${found} of ${key.facts.length}`,
    `Wrong statements, worst reply: ${wrong}`,
    ...(replies.length < 3 ? [`Only ${replies.length} of 3 replies: the worst of three must pass.`] : []),
  ].join("\n");
}
