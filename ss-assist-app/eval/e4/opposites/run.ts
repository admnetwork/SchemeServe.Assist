// The evaluation of the call that compares the rules with the whole specification (slice 18, rules/opposite.ts). It makes the calls of the
// product (src/jobs/build/opposite-run.ts) on the real model, and saves each run. README.md of eval/e4, "The texts that disagree", has the steps.
//
// 1. The kennels (kennels.txt), three times for each effort. The text is made up, with two places where it disagrees with itself.
// 2. The specification of E4, one time for each effort and each saved rules run. No answer key says which places are right, so a person reads the
//    pairs. The script starts this step only when each effort found each planted place in two or more of its three runs.
//
// One call goes at a time. A run that stopped goes on from its saved lines.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { FetchLike } from "../../../src/client/auth";
import { ACT_ACCEPT } from "../../../src/domain/act-stream";
import { comparedRules, DROP_REASONS, isOtherSide, oppositeInput, specParts, type ComparedRule, type Dropped, type Opposite } from "../../../src/domain/build/rules/opposite";
import type { RiskAction } from "../../../src/domain/build/rules/review-choice";
import { specSections, type SpecSection } from "../../../src/domain/build/spec-sections";
import { runOpposites } from "../../../src/jobs/build/opposite-run";
import { buildOppositesFixedPart } from "../../../src/worker/prompts/build-opposites";
import { refuseOtherRuns } from "../../active-runs";
import { costsOf, costText, measuredCall, seconds, type MeasuredCall } from "../../measures";
import { e4OppositesPromptHash, sha256Hex } from "../../prompt";
import { DEFAULT_BASE_URL, readBase, readLines, type CommandIo } from "../../runner";
import { savedMatch } from "../rules-run";

export const OPPOSITES_FILE = "e4-opposites.jsonl";
export const OPPOSITES_SUMMARY_FILE = "e4-opposites-summary.json";
export const OPPOSITES_PAIRS_FILE = "e4-opposites-pairs.txt";

const EFFORTS = ["max", "high"] as const;
type RunEffort = (typeof EFFORTS)[number];
export const TIMES = 3;

const KENNELS = readFileSync(new URL("./kennels.txt", import.meta.url), "utf8");
// The rules of the kennels, written by hand. No match call makes them, so a run tests this call alone.
export const KENNEL_RULES: readonly (readonly [RiskAction, string])[] = [
  ["decline", "Decline a business that keeps horses overnight."],
  ["decline", "Decline a business with no licence from the council, unless it opened in the last 30 days and has applied for one."],
  ["decline", "Decline a kennel block with a thatched roof."],
  ["decline", "Decline when injury claims in the last three years total more than £20,000."],
  ["refer", "Refer when more than 40 animals stay on the same night."],
  ["refer", "Refer when injury claims in the last three years total more than £5,000."],
  ["refer", "Refer when the fence of an outdoor run is lower than two metres."],
  ["refer", "Refer a request for vet fees above £2,500 for one animal."],
];
// The two places where the text disagrees with itself: words of the rule, and words of the other text.
export const PLANTED: readonly { name: string; rule: string; other: string }[] = [
  { name: "Horses overnight", rule: "keeps horses overnight", other: "Overnight stabling of horses" },
  { name: "Animals on one night", rule: "more than 40 animals", other: "over 60 animals" },
];

// rules has the folders of saved rules runs.
export type OppositesArgs = { rules: string[]; efforts: RunEffort[]; out?: string; base: string; isDry: boolean };
export function readOppositesArgs(argv: readonly string[]): OppositesArgs {
  const { values } = parseArgs({ args: [...argv], options: { rules: { type: "string", multiple: true }, effort: { type: "string" }, out: { type: "string" }, base: { type: "string" }, "dry-run": { type: "boolean", default: false } } });
  const effort = EFFORTS.find((one) => one === values.effort);
  if (values.effort !== undefined && effort === undefined) throw new Error(`Give --effort ${EFFORTS.join(" or ")}, or leave it out for both.`);
  return { rules: values.rules ?? [], efforts: effort === undefined ? [...EFFORTS] : [effort], out: values.out, base: readBase(values.base ?? DEFAULT_BASE_URL), isDry: values["dry-run"] };
}

