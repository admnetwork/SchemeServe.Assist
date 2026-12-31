// The rules run of E4 (slice 18 Task 6). It matches the units of the specification with the questions of a finished build, on the real
// model, and saves each reply. It makes the calls of the product (src/jobs/build/match-run.ts). README.md, "The rules", has the steps.
//
// The report says what the run gave. It is not a score, because no answer key of the rules is approved (Task 14).
//
// The state comes only from the saved replies. So a run that stopped goes on from them, and a change of the code after the run needs no
// new call: replayedRules reads the same replies with the code of today.

import { parseArgs } from "node:util";
import type { FetchLike } from "../../src/client/auth";
import { ACT_ACCEPT } from "../../src/domain/act-stream";
import { compareUnits, type ComparedItem, type ItemPair } from "../../src/domain/build/rules/compare";
import { specEndorsements, type SpecEndorsements } from "../../src/domain/build/rules/endorsement-record";
import { matchCounts, matchedUnits, matchInput, openGroups, startMatch, type MatchedUnit, type MatchFailure, type RuleMatch } from "../../src/domain/build/rules/match";
import type { GivenResult, RulesInput } from "../../src/domain/build/rules/match-reply";
import { referenceOf, ruleItems } from "../../src/domain/build/rules/record";
import type { ResultKind, RuleResultCondition } from "../../src/domain/build/rules/result";
import type { SpecUnit } from "../../src/domain/build/rules/units";
import type { SpecSection } from "../../src/domain/build/spec-sections";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { decisionGroups, type GroupKind } from "../../src/domain/build/rules/decision-groups";
import { buildReview, type OpenReason } from "../../src/domain/build/rules/review";
import { NO_CHOICES } from "../../src/domain/build/rules/review-choice";
import { ruleTexts } from "../../src/domain/build/rules/review-signs";
import { ruleSummary, wordsText } from "../../src/domain/rules/words";
import { recordOutcome, runMatch } from "../../src/jobs/build/match-run";
import { rulesCall } from "../../src/jobs/build/rule-calls";
import type { ReasoningEffort } from "../../src/worker/model";
import { refuseOtherRuns } from "../active-runs";
import { costsOf, costText, measuredCall, seconds, type CallUsage, type Costs } from "../measures";
import { e4RulesInputHash, e4RulesPromptHash } from "../prompt";
import { DEFAULT_BASE_URL, isDone, readBase, readLines, type CommandIo, type E1Line } from "../runner";
import { correctionsOf, loadE4, planOf, summarizeE4, waitOf } from "./build";

export const RULES_FILE = "e4-rules.jsonl";
export const RULES_SET_FILE = "e4-rules-set.json";
export const RULES_SUMMARY_FILE = "e4-rules-summary.json";

const EFFORTS = ["max", "high"] as const satisfies readonly ReasoningEffort[];
type RunEffort = (typeof EFFORTS)[number];

// build, out, and replay are folders.
export type RulesArgs = { build?: string; out?: string; replay?: string; effort?: RunEffort; base: string; json: boolean };

export function readRulesArgs(argv: readonly string[]): RulesArgs {
  const { values } = parseArgs({ args: [...argv], options: { build: { type: "string" }, out: { type: "string" }, effort: { type: "string" }, base: { type: "string" }, replay: { type: "string" }, json: { type: "boolean", default: false } } });
  const { build, out, replay, json } = values;
  const base = readBase(values.base ?? DEFAULT_BASE_URL);
  if (replay !== undefined) {
    if ([build, out, values.effort, values.base].some((value) => value !== undefined)) throw new Error("--replay makes no call. It goes only with --json.");
    return { replay, base, json };
  }
  const effort = EFFORTS.find((one) => one === values.effort);
  if (effort === undefined) throw new Error(`Give --effort ${EFFORTS.join(" or ")}.`);
  if (build === undefined && out === undefined) throw new Error("Give --build with the folder of a finished run of E4, or --out with a rules run that goes on.");
  return { build, out, effort, base, json };
}

export type RulesIo = Pick<CommandIo, "fetch" | "now" | "progress" | "read" | "append" | "write" | "processes" | "ownPid">;

const inFolder = (folder: string, name: string) => `${folder.replace(/\/+$/, "")}/${name}`;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];

