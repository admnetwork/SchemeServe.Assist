import type { JoinRecord, SpecBuild } from "./spec-build";
import type { Checklist, ChecklistItem } from "./spec-checklist";
import type { Question, TableColumn } from "../question-set/types";
import { compareBuild, emptyListsOf, type Fault } from "./spec-compare";
import { applyCorrection, closeSame, faultId, sendableFaults, type CorrectionChange, type CorrectionReply, type NotKept, type Refused } from "./spec-correct";
import { correctionInput, type CorrectionInput } from "./spec-correct-input";
import { personFaultWords, withoutNames } from "./spec-fault-words";
import type { GivenOptions } from "./spec-given-options";
import { keepGivenTexts, mergeGivenTexts, type GivenText } from "./spec-given-text";
import { moveCovers, type PlaceDoubt, type PlaceMove, type PlaceStay } from "./spec-place";
import { FREED_TEXT, setRequired, type RequiredChange, type RequiredKept } from "./spec-required";
import type { SpecSection } from "./spec-sections";

// The rounds of the correction of a built specification (slice 11 Task 33). Code moves the covers that belong in each item
// (spec-place.ts), sets required, compares the build with the
// checklist, and the model gets one call for each section that has a fault. Then the same again, at most MAX_ROUNDS times.
//
// The module makes no call. The caller makes the call for next with correctionInputOf, and gives the outcome to
// recordCorrection. The hook of the browser (useSpecBuild.ts) and E4 (eval/e4/build.ts) use the same functions, so E4
// measures the product. Each state has a valid build, so the person can stop after each call and go on later.
//
// The calls go one after the other. A correction can add the question or the answer that the condition of another section
// needs, and the next call must see it.

// The first round corrects a section with the set of that time. The second round corrects what needed the correction of a
// later section. A fault that is left after two tries is for the person.
export const MAX_ROUNDS = 2;

// The limit of the failed calls in a row is the same for each call of the build.
export { MAX_FAILED_CALLS } from "./spec-schedule";

export type CorrectionFailure = "call-failed" | "unreadable";
export type CorrectionCall = {
  round: number;
  sectionId: string;
  durationMs: number;
  // - corrected: the build has the changes of the reply.
  // - not-kept: the changes did not apply, or they made the build worse.
  // - no-change: the reply gave only reasons, or nothing.
  outcome: "corrected" | "not-kept" | "no-change" | CorrectionFailure;
};

export type CorrectionState = {
  build: SpecBuild;
  checklist: Checklist;
  // The next call, or null when the correction is complete.
  next: { round: number; sectionId: string } | null;
  // The sections that had a call in the round, and if one of these calls corrected a fault.
  done: string[];
  progress: boolean;
  // The reason of the model for each fault that it did not correct, by faultId. seen is the state of the questions that
  // the reason is about (seenOf). The fault goes again only when a question changed since then.
  // call is the place of its call in calls.
  answers: Readonly<Record<string, { reason: string; seen: string; call: number }>>;
  // The texts of the specification that code put back in place of other words of the model.
  texts: GivenText[];
  // The settings that code changed from the reply of the model, without a setting that changed back.
  required: RequiredChange[];
  // The questions that a rule of SchemeServe keeps optional.
  kept: RequiredKept[];
  // The covers that code moved to a MultiPage, and the questions that can belong in a table but that it did not move.
  moves: PlaceMove[];
  notMoved: PlaceDoubt[];
  // The other questions of a section with a move. They stay on their page.
  stayed: PlaceStay[];
  // The options that the person gave to a list with no options. No correction changes such a question (isProtected).
  given: GivenOptions[];
  changes: (CorrectionChange & { sectionId: string; round: number })[];
  corrected: { sectionId: string; id: string; text: string }[];
  // The new questions whose system name code changed.
  renamed: (JoinRecord & { sectionId: string })[];
  // The replies that code did not use, or not all of it. call is the place of the call in calls.
  problems: { call: number; sectionId: string; round: number; notKept: NotKept | null; refused: Refused[] }[];
  calls: CorrectionCall[];
};

