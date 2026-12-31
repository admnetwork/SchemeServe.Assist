// The ratings run of E4 (slice 12 Part B Task 19). It reads the rate tables of the specification with the questions of a finished build, on
// the real model, and saves each reply. It makes the calls of the product (src/jobs/build/rating-run.ts). README.md, "The ratings", has the
// steps. It has the form of the rules run of slice 18.
//
// The report says what the run gave. It is not a score, because nobody approved the key of the ratings (Task 23).
//
// The state comes only from the saved replies. So a run that stopped goes on from them, and a change of the code after the run needs no
// new call: replayedRatings reads the same replies with the code of today.

import { parseArgs } from "node:util";
import type { FetchLike } from "../../src/client/auth";
import { ACT_ACCEPT } from "../../src/domain/act-stream";
import { buildRating } from "../../src/domain/build/ratings/build-rating";
import { checkItems, type OpenDecision } from "../../src/domain/build/ratings/check-items";
import type { NotBuilt } from "../../src/domain/build/ratings/items";
import { prepareSet } from "../../src/domain/build/ratings/prepare-set";
import { openReadGroups, ratingSpecOf, readInput, readUnits, startRead, type RateUnitState, type RatingRead, type ReadFailure } from "../../src/domain/build/ratings/read";
import type { ReadItem } from "../../src/domain/build/ratings/read-item";
import type { GivenCell, GivenItem, RatingsInput } from "../../src/domain/build/ratings/reply";
import type { SpecSection } from "../../src/domain/build/spec-sections";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { ratingsCall } from "../../src/jobs/build/rating-calls";
import { recordReadOutcome, runRead } from "../../src/jobs/build/rating-run";
import type { ReasoningEffort } from "../../src/worker/model";
import { refuseOtherRuns } from "../active-runs";
import { costsOf, costText, measuredCall, seconds, type CallUsage, type Costs } from "../measures";
import { e4RatingsInputHash, e4RatingsPromptHash } from "../prompt";
import { DEFAULT_BASE_URL, isDone, readBase, readLines, type CommandIo, type E1Line } from "../runner";
import { keyPrices, type KeyPrice } from "./ratings-key";
import { correctionsOf, loadE4, planOf, summarizeE4, waitOf } from "./build";

export const RATINGS_FILE = "e4-ratings.jsonl";
export const RATINGS_SET_FILE = "e4-ratings-set.json";
export const RATINGS_SUMMARY_FILE = "e4-ratings-summary.json";

const EFFORTS = ["max", "high"] as const satisfies readonly ReasoningEffort[];
type RunEffort = (typeof EFFORTS)[number];

// build, out, and replay are folders.
export type RatingsArgs = { build?: string; out?: string; replay?: string; effort?: RunEffort; base: string; json: boolean };

export function readRatingsArgs(argv: readonly string[]): RatingsArgs {
  const { values } = parseArgs({ args: [...argv], options: { build: { type: "string" }, out: { type: "string" }, effort: { type: "string" }, base: { type: "string" }, replay: { type: "string" }, json: { type: "boolean", default: false } } });
  const { build, out, replay, json } = values;
  const base = readBase(values.base ?? DEFAULT_BASE_URL);
  if (replay !== undefined) {
    if ([build, out, values.effort, values.base].some((value) => value !== undefined)) throw new Error("--replay makes no call. It goes only with --json.");
    return { replay, base, json };
  }
  const effort = EFFORTS.find((one) => one === values.effort);
  if (effort === undefined) throw new Error(`Give --effort ${EFFORTS.join(" or ")}.`);
  if (build === undefined && out === undefined) throw new Error("Give --build with the folder of a finished run of E4, or --out with a ratings run that goes on.");
  return { build, out, effort, base, json };
}

export type RatingsIo = Pick<CommandIo, "fetch" | "now" | "progress" | "read" | "append" | "write" | "processes" | "ownPid">;

const inFolder = (folder: string, name: string) => `${folder.replace(/\/+$/, "")}/${name}`;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];