// The question set that a rules run uses. folder is the name of the folder of its build. questions counts the questions of the key that the
// build has.
export type RulesBuild = { folder: string; isComplete: boolean; questions: { of: number; passed: number }; set: QuestionSet };

// A run of E4 saves its calls and no set. The set is the end of the same calls, so code makes it again with the functions of the build.
// The rules run then keeps the set in its own folder, so that a later change of the build code cannot change it.
export function savedBuild(text: string, folder: string): RulesBuild {
  const input = loadE4();
  const lines = readLines(text);
  const read = planOf(lines, input);
  const { complete, keyScore } = summarizeE4(lines, input, isDone, null);
  if (!read.ok || !complete) throw new Error("The build of the folder is not complete. Give the folder of another run.");
  return { folder: folder.replace(/\/+$/, "").split("/").at(-1)!, isComplete: complete, questions: { of: keyScore.built.of, passed: keyScore.built.passed }, set: correctionsOf(read.plan, lines, input).build.set };
}

function buildOfRun({ build }: RulesArgs, outDir: string, io: RulesIo): { build: RulesBuild; isNew: boolean } {
  const saved = io.read(inFolder(outDir, RULES_SET_FILE));
  const held = saved === undefined ? undefined : (JSON.parse(saved) as RulesBuild);
  if (build === undefined) {
    if (held === undefined) throw new Error("The folder of --out has no rules run. Give --build with the folder of a finished run of E4.");
    return { build: held, isNew: false };
  }
  const text = io.read(inFolder(build, "e4.jsonl"));
  if (text === undefined) throw new Error("The folder of --build has no e4.jsonl.");
  const own = savedBuild(text, build);
  if (held !== undefined && JSON.stringify(held.set) !== JSON.stringify(own.set)) throw new Error("The folder has a rules run with another question set. Give a new --out.");
  return { build: own, isNew: held === undefined };
}

