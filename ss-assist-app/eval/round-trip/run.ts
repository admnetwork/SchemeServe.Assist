import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { SpecBuild } from "../../src/domain/build/spec-build";
import type { SpecPlan } from "../../src/domain/build/spec-plan";
import { specSections, type SpecSection } from "../../src/domain/build/spec-sections";
import { MAX_FAILED_CALLS } from "../../src/domain/build/spec-schedule";
import { compareBundles, type CompareItem } from "../../src/domain/bundle/compare";
import { questionSetRecords } from "../../src/domain/bundle/question-set";
import { CALCULATION_PAGE_ID } from "../../src/domain/question-set/calculation-page";
import type { QuestionSet, QuestionTrigger, Rule } from "../../src/domain/question-set/types";
import { buildMarkdown, buildVersion, exactAnswer, type BuildVersion } from "../../src/domain/scheme-doc/build-layout";
import { COMPARISON_TEXT, specification } from "../../src/domain/scheme-doc/document";
import { refuseOtherRuns } from "../active-runs";
import { correctionsOf, E4_PLAN_ID, isFailedFix, nextCorrection, planBody, planOf, runSections, type E4Input, type TimedLine } from "../e4/build";
import { listedSection } from "../e4/list-id";
import { e4BuildWorkerHash, e4InputHash, e4ListWorkerHash, PRODUCT_EFFORTS } from "../prompt";
import { E4_CONFIGURATIONS, isDone, readLines, runE4Calls, type CommandIo, type E1Line } from "../runner";
import { roundTripFacts, roundTripSet } from "../../test/round-trip-scheme";

// The round trip of the build version (slice 13 Task 35): a made-up scheme, its specification for the build, the build of slice 11 with the
// model, and the compare of the bundles. It uses the calls and the code of E4 (eval/e4/build.ts). It has no answer key, because the scheme
// is the key, and it makes no call that suggests questions.

export const NOT_IN_FACTS = "The file of the specification does not have the validators and the default values. Its page names them. So the build cannot have them. This report shows the default values as differences, and it does not compare the validators.";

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
  // titles: a page with another title. moved: a question on another page. order: a question or a column at another place among the others.
  places: { titles: string[]; moved: string[]; order: string[] };
  // lostByBuild has the triggers that the file has as a condition. notInFile has the others, and they are not a fault of the build. A trigger
  // counts as often as it is there.
  triggers: { of: number; built: number; lostByBuild: string[]; notInFile: string[]; added: string[] };
  riskGroups: { of: string[]; built: string[] };
  // What the build says that it did not build, in the words of the model, for each section of the file with such words. A section whose call
  // failed is here too, and one that the plan left out.
  notBuilt: { section: string; text: string }[];
  note: string;
};

const nameOf = ({ parent, formName, text }: CompareItem): string => `${parent === null ? "" : `${parent}_`}${formName ?? text ?? ""}`;

type Fields = Record<string, unknown>;
const fieldsOf = (set: QuestionSet): Map<string, Fields> =>
  new Map(set.questionPages.flatMap(({ questions }) => questions).flatMap((question): [string, Fields][] => [[question.formName ?? question.text ?? "", question as unknown as Fields], ...question.columns.map((column): [string, Fields] => [`${question.formName}_${column.formName ?? column.text ?? ""}`, column as unknown as Fields])]));

type NamedTrigger = { id: string; words: string };

// Each trigger in one form, so that two forms of the same test are equal: the build writes "^£1,000,000$" as a pattern for one answer, and a set
// can hold the key of an option and not its value. The conditions of a trigger join with "and", so their order does not count.
// pageIn gives the name of a page for its id.
function triggersOf(set: QuestionSet, pageIn: (id: string) => string, nameIn: (name: string) => string = (name) => name): NamedTrigger[] {
  const fields = fieldsOf(set);
  const ruleWords = ({ testQuestionName, testType, testValue, testParameter }: Rule): string => {
    const exact = testType === "REGEX" ? exactAnswer(testValue ?? "") : null;
    const value = exact ?? testValue ?? "";
    const options = (fields.get(testQuestionName ?? "")?.options ?? []) as readonly { key?: string | null; value?: string | null }[];
    const answer = options.some((option) => option.value === value) ? value : (options.find(({ key }) => key === value)?.value ?? value);
    return `${nameIn(testQuestionName ?? "")} ${COMPARISON_TEXT[exact === null ? testType : "EQUAL"] ?? testType} "${answer}"${testParameter ? ` with the parameter ${testParameter}` : ""}`;
  };
  const wordsOf = (action: string, target: string, rules: readonly Rule[]) => `${action} ${target} when ${rules.map(ruleWords).sort().join(" and ")}`;
  return [
    ...set.questionPages.flatMap(({ questionPageId, questionTriggers }) => questionTriggers.map(({ action, targetQuestion, rules }, index) => ({ id: `${questionPageId}/${index + 1}`, words: wordsOf(action, nameIn(targetQuestion ?? ""), rules) }))),
    // The ids are those of the facts (setFacts in domain/scheme-doc/facts.ts).
    ...set.pageTriggers.map(({ action, pageName, rules }, index) => ({ id: `pages/${index + 1}`, words: wordsOf(action, `the page ${pageIn(pageName ?? "")}`, rules) })),
  ];
}