// The question set of a ratings run. folder is the name of the folder of its build. questions counts the questions of the key that the
// build has.
export type RatingsBuild = { folder: string; questions: { of: number; passed: number }; set: QuestionSet };

// A run of E4 saves its calls and no set. The set is the end of the same calls, so code makes it again with the functions of the build.
// The ratings run then keeps the set in its own folder, so that a later change of the build code cannot change it.
export function savedRatingsBuild(text: string, folder: string): RatingsBuild {
  const input = loadE4();
  const lines = readLines(text);
  const read = planOf(lines, input);
  const { complete, keyScore } = summarizeE4(lines, input, isDone, null);
  if (!read.ok || !complete) throw new Error("The build of the folder is not complete. Give the folder of another run.");
  return { folder: folder.replace(/\/+$/, "").split("/").at(-1)!, questions: { of: keyScore.built.of, passed: keyScore.built.passed }, set: correctionsOf(read.plan, lines, input).build.set };
}

function buildOfRun({ build }: RatingsArgs, outDir: string, io: RatingsIo): { build: RatingsBuild; isNew: boolean } {
  const saved = io.read(inFolder(outDir, RATINGS_SET_FILE));
  const held = saved === undefined ? undefined : (JSON.parse(saved) as RatingsBuild);
  if (build === undefined) {
    if (held === undefined) throw new Error("The folder of --out has no ratings run. Give --build with the folder of a finished run of E4.");
    return { build: held, isNew: false };
  }
  const text = io.read(inFolder(build, "e4.jsonl"));
  if (text === undefined) throw new Error("The folder of --build has no e4.jsonl.");
  const own = savedRatingsBuild(text, build);
  if (held !== undefined && JSON.stringify(held.set) !== JSON.stringify(own.set)) throw new Error("The folder has a ratings run with another question set. Give a new --out.");
  return { build: own, isNew: held === undefined };
}

// One call. The case id has the group and the pass, such as "group-2~again". status is null when the connection broke. body is the body of
// the act route, so it holds the reply of the model or the error.
export type RatingsLine = CallUsage & Required<Pick<E1Line, "caseId" | "attemptDurationsMs">> & {
  groupId: string;
  pass: "first" | "again";
  unitIds: string[];
  promptHash: string;
  inputHash: string;
  effort: RunEffort;
  status: number | null;
  durationMs: number;
  // The times on the clock of the runner. runAt is the start of the run of the line (TimedLine in build.ts).
  runAt: number;
  startMs: number;
  endMs: number;
  body: unknown;
};

const readRatingsLines = (text: string | undefined): RatingsLine[] => readLines(text ?? "") as unknown as RatingsLine[];
const hasReply = ({ status, body }: RatingsLine) => status === 200 && isObject(body) && isObject(body.reply);

// The state after the saved replies, with the code of today. notUsed counts the replies of a call that the code of today does not make.
async function replay(lines: readonly RatingsLine[], sections: readonly SpecSection[], set: QuestionSet): Promise<{ read: RatingRead; notUsed: number }> {
  let read = startRead(sections);
  let notUsed = 0;
  for (const { groupId, unitIds, status, body } of lines) {
    const group = read.groups.find(({ id }) => id === groupId);
    if (group === undefined || unitIds.some((id) => !group.unitIds.includes(id))) throw new Error("The units or the groups changed after the run. The saved replies do not fit, so make a new run.");
    const input = readInput(read, groupId, set);
    if (input === null) {
      notUsed += 1;
      continue;
    }
    const send: FetchLike = async () => {
      if (status === null) throw new TypeError("The connection broke.");
      return new Response(JSON.stringify(body), { status });
    };
    const { outcome } = await ratingsCall(send, new AbortController().signal, input);
    read = recordReadOutcome(read, groupId, outcome, set);
  }
  return { read, notUsed };
}

export type UnitLine = { label: string; section: string; state: RateUnitState["state"]; why: string };
// why has the faults of a wrong item, and the reasons of an item that goes aside.
export type ItemLine = { state: ReadItem["state"]; label: string; subject: string; factors: string[]; cells: string[]; why: string[]; units: string[] };

