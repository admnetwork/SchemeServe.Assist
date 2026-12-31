import { countUnits, KIND_TEXT, UNIT_TEXT } from "../../domain/bundle/summary";
import type { ImportMap } from "../../domain/bundle/import-map";
import { and, type BlockedUnit, type BrokenReference, type ImportPlan, type ImportStep, type LeftOutBy, type LeftOutUnit, type NeededId } from "../../domain/bundle/import-plan";
import type { BrokenCause, MappingReview, MappingState, ReviewedMapping } from "../../domain/bundle/mapping";
import { QUESTION_MAP_TEXT, type QuestionNameRow } from "../../domain/bundle/question-map";
import { RISK_GROUP_TEXT } from "../../domain/bundle/risk-group-map";
import type { RatingRouteCounts } from "../../domain/bundle/rating-plan";
import { lookupSizeText } from "../../domain/bundle/large-lookups";
import type { CheckResult } from "../../domain/checks/types";
import type { SplitLookup } from "../../domain/bundle/read";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import { unitKeyText, type CutItem, type IdKind, type Manifest, type UnitKind } from "../../domain/bundle/types";
import type { EnvironmentName } from "../../domain/environments";
import { sameContent } from "../../domain/same-content";
import { isNotesLookupName } from "../../domain/notes/table";
import type { Source } from "../../domain/proposal";
import { plural } from "../text";
import type { ConfirmRun } from "../useConfirm";
import type { ImportProgress, MissingItem } from "./import-steps";
import { lookupText } from "./problem-words";
import { expectedRouteCounts } from "./ratings-words";
import type { RunStepState } from "./run-progress";
import type { ImportRunState } from "./useImportRun";
import { STEP_STATE_TEXT } from "../step-state";
import type { ImportChecked } from "./useImport";

// The words of the results, the warnings, and the reasons of an import (slice 19 Task 7). Each UI shows the same words. The
// labels of the layout are in the views. The words of a bundle problem are in problem-words.ts, and those of a rating are in
// ratings-words.ts.

export const IMPORT_RESULT_TEXT = {
  // Slice 10 Task 6: the first mapping has no risk group of a target scheme.
  riskGroupCounts: "In an import into an existing scheme, each risk group maps to a risk group of that scheme after Assist reads it, so the risk-group counts change then.",
  subset: "The loaded batch files passed every check against the manifest.",
  restDone: "The import map records every other batch as done.",
  notLoaded: (files: readonly string[]) =>
    `${plural(files.length, "batch file is", "batch files are")} not loaded and not done in the import map: ${and(files)}.`,
  schemeGone: (id: number, environment: string) =>
    `Scheme ${id} is not on ${environment}. The import map in this browser names it as the scheme that an earlier run of this bundle created. Start a new import map, then build the proposal again. The first batch then creates a new scheme.`,
  targetGone: (id: number, environment: string) =>
    `Scheme ${id} is not on ${environment}. The import map in this browser names it as the existing target of this bundle. Start a new import map, then choose the target again.`,
  checking: "Assist is checking the files against the manifest.",
  whole: "The whole bundle passed every check against its manifest.",
  noSplit: "No lookup is split in this bundle.",
  notRead: "Assist did not read the target yet. It checks the whole bundle first.",
  noStorage: "No bundle data is kept in browser storage.",
  mainAlways: "Main and every main page always go with the cut.",
  closeLead: "Assist removes your mapping choices and edits from this browser. The import map of the batches that are done stays. Assist writes nothing to SchemeServe.",
  closeOff: "Close is off while a run is going.",
} as const;

export const IMPORT_TITLE_TEXT = {
  none: "Import a bundle: no proposal open",
  open: "Import a bundle: proposal open",
  running: "Import a bundle: run in progress",
  finished: "Import a bundle: run finished",
  stopped: "Import a bundle: run stopped",
} as const;

export const RUN_END_TEXT = { finished: "run finished", stopped: "run stopped" } as const;

// How a run ended: "finished" only when each included step is done. Undefined when no run ended.
export function runEnd(state: ImportRunState | undefined): keyof typeof RUN_END_TEXT | undefined {
  if (state?.status !== "finished") return undefined;
  const { plan, run } = state;
  const results = new Map(run.result.steps.map((step) => [step.n, step.state]));
  return plan?.steps.every(({ n, included }) => !included || results.get(n) === "done") ? "finished" : "stopped";
}

// The title of the import. A run of an earlier plan does not name the proposal that is open now.
export function importTitle(state: ImportRunState | undefined, isOpen: boolean, isRunOfProposal: boolean): string {
  if (state?.status === "running") return IMPORT_TITLE_TEXT.running;
  if (!isOpen) return IMPORT_TITLE_TEXT.none;
  return IMPORT_TITLE_TEXT[(isRunOfProposal ? runEnd(state) : undefined) ?? "open"];
}

// Where the bundle comes from, inside a sentence: the source environment, or the file of a built bundle.
function fromText({ source, origin }: Manifest): string {
  return origin ? `, built from ${origin.file}` : `, from ${source.environment}`;
}