// Why a fault has no reason of the model, from the last call of its section.
// - not-tried: the section had no call, or code sets this part itself.
// - not-again: the fault had a reason, and it had no call since a question changed.
// - not-kept, refused: the reply had a correction, and code did not use it.
// - no-reason: the reply said nothing about the fault.
// - given: the person gave the options of the question, so the fault does not go to the model.
export type OpenCause = CorrectionFailure | "given" | "not-tried" | "not-again" | "not-kept" | "refused" | "no-reason";
// cause is null when there is a reason that holds. With a cause, the reason is from before a change of the questions.
export type OpenFault = { sectionId: string; id: string; text: string; reason: string | null; cause: OpenCause | null };

function causeOf(fault: Fault, sectionId: string, { calls, problems }: Pick<CorrectionState, "calls" | "problems">, answeredAt?: number): OpenCause {
  const last = calls.map((call) => call.sectionId).lastIndexOf(sectionId);
  if (last === -1 || (fault.kind === "required" && fault.by !== "model")) return "not-tried";
  if (last === answeredAt) return "not-again";
  const { outcome } = calls[last]!;
  if (outcome === "call-failed" || outcome === "unreadable" || outcome === "not-kept") return outcome;
  const refused = problems.find(({ call }) => call === last)?.refused ?? [];
  return refused.some(({ what, name }) => (fault.kind === "missing" ? what === "add" || what === "same" : name === fault.name)) ? "refused" : "no-reason";
}

const mapItems = (checklist: Checklist, edit: (item: ChecklistItem) => ChecklistItem): Checklist => ({ ...checklist, sections: checklist.sections.map((section) => ({ ...section, items: section.items.map(edit) })) });

// The checklist with the new name of each question that moved, in the answers of the correction calls (sameAs).
function withMovedNames(checklist: Checklist, moves: readonly PlaceMove[]): Checklist {
  if (moves.length === 0) return checklist;
  const names = new Map(moves.map(({ from, name }) => [from, name]));
  return mapItems(checklist, (item) => (item.sameAs === undefined ? item : { ...item, sameAs: names.get(item.sameAs) ?? item.sameAs }));
}

// A new checklist of the same specification with the answers that the old one has.
function withOldSame(checklist: Checklist, old: Checklist | undefined): Checklist {
  const keyOf = ({ sectionId, text, from }: ChecklistItem) => JSON.stringify([sectionId, text, from?.start, from?.end]);
  const known = new Map(old?.sections.flatMap(({ items }) => items).flatMap((item) => (item.sameAs === undefined ? [] : [[keyOf(item), item.sameAs] as const])));
  return known.size === 0 ? checklist : mapItems(checklist, (item) => (known.has(keyOf(item)) ? { ...item, sameAs: known.get(keyOf(item))! } : item));
}

// True for a fault that the model could correct only with a change of the options that the person gave: other options,
// another type, or no question. A table goes away with its columns.
const isProtected = (fault: Fault, given: readonly GivenOptions[]): boolean =>
  (fault.kind === "options" || fault.kind === "type" || fault.kind === "invented") && given.some(({ name }) => name === fault.name || (fault.kind === "invented" && name.startsWith(`${fault.name}_`)));

// The questions of the set in one text: the parts that the reason of a fault can depend on. Code sets required, and it makes
// the conditions again when a question changes.
function seenOf({ set }: SpecBuild): string {
  const partsOf = ({ formName, text, controlType, options }: Question | TableColumn) => [formName, text, controlType, (options ?? []).map(({ value }) => value)];
  return JSON.stringify(set.questionPages.flatMap((page) => page.questions).map((question) => [partsOf(question), question.columns.map(partsOf)]));
}