export type RatingsReport = {
  promptHash: string;
  // False when the prompt, the specification, the groups, or the set changed after the run. The replies are then read with the code of today.
  isSameInputs: boolean;
  effort: RunEffort;
  models: string[];
  build: Omit<RatingsBuild, "set">;
  // True when no group failed and no call is still necessary.
  isComplete: boolean;
  counts: Record<RateUnitState["state"], number>;
  groups: number;
  notUsed: number;
  calls: (CallUsage & Pick<RatingsLine, "caseId" | "status" | "durationMs"> & { units: number })[];
  measures: Costs & { waitSeconds: number };
  failures: { groupId: string; kind: ReadFailure["kind"]; units: number; why: string }[];
  // Section 6 of the specification is the rating guide. Each of its units is here.
  guide: UnitLine[];
  // Each unit outside the guide that is not done.
  notDone: UnitLine[];
  openAmounts: { label: string; section: string; amounts: string[] }[];
  items: ItemLine[];
  decisions: OpenDecision[];
  // The rating of the built items, with the default settings and no IPT rate.
  rating: { ok: true; tables: string[]; rows: number; noRow: OpenDecision[] } | { ok: false; reasons: string[] };
  // The prices of the draft key, with the default settings and IPT of 12%.
  prices: KeyPrice[];
  // What the editor names as not in the rating.
  notBuilt: NotBuilt[];
};

const FAILURE_TEXT = { "too-large": "The group is too large for one call.", unreadable: "Assist cannot read the reply." } as const;
const failureText = (failure: ReadFailure) => (failure.kind === "call-failed" ? failure.message : FAILURE_TEXT[failure.kind]);
const labelOf = ({ text }: { text: string }) => (text.length > 90 ? `${text.slice(0, 90)}...` : text);

function unitLine({ unit, state, reason, problem, failure, items }: RateUnitState): UnitLine {
  const why = [...(reason === null ? [] : [reason]), ...(failure === null ? [] : [failureText(failure)]), ...(problem === null ? [] : [problem]), ...(state === "item" ? unique(items.map(({ given }) => given.label)) : [])];
  return { label: labelOf(unit), section: unit.sectionTitle, state, why: why.join(" ") };
}

function cellText({ label, when, result, value, isDiscount, alsoRefers, reason }: GivenCell, { factors }: GivenItem): string {
  const matches = when.flatMap(({ answers, from, to }, index) => {
    const name = factors[index]?.question ?? factors[index]?.fact ?? "?";
    if (answers !== null) return [`${name} is ${answers.join(" or ")}`];
    return from === null && to === null ? [] : [`${name} from ${from ?? "any"} to ${to ?? "any"}`];
  });
  const outcome = result === "number" ? `${isDiscount ? "-" : ""}${value ?? "?"}${alsoRefers ? " and refer" : ""}` : `${result}${reason === null ? "" : ` (${reason})`}`;
  return `${label}: ${outcome}${matches.length === 0 ? "" : ` when ${matches.join(" and ")}`}`;
}

function itemLine(one: ReadItem): ItemLine {
  const { given, state } = one;
  const covers = given.covers === null ? (given.coverWords === null ? "" : `, covers "${given.coverWords}"`) : `, covers ${given.covers.join(" and ")}`;
  return {
    state,
    label: given.label,
    subject: `${given.basis} of ${given.cover ?? `the ${given.target}`}${covers}${given.appliesTo === "new-business" ? "" : `, ${given.appliesTo}`}`,
    factors: given.factors.map(({ question, fact }) => question ?? `no question: ${fact}`),
    cells: given.cells.map((cell) => cellText(cell, given)),
    why: state === "wrong" ? one.faults : state === "aside" ? one.reasons : [],
    units: unique([...given.cells.map(({ unitId }) => unitId), ...given.alsoFrom]),
  };
}

const IN_GUIDE = /^6[. ]/;