// The line in the conversation after a check. It holds counts, the file count, environment names, and the file name of a
// built bundle only.
export function importReply(checked: ImportChecked, environment: EnvironmentName): string {
  const { problems, manifest } = checked.check;
  if (problems.length > 0 || !manifest) {
    return `I cannot use these files. ${plural(problems.length, "problem is", "problems are")} listed. Each problem says what to do. I have not read or written anything on ${environment}.`;
  }
  const loaded = manifest.batches.filter(({ file }) => checked.files.has(file)).length;
  const next = `Every id in it is a source id. Press Map to ${environment} to map each reference to ${environment}.`;
  if (loaded === manifest.batches.length) {
    return `The bundle is whole: ${plural(manifest.batches.length, "batch file", "batch files")}, ${plural(manifest.units.length, "unit", "units")}${fromText(manifest)}. ${next}`;
  }
  // Review R1 of Task 12: a subset is not whole. The line names each batch file that is neither loaded nor done.
  const notLoaded = checked.notLoaded ?? [];
  const rest = notLoaded.length > 0 ? `${and(notLoaded)} ${notLoaded.length === 1 ? "is" : "are"} not loaded and not done in the import map.` : IMPORT_RESULT_TEXT.restDone;
  return `The loaded batch files passed every check: ${loaded} of ${plural(manifest.batches.length, "batch file", "batch files")}${fromText(manifest)}. ${rest} ${next}`;
}

// The line in the conversation after the mapping review. It holds counts and environment names only.
export function mappingReply(review: MappingReview, environment: EnvironmentName): string {
  const { counts, mappings } = review;
  const groups = mappings.some(({ idKind }) => idKind === "risk-group") ? ` ${IMPORT_RESULT_TEXT.riskGroupCounts}` : "";
  return `I mapped ${plural(mappings.length, "mapping", "mappings")} to ${environment} by name. On this first mapping, ${plural(counts.matched, "matches", "match")}. ${plural(counts.choice, "needs", "need")} your choice, ${plural(counts.create, "is", "are")} to create, ${plural(counts.unresolved, "is", "are")} not resolved, and ${plural(counts.broken, "is", "are")} broken on the source too. Your choices change these counts, and the mapping review shows the current counts.${groups} I wrote nothing.`;
}

// The loaded bundle as a source in Context. It holds the bundle id, where the bundle comes from, and counts only.
export function importSource(checked: ImportChecked, environment: EnvironmentName): Source {
  const { manifest } = checked.check;
  return {
    id: "bundle",
    // The tag of the row is the target environment. The name gives the environment of the export, or the built file.
    name: !manifest ? "Bundle files" : manifest.origin ? `Bundle ${manifest.bundleId}, built from ${manifest.origin.file}` : `Bundle ${manifest.bundleId} from ${manifest.source.environment}`,
    environment,
    path: "loaded files",
    readAt: checked.readAt,
    size: manifest ? { "batch files": manifest.batches.length, units: manifest.units.length } : { files: checked.files.size },
    note: IMPORT_RESULT_TEXT.noStorage,
  };
}

function itemsText(label: string, items: readonly CutItem[], note = ""): string {
  if (items.length === 0) return `${label}: all.`;
  return `${label}: ${items.map(({ name }) => name).join(", ")}.${note}`;
}

export function cutText({ cut }: Manifest): string {
  return [
    `Kinds: ${cut.kinds.map((kind) => KIND_TEXT[kind]).join(", ")}.`,
    itemsText("Risk groups", cut.riskGroups, ` ${IMPORT_RESULT_TEXT.mainAlways}`),
    itemsText("Insurers", cut.insurers),
  ].join(" ");
}

// The count of each kind of unit, and of all units, one text for each.
export function countsList({ units }: Manifest): string[] {
  const { counts } = countUnits(units);
  return [...[...counts].map(([kind, count]) => plural(count, ...UNIT_TEXT[kind])), `${plural(units.length, "unit", "units")} in all`];
}

// What the folded line of a loaded bundle says. It describes only the batch files that are loaded. `settingsOut` counts the
// scheme settings that the person leaves out.
export function bundleLine(manifest: Manifest, files: { has(file: string): boolean }, settingsOut = 0): string {
  const from = manifest.origin ? `Built from ${manifest.origin.file}` : `From ${manifest.source.environment}`;
  const loaded = manifest.batches.filter(({ file }) => files.has(file)).length;
  const units = manifest.units.filter(({ batch }) => files.has(batch)).length;
  const all = plural(manifest.batches.length, "batch file", "batch files");
  const isWhole = loaded === manifest.batches.length;
  const settings = settingsOut > 0 ? ` ${plural(settingsOut, "scheme setting stays", "scheme settings stay")} out.` : "";
  return `${from}: ${plural(units, "unit", "units")} in ${isWhole ? all : `${loaded} of ${all}`}. ${isWhole ? "Every check passed." : "Every check of the loaded files passed."}${settings}`;
}

export function splitText(group: SplitLookup): string {
  return `${lookupText(group)} is in ${group.parts} parts: ${group.batches.join(", ")}. They must load in the same import.`;
}

export const MAPPING_STATE_TEXT: Readonly<Record<MappingState, string>> = {
  matched: "Matched",
  choice: "Needs a choice",
  create: "Create",
  unresolved: "Not resolved",
  broken: "Broken on the source too",
};

// Slice 11 Task 15: the import does not compare the rows of a target lookup that it uses again.
// tooLarge: Assist cannot send the rows, so a create from the bundle gives a second lookup with no rows (slice 19 Task 28).
export function reusedLookupText(environment: EnvironmentName, tooLarge = false): string {
  if (tooLarge) return `Assist uses this lookup of ${environment} again. It compared the name and the columns, and it did not compare the rows. The lookup can hold other answers than the bundle. It is too large for Assist to send its rows. To use the rows of the bundle, upload them in SchemeServe.`;
  return `Assist uses this lookup of ${environment} again. It compared the name and the columns, and it did not compare the rows. The lookup can hold other answers than the bundle. To use the rows of the bundle, press "Create it from the bundle".`;
}