// True for a fault that the person sees in the parts to decide (partsNotChecked), and not in the list of the faults.
export const isToDecide = ({ id }: Pick<OpenFault, "id">): boolean => id.startsWith("wording:");

// The faults of the build as it is now, in words, with the reason of the model or null. Code sets each required setting, so
// a required fault is here only when a rule of the set prevents it.
export function openFaults(state: Pick<CorrectionState, "build" | "checklist" | "answers" | "calls" | "problems" | "given">): OpenFault[] {
  const { build, checklist, answers, given } = state;
  const seen = seenOf(build);
  const items = new Map(checklist.sections.flatMap((section) => section.items).map((item) => [item.id, item]));
  const viewOf = ({ text, controlType }: { text?: string | null; controlType?: string | null }) => ({ text: text ?? "", type: controlType ?? "" });
  const builtOf = new Map(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => [[question.formName, viewOf(question)] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, viewOf(column)] as const)]));
  const texts = new Map([...builtOf].map(([name, { text }]) => [name ?? "", text]));
  const reasonWords = (reason: string) => withoutNames(reason, texts);
  return compareBuild(checklist, build).flatMap(({ sectionId, faults }) =>
    faults.map((fault) => {
      const id = faultId(fault);
      const isGiven = isProtected(fault, given);
      const answer = isGiven ? undefined : answers[id];
      return { sectionId, id, text: personFaultWords(fault, fault.kind === "invented" ? undefined : items.get(fault.itemId ?? ""), (fault.kind === "missing" ? undefined : builtOf.get(fault.name)) ?? { text: "", type: "" }, reasonWords), reason: answer?.reason ?? null, cause: isGiven ? "given" : answer?.seen === seen ? null : causeOf(fault, sectionId, state, answer?.call) };
    }),
  );
}

type Progress = Pick<CorrectionState, "build" | "checklist" | "answers" | "given" | "done" | "progress">;

// The faults of a section for the model: without a fault whose reason holds for the questions as they are now, and without
// a fault about the options that the person gave.
function faultsToSend({ build, checklist, answers, given }: Pick<Progress, "build" | "checklist" | "answers" | "given">, sectionId: string, comparisons = compareBuild(checklist, build)): Fault[] {
  const seen = seenOf(build);
  return sendableFaults(comparisons, sectionId).filter((fault) => answers[faultId(fault)]?.seen !== seen && !isProtected(fault, given));
}

function openSections(state: Progress): string[] {
  const comparisons = compareBuild(state.checklist, state.build);
  return comparisons.filter(({ sectionId }) => faultsToSend(state, sectionId, comparisons).length > 0).map(({ sectionId }) => sectionId);
}

// True when another run of the correction has a fault to send.
export const canCorrect = (state: CorrectionState): boolean => state.next === null && openSections(state).length > 0;

// The state with its next call. A round ends when each section with a fault had a call. The next round needs a correction in
// this one, because a second call with the same input gives the same faults.
function withNext(state: CorrectionState, round: number): CorrectionState {
  const open = openSections(state);
  const sectionId = open.find((id) => !state.done.includes(id));
  if (sectionId !== undefined) return { ...state, next: { round, sectionId } };
  if (open.length === 0 || round >= MAX_ROUNDS || !state.progress) return { ...state, next: null };
  return { ...state, done: [], progress: false, next: { round: round + 1, sectionId: open[0]! } };
}

// The changes of both lists by question. A setting that went back to the setting of the reply is not a change,
// except when the question lost its condition: the person must see that it is now optional.
function mergeRequired(old: readonly RequiredChange[], next: readonly RequiredChange[]): RequiredChange[] {
  const byName = new Map(old.map((change) => [change.name, change]));
  for (const change of next) {
    const before = byName.get(change.name);
    if (before !== undefined && before.note !== FREED_TEXT && change.note !== FREED_TEXT) byName.delete(change.name);
    else byName.set(change.name, change);
  }
  return [...byName.values()];
}