export type OppositesIo = Pick<CommandIo, "fetch" | "now" | "progress" | "read" | "append" | "write" | "processes" | "ownPid">;
const inFolder = (folder: string, name: string) => `${folder.replace(/\/+$/, "")}/${name}`;
const nameOf = (folder: string) => folder.replace(/\/+$/, "").split("/").at(-1)!;

// One text with its rules. name is "kennels", or the name of the folder of a rules run.
export type Subject = { name: string; sections: readonly SpecSection[]; rules: ComparedRule[] };
export function kennels(): Subject {
  const sections = specSections(KENNELS);
  const all = sections.map(({ text }) => text).join("");
  const titleAt = (at: number) => {
    let start = 0;
    return sections.find(({ text }) => (start += text.length) > at)!.title;
  };
  const rules = KENNEL_RULES.map(([action, quote]): ComparedRule => {
    const start = all.indexOf(quote);
    if (start < 0) throw new Error(`The kennels have no text "${quote}".`);
    return { key: `${action} ${start}-${start + quote.length}`, action, sections: [titleAt(start)], quotes: [quote], places: [{ start, end: start + quote.length }] };
  });
  return { name: "kennels", sections, rules };
}
async function ofRules(folder: string, read: OppositesIo["read"]): Promise<Subject> {
  const { units, set, sections } = await savedMatch(folder, read);
  return { name: nameOf(folder), sections, rules: comparedRules(units, set, sections) };
}

type Plan = { id: string; subject: Subject; effort: RunEffort };
const plansOf = (kennel: Subject, property: readonly Subject[], efforts: readonly RunEffort[]): { first: Plan[]; then: Plan[] } => ({
  first: efforts.flatMap((effort) => Array.from({ length: TIMES }, (_, index) => ({ id: `${kennel.name}~${effort}~${index + 1}`, subject: kennel, effort }))),
  then: property.flatMap((subject) => efforts.map((effort) => ({ id: `${subject.name}~${effort}~1`, subject, effort }))),
});

export type Pair = { kind: Opposite["kind"]; rule: string; other: string; section: string };
// One run. pairs has one entry for each question that the review would ask. bodies has the replies as they came.
export type OppositesLine = {
  runId: string;
  subject: string;
  effort: RunEffort;
  promptHash: string;
  inputHash: string;
  rules: number;
  seconds: number;
  calls: MeasuredCall[];
  bodies: unknown[];
  pairs: Pair[];
  dropped: (Omit<Dropped, "ruleKey"> & { rule: string | null })[];
  missing: string[];
  hasFailed: boolean;
};

const inputHashOf = async ({ sections, rules }: Subject, promptHash: string) => sha256Hex(JSON.stringify([promptHash, specParts(sections).map((part) => oppositeInput(rules, part))]));

function pairsOf(found: readonly Opposite[], { sections }: Subject): Pair[] {
  const all = sections.map(({ text }) => text).join("");
  const questions = found.filter((one, index) => !found.slice(0, index).some((other) => isOtherSide(one, other)));
  return questions.map(({ kind, own, text, sectionTitle }) => ({ kind, rule: own.map(({ start, end }) => all.slice(start, end)).join(" / "), other: text, section: sectionTitle }));
}

export const foundIn = ({ rule, other }: (typeof PLANTED)[number], pairs: readonly Pair[]) => pairs.some((pair) => (pair.rule.includes(rule) && pair.other.includes(other)) || (pair.rule.includes(other) && pair.other.includes(rule)));
// The planted places that an effort did not find in two or more of its runs.
export const lostBy = (effort: RunEffort, lines: readonly OppositesLine[]) => PLANTED.filter((one) => lines.filter((line) => line.subject === "kennels" && line.effort === effort && !foundIn(one, line.pairs)).length >= 2).map(({ name }) => name);