async function reportOf(lines: readonly RatingsLine[], { set, ...build }: RatingsBuild, state?: { read: RatingRead; notUsed: number }): Promise<RatingsReport> {
  const { sections } = loadE4();
  const [{ effort, promptHash }] = lines as [RatingsLine];
  // A run that ends has its state already.
  const { read, notUsed } = state ?? (await replay(lines, sections, set));
  const units = readUnits(read, set);
  const { spec, aside, wrong } = ratingSpecOf(read, set);
  const count = (one: RateUnitState["state"]) => units.filter((unit) => unit.state === one).length;
  const counts = { item: count("item"), "no-rate": count("no-rate"), "not-built": count("not-built"), failed: count("failed"), waiting: count("waiting"), "not-sent": count("not-sent") };
  const isGuide = ({ unit }: RateUnitState) => IN_GUIDE.test(unit.sectionTitle);
  const isLost = ({ state: own }: RateUnitState) => own === "not-built" || own === "failed" || own === "waiting";
  const built = unique(units.flatMap(({ items }) => items)).filter((one) => one.state === "built" && spec.items.some(({ id }) => id === one.item.id));
  const prepared = prepareSet(set, spec);
  const rating = prepared.ok ? buildRating(spec, prepared.prepared) : { ok: false as const, reasons: [prepared.reason] };
  const inputHash = await e4RatingsInputHash(sections, set, effort);
  return {
    promptHash,
    isSameInputs: lines.every((line) => line.inputHash === inputHash),
    effort,
    models: unique(lines.flatMap(({ model }) => model ?? [])),
    build,
    isComplete: counts.failed + counts.waiting === 0,
    counts,
    groups: read.groups.length,
    notUsed,
    calls: lines.map(({ caseId, status, durationMs, unitIds, model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit }) => ({ caseId, status, durationMs, units: unitIds.length, model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit })),
    measures: { ...costsOf(lines), waitSeconds: seconds(waitOf(lines)) },
    failures: read.groups.flatMap(({ id, failure }) => {
      const failed = units.filter((one) => one.groupId === id && one.state === "failed").length;
      return failure === null || failed === 0 ? [] : [{ groupId: id, kind: failure.kind, units: failed, why: failureText(failure) }];
    }),
    guide: units.filter(isGuide).map(unitLine),
    notDone: units.filter((unit) => !isGuide(unit) && isLost(unit)).map(unitLine),
    openAmounts: units.filter(({ openAmounts }) => openAmounts.length > 0).map(({ unit, openAmounts }) => ({ label: labelOf(unit), section: unit.sectionTitle, amounts: openAmounts })),
    items: [...built, ...aside, ...wrong].map(itemLine),
    decisions: checkItems(spec, set).decisions,
    rating: rating.ok ? { ok: true, tables: rating.built.tables, rows: rating.built.rows.length, noRow: rating.noRow } : { ok: false, reasons: rating.reasons },
    prices: keyPrices(spec, set),
    notBuilt: spec.notBuilt ?? [],
  };
}