// The changes that code makes with no model call. The texts come first, because a question with the text of the specification has a certain match. The
// place comes next, because the required setting depends on it.
function followSpecification(from: SpecBuild, checklist: Checklist) {
  const { build: worded, changes: texts } = keepGivenTexts(from, checklist);
  const { build: placed, moves, doubts, stayed } = moveCovers(worded, checklist);
  return { ...setRequired(placed, checklist), texts, moves, notMoved: doubts, stayed };
}

// The records of the correction with the new name of each question that moved.
function withNewNames<T extends Pick<CorrectionState, "answers" | "required" | "changes" | "given" | "texts">>(state: T, moves: readonly PlaceMove[]): T {
  if (moves.length === 0) return state;
  const names = new Map(moves.map(({ from, name }) => [from, name]));
  const renamed = <R extends { name: string }>(record: R): R => ({ ...record, name: names.get(record.name) ?? record.name });
  const ids = new Map<string, string>(moves.flatMap(({ from, name }) => ["invented", "wording"].map((kind) => [`${kind}:${from}`, `${kind}:${name}`] as const)));
  const answers = Object.fromEntries(Object.entries(state.answers).map(([id, answer]) => [ids.get(id) ?? id, answer]));
  return { ...state, answers, required: state.required.map(renamed), texts: state.texts.map(renamed), given: state.given.map(renamed), changes: state.changes.map(renamed) };
}

// Start with round 1. old is the state of an earlier correction of this build, when a section ran again or the person asked
// for another try. Its reasons, changes, calls, and the options of the person stay.
export function startCorrections(from: SpecBuild, read: Checklist, old?: CorrectionState): CorrectionState {
  const known = withOldSame(read, old?.checklist);
  const { build, changes, kept, texts: newTexts, moves, notMoved, stayed } = followSpecification(from, known);
  const checklist = withMovedNames(known, moves);
  const none = { answers: {}, texts: [], required: [], moves: [], given: [], changes: [], corrected: [], renamed: [], problems: [], calls: [] };
  const { answers, texts, required, moves: oldMoves, given, changes: oldChanges, corrected, renamed, problems, calls } = withNewNames({ ...(old ?? none), texts: mergeGivenTexts(old?.texts ?? [], newTexts) }, moves);
  return withNext({ build, checklist, next: null, done: [], progress: false, answers, texts, required: mergeRequired(required, changes), kept, moves: [...oldMoves, ...moves], notMoved, stayed, given, changes: oldChanges, corrected, renamed, problems, calls }, 1);
}

// The place of the next call in its round, for the progress text.
export function roundPlace(state: CorrectionState): { n: number; of: number } {
  const left = openSections(state).filter((id) => !state.done.includes(id)).length;
  return { n: state.done.length + 1, of: state.done.length + left };
}

// The input of the next call, or null when there is none.
export function correctionInputOf(state: CorrectionState, sections: readonly SpecSection[]): CorrectionInput | null {
  const section = sections.find(({ id }) => id === state.next?.sectionId);
  return section === undefined ? null : correctionInput(state.build, state.checklist, section, faultsToSend(state, section.id));
}

export type CorrectionOutcome = { reply: CorrectionReply } | { failure: CorrectionFailure };