async function runOne({ id, subject, effort }: Plan, promptHash: string, base: string, io: OppositesIo): Promise<OppositesLine> {
  const calls: MeasuredCall[] = [];
  const bodies: unknown[] = [];
  const send: FetchLike = async (_url, init) => {
    const post: FetchLike = (_path, options) => io.fetch(`${base}/opposites?effort=${effort}`, { ...options, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
    const response = await measuredCall(post, "/opposites", init, (call) => void calls.push(call));
    bodies.push(await response.clone().json().catch(() => null));
    return response;
  };
  const start = io.now();
  const { found, dropped, missing, hasFailed } = await runOpposites(subject.rules, subject.sections, { send, signal: new AbortController().signal });
  const wordsOf = (key: string | null) => subject.rules.find((rule) => rule.key === key)?.quotes.join(" / ") ?? null;
  return {
    runId: id, subject: subject.name, effort, promptHash, inputHash: await inputHashOf(subject, promptHash), rules: subject.rules.length, seconds: seconds(io.now() - start), calls, bodies,
    pairs: pairsOf(found, subject), dropped: dropped.map(({ ruleKey, ...one }) => ({ ...one, rule: wordsOf(ruleKey) })), missing: missing.map(({ quotes }) => quotes.join(" / ")), hasFailed,
  };
}

function lineText({ runId, rules, seconds: time, calls, pairs, dropped, missing, hasFailed }: OppositesLine): string {
  const reasons = DROP_REASONS.flatMap((why) => {
    const count = dropped.filter((one) => one.why === why).length;
    return count === 0 ? [] : [`${why} ${count}`];
  });
  return [
    `${runId}: ${hasFailed ? `FAILED (status ${calls.at(-1)?.status ?? "none"})` : `${pairs.length} pairs`}, ${rules} rules, ${costText({ ...costsOf(calls.map(({ usage }) => usage)), waitSeconds: time })}`,
    `  Dropped quotes: ${dropped.length}${reasons.length === 0 ? "" : ` (${reasons.join(", ")})`}. Rules with no entry: ${missing.length}`,
    ...pairs.flatMap(({ kind, rule, other, section }) => [`  ${kind}`, `    Rule:  ${rule}`, `    Other: ${other} [${section}]`]),
    ...dropped.map(({ why, rule, quote }) => `  dropped, ${why}: ${quote} (rule: ${rule ?? "none"})`),
    ...missing.map((rule) => `  no entry: ${rule}`),
  ].join("\n");
}

export type OppositesReport = { promptHash: string; stopped: { effort: RunEffort; lost: string[] }[]; planted: { effort: RunEffort; runs: number; found: Record<string, number>; otherPairs: number }[]; runs: Omit<OppositesLine, "bodies">[] };
function reportOf(lines: readonly OppositesLine[], efforts: readonly RunEffort[], promptHash: string): OppositesReport {
  const planted = efforts.map((effort) => {
    const own = lines.filter((line) => line.subject === "kennels" && line.effort === effort);
    return { effort, runs: own.length, found: Object.fromEntries(PLANTED.map((one) => [one.name, own.filter(({ pairs }) => foundIn(one, pairs)).length])), otherPairs: own.reduce((sum, { pairs }) => sum + pairs.filter((pair) => !PLANTED.some((one) => foundIn(one, [pair]))).length, 0) };
  });
  return { promptHash, planted, stopped: efforts.map((effort) => ({ effort, lost: lostBy(effort, lines) })).filter(({ lost }) => lost.length > 0), runs: lines.map(({ bodies: _bodies, ...line }) => line) };
}

// Each pair of the property runs one time, with no effort, no run, and no kind. So the reader does not know where a pair comes from.
export function pairsForReader(lines: readonly OppositesLine[]): string {
  const pairs = new Map(lines.filter(({ subject }) => subject !== "kennels").flatMap((line) => line.pairs.map(({ rule, other }) => [[rule, other].sort().join("\n"), [rule, other].sort()] as const)));
  return [...pairs.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, [a, b]], index) => `${index + 1}.\nA: ${a}\nB: ${b}\n`).join("\n");
}

