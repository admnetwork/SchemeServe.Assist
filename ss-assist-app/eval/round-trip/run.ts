import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import { specSections } from "../../src/domain/build/spec-sections";
import { MAX_FAILED_CALLS } from "../../src/domain/build/spec-schedule";
import { compareBundles, type CompareItem } from "../../src/domain/bundle/compare";
import { questionSetRecords } from "../../src/domain/bundle/question-set";
import { CALCULATION_PAGE_ID } from "../../src/domain/question-set/calculation-page";
import type { QuestionSet, QuestionTrigger } from "../../src/domain/question-set/types";
import { buildMarkdown, buildVersion, type BuildVersion } from "../../src/domain/scheme-doc/build-layout";
import { specification } from "../../src/domain/scheme-doc/document";
import { refuseOtherRuns } from "../active-runs";
import { correctionsOf, E4_PLAN_ID, isFailedFix, nextCorrection, planBody, planOf, runSections, type E4Input, type TimedLine } from "../e4/build";
import { listedSection } from "../e4/list-id";
import { e4BuildWorkerHash, e4InputHash, e4ListWorkerHash, PRODUCT_EFFORTS } from "../prompt";
import { E4_CONFIGURATIONS, isDone, readLines, runE4Calls, type CommandIo, type E1Line } from "../runner";
import { roundTripFacts, roundTripSet } from "./scheme";

// The round trip of the build version (slice 13 Task 35): a made-up scheme, its specification for the build, the build of slice 11 with the
// model, and the compare of the bundles. It uses the calls and the code of E4 (eval/e4/build.ts). It has no answer key, because the scheme
// is the key, and it makes no call that suggests questions.

export const NOT_IN_FACTS = "The facts of the specification do not have the validators and the default values. So the build cannot have them, and the compare shows them as differences.";

// The fields that the person asked to see apart, by the name in Core's JSON.
const MAIN = { controlType: "type", options: "options", required: "required", text: "text" } as const;
type MainField = (typeof MAIN)[keyof typeof MAIN];

type Side<T> = { reference: T; built: T };
export type RoundTripReport = {
  // of is the number of questions and columns of the scheme, without the price page of SchemeServe. A table counts as one question.
  questions: { of: number; inFile: number; found: number; byName: number };
  // inFile says if the specification had the question. When it is true, the build lost it.
  lost: { name: string; text: string | null; inFile: boolean }[];
  changed: ({ name: string } & Partial<Record<MainField, Side<unknown>>>)[];
  // The number of the questions with a difference in each other field.
  otherFields: Record<string, number>;
  extra: string[];
  // These two are not faults of the document.
  triggers: { of: number; built: number; missing: string[]; added: string[] };
  riskGroups: { of: string[]; built: string[] };
  note: string;
};

const nameOf = ({ parent, formName, text }: CompareItem): string => `${parent === null ? "" : `${parent}_`}${formName ?? text ?? ""}`;

type Fields = Record<string, unknown>;
const fieldsOf = (set: QuestionSet): Map<string, Fields> =>
  new Map(set.questionPages.flatMap(({ questions }) => questions).flatMap((question): [string, Fields][] => [[question.formName ?? question.text ?? "", question as unknown as Fields], ...question.columns.map((column): [string, Fields] => [`${question.formName}_${column.formName ?? column.text ?? ""}`, column as unknown as Fields])]));

const triggersOf = (set: QuestionSet): QuestionTrigger[] => set.questionPages.flatMap(({ questionTriggers }) => questionTriggers);
// The target and the questions that it tests. The build can write the test of an answer in another form, so the values do not count.
const triggerWords = ({ action, targetQuestion, rules }: QuestionTrigger, nameIn: (name: string) => string): string => `${action} ${nameIn(targetQuestion ?? "")} by ${[...new Set(rules.map(({ testQuestionName }) => nameIn(testQuestionName ?? "")))].join(" and ")}`;

const optionsOf = (value: unknown) => (Array.isArray(value) ? value.map((one) => (one as { value?: unknown }).value) : value);