// Slice 19 Task 8. One item, and more than one, of each id kind.
export const ID_KIND_TEXT: Readonly<Record<IdKind, [string, string]>> = {
  scheme: ["scheme", "schemes"],
  insurer: ["insurer", "insurers"],
  "risk-group": ["risk group", "risk groups"],
  lookup: ["lookup", "lookups"],
  endorsement: ["endorsement", "endorsements"],
  template: ["template", "templates"],
  "condition-type": ["condition type", "condition types"],
  "action-type": ["action type", "action types"],
  "primary-category": ["primary category", "primary categories"],
  "secondary-category": ["secondary category", "secondary categories"],
  "question-set": ["question set", "question sets"],
  page: ["page", "pages"],
  question: ["question", "questions"],
  rule: ["rule", "rules"],
  condition: ["condition", "conditions"],
  action: ["action", "actions"],
  parameter: ["parameter", "parameters"],
};

// The count of a state in the review. A count above 0 goes to the next item of its state.
export function stateCountText(state: MappingState, count: number): string {
  const text: Record<MappingState, string> = {
    matched: "matched",
    choice: `${count === 1 ? "needs" : "need"} a choice`,
    create: "to create",
    unresolved: "not resolved",
    broken: "broken on the source too",
  };
  return `${count} ${text[state]}`;
}

// How many units an item blocks, or how many use it, by kind.
export function usesText({ state, uses }: Pick<ReviewedMapping, "state" | "uses">): string | undefined {
  if (uses.length === 0) return undefined;
  const counts = new Map<UnitKind, Set<string>>();
  for (const { unit } of uses) counts.set(unit.kind, (counts.get(unit.kind) ?? new Set()).add(unitKeyText(unit)));
  const kinds = [...counts].map(([kind, units]) => plural(units.size, ...UNIT_TEXT[kind]));
  return `${state === "unresolved" || state === "choice" ? "Blocks" : "Used by"} ${and(kinds)}.`;
}

const BROKEN_CAUSE_TEXT: Readonly<Record<BrokenCause, string>> = {
  gone: "not found on the source",
  refused: "the export account may not read it",
  "other-insurer": "only under another insurer on the source",
};

// `group` is the text that counts a note with others, when its own text has a value of the item.
// `isCaution` marks a note that the folded line of the review counts, because the person can need it before Confirm.
export type MappingNote = { text: string; tone: "quiet" | "warning" | "danger"; isCaution?: true; group?: string };

// Why an item has no target, in a few words. Each text is true for its reason (the reasons of mapping.ts, risk-group-map.ts,
// and endorsement-update.ts). Undefined when the row is open and its full text says more.
function unresolvedText({ idKind, sourceId, name, held, choice, candidates, problems, reason }: ReviewedMapping, environment: EnvironmentName): string | undefined {
  if (problems.length > 0) return "a field has a problem";
  if (choice || candidates.length > 0) return undefined;
  switch (idKind) {
    case "insurer":
      return name === "" ? "no name in the bundle" : `no match on ${environment}`;
    case "lookup":
      if (!held && isNotesLookupName(name)) return "notes of the source scheme, not imported";
      return name === "" ? "not in the bundle" : `no match on ${environment}`;
    case "condition-type":
    case "action-type":
      return typeof sourceId === "number" && sourceId >= 1 ? `no such type on ${environment}` : "no id in the bundle";
    case "endorsement":
      return held ? "more than one match on the target scheme" : "not in the bundle";
    case "risk-group":
      return reason === RISK_GROUP_TEXT.none ? "the target scheme has no risk group" : "not in the bundle";
    case "template":
      return "not in the bundle";
    default:
      return undefined;
  }
}

// The short note in the line of an item. The full text is behind the line. `inMap` has the keys of the import map.
export function mappingNote(mapping: ReviewedMapping, environment: EnvironmentName, inMap?: ReadonlySet<string>): MappingNote | undefined {
  const { state, create } = mapping;
  if (state === "unresolved") {
    const text = unresolvedText(mapping, environment);
    return text === undefined ? undefined : { text, tone: "danger" };
  }
  if (state === "broken") return mapping.broken && { text: BROKEN_CAUSE_TEXT[mapping.broken], tone: "quiet" };
  if (state === "matched") {
    if (mapping.ownId) return { text: "your id", tone: "quiet" };
    if (mapping.retarget) return { text: "your choice, not the match by name", tone: "warning", isCaution: true };
    if (mapping.chosen) return { text: "your choice", tone: "quiet" };
    if (mapping.renamed) return { text: "renamed by SchemeServe, same id", tone: "quiet", isCaution: true };
    if (mapping.nameNotChecked) return { text: "same id, name not checked", tone: "quiet", isCaution: true };
    return isReusedLookup(mapping, inMap) ? { text: "reused, rows not compared", tone: "quiet", isCaution: true } : undefined;
  }
  if (state === "create") {
    if (create?.kind === "empty-lookup" && create.manual) {
      const size = lookupSizeText({ rows: mapping.rowCount ?? 0, bytes: mapping.tooLarge?.bytes ?? 0 });
      return { text: `too large to send (${size}): created empty, you upload the rows`, group: "too large to send: created empty, you upload the rows", tone: "warning", isCaution: true };
    }
    if (create?.kind === "empty-lookup") return { text: "empty, with no rows", tone: "warning", isCaution: true };
    if (mapping.sameName && mapping.sameName.length > 0) return { text: "a second insurer with this name", tone: "warning", isCaution: true };
    if (create?.kind === "insurer" && create.fields.name !== mapping.name) return { text: `with the name ${create.fields.name}`, tone: "quiet" };
    if (create?.kind === "held-template") return { text: `uses template ${create.name || String(create.sourceId)} of the bundle`, tone: "quiet" };
    if (create?.kind === "lookup" && mapping.rowCount !== undefined) return { text: plural(mapping.rowCount, "row", "rows"), tone: "quiet" };
  }
  return undefined;
}