// One call. The case id has the group and the pass, such as "group-3~again". A group can have more than one last call, such as
// "group-3~last" and "group-3~last-2". A call with no sign has a second line with the same id.
// status is null when the connection broke. body is the body of the act route, so it holds the reply of the model or the error.
export type RulesLine = CallUsage & Required<Pick<E1Line, "caseId" | "attemptDurationsMs">> & {
  groupId: string;
  pass: "first" | "again" | "last";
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

const readRulesLines = (text: string | undefined): RulesLine[] => readLines(text ?? "") as unknown as RulesLine[];
const hasReply = ({ status, body }: RulesLine) => status === 200 && isObject(body) && isObject(body.reply);

// The state after the saved replies, with the code of today. notUsed counts the replies of a call that the code of today does not make.
async function replay(lines: readonly RulesLine[], sections: readonly SpecSection[], set: QuestionSet): Promise<{ match: RuleMatch; notUsed: number }> {
  let match = startMatch(sections);
  let notUsed = 0;
  for (const { groupId, unitIds, status, body } of lines) {
    const group = match.groups.find(({ id }) => id === groupId);
    if (group === undefined || unitIds.some((id) => !group.unitIds.includes(id))) throw new Error("The units or the groups changed after the run. The saved replies do not fit, so make a new run.");
    const input = matchInput(match, groupId, set);
    if (input === null) {
      notUsed += 1;
      continue;
    }
    const send: FetchLike = async () => {
      if (status === null) throw new TypeError("The connection broke.");
      return new Response(JSON.stringify(body), { status });
    };
    const { outcome } = await rulesCall(send, new AbortController().signal, input);
    match = recordOutcome(match, groupId, outcome, set);
  }
  return { match, notUsed };
}

// The tables of the specification that hold the rules. A row has a result when it is done and the model gave one of this kind for it.
const TABLES: readonly { name: string; section: string; kind: ResultKind }[] = [
  { name: "Referral rules", section: "7.1 Referral Rules", kind: "refer" },
  { name: "Decline rules", section: "7.2 Decline Rules", kind: "decline" },
  { name: "Warnings", section: "7.3 Validation Warnings", kind: "warning" },
  { name: "Endorsements", section: "8. Endorsements", kind: "endorsement" },
  { name: "Endorsement triggers", section: "8.1 Endorsement Trigger Rules", kind: "endorsement-trigger" },
];

// kinds has the kinds of the good results. why is empty for a row or a unit with nothing lost.
export type UnitReport = { unitId: string; label: string; section: string; state: MatchedUnit["state"]; kinds: ResultKind[]; untested: string[]; why: string[]; hasProposed: boolean };
// withUntested counts the rows with a result that names a fact that no question tests.
export type TableReport = { name: string; withResult: number; withUntested: number; rows: UnitReport[] };
// words has one text for each rule. covers has the narrower rules that are inside this one, and that are no item. levels is empty when the specification gives no authority level.
export type ItemReport = { id: string; kind: ResultKind; reason: string | null; endorsement: string | null; levels: number[]; untested: string[]; needsDecision: boolean; isCompared: boolean; words: string[]; sources: { unitId: string; label: string; section: string; quote: string }[]; covers: { unitId: string; label: string; section: string }[] };
export type PairReport = { kind: ItemPair["kind"]; items: { id: string; labels: string[]; words: string[] }[] };

// The choices of the person at the start of the review (decision-groups.ts). There are no suggested questions here, so each rule with a
// missing question counts by itself. remarks has the texts that the model called a remark. A wrong one hides a question, so read them.
export type ChoicesReport = { toMake: number; groups: { kind: GroupKind; isOpen: boolean; members: string[] }[]; singles: { label: string; why: OpenReason[]; untested: string[] }[]; pairs: number; remarks: { label: string; text: string }[] };

export type RulesReport = {
  promptHash: string;
  // False when the prompt, the specification, the groups, or the set changed after the run. The replies are then read with the code of today.
  isSameInputs: boolean;
  effort: RunEffort;
  models: string[];
  build: Omit<RulesBuild, "set">;
  // True when each unit is done or not built.
  isComplete: boolean;
  counts: ReturnType<typeof matchCounts>;
  groups: number;
  // unknown counts the entries for a unit that was not in the call.
  unknown: number;
  notUsed: number;
  calls: (CallUsage & Pick<RulesLine, "caseId" | "status" | "durationMs"> & { units: number })[];
  measures: Costs & { waitSeconds: number };
  tables: TableReport[];
  // The groups whose last call failed.
  failures: { groupId: string; kind: MatchFailure["kind"]; units: number; why: string }[];
  // Each unit that is not done, in any section.
  notDone: UnitReport[];
  // The units with a result and a line that no quote touches.
  openLines: { label: string; section: string; lines: string[] }[];
  items: ItemReport[];
  pairs: PairReport[];
  choices: ChoicesReport;
  endorsements: { built: Omit<SpecEndorsements["built"][number], "unit">[]; refused: Omit<SpecEndorsements["refused"][number], "unit">[]; unread: string[] };
};

const labelOf = (unit: SpecUnit) => referenceOf(unit) ?? unit.cells[0] ?? (unit.text.length > 80 ? `${unit.text.slice(0, 80)}...` : unit.text);

const conditionText = ({ question, measure, test, answers }: RuleResultCondition) => `${question}${measure === "answer" ? "" : ` (${measure})`} ${test} ${answers.join(" or ")}`;
const givenText = ({ kind, anyOf }: GivenResult) => `${kind}${anyOf.length === 0 ? " with no condition" : ` when ${anyOf.map((entry) => entry.map(conditionText).join(" and ")).join(", or ")}`}`;

const failureText = (failure: MatchFailure) => (failure.kind === "call-failed" ? failure.message : FAILURE_TEXT[failure.kind]);
const FAILURE_TEXT = { "too-large": "The group is too large for one call.", unreadable: "Assist cannot read the reply." } as const;

function unitReport({ unit, state, results, wrong, problem, failure }: MatchedUnit): UnitReport {
  const failed = failure === null ? [] : [failureText(failure)];
  const faults = wrong.map(({ given, faults: own }) => `The model gave: ${givenText(given)}. ${own.map(({ text }) => text).join(" ")}`);
  // The person must accept such a number, so the row does not count as a row with a result.
  const proposed = results.flatMap((one) => (one.proposed === undefined ? [] : [`The model gave no number for ${one.proposed.question}. Assist proposes ${one.proposed.number}.`]));
  const why = state === "waiting" ? ["A call is still necessary."] : [...failed, ...(problem === null ? [] : [problem]), ...faults];
  return { unitId: unit.id, label: labelOf(unit), section: unit.sectionTitle, state, kinds: unique(results.map(({ result }) => result.kind)), untested: results.flatMap(({ result }) => result.untested ?? []), why: state === "done" ? proposed : [...why, ...proposed], hasProposed: proposed.length > 0 };
}

function tableReport(units: readonly MatchedUnit[], { name, section, kind }: (typeof TABLES)[number]): TableReport {
  const rows = units.filter(({ unit }) => unit.source === "row" && unit.sectionTitle === section).map(unitReport);
  const whyNot = ({ kinds }: UnitReport): string[] => {
    if (kinds.length === 0) return ["The model gave no result."];
    if (!kinds.includes(kind)) return [`The model gave only: ${kinds.join(", ")}.`];
    // A row of section 8 also has a column for its trigger.
    return kind === "endorsement" && !kinds.includes("endorsement-trigger") ? ["The model gave an endorsement and no trigger."] : [];
  };
  // A row that is not done can have a good result too. It does not count, because a part of it is lost.
  const counted = rows.filter(({ state, kinds, hasProposed }) => state === "done" && !hasProposed && kinds.includes(kind));
  return { name, withResult: counted.length, withUntested: counted.filter(({ untested }) => untested.length > 0).length, rows: rows.map((row) => (row.state === "done" ? { ...row, why: [...row.why, ...whyNot(row)] } : row)) };
}

function itemReports(items: readonly ComparedItem[], units: readonly MatchedUnit[], set: QuestionSet): ItemReport[] {
  const texts = ruleTexts(set, (text) => text);
  const unitOf = new Map(units.map((one) => [one.unit.id, one]));
  // The person chooses a missing level in the review. The words have no level, so this one shows nowhere.
  const built = ruleItems(items, { set, authorityLevel: 10 });
  return items.map(({ id, result, levels, untested, needsDecision, isCompared, sources, covers }, index) => {
    const found = sources.map((source) => ({ source, own: unitOf.get(source.unitId)! })).map(({ source, own }) => ({ unit: own.unit, given: own.results.find(({ result, quote }) => result === source.result || (quote.start === source.quote.start && quote.end === source.quote.end && result.kind === source.result.kind && result.reason === source.result.reason))!.given }));
    const rules = built[index]!.rules.map(({ rule }) => {
      const words = ruleSummary(rule, texts);
      return words === null ? "Assist has no words for this rule." : wordsText(words);
    });
    // A warning has no rule record, so it has the conditions of the model.
    const words = result.kind === "warning" ? [givenText(found[0]!.given)] : rules;
    return { id, kind: result.kind, reason: result.reason, endorsement: result.endorsement, levels, untested, needsDecision, isCompared, words, sources: found.map(({ unit, given }) => ({ unitId: unit.id, label: labelOf(unit), section: unit.sectionTitle, quote: given.quote })), covers: covers.map(({ unitId }) => unitOf.get(unitId)!.unit).map((unit) => ({ unitId: unit.id, label: labelOf(unit), section: unit.sectionTitle })) };
  });
}

function choicesReport(units: readonly MatchedUnit[], sections: readonly SpecSection[], set: QuestionSet): ChoicesReport {
  const review = buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, NO_CHOICES);
  const { groups, singles, pairs, toMake } = decisionGroups(review, () => []);
  const itemOf = new Map(review.items.map((item) => [item.id, item]));
  const nameOf = (id: string) => unique(itemOf.get(id)!.sources.filter(({ decides }) => decides).map(({ unit }) => labelOf(unit))).join(" + ");
  return {
    toMake,
    groups: groups.map(({ kind, isOpen, members }) => ({ kind, isOpen, members: members.map(({ itemIds }) => itemIds.map(nameOf).join(" / ")) })),
    singles: singles.map(({ itemId, why }) => ({ label: nameOf(itemId), why, untested: itemOf.get(itemId)!.sources.flatMap(({ untested }) => untested ?? []) })),
    pairs: pairs.length,
    remarks: units.flatMap(({ unit, results }) => results.flatMap(({ result }) => (result.untested !== null && result.untestedKinds.includes("remark") ? [{ label: labelOf(unit), text: result.untested }] : []))),
  };
}