// The triggers of the first list that the second one does not have, with the number of each.
function without(own: readonly NamedTrigger[], other: readonly NamedTrigger[]): NamedTrigger[] {
  const left = new Map<string, number>();
  for (const { words } of other) left.set(words, (left.get(words) ?? 0) + 1);
  return own.filter(({ words }) => {
    const count = left.get(words) ?? 0;
    left.set(words, count - 1);
    return count <= 0;
  });
}

// The names that are not in the longest part with the right order, so that one moved question gives one name.
function outOfOrder(names: readonly string[], placeOf: (name: string) => number): string[] {
  const best: string[][] = [];
  for (const [index, name] of names.entries()) {
    const before = best.slice(0, index).filter((_, other) => placeOf(names[other]!) < placeOf(name));
    best.push([...before.reduce<string[]>((longest, one) => (one.length > longest.length ? one : longest), []), name]);
  }
  const kept = best.reduce<string[]>((longest, one) => (one.length > longest.length ? one : longest), []);
  return names.filter((name) => !kept.includes(name));
}

type Placed = { name: string; page: number; table: string | null };
// Each question and each column of the set, in order. page is the place of its page.
const placesOf = (set: QuestionSet, nameIn: (name: string) => string = (name) => name): Placed[] =>
  set.questionPages.flatMap(({ questions }, page) =>
    questions.flatMap((question): Placed[] => {
      const own = question.formName ?? question.text ?? "";
      return [{ name: nameIn(own), page, table: null }, ...question.columns.map((column) => ({ name: nameIn(`${own}_${column.formName ?? column.text ?? ""}`), page, table: nameIn(own) }))];
    }),
  );

const titleOf = (set: QuestionSet, page: number) => `“${set.questionPages[page]?.pageTitle ?? "no title"}”`;

// pages has the pages of the scheme for the id of a page of the build.
function placeChanges(reference: QuestionSet, built: QuestionSet, nameIn: (name: string) => string): { places: RoundTripReport["places"]; pages: ReadonlyMap<string, readonly number[]> } {
  const pages = new Map<string, number[]>();
  const after = new Map(placesOf(built, nameIn).map((one, index) => [one.name, { ...one, index }]));
  const result: RoundTripReport["places"] = { titles: [], moved: [], order: [] };
  const all = placesOf(reference).filter(({ name }) => after.has(name));
  for (const [page, { isCalculationPage, isUnwritingPage }] of reference.questionPages.entries()) {
    const own = all.filter((one) => one.page === page);
    const questions = own.filter(({ table }) => table === null);
    if (isCalculationPage || isUnwritingPage || questions.length === 0) continue;
    // The page of the build that has the most of its questions.
    const counts = new Map<number, number>();
    for (const { name } of questions) counts.set(after.get(name)!.page, (counts.get(after.get(name)!.page) ?? 0) + 1);
    const [builtPage] = [...counts].reduce((most, one) => (one[1] > most[1] ? one : most));
    const id = built.questionPages[builtPage]!.questionPageId ?? "";
    pages.set(id, [...(pages.get(id) ?? []), page]);
    if (titleOf(reference, page) !== titleOf(built, builtPage)) result.titles.push(`${titleOf(reference, page)} became ${titleOf(built, builtPage)}`);
    const isMoved = ({ name }: Placed) => after.get(name)!.page !== builtPage;
    result.moved.push(...questions.filter(isMoved).map(({ name }) => `${name}: from ${titleOf(reference, page)} to ${titleOf(built, after.get(name)!.page)}`));
    for (const table of new Set(own.map((one) => one.table))) {
      const names = own.filter((one) => one.table === table && (table !== null || !isMoved(one))).map(({ name }) => name);
      result.order.push(...outOfOrder(names, (name) => after.get(name)!.index));
    }
  }
  return { places: result, pages };
}

const optionsOf = (value: unknown) => (Array.isArray(value) ? value.map((one) => (one as { value?: unknown }).value) : value);