// Slice 11 Task 15: a target lookup that the import uses again. An earlier run of the import made the ones in its map.
export function isReusedLookup(mapping: ReviewedMapping, inMap?: ReadonlySet<string>): boolean {
  return mapping.idKind === "lookup" && mapping.held && mapping.state === "matched" && !mapping.chosen && !inMap?.has(mapping.key);
}

// The notes of many items, each with its count.
function countNotes(notes: readonly MappingNote[]): string[] {
  const counts = new Map<string, number>();
  for (const { text, group = text } of notes) counts.set(group, (counts.get(group) ?? 0) + 1);
  return [...counts].map(([text, count]) => `${count} ${text}`);
}

// The short note of a line that many items share. `lineState` is the state that the line has in its name. An item that a
// choice took to another state is counted apart, so that the line does not say only its own state.
export function foldNote(rows: readonly ReviewedMapping[], lineState: MappingState, environment: EnvironmentName, inMap?: ReadonlySet<string>): MappingNote | undefined {
  const settled = rows.filter(({ state }) => state !== "unresolved" && state !== "choice");
  const isMatched = rows.every(({ state }) => state === "matched");
  if (isMatched && rows.every(({ nameNotChecked, chosen }) => nameNotChecked && !chosen)) return { text: "same id, names not checked", tone: "quiet" };
  const moved = (["matched", "create", "broken"] as const).flatMap((state) => {
    const count = state === lineState ? 0 : settled.filter((row) => row.state === state).length;
    return count > 0 ? [stateCountText(state, count)] : [];
  });
  const notes = settled.flatMap((row) => {
    const note = mappingNote(row, environment, inMap);
    return note && !(row.state === "create" && note.tone === "quiet") ? [note] : [];
  });
  const texts = [...moved, ...countNotes(notes)];
  if (texts.length === 0) return isMatched ? { text: `all on ${environment}`, tone: "quiet" } : undefined;
  return { text: texts.join(", "), tone: notes.some(({ tone }) => tone === "warning") ? "warning" : "quiet" };
}

// What applies while the person has the list open and has not picked an item.
export function untilPickText({ byName }: Pick<ReviewedMapping, "byName">): string | undefined {
  if (byName === "matched") return "The match by name applies until you pick an item.";
  return byName === "create" ? "No name matches, so the import creates it from the bundle until you pick an item." : undefined;
}

// The open items of the review by kind, beside "Build the proposal". Undefined when none is open.
export function openKindsText({ mappings, counts }: MappingReview): string | undefined {
  const choices = counts.choice > 0 ? `${plural(counts.choice, "choice", "choices")} open` : undefined;
  const kinds = new Map<IdKind, number>();
  for (const { state, idKind } of mappings) if (state === "unresolved") kinds.set(idKind, (kinds.get(idKind) ?? 0) + 1);
  if (kinds.size === 0) return choices && `${choices}.`;
  const unresolved = `${and([...kinds].map(([kind, count]) => plural(count, ...ID_KIND_TEXT[kind])))} not resolved`;
  return choices ? `${unresolved}, and ${choices}.` : `${unresolved}.`;
}

// What the folded line of the mapping review says about the items that are not open: the states, and each note that the
// person can need before Confirm.
export function reviewLine({ mappings, counts }: MappingReview, environment: EnvironmentName, inMap?: ReadonlySet<string>): string {
  const states = (["matched", "create", "broken"] as const).filter((state) => counts[state] > 0).map((state) => stateCountText(state, counts[state]));
  const cautions = countNotes(mappings.flatMap((mapping) => mappingNote(mapping, environment, inMap) ?? []).filter(({ isCaution }) => isCaution));
  return `${plural(mappings.length, "mapping", "mappings")}${states.length > 0 ? `: ${and(states)}` : ""}.${cautions.length > 0 ? ` ${cautions.join(". ")}.` : ""}`;
}

// Nic, 2026-12-04: the note under "Build the proposal" named only the mappings, while the button was off because a batch
// file was not loaded. This gives the real reason. Undefined when neither reason applies.
type BuildOffInput = { notLoaded: readonly string[]; onlyLoaded: boolean; existingMode: boolean; targetReady: boolean; targetReading: boolean };

export function buildOffReason({ notLoaded, onlyLoaded, existingMode, targetReady, targetReading }: BuildOffInput): string | undefined {
  const target = existingMode && !targetReady ? (targetReading ? "while Assist reads the target scheme." : "until you choose the target scheme above.") : undefined;
  if (notLoaded.length === 0 || onlyLoaded) return target && `"Build the proposal" is off ${target}`;
  const files = notLoaded.length === 1 ? notLoaded[0] : `${notLoaded.slice(0, -1).join(", ")} and ${notLoaded[notLoaded.length - 1]}`;
  const head = `"Build the proposal" is off: ${plural(notLoaded.length, "batch file is", "batch files are")} not loaded: ${files}. Load ${notLoaded.length === 1 ? "it" : "them"}, or choose "Import only these batches" above.`;
  return target ? `${head} It is also off ${target}` : head;
}

// The line under "Build the proposal".
export function blockedText({ counts }: MappingReview): string {
  if (counts.unresolved === 0 && counts.choice === 0) return "Every mapping is resolved.";
  return `${plural(counts.unresolved, "mapping", "mappings")} not resolved, and ${plural(counts.choice, "choice", "choices")} open.`;
}