// The report as text for a person.
export function ratingsText(report: RatingsReport): string {
  const { promptHash, isSameInputs, effort, build, isComplete, counts, notUsed, measures, failures, guide, notDone, openAmounts, items, decisions, rating, prices, notBuilt } = report;
  const guideCount = (...states: RateUnitState["state"][]) => guide.filter(({ state }) => states.includes(state)).length;
  const itemsOf = (state: ReadItem["state"], title: string) => {
    const own = items.filter((item) => item.state === state);
    return [`${title}: ${own.length}`, ...own.flatMap(({ label, subject, cells, why }) => [`  ${label} (${subject})${why.length === 0 ? "" : `: ${why.join(" ")}`}`, ...cells.map((cell) => `    - ${cell}`)])];
  };
  return [
    `Ratings run of E4, effort ${effort}, with the build ${build.folder} (${build.questions.passed} of ${build.questions.of} questions). This is not a score, because nobody approved the key of the ratings.`,
    `Prompt: ${promptHash}`,
    ...(isSameInputs ? [] : ["The prompt or the inputs changed after this run. This report reads the saved replies with the code of today."]),
    ...(isComplete ? [] : ["The run is not complete."]),
    `Calls: ${measures.calls}, ${costText(measures)}`,
    `Units: ${Object.values(counts).reduce((sum, count) => sum + count, 0)}. In an item ${counts.item}, no rate ${counts["no-rate"]}, not built ${counts["not-built"]}, failed ${counts.failed}, waiting ${counts.waiting}, not sent ${counts["not-sent"]}.`,
    ...(notUsed === 0 ? [] : [`Saved replies that the code of today does not use: ${notUsed}`]),
    ...(failures.length === 0 ? [] : ["Failed groups:", ...failures.map(({ groupId, units, why }) => `  ${groupId}: ${units} units. ${why}`)]),
    `Rating guide: ${guide.length} units. In an item ${guideCount("item")}, no rate ${guideCount("no-rate")}, lost ${guideCount("not-built", "failed", "waiting", "not-sent")}.`,
    ...guide.filter(({ state }) => state !== "item").map(({ label, state, why }) => `  ${label}: ${state}. ${why}`),
    `Other units that are not done: ${notDone.length}`,
    ...notDone.map(({ label, state, why }) => `  ${label}: ${state}. ${why}`),
    `Units with an amount that no item uses: ${openAmounts.length}`,
    ...openAmounts.map(({ label, amounts }) => `  ${label}: ${amounts.join(", ")}`),
    ...itemsOf("built", "Items in the rating"),
    ...itemsOf("aside", "Items that the rating cannot use yet"),
    ...itemsOf("wrong", "Items with a fault"),
    `Open decisions: ${decisions.length}`,
    ...decisions.map(({ item, label, reason }) => `  ${item}, ${label}: ${reason}`),
    ...(rating.ok
      ? [`The rating builds: ${rating.tables.length} tables, ${rating.rows} rows.`, `Numbers with no row in the rating: ${rating.noRow.length}`, ...rating.noRow.map(({ item, label, reason }) => `  ${item}, ${label}: ${reason}`)]
      : [`The rating does not build: ${rating.reasons.join(" ")}`]),
    `Not in the rating, as the editor shows it: ${notBuilt.length}`,
    ...notBuilt.map(({ label, reason, source = "" }) => `  ${label}: ${reason} [${source.replaceAll("\n", "; ")}]`),
    "Prices of the draft key, with IPT of 12%. Nobody approved the key:",
    ...prices.map(({ ref, key, total, refers, note }) => `  ${ref}: ${total ?? "no price"}${refers ? " and refers" : ""}, and the key has ${key}.${note === null ? "" : ` ${note}`}`),
  ].join("\n");
}

// What the person can do after a run that is not complete.
function nextStep({ failures }: RatingsReport, open: readonly unknown[]): string[] {
  return [
    ...(failures.some(({ kind }) => kind === "too-large") ? ["A group is too large for one call, so the same run fails again. Change the groups in the code, then make a new run."] : []),
    ...(open.length === 0 ? [] : ["Start the same command again with this folder in --out. It calls only the groups that are not complete."]),
  ];
}

// The report of a saved run, with no model call.
export async function replayedRatings(folder: string, read: (path: string) => string | undefined): Promise<RatingsReport> {
  const [text, held] = [read(inFolder(folder, RATINGS_FILE)), read(inFolder(folder, RATINGS_SET_FILE))];
  const lines = readRatingsLines(text);
  if (held === undefined || lines.length === 0) throw new Error("The folder has no saved ratings run.");
  return reportOf(lines, JSON.parse(held) as RatingsBuild);
}

// The hash of the prompt in the eval Worker. It makes no model call.
async function checkWorker(base: string, promptHash: string, io: RatingsIo): Promise<void> {
  const body: unknown = await io.fetch(`${base}/ratings`, {}).then(
    (response) => response.json().catch(() => null),
    () => {
      throw new Error("The eval Worker gives no answer. Start it with pnpm eval:worker.");
    },
  );
  if (!isObject(body) || body.promptHash !== promptHash) throw new Error("The eval Worker has another prompt. Start it again from the folder of this code.");
}