async function reportOf(lines: readonly RulesLine[], { set, ...build }: RulesBuild, state?: { match: RuleMatch; notUsed: number }): Promise<RulesReport> {
  const { sections } = loadE4();
  const [{ effort, promptHash }] = lines as [RulesLine];
  // A run that ends has its state already.
  const { match, notUsed } = state ?? (await replay(lines, sections, set));
  const units = matchedUnits(match, set);
  const compared = compareUnits(units, { set });
  const items = itemReports(compared.items, units, set);
  const itemOf = (id: string) => {
    const { sources, words } = items.find((item) => item.id === id)!;
    return { id, labels: sources.map(({ label }) => label), words };
  };
  const inputHash = await e4RulesInputHash(sections, set, effort);
  const counts = matchCounts(units);
  const { built, refused, unread } = specEndorsements(sections);
  return {
    promptHash,
    isSameInputs: lines.every((line) => line.inputHash === inputHash),
    effort,
    models: unique(lines.flatMap(({ model }) => model ?? [])),
    build,
    isComplete: counts.failed + counts.waiting === 0,
    counts,
    groups: match.groups.length,
    unknown: match.unknown,
    notUsed,
    calls: lines.map(({ caseId, status, durationMs, unitIds, model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit }) => ({ caseId, status, durationMs, units: unitIds.length, model, promptTokens, cachedPromptTokens, completionTokens, reasoningTokens, atLimit })),
    measures: { ...costsOf(lines), waitSeconds: seconds(waitOf(lines)) },
    tables: TABLES.map((table) => tableReport(units, table)),
    failures: match.groups.flatMap(({ id, failure }) => {
      const failed = units.filter((one) => one.groupId === id && one.state === "failed").length;
      return failure === null || failed === 0 ? [] : [{ groupId: id, kind: failure.kind, units: failed, why: failureText(failure) }];
    }),
    notDone: units.filter(({ state }) => state !== "done").map(unitReport),
    openLines: units.filter(({ openLines }) => openLines.length > 0).map(({ unit, openLines }) => ({ label: labelOf(unit), section: unit.sectionTitle, lines: openLines })),
    items,
    pairs: compared.pairs.map(({ kind, itemIds }) => ({ kind, items: itemIds.map(itemOf) })),
    choices: choicesReport(units, sections, set),
    endorsements: { built: built.map(({ unit: _unit, ...one }) => one), refused: refused.map(({ unit: _unit, ...one }) => one), unread: unread.map(({ text }) => text) },
  };
}