export function reportOf(reference: QuestionSet, built: QuestionSet, version: BuildVersion): RoundTripReport {
  const compared = compareBundles({ records: questionSetRecords(reference).records }, { records: questionSetRecords(built).records });
  if (!compared.ok) throw new Error(`The compare did not read a side: ${compared.problems.map(({ side, reason }) => `${side}, ${reason}`).join("; ")}`);
  const isOwn = ({ pageId }: CompareItem) => pageId !== CALCULATION_PAGE_ID;
  const rows = compared.questions.filter(({ reference: item }) => isOwn(item));
  const [before, after] = [fieldsOf(reference), fieldsOf(built)];
  const inFile = new Set(version.sections.flatMap(({ rows: own, table }) => [...own.map(({ text }) => text), ...(table === undefined ? [] : [table])]));
  const otherFields: Record<string, number> = {};
  const builtNames = new Map<string, string>();
  const changed = rows.flatMap((row): RoundTripReport["changed"] => {
    if (!row.found) return [];
    const [name, builtName] = [nameOf(row.reference), nameOf(row.built)];
    builtNames.set(builtName, name);
    const main: Partial<Record<MainField, Side<unknown>>> = {};
    for (const field of row.differs) {
      const label = MAIN[field as keyof typeof MAIN];
      if (label === undefined) otherFields[field] = (otherFields[field] ?? 0) + 1;
      else main[label] = { reference: optionsOf(before.get(name)?.[field]), built: optionsOf(after.get(builtName)?.[field]) };
    }
    return Object.keys(main).length === 0 ? [] : [{ name, ...main }];
  });
  const base = new Set(fieldsOf(newSchemeSet()).keys());
  const [ofTriggers, ownTriggers] = [triggersOf(reference).map((one) => triggerWords(one, (name) => name)), triggersOf(built).map((one) => triggerWords(one, (name) => builtNames.get(name) ?? name))];
  const found = rows.filter((row) => row.found);
  return {
    questions: { of: rows.length, inFile: version.questions + version.tables, found: found.length, byName: found.filter((row) => row.found && row.matchedBy === "form-name").length },
    lost: rows.flatMap((row) => (row.found ? [] : [{ name: nameOf(row.reference), text: row.reference.text, inFile: inFile.has(row.reference.text?.trim() ?? "") }])),
    changed,
    otherFields,
    extra: compared.extra.built.filter((item) => isOwn(item) && !base.has(nameOf(item))).map(nameOf),
    triggers: { of: ofTriggers.length, built: ownTriggers.length, missing: [...new Set(ofTriggers)].filter((one) => !ownTriggers.includes(one)), added: [...new Set(ownTriggers)].filter((one) => !ofTriggers.includes(one)) },
    riskGroups: { of: reference.riskGroups.map(({ name }) => name ?? ""), built: built.riskGroups.map(({ name }) => name ?? "") },
    note: NOT_IN_FACTS,
  };
}

export function readable({ questions, lost, changed, otherFields, extra, triggers, riskGroups, note }: RoundTripReport): string {
  const list = (items: readonly string[]) => (items.length === 0 ? ["- None"] : items.map((item) => `- ${item}`));
  const main = (["type", "options", "required", "text"] as const).map((field) => `${field} ${changed.filter((one) => one[field] !== undefined).length}`).join(", ");
  return [
    "# The round trip of the build version",
    "",
    `Questions: ${questions.found} of ${questions.of} found, ${questions.byName} of them by the system ID. The file has ${questions.inFile}.`,
    `Changed: ${changed.length} questions (${main}).`,
    note,
    "",
    "## Lost",
    ...list(lost.map(({ name, text, inFile }) => `${name}: ${text ?? "no text"}${inFile ? "" : " (not in the file)"}`)),
    "",
    "## Changed",
    ...list(changed.map(({ name, ...fields }) => `${name}: ${Object.entries(fields).map(([field, { reference, built }]) => `${field} ${JSON.stringify(reference)} became ${JSON.stringify(built)}`).join("; ")}`)),
    "",
    "## Other fields with a difference",
    ...list(Object.entries(otherFields).map(([field, count]) => `${field}: ${count}`)),
    "",
    "## Added by the build",
    ...list(extra),
    "",
    "## Triggers, not a fault of the document",
    `${triggers.built} built, ${triggers.of} in the scheme.`,
    ...list([...triggers.missing.map((one) => `Missing: ${one}`), ...triggers.added.map((one) => `Added: ${one}`)]),
    "",
    "## Risk groups, not a fault of the document",
    `In the scheme: ${riskGroups.of.join(", ") || "none"}. In the build: ${riskGroups.built.join(", ") || "none"}.`,
    "",
  ].join("\n");
}