async function checkWorker(base: string, promptHash: string, io: OppositesIo): Promise<void> {
  const body: unknown = await io.fetch(`${base}/opposites`, {}).then(
    (response) => response.json().catch(() => null),
    () => {
      throw new Error("The eval Worker gives no answer. Start it with pnpm eval:worker.");
    },
  );
  if ((body as { promptHash?: unknown } | null)?.promptHash !== promptHash) throw new Error("The eval Worker has another prompt. Start it again from the folder of this code.");
}

export async function runOppositesEval({ rules, efforts, base, isDry }: OppositesArgs, outDir: string, io: OppositesIo): Promise<void> {
  const property: Subject[] = [];
  for (const folder of rules) property.push(await ofRules(folder, io.read));
  const { first, then } = plansOf(kennels(), property, efforts);
  const promptHash = await e4OppositesPromptHash();
  if (isDry) {
    for (const { id, subject } of [...first, ...then]) {
      const sizes = specParts(subject.sections).map((part) => buildOppositesFixedPart().length + JSON.stringify(oppositeInput(subject.rules, part)).length);
      io.progress(`${id}: ${subject.rules.length} rules, ${sizes.length} calls, ${sizes.join(" + ")} characters`);
    }
    io.progress("This was a dry run. It made no call and wrote no file.");
    return;
  }
  refuseOtherRuns(io.processes(), io.ownPid);
  const file = inFolder(outDir, OPPOSITES_FILE);
  const saved = readLines(io.read(file) ?? "") as unknown as OppositesLine[];
  const lines: OppositesLine[] = [];
  for (const { id, subject } of [...first, ...then]) {
    const own = saved.filter(({ runId, hasFailed }) => runId === id && !hasFailed).at(-1);
    if (own === undefined) continue;
    if (own.inputHash !== (await inputHashOf(subject, promptHash))) throw new Error("The folder has a run with another prompt, text, or rules. Give a new --out.");
    lines.push(own);
  }
  await checkWorker(base, promptHash, io);

  const runAll = async (plans: readonly Plan[]): Promise<boolean> => {
    for (const plan of plans) {
      if (lines.some(({ runId }) => runId === plan.id)) continue;
      const line = await runOne(plan, promptHash, base, io);
      io.append(file, `${JSON.stringify(line)}\n`);
      io.progress(lineText(line));
      if (line.hasFailed) {
        io.progress("The call failed, so the script stopped. Start the same command again with this folder in --out. It goes on from the saved runs.");
        return false;
      }
      lines.push(line);
    }
    return true;
  };
  const finish = () => {
    const report = reportOf(lines, efforts, promptHash);
    io.write(inFolder(outDir, OPPOSITES_SUMMARY_FILE), JSON.stringify(report, null, 2));
    if (lines.some(({ subject }) => subject !== "kennels")) io.write(inFolder(outDir, OPPOSITES_PAIRS_FILE), pairsForReader(lines));
    for (const { effort, runs, found, otherPairs } of report.planted) io.progress(`Kennels, effort ${effort}, ${runs} runs. Found: ${Object.entries(found).map(([name, count]) => `${name} ${count}`).join(", ")}. Other pairs: ${otherPairs}.`);
    return report;
  };

  if (!(await runAll(first))) return void finish();
  const { stopped } = finish();
  if (stopped.length > 0) {
    for (const { effort, lost } of stopped) io.progress(`Effort ${effort} did not find these places in 2 or more of ${TIMES} runs: ${lost.join(", ")}.`);
    const good = efforts.filter((effort) => !stopped.some((one) => one.effort === effort));
    io.progress(`The script stopped after the kennels.${good.length === 0 ? "" : ` To go on with the other effort, start it again with this --out and --effort ${good[0]}.`}`);
    return;
  }
  if (then.length === 0) return void io.progress("There is no --rules, so the script ends after the kennels.");
  if (await runAll(then)) io.progress(`Read the pairs in ${OPPOSITES_PAIRS_FILE}. The file does not say which effort found a pair.`);
  finish();
}