// Record the outcome of the call for next. A failed call keeps the build. Its faults go again in the next round, when
// another section makes one. It never changes the input.
export function recordCorrection(state: CorrectionState, outcome: CorrectionOutcome, durationMs: number): CorrectionState {
  if (state.next === null) return state;
  const { round, sectionId } = state.next;
  const done = [...state.done, sectionId];
  const callWith = (result: CorrectionCall["outcome"]) => [...state.calls, { round, sectionId, durationMs, outcome: result }];
  if ("failure" in outcome) return withNext({ ...state, done, calls: callWith(outcome.failure) }, round);

  const { checklist: closed, faults, refused } = closeSame(state.checklist, state.build, faultsToSend(state, sectionId), outcome.reply.same);
  const words = new Map(openFaults(state).map(({ id, text }) => [id, text]));
  const result = applyCorrection({ build: state.build, checklist: closed, sectionId, faults, reply: outcome.reply });
  const isCorrected = result.corrected.length > 0;
  const placed = followSpecification(result.build, closed);
  const allRefused = [...refused, ...result.refused];
  const seen = seenOf(placed.build);
  const records = withNewNames(
    {
      texts: mergeGivenTexts(state.texts, placed.texts),
      answers: { ...state.answers, ...Object.fromEntries(result.reasons.map(({ fault, reason }) => [fault, { reason, seen, call: state.calls.length }])) },
      required: mergeRequired(state.required, result.required),
      given: state.given,
      changes: [...state.changes, ...result.changes.map((change) => ({ ...change, sectionId, round }))],
    },
    placed.moves,
  );
  return withNext(
    {
      ...state,
      ...records,
      build: placed.build,
      checklist: withMovedNames(closed, placed.moves),
      done,
      progress: state.progress || isCorrected,
      required: mergeRequired(records.required, placed.changes),
      kept: placed.kept,
      moves: [...state.moves, ...placed.moves],
      notMoved: placed.notMoved,
      stayed: placed.stayed,
      corrected: [...state.corrected, ...result.corrected.map((fault) => ({ sectionId, id: faultId(fault), text: words.get(faultId(fault)) ?? "" }))],
      renamed: [...state.renamed, ...result.renamed.map((one) => ({ ...one, sectionId }))],
      problems: result.notKept === null && allRefused.length === 0 ? state.problems : [...state.problems, { call: state.calls.length, sectionId, round, notKept: result.notKept, refused: allRefused }],
      calls: callWith(result.notKept !== null ? "not-kept" : isCorrected ? "corrected" : "no-change"),
    },
    round,
  );
}

// Give options to a list with no options, for the person. It is the correction of that one fault, so it has the same operation
// and the same checks as a correction of the model. It makes no call. A list that has options stays as it is. It never
// changes the input.
export function addOptions(state: CorrectionState, name: string, options: readonly string[]): { state: CorrectionState } | { notKept: NotKept } {
  const { build, checklist } = state;
  const field = emptyListsOf(build).find((one) => one.name === name)?.field;
  const found = compareBuild(checklist, build).flatMap(({ sectionId, faults }) => faults.flatMap((fault) => (fault.kind === "no-options" && fault.name === name ? [{ sectionId, fault }] : [])))[0];
  if (field === undefined || found === undefined) return { state };
  const { sectionId, fault } = found;
  const version = { name, text: field.text ?? "", controlType: field.controlType ?? "", options: options.map((value) => ({ key: value, value })) };
  const result = applyCorrection({ build, checklist, sectionId, faults: [fault], reply: { questions: [version], remove: [], operations: [], conditions: [], reasons: [] } });
  if (result.notKept !== null) return { notKept: result.notKept };
  const placed = followSpecification(result.build, checklist);
  const round = state.next?.round ?? Math.max(1, ...state.calls.map((call) => call.round));
  const records = withNewNames(
    {
      texts: mergeGivenTexts(state.texts, placed.texts),
      answers: state.answers,
      required: mergeRequired(state.required, result.required),
      given: [...state.given, { sectionId, name, options: [...options] }],
      // The change of the question itself is in given. The options can also complete the condition of another question.
      changes: [...state.changes, ...result.changes.filter((change) => change.name !== name).map((change) => ({ ...change, sectionId, round }))],
    },
    placed.moves,
  );
  const next = { ...state, ...records, build: placed.build, required: mergeRequired(records.required, placed.changes), kept: placed.kept, moves: [...state.moves, ...placed.moves], notMoved: placed.notMoved, stayed: placed.stayed };
  // An ended correction does not start again. The person starts it.
  return { state: state.next === null ? next : withNext(next, round) };
}