// The report as text for a person.
export function rulesText(report: RulesReport): string {
  const { promptHash, isSameInputs, effort, build, isComplete, counts, unknown, notUsed, measures, tables, failures, notDone, openLines, items, pairs, choices, endorsements } = report;
  const inTables = new Set(tables.flatMap(({ rows }) => rows.map(({ unitId }) => unitId)));
  const others = items.filter(({ sources }) => sources.every(({ unitId }) => !inTables.has(unitId)));
  const kinds = unique(others.map(({ kind }) => kind)).map((kind) => `${others.filter((item) => item.kind === kind).length} ${kind}`);
  // The units of a failed or a waiting group have one line here, because a group can have 40 of them. A row of a table has its name in it.
  const lost = (rows: readonly UnitReport[], hasNames: boolean) => [
    ...(["failed", "waiting"] as const).flatMap((state) => {
      const own = rows.filter((row) => row.state === state);
      if (own.length === 0) return [];
      return [hasNames ? `  ${state}: ${own.map(({ label }) => label).join(", ")}` : `  ${own.length} with the state ${state}`];
    }),
    ...rows.filter(({ state, why }) => (state === "done" || state === "not-built") && why.length > 0).map(({ label, state, why }) => `  ${label}:${state === "done" ? "" : ` ${state}.`} ${why.join(" ")}`),
  ];
  const otherLost = notDone.filter(({ unitId }) => !inTables.has(unitId));
  return [
    `Rules run of E4, effort ${effort}, with the build ${build.folder} (${build.questions.passed} of ${build.questions.of} questions). This is not a score, because no answer key of the rules is approved.`,
    `Prompt: ${promptHash}`,
    ...(isSameInputs ? [] : ["The prompt or the inputs changed after this run. This report reads the saved replies with the code of today."]),
    ...(isComplete ? [] : ["The run is not complete."]),
    `Calls: ${measures.calls}, ${costText(measures)}`,
    `Units: ${counts.done + counts.notBuilt + counts.failed + counts.waiting}. Done ${counts.done}, not built ${counts.notBuilt}, failed ${counts.failed}, waiting ${counts.waiting}.`,
    ...(unknown === 0 ? [] : [`Entries for a unit that was not in the call: ${unknown}`]),
    ...(notUsed === 0 ? [] : [`Saved replies that the code of today does not use: ${notUsed}`]),
    ...(failures.length === 0 ? [] : ["Failed groups:", ...failures.map(({ groupId, units, why }) => `  ${groupId}: ${units} units. ${why}`)]),
    ...tables.flatMap(({ name, withResult, withUntested, rows }) => [`${name}: ${withResult} of ${rows.length} rows have a result${withUntested === 0 ? "" : `. With a fact that no question tests: ${withUntested}`}`, ...lost(rows, true)]),
    `Other units that are not done: ${otherLost.length}`,
    ...lost(otherLost, false),
    `Units with a line that no result uses: ${openLines.length}`,
    `Items: ${items.length}. ${items.filter(({ needsDecision }) => needsDecision).length} need a decision. ${others.length} come only from text outside these tables${kinds.length === 0 ? "" : ` (${kinds.join(", ")})`}.`,
    `Rules inside a wider rule: ${items.reduce((sum, { covers }) => sum + covers.length, 0)}`,
    ...items.filter(({ covers }) => covers.length > 0).map(({ sources, covers }) => `  ${sources.map(({ label }) => label).join(" + ")} covers ${covers.map(({ label }) => label).join(", ")}`),
    `Pairs: ${pairs.length}`,
    ...pairs.flatMap(({ kind, items: two }) => [`  ${kind}: ${two.map(({ labels }) => labels.join(" + ")).join(" and ")}`, ...two.flatMap(({ words }) => words.map((text) => `    - ${text}`))]),
    `Choices to make: ${choices.toMake}. Groups ${choices.groups.filter(({ isOpen }) => isOpen).length}, single items ${choices.singles.length}, pairs ${choices.pairs}.`,
    ...choices.groups.map(({ kind, isOpen, members }) => `  ${kind}${isOpen ? "" : " (no question)"}: ${members.join(", ")}`),
    ...choices.singles.map(({ label, why, untested }) => `  one item, ${why.join(" and ")}: ${label}${untested.length === 0 ? "" : `. ${untested.join(" ")}`}`),
    `Remarks, which make no question: ${choices.remarks.length}`,
    ...choices.remarks.map(({ label, text }) => `  ${label}: ${text}`),
    `Endorsement records: ${endorsements.built.length} built, ${endorsements.built.filter(({ needsWording }) => needsWording).length} of them need the wording, ${endorsements.refused.length} refused`,
    ...endorsements.refused.map(({ identifier, title, reasons }) => `  ${identifier} ${title}: ${reasons.join(" ")}`),
  ].join("\n");
}