// The search and the read of an existing target scheme (slice 10 Task 4).
export const TARGET_RESULT_TEXT = {
  existingNote:
    "Import adds the rules, and the endorsements, lookups, and templates that they need. It changes no page or question that the scheme already has. It adds a page only when the proposal shows it and you confirm. It adds no insurer to the scheme.",
  // Slice 12 Task 10b: for a bundle with no rules.
  existingNoteNoRules: "Import adds the units of the bundle to the scheme. It changes no page or question that the scheme already has. It adds a page only when the proposal shows it and you confirm. It adds no insurer to the scheme.",
  finding: "Finding schemes",
  none: "No scheme matches.",
  full: "Showing 100 of more. Type more of the name.",
  reading: (id: number) => `Assist is reading scheme ${id}: its insurers, question sets, risk groups, rules, endorsements, and templates.`,
  summary: (target: TargetScheme) =>
    `Scheme ${target.name} (id ${target.schemeId}): ${plural(target.insurers.length, "insurer", "insurers")}, ${
      target.published === null ? "no published question set" : plural(target.published.length, "question name in the published set", "question names in the published set")
    }, ${plural(target.riskGroups.length, "risk group", "risk groups")}, ${plural(target.rules.length, "rule", "rules")}, ${plural(target.endorsements.length, "endorsement", "endorsements")}, and ${plural(target.templates.length, "template", "templates")}.`,
  noPublished: "The scheme has no published question set. Each rule that tests a question is blocked.",
  noPublishedNoRules: "The scheme has no published question set.",
  fixed: (id: number, environment: string) =>
    `The import map of this bundle on ${environment} names scheme ${id} as the target. A later batch adds to the same scheme. To change the target, start a new import map.`,
  continues: (name: string, id: number) => `Continues with ${name} (${id}).`,
  continuesNote:
    'An earlier run of this import created this scheme. Assist does not create again an item that the import map names. To start from the beginning, press "Start a new import map" under Import map.',
} as const;

// What the folded line of the proposal says.
type LineInput = { steps: readonly (Pick<ImportStep, "included"> & Partial<Pick<ImportStep, "kind">>)[]; leftOut: readonly unknown[]; checks?: readonly Pick<CheckResult, "level" | "state">[] };

export function proposalLine({ steps, leftOut, checks = [] }: LineInput, isReady: boolean): string {
  const included = steps.filter((step) => step.included).length;
  const texts = [
    `${plural(steps.length, "step", "steps")}, ${included} included.`,
    ...(leftOut.length > 0 ? [`${plural(leftOut.length, "unit", "units")} left out.`] : []),
    ...(steps.some((step) => step.kind === "publish" && !step.included) ? ["Publish is off."] : []),
    ...(notesText(checks) ?? []),
    ...(isReady ? ["Ready."] : []),
  ];
  return texts.join(" ");
}

// The checks that have a note to read. A note does not block Confirm.
function notesText(checks: readonly Pick<CheckResult, "level" | "state">[]): [string] | undefined {
  const count = checks.filter(({ level, state }) => level !== "fail" && state !== "passed").length;
  return count > 0 ? [`${plural(count, "check has a note", "checks have a note")}.`] : undefined;
}