export type RoundTripIo = CommandIo;
const INTERVAL_MS = 3_000;

// A second run with the same folder goes on after the saved lines.
export async function runRoundTrip(baseUrl: string, outDir: string, io: RoundTripIo): Promise<RoundTripReport> {
  refuseOtherRuns(io.processes(), io.ownPid);
  const [reference, facts] = [roundTripSet(), roundTripFacts()];
  const version = buildVersion(specification(facts, new Date(facts.readAt)));
  const markdown = buildMarkdown(version);
  const input: E4Input = { sections: specSections(markdown), base: newSchemeSet(), expected: {} };
  const resultsFile = `${outDir}/round-trip.jsonl`;
  const [hash, workerHash, listHash] = [await e4InputHash(input, PRODUCT_EFFORTS), await e4BuildWorkerHash(), await e4ListWorkerHash()];
  let lines = readLines(io.read(resultsFile) ?? "");
  if (lines.some(({ promptHash }) => promptHash !== hash)) throw new Error("The folder holds a run with another scheme or another prompt. Use a new output folder.");
  io.write(`${outDir}/specification.md`, markdown);

  const call = async (id: string, body: object, runAt: number, maxSetupErrors: number): Promise<TimedLine> => {
    const isList = listedSection(id) !== null;
    const startMs = io.now() - runAt;
    let line: TimedLine | undefined;
    await runE4Calls({
      baseUrl,
      configurations: E4_CONFIGURATIONS,
      cases: [{ id }],
      existing: [],
      fetch: io.fetch,
      now: io.now,
      sleep: io.sleep,
      progress: (text) => io.progress(`${id} ${text}`),
      append: (text) => {
        line = { ...(JSON.parse(text) as TimedLine), runAt, startMs, endMs: io.now() - runAt };
        io.append(resultsFile, `${JSON.stringify(line)}\n`);
      },
      promptHash: hash,
      workerHash: isList ? listHash : workerHash,
      intervalMs: INTERVAL_MS,
      maxSetupErrors,
      recordRefusals: true,
      extraBody: () => ({ ...body, ...(isList && PRODUCT_EFFORTS.list !== undefined ? { effort: PRODUCT_EFFORTS.list } : {}) }),
    });
    return line!;
  };

  if (!lines.some((line) => line.caseId === E4_PLAN_ID && isDone(line))) lines = [...lines, await call(E4_PLAN_ID, planBody(input, lines), io.now(), 1)];
  const read = planOf(lines, input);
  if (!read.ok) throw new Error(`The plan is not usable: ${read.error}. Use a new output folder for another try.`);
  // The pool counts the errors in a row, so one failed call does not stop the calls beside it.
  lines = await runSections(read.plan, lines, input, isDone, io.now, MAX_FAILED_CALLS, (id, body, runAt) => call(id, body, runAt, Number.POSITIVE_INFINITY));
  let failed = 0;
  for (let fix = nextCorrection(read.plan, lines, input, isDone); fix !== null; fix = nextCorrection(read.plan, lines, input, isDone)) {
    if (failed >= MAX_FAILED_CALLS) throw new Error(`The run stops after ${failed} failed correction calls in a row. Check the eval Worker, then run again to resume.`);
    const line: E1Line = await call(fix.id, fix.body, io.now(), Number.POSITIVE_INFINITY);
    lines = [...lines, line];
    failed = isFailedFix(line) ? failed + 1 : 0;
  }
  const report = reportOf(reference, correctionsOf(read.plan, lines, input).build.set, version);
  io.write(`${outDir}/round-trip-summary.json`, `${JSON.stringify({ calls: lines.length, models: [...new Set(lines.flatMap(({ model }) => model ?? []))], ...report }, null, 2)}\n`);
  io.write(`${outDir}/round-trip.md`, readable(report));
  return report;
}