// What the person can do after a run that is not complete.
function nextStep({ failures }: RulesReport, open: readonly unknown[]): string[] {
  return [
    ...(failures.some(({ kind }) => kind === "too-large") ? ["A group is too large for one call, so the same run fails again. Change the groups in the code, then make a new run."] : []),
    ...(open.length === 0 ? [] : ["Start the same command again with this folder in --out. It calls only the groups that are not complete."]),
  ];
}

// The report of a saved run, with no model call.
export async function replayedRules(folder: string, read: (path: string) => string | undefined): Promise<RulesReport> {
  const [text, held] = [read(inFolder(folder, RULES_FILE)), read(inFolder(folder, RULES_SET_FILE))];
  const lines = readRulesLines(text);
  if (held === undefined || lines.length === 0) throw new Error("The folder has no saved rules run.");
  return reportOf(lines, JSON.parse(held) as RulesBuild);
}

// The units of a saved run with their results, for another evaluation that starts from the rules.
export async function savedMatch(folder: string, read: (path: string) => string | undefined): Promise<{ units: MatchedUnit[]; set: QuestionSet; sections: readonly SpecSection[] }> {
  const [text, held] = [read(inFolder(folder, RULES_FILE)), read(inFolder(folder, RULES_SET_FILE))];
  if (held === undefined || text === undefined) throw new Error(`The folder ${folder} has no saved rules run.`);
  const { sections } = loadE4();
  const { set } = JSON.parse(held) as RulesBuild;
  return { units: matchedUnits((await replay(readRulesLines(text), sections, set)).match, set), set, sections };
}