// The count of units by kind, from their plan keys (planUnitKey), such as "88 endorsements and 118 rules". The key of the
// scheme itself is "scheme".
export function unitKindsText(keys: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const key of keys) {
    const kind = /^\["([a-z-]+)",/.exec(key)?.[1] ?? key;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return and([...counts].map(([kind, count]) => (kind in UNIT_TEXT ? plural(count, ...UNIT_TEXT[kind as UnitKind]) : kind === "scheme" ? "the new scheme" : plural(count, "other unit", "other units"))));
}

const LEFT_OUT_TEXT: Readonly<Record<LeftOutBy, string>> = {
  you: "by your choice",
  dependency: "because of an item that is left out",
  insurer: "of an insurer that you removed",
  broken: "for a reference broken on the source",
  target: "that the target scheme has already",
  match: "equal to a rule of the target scheme",
};

// What the folded list of the units left out says: the count, and the reasons.
export function leftOutLine(units: readonly Pick<LeftOutUnit, "by">[]): string {
  const counts = new Map<LeftOutBy, number>();
  for (const { by } of units) counts.set(by, (counts.get(by) ?? 0) + 1);
  return `${plural(units.length, "unit", "units")}: ${[...counts].map(([by, count]) => `${count} ${LEFT_OUT_TEXT[by]}`).join(", ")}.`;
}

// What the folded list of the references broken on the source says.
export function brokenLine(items: readonly Pick<BrokenReference, "idKind">[]): string {
  const lookups = items.filter(({ idKind }) => idKind === "lookup").length;
  return `${plural(items.length, "reference", "references")}.${lookups > 0 ? ` The import leaves out each unit that needs one of the ${plural(lookups, "lookup", "lookups")}.` : ""}`;
}

// Why Confirm is off, in a few words: the items with no mapping, by kind. Undefined when only another problem blocks it.
export function openNeedsText(blocked: readonly Pick<BlockedUnit, "open">[]): string | undefined {
  const kinds = new Map<IdKind, Set<string>>();
  for (const need of blocked.flatMap(({ open }) => open)) kinds.set(need.idKind, (kinds.get(need.idKind) ?? new Set()).add(need.key));
  return kinds.size === 0 ? undefined : `${and([...kinds].map(([kind, keys]) => plural(keys.size, ...ID_KIND_TEXT[kind])))} not resolved.`;
}

const RUN_STATE_TEXT: Readonly<Record<RunStepState, string>> = { ...STEP_STATE_TEXT, running: "Running", waits: "Waits", "left out": "Left out", "files to upload": "Files to upload", "not all moved": "Not all moved" };

export const runStateText = (state: RunStepState): string => RUN_STATE_TEXT[state];

// The list of the created items at the start of a message of a done step, and the rest of the message. The rest can say that
// an item did not move, so only the list can fold. No list for a short one.
export function createdList(message: string): { title: string; list: string; rest: string } | undefined {
  const end = /\(id \d+\)\.(?= |$)/.exec(message);
  if (!message.startsWith("Created: ") || !end) return undefined;
  const list = message.slice(0, end.index + end[0].length);
  const count = list.match(/\(id \d+\)/g)?.length ?? 0;
  return count > 5 ? { title: `Created ${count} items`, list, rest: message.slice(list.length).trim() } : undefined;
}

// True when the plan has the full content that the run had. A later batch, another bundle, or an edit gives another plan.
export function isPlanOfRun(plan: ImportPlan, ran: ImportPlan | undefined): boolean {
  return ran === undefined || sameContent(plan, ran);
}

const bundleText = (schemeName: string, bundleId: string) => `the bundle of ${schemeName} (${bundleId})`;

// What the person must still do after a run that gave rating files.
export const NOT_FINISHED_TEXT = {
  title: (files: number) => `Not finished: upload ${plural(files, "rating file", "rating files")} in the admin site`,
  bundle: (schemeName: string, bundleId: string) => `These files are of ${bundleText(schemeName, bundleId)}, not of the proposal above.`,
  steps: (environment: string): readonly string[] => [
    "Download the rating files. The zip has the files and a list of the files.",
    `Open the ratings screen of the insurer in the admin site of ${environment}. The list names the insurer of each file.`,
    "Upload each file at its record type and its risk group. Do this only after the last batch of the import.",
  ],
} as const;

// The ratings that neither a post nor a file moved.
export const NOT_MOVED_TEXT = {
  title: (count: number) => `${plural(count, "rating", "ratings")} did not move`,
  why: (labels: readonly string[], environment: string) =>
    `${and([...labels])}: Assist did not post ${labels.length === 1 ? "it" : "them"}, and no rating file holds ${labels.length === 1 ? "it" : "them"}. The result of the ratings step gives each reason. Add ${labels.length === 1 ? "the rating" : "the ratings"} in the admin site of ${environment}.`,
} as const;

// What the folded line of the target says (slice 19 Task 8).
export function targetLine(target: Pick<TargetScheme, "name" | "schemeId"> & { published: unknown } | undefined, continued?: { name: string; schemeId: number }): string {
  if (continued) return TARGET_RESULT_TEXT.continues(continued.name, continued.schemeId);
  if (!target) return "A new scheme.";
  return `The existing scheme ${target.name} (id ${target.schemeId}).${target.published === null ? " It has no published question set." : ""}`;
}

// The match of a rule of the bundle with the rules of the target scheme (slice 10 Task 7).
export const RULE_RESULT_TEXT = {
  counts: (equal: number, similar: number, none: number) =>
    `${plural(equal, "rule equals", "rules equal")} a rule of the target scheme. ${plural(similar, "rule is", "rules are")} similar to one. ${plural(none, "rule has", "rules have")} no match.`,
  reading: (count: number) => `Assist is reading ${plural(count, "rule", "rules")} of the target scheme by id.`,
  equal: (id: number) => `Equal to rule ${id}`,
  similar: (id: number, differs: readonly string[]) => `Similar to rule ${id}. Other values: ${differs.join(", ")}.`,
  none: "No match",
  near: (rules: readonly { id: number; priority: number }[]) =>
    rules.length === 0 ? "No rule of this insurer is on the target scheme." : `Target rules of this insurer near it, with their priority: ${rules.map(({ id, priority }) => `rule ${id} (${priority})`).join(", ")}.`,
  source: (priority: number) => `Source priority ${priority}.`,
  skipped: "Skipped.",
  // What a line of many rules holds. An added rule can have the same content as a target rule (RULE_MATCH_TEXT.duplicate).
  chosen: (add: number, skip: number, second: number) => `${add} to add, ${skip} skipped${second > 0 ? `, ${second} ${second === 1 ? "adds" : "add"} a second rule with the same content` : ""}`,
} as const;

// What Confirm does with an endorsement that the target scheme has already (slice 10 Task 9).
export const ENDORSEMENT_RESULT_TEXT = {
  asIs: "Used as it is.",
  update: "Updated on Confirm.",
} as const;

// Slice 10 Task 16: the note of a choice that the import map saved in an earlier run.
export function savedNameText(row: QuestionNameRow, schemeId: number): string | undefined {
  if (!row.earlier) return undefined;
  if (row.target === undefined) return row.earlier.usable ? QUESTION_MAP_TEXT.savedCleared(row.earlier.target) : QUESTION_MAP_TEXT.savedGone(row.earlier.target, schemeId);
  return row.target === row.earlier.target ? QUESTION_MAP_TEXT.savedUsed(row.earlier.target) : QUESTION_MAP_TEXT.savedReplaced(row.earlier.target);
}

// The words of each step kind in the Confirm text.
const WRITE_KIND_TEXT: Readonly<Record<ImportStep["kind"], string>> = {
  insurers: "insurers",
  scheme: "the scheme",
  "empty-lookups": "lookups",
  lookups: "lookups",
  endorsements: "endorsements",
  "endorsement-updates": "endorsements",
  templates: "templates",
  "question-set": "the question set",
  publish: "Publish",
  rules: "the rules",
  ratings: "the ratings",
};

// The text of the Confirm list of a plan, for the line in the conversation: the kinds of the included steps.
export function writeKindsText(steps: readonly ImportStep[]): string {
  return and([...new Set(steps.filter((step) => step.included).map(({ kind }) => WRITE_KIND_TEXT[kind]))]);
}

// What an import into an existing scheme does to its question set, from the included steps (slice 10 Task 18).
export function existingSetText(steps: readonly ImportStep[]): string {
  const on = (kind: ImportStep["kind"]) => steps.some((step) => step.kind === kind && step.included);
  if (on("question-set")) return on("publish") ? "It adds pages to its question set and publishes the set." : "It adds pages to its question set and does not publish them.";
  return on("publish") ? "It publishes the pages that an earlier run saved in its question set." : "It does not change its question set.";
}

// The state of the proposal, what Confirm does, and what the person must keep.
export const PROPOSAL_RESULT_TEXT = {
  ratingFilesNote: (files: number, environment: string) =>
    `The zip holds ${plural(files, "rating file", "rating files")} and the list of files. Upload each file in the admin site of ${environment}. The ratings screen of an insurer has one upload for each record type and risk group. The browser built the zip, and Assist did not store it.`,
  nothingWritten: "This proposal has written nothing.",
  otherPlan: "This is the result of the last run. The proposal above changed after it.",
  otherBundle: (schemeName: string, bundleId: string) => `This is the result of the last run, for ${bundleText(schemeName, bundleId)}. The proposal above is for another bundle.`,
  confirmed: (environment: string, included: number, steps: number) => `Confirmed on ${environment}. ${included} of ${plural(steps, "step was", "steps were")} included.`,
  nothingLeft: "The run finished each included step, so a Confirm has nothing left to write. An edit of the proposal gives the button back.",
  noWrite: "Confirm writes nothing yet. The import steps come in a later task. Assist sends no write.",
  ready: "Ready. Every id that a kept unit needs has a mapping, and every check passed.",
  readingScheme: (id: number) => `Assist is reading scheme ${id}.`,
  confirmWaits: (id: number) => `Confirm is off until Assist ends the read of scheme ${id}.`,
  // Slice 12 Task 10b: the ready text of a plan with ratings gives the count of each route of the ratings.
  readyWithRatings: "Ready. Every id that a kept unit needs has a mapping.",
  // The counts agree with the count line of the ratings review. A part for pending ratings shows only when one is pending.
  ratingsReady: ({ post, files, notMoved, blocked, pending }: RatingRouteCounts) =>
    `Ratings: ${post} to post, ${files} in the rating files, ${notMoved} not moved, ${blocked} blocked${pending > 0 ? `, ${pending} pending` : ""}.${
      notMoved + blocked > 0 ? ' Confirm does not move the ratings that show "not moved" or "blocked".' : ""
    }${pending > 0 ? " The run gives the route of each pending rating." : ""}`,
  brokenByName: "It moves as the source text, with no id mapped for it. It does not block.",
  brokenLookup:
    "Assist never sends its source id, so each unit that needs it is left out. It does not block. Pick a lookup in the mapping review to keep those units.",
  // Slice 12 Task 10b: the kinds of the included steps only, and the time of the rules of the included steps only.
  writes: (environment: string, steps: readonly ImportStep[]) => {
    const included = steps.filter((step) => step.included);
    const kinds = [...new Set(included.map(({ kind }) => WRITE_KIND_TEXT[kind]))];
    const rules = included.filter(({ kind }) => kind === "rules").reduce((sum, step) => sum + step.count, 0);
    const what = kinds.length === 0 ? `Confirm writes nothing to ${environment}, because no step is included.` : `Confirm writes to ${environment}: ${and(kinds)}, in the order of the steps.`;
    const time =
      rules === 0
        ? "Each write waits 1 second after the one before."
        : `Each write waits 1 second after the one before, so ${rules.toLocaleString("en-GB")} ${rules === 1 ? "rule takes" : "rules take"} about ${plural(Math.max(1, Math.round(rules / 60)), "minute", "minutes")}.`;
    return `${what} ${time} A failure stops its step and each step that depends on it. Assist never sends a write again by itself.`;
  },
  later: (name: string, id: number, environment: string) =>
    `This import adds to the scheme ${name} (id ${id}) on ${environment}, which an earlier run of this bundle created. The import map gives every id of the earlier batches.`,
  existing: (name: string, id: number, environment: string, steps: readonly ImportStep[]) =>
    `This import adds to the existing scheme ${name} (id ${id}) on ${environment}. ${existingSetText(steps)} It adds no insurer to the scheme.`,
  continues: (count: number) => `An import map of an earlier run of this bundle is in this browser, with ${count === 1 ? "1 item" : `${count} items`}. Confirm continues from it and creates nothing again.`,
  // The units left out in an earlier session, near the top of the proposal and in the import map section.
  earlierLeftOut: (count: number) =>
    count === 1
      ? "1 unit is left out, from your choice in an earlier session. It stays out until you put it back, also with a new import map."
      : `${count} units are left out, from your choices in an earlier session. They stay out until you put them back, also with a new import map.`,
  mapStays: "The map stays in this browser. A reload of the page does not clear it.",
  notSaved: "Browser storage refused the import map. Download it now, so that a later run can continue.",
  forget:
    "Download the import map first. A new import map knows none of the items that earlier runs created, so the next Confirm creates them again, and each read by name stops on an item that it does not know.",
  forgetFiles: (count: number) => ` A new import map also drops the ${plural(count, "rating file", "rating files")} that you did not download. This page has the only copy.`,
  forgetProposal: " It also closes the open proposal, so you build the proposal again.",
} as const;

// The question of "Start a new import map": what the new map drops.
export function newMapQuestion(waitingFiles: number | undefined, isProposalOpen: boolean): string {
  const { forget, forgetFiles, forgetProposal } = PROPOSAL_RESULT_TEXT;
  return `${forget}${isProposalOpen ? forgetProposal : ""}${waitingFiles ? forgetFiles(waitingFiles) : ""}`;
}

// The ready text. A plan with ratings gives the count of each route of the ratings (Task 10b).
export function readyText(plan: ImportPlan): string {
  const [note] = notesText(plan.checks) ?? [];
  const ratings = plan.ratings && plan.ratings.length > 0 ? PROPOSAL_RESULT_TEXT.ratingsReady(expectedRouteCounts(plan.ratings)) : undefined;
  if (!note && !ratings) return PROPOSAL_RESULT_TEXT.ready;
  return [PROPOSAL_RESULT_TEXT.readyWithRatings, note, ratings].filter(Boolean).join(" ");
}

// The line in the conversation after "Build the proposal". It holds counts and environment names only.
export function proposalReply(plan: ImportPlan, environment: EnvironmentName): string {
  const included = plan.steps.filter(({ included: on }) => on).length;
  const base = `I built the import proposal: ${plural(plan.steps.length, "step", "steps")}, ${included} included, on ${environment}.`;
  if (plan.ready && plan.later?.existing) {
    return `${base} Every id that a kept unit needs has a mapping. Your Confirm adds the loaded batches to the existing scheme ${plan.later.schemeId}. ${existingSetText(plan.steps)} I wrote nothing.`;
  }
  if (plan.ready && plan.later) {
    return `${base} Every id that a kept unit needs has a mapping or an entry in the import map. Your Confirm adds the loaded batches to scheme ${plan.later.schemeId}, which an earlier run created. I wrote nothing.`;
  }
  if (plan.ready) return `${base} Every id that a kept unit needs has a mapping. Your Confirm writes ${writeKindsText(plan.steps)}. I wrote nothing.`;
  const reasons: string[] = [];
  if (plan.blocked.length > 0) reasons.push(`${plural(plan.blocked.length, "unit is", "units are")} blocked by a mapping that is not resolved. Resolve it, or leave out those units.`);
  for (const check of plan.checks) {
    if (check.level === "fail" && check.state === "failed" && check.id !== "import:mappings") reasons.push(`${check.title}: ${check.findings.map(({ message }) => message).join(" ")}`);
  }
  for (const issue of plan.issues) if (issue.blocking) reasons.push(issue.reason);
  return `${base} Confirm is blocked. ${reasons.join(" ")} I wrote nothing.`;
}

// The progress of a run. Undefined until the first step gives its progress.
export function progressText(progress: ImportProgress | undefined): string {
  return progress ? `Step ${progress.n}, ${progress.title}: ${progress.done} of ${progress.total}.${progress.detail ? ` ${progress.detail}.` : ""}` : "Assist is starting the import.";
}

export function readBackText({ result: { readBack } }: ConfirmRun): string {
  return `Read-back: ${plural(readBack.length, "value", "values")} read back, ${readBack.filter(({ matches }) => !matches).length} differ from the bundle.`;
}

// An id that a unit needs, in the proposal.
export function needText(need: NeededId): string {
  const kind = need.idKind.replace("-", " ");
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${need.name !== "" ? need.name : String(need.sourceId)}`;
}

// Mappings that were already broken on the source.
export const BROKEN_GROUP_NOTE =
  "Each of these was already broken on the source. It moves as it is, with no id mapped for it, and does not block. A unit that needs a broken lookup id is left out, because Assist never sends a source id. Pick a lookup to keep such a unit.";

// The notes of a mapping that the person chose, and of one that Assist creates.
export const MAPPING_RESULT_TEXT = {
  ownId: "Your id, not the source id.",
  retarget: (units: number, target: string, environment: string) => `Your choice, not a name match. Its ${plural(units, "unit", "units")} move to ${target} on ${environment}.`,
  chosen: "Your choice, not a name match.",
  sameName: (environment: string, items: readonly { name: string; id: number }[]) =>
    `${environment} already has an insurer with this name: ${items.map(({ name, id }) => `${name} (${id})`).join(", ")}. Create makes a second insurer with the same name.`,
  emptyLookup: "Created empty, with its columns and no rows. An In_File or Not_In_File test against an empty lookup gives a different result, with no error.",
} as const;

// An item that the import map names and the target does not have.
export function missingText({ targetId, n }: MissingItem): string {
  return `The import map names id ${targetId}, and SchemeServe did not find it (step ${n}).`;
}

export function importMapText({ entries }: ImportMap, saved: boolean): string {
  const count = (kind: "created" | "matched") => entries.filter(({ how }) => how === kind).length;
  return `${plural(entries.length, "item", "items")}: ${count("created")} created, ${count("matched")} matched. Ids and names only.${saved ? " Saved in this browser." : ""}`;
}

// Slice 19 Task 8, P21: which import made the map, and which scheme it created. The map has no time.
export function importMapOriginText({ bundleId, environment, entries }: ImportMap): string {
  const scheme = entries.find(({ idKind }) => idKind === "scheme");
  const made = `An import of bundle ${bundleId} on ${environment} made this map.`;
  if (!scheme) return `${made} It has no scheme yet.`;
  return `${made} It ${scheme.how === "created" ? "created" : "adds to"} scheme ${scheme.name} (id ${scheme.targetId}).`;
}

export function refusedBundleText({ files, check: { problems } }: ImportChecked): string {
  return `Assist checked ${plural(files.size, "file", "files")} against the manifest and found ${plural(problems.length, "problem", "problems")}. Each one blocks the mapping review. Assist did not read or write anything on the target.`;
}