export async function runRatings(args: RatingsArgs, outDir: string, io: RatingsIo): Promise<void> {
  const { effort, base } = args;
  if (effort === undefined) throw new Error("A run needs --effort.");
  refuseOtherRuns(io.processes(), io.ownPid);
  const { sections } = loadE4();
  const { build, isNew } = buildOfRun(args, outDir, io);
  const { set } = build;
  const [promptHash, inputHash] = [await e4RatingsPromptHash(), await e4RatingsInputHash(sections, set, effort)];
  const file = inFolder(outDir, RATINGS_FILE);
  const lines = readRatingsLines(io.read(file));
  if (lines.some((line) => line.inputHash !== inputHash)) throw new Error("The folder has a run with another effort, prompt, or question set. Give a new --out.");
  const { read, notUsed } = await replay(lines, sections, set);
  const open = openReadGroups(read, set);
  if (lines.length > 0 && open.length === 0) {
    const report = await reportOf(lines, build, { read, notUsed });
    io.progress(ratingsText(report));
    for (const text of report.isComplete ? ["The folder has a complete run. Give a new --out for another run."] : nextStep(report, open)) io.progress(text);
    return;
  }
  await checkWorker(base, promptHash, io);
  if (isNew) io.write(inFolder(outDir, RATINGS_SET_FILE), JSON.stringify(build, null, 2));
  io.progress(`Prompt: ${promptHash}. Groups to call: ${open.length} of ${read.groups.length}, with one more call for a group with a fault.`);

  const groupOf = new Map(read.groups.flatMap(({ id, unitIds }) => unitIds.map((unitId) => [unitId, id] as const)));
  const runAt = io.now();
  const post: FetchLike = (_url, init) => io.fetch(`${base}/ratings?effort=${effort}`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
  const send: FetchLike = async (url, init) => {
    const unitIds = (JSON.parse(String(init.body)) as RatingsInput).units.map(({ id }) => id);
    const groupId = groupOf.get(unitIds[0]!)!;
    const pass = lines.some((line) => line.groupId === groupId && hasReply(line)) ? "again" : "first";
    const startMs = io.now() - runAt;
    let usage: CallUsage = { model: null };
    const save = (status: number | null, body: unknown) => {
      const endMs = io.now() - runAt;
      const model = usage.model ?? (isObject(body) && typeof body.model === "string" ? body.model : null);
      const line: RatingsLine = { caseId: `${groupId}~${pass}`, groupId, pass, unitIds, promptHash, inputHash, effort, ...usage, model, status, durationMs: endMs - startMs, attemptDurationsMs: [endMs - startMs], runAt, startMs, endMs, body };
      lines.push(line);
      io.append(file, `${JSON.stringify(line)}\n`);
      const result = hasReply(line) ? "a reply" : `no reply (status ${status ?? "none"})`;
      io.progress(`${line.caseId}: ${unitIds.length} units, ${result}, ${seconds(line.durationMs)} s, ${line.promptTokens ?? "?"} tokens in, ${line.completionTokens ?? "?"} out`);
    };
    let response: Response;
    try {
      response = await measuredCall(post, url, init, (call) => (usage = call.usage));
    } catch (error) {
      save(null, null);
      throw error;
    }
    save(response.status, await response.clone().json().catch(() => null));
    return response;
  };
  const { read: ended, hasStopped } = await runRead(read, open, { send, signal: new AbortController().signal, setOf: () => set });

  const report = await reportOf(lines, build, { read: ended, notUsed });
  io.write(inFolder(outDir, RATINGS_SUMMARY_FILE), JSON.stringify(report, null, 2));
  io.progress(ratingsText(report));
  if (hasStopped) io.progress("The run stopped after too many failed calls in a row.");
  if (!report.isComplete) for (const text of nextStep(report, openReadGroups(ended, set))) io.progress(text);
}