// The hash of the prompt in the eval Worker. It makes no model call.
async function checkWorker(base: string, promptHash: string, io: RulesIo): Promise<void> {
  const body: unknown = await io.fetch(`${base}/rules`, {}).then(
    (response) => response.json().catch(() => null),
    () => {
      throw new Error("The eval Worker gives no answer. Start it with pnpm eval:worker.");
    },
  );
  if (!isObject(body) || body.promptHash !== promptHash) throw new Error("The eval Worker has another prompt. Start it again from the folder of this code.");
}

export async function runRules(args: RulesArgs, outDir: string, io: RulesIo): Promise<void> {
  const { effort, base } = args;
  if (effort === undefined) throw new Error("A run needs --effort.");
  refuseOtherRuns(io.processes(), io.ownPid);
  const { sections } = loadE4();
  const { build, isNew } = buildOfRun(args, outDir, io);
  const { set } = build;
  const [promptHash, inputHash] = [await e4RulesPromptHash(), await e4RulesInputHash(sections, set, effort)];
  const file = inFolder(outDir, RULES_FILE);
  const lines = readRulesLines(io.read(file));
  if (lines.some((line) => line.inputHash !== inputHash)) throw new Error("The folder has a run with another effort, prompt, or question set. Give a new --out.");
  const { match, notUsed } = await replay(lines, sections, set);
  const open = openGroups(match, set);
  if (lines.length > 0 && open.length === 0) {
    const report = await reportOf(lines, build, { match, notUsed });
    io.progress(rulesText(report));
    for (const text of report.isComplete ? ["The folder has a complete run. Give a new --out for another run."] : nextStep(report, open)) io.progress(text);
    return;
  }
  await checkWorker(base, promptHash, io);
  if (isNew) io.write(inFolder(outDir, RULES_SET_FILE), JSON.stringify(build, null, 2));
  io.progress(`Prompt: ${promptHash}. Groups to call: ${open.length} of ${match.groups.length}, with one more call for a group with a fault, and small calls for the same fault again.`);

  const groupOf = new Map(match.groups.flatMap(({ id, unitIds }) => unitIds.map((unitId) => [unitId, id] as const)));
  const runAt = io.now();
  const post: FetchLike = (_url, init) => io.fetch(`${base}/rules?effort=${effort}`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
  const send: FetchLike = async (url, init) => {
    const unitIds = (JSON.parse(String(init.body)) as RulesInput).units.map(({ id }) => id);
    const groupId = groupOf.get(unitIds[0]!)!;
    const done = lines.filter((line) => line.groupId === groupId && hasReply(line)).length;
    const pass = done === 0 ? "first" : done === 1 ? "again" : "last";
    const startMs = io.now() - runAt;
    let usage: CallUsage = { model: null };
    const save = (status: number | null, body: unknown) => {
      const endMs = io.now() - runAt;
      const model = usage.model ?? (isObject(body) && typeof body.model === "string" ? body.model : null);
      const line: RulesLine = { caseId: `${groupId}~${pass}${done > 2 ? `-${done - 1}` : ""}`, groupId, pass, unitIds, promptHash, inputHash, effort, ...usage, model, status, durationMs: endMs - startMs, attemptDurationsMs: [endMs - startMs], runAt, startMs, endMs, body };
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
  const { match: ended, hasStopped } = await runMatch(match, open, { send, signal: new AbortController().signal, setOf: () => set });

  const report = await reportOf(lines, build, { match: ended, notUsed });
  io.write(inFolder(outDir, RULES_SUMMARY_FILE), JSON.stringify(report, null, 2));
  io.progress(rulesText(report));
  if (hasStopped) io.progress("The run stopped after too many failed calls in a row.");
  if (!report.isComplete) for (const text of nextStep(report, openGroups(ended, set))) io.progress(text);
}