export function notBuiltOf(sections: readonly SpecSection[], { notUsed }: SpecPlan, { pages }: SpecBuild): RoundTripReport["notBuilt"] {
  const texts = new Map<string, string>(notUsed.map(({ sectionId, reason }) => [sectionId, reason]));
  for (const section of pages.flatMap((page) => page.sections)) {
    if (section.state === "built" && section.notBuilt !== null) texts.set(section.sectionId, section.notBuilt);
    if (section.state === "not-built") texts.set(section.sectionId, section.reason);
    if (section.state === "failed") texts.set(section.sectionId, `The call of the section failed (${section.failure.kind}).`);
  }
  return sections.flatMap(({ id, title }) => (texts.has(id) ? [{ section: title, text: texts.get(id)! }] : []));
}

export function reportOf(reference: QuestionSet, built: QuestionSet, version: BuildVersion, notBuilt: RoundTripReport["notBuilt"] = []): RoundTripReport {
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
      const [one, other] = [optionsOf(before.get(name)?.[field]), optionsOf(after.get(builtName)?.[field])];
      // The words are the same, so only the keys that the scheme stores are different.
      const isKeys = label === "options" && JSON.stringify(one) === JSON.stringify(other);
      const otherField = isKeys ? "option keys" : field;
      if (label === undefined || isKeys) otherFields[otherField] = (otherFields[otherField] ?? 0) + 1;
      else main[label] = { reference: one, built: other };
    }
    return Object.keys(main).length === 0 ? [] : [{ name, ...main }];
  });
  const base = new Set(fieldsOf(newSchemeSet()).keys());
  const nameIn = (name: string) => builtNames.get(name) ?? name;
  const { places, pages } = placeChanges(reference, built, nameIn);
  const pageOf = (set: QuestionSet, id: string) => titleOf(set, set.questionPages.findIndex(({ questionPageId }) => questionPageId === id));
  const builtPageOf = (id: string) => pages.get(id)?.map((page) => titleOf(reference, page)).join(" and ") ?? pageOf(built, id);
  const [ofTriggers, ownTriggers] = [triggersOf(reference, (id) => pageOf(reference, id)), triggersOf(built, builtPageOf, nameIn)];
  const missing = without(ofTriggers, ownTriggers);
  const notInFile = new Set(version.triggersNotInFile);
  const found = rows.filter((row) => row.found);
  return {
    questions: { of: rows.length, inFile: version.questions + version.tables, found: found.length, byName: found.filter((row) => row.found && row.matchedBy === "form-name").length },
    lost: rows.flatMap((row) => (row.found ? [] : [{ name: nameOf(row.reference), text: row.reference.text, inFile: inFile.has(row.reference.text?.trim() ?? "") }])),
    changed,
    otherFields,
    extra: compared.extra.built.filter((item) => isOwn(item) && !base.has(nameOf(item))).map(nameOf),
    places,
    triggers: {
      of: ofTriggers.length,
      built: ownTriggers.length,
      lostByBuild: missing.filter(({ id }) => !notInFile.has(id)).map(({ words }) => words),
      notInFile: missing.filter(({ id }) => notInFile.has(id)).map(({ words }) => words),
      added: without(ownTriggers, ofTriggers).map(({ words }) => words),
    },
    riskGroups: { of: reference.riskGroups.map(({ name }) => name ?? ""), built: built.riskGroups.map(({ name }) => name ?? "") },
    notBuilt,
    note: NOT_IN_FACTS,
  };
}

export function readable({ questions, lost, changed, otherFields, extra, places, triggers, riskGroups, notBuilt, note }: RoundTripReport): string {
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
    "## Pages and order",
    ...list([...places.titles.map((one) => `Title: ${one}`), ...places.moved.map((one) => `Another page: ${one}`), ...places.order.map((one) => `Another place: ${one}`)]),
    "",
    "## Triggers that the build lost or changed",
    `${triggers.built} built, ${triggers.of} in the scheme.`,
    ...list([...triggers.lostByBuild.map((one) => `Lost: ${one}`), ...triggers.added.map((one) => `Added: ${one}`)]),
    "",
    "## What the build says that it did not build",
    "These are the words of the model for each section.",
    ...list(notBuilt.map(({ section, text }) => `${section}: ${text.replace(/\s+/g, " ").trim()}`)),
    "",
    "## Triggers that are not in the file",
    "The specification names them on its page, so the build cannot have them.",
    ...list(triggers.notInFile),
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
  const { build } = correctionsOf(read.plan, lines, input);
  const report = reportOf(reference, build.set, version, notBuiltOf(input.sections, read.plan, build));
  io.write(`${outDir}/round-trip-summary.json`, `${JSON.stringify({ calls: lines.length, models: [...new Set(lines.flatMap(({ model }) => model ?? []))], ...report }, null, 2)}\n`);
  io.write(`${outDir}/round-trip.md`, readable(report));
  return report;
}
