import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { canCall, draftBuild, endedWell, pendingAgain, sectionsToRun, startDraft, startRun, withOutcome, withStart, type AgainCall, type SpecDraft } from "../../domain/build/spec-assemble";
import { startBuild, type SectionFailure, type SectionState, type SpecBuild } from "../../domain/build/spec-build";
import { compareBuild } from "../../domain/build/spec-compare";
import { specChecklist, type Checklist } from "../../domain/build/spec-checklist";
import { listInput, sectionsToRead, withTextReads, type TextReads } from "../../domain/build/spec-checklist-text";
import type { NotKept } from "../../domain/build/spec-correct";
import { MAX_FAILED_CALLS, addOptions, canCorrect, correctionInputOf, recordCorrection, roundPlace, startCorrections, type CorrectionOutcome, type CorrectionState } from "../../domain/build/spec-correct-loop";
import { divideParts, partsToDivide, type Division, type SubjectsReply } from "../../domain/build/spec-divide";
import { earlySections, leftOutAsks, startEarly, type EarlyCalls, type LeftOutAsks } from "../../domain/build/spec-early-reads";
import { generalOf } from "../../domain/build/spec-general";
import type { SpecPlan } from "../../domain/build/spec-plan";
import { isOpenSection, specResult, type LeftOut, type SpecResult } from "../../domain/build/spec-result";
import { acceptSuggestion, acceptedOf, beginSuggestions, needsSuggestions, openParts, recordPart, stopSuggestions, suggestInput, undoSuggestion, withAccepted, type SuggestOutcome, type SuggestState } from "../../domain/build/spec-suggest";
import { CALLS_IN_FLIGHT, planNeeds, runPool } from "../../domain/build/spec-schedule";
import type { SpecSection } from "../../domain/build/spec-sections";
import { runParts } from "../../domain/build/spec-suggest-parts";
import type { QuestionSet } from "../../domain/question-set/types";
import { againIfSilent } from "./again-if-silent";
import { CALL_TEXT, correctionCall, listCall, planCall, sectionCall, sectionsCall, suggestCall, type ListResult } from "./spec-calls";
import { SPEC_READ_TEXT, type SpecReadResult } from "./spec-read";

// The state of a specification build (slice 11 Task 22): the call that finds the sections when the text has no heading (Task 35,
// spec-divide.ts), the plan call, the Confirm of the plan, and one call for each
// section. The sections run at the same time, and each one waits for the sections that it needs (Task 39, spec-assemble.ts). The calls that
// read the questions in a text run beside them (Task 35, spec-checklist-text.ts). For a text with no heading, they start beside the plan
// call (spec-early-reads.ts), and the build takes over the ones in progress. They change nothing in the build. Then come the calls that correct the faults (Task 33, spec-correct-loop.ts), and the calls
// that suggest questions (Task 34, spec-suggest.ts), when no section is open. These last calls change nothing in the build, so
// a failure or a stop of them does not either. All of it stays in React state. Nothing is stored, and nothing here calls SchemeServe.
//
// A new file, a new or removed reference, and a closed panel abort the call in progress and start with no plan. Each reply
// is used only while its own run is the current one, so a late reply changes nothing.

export type SpecSource = { file: string; read: Extract<SpecReadResult, { ok: true }> };

// The calls in progress. "sections" is for sections at the same time, and running has the ids of the ones with a call.
// waiting has the ids of the ones that had no call in this run yet.
// "section" is for sections one after the other. n and of count the sections of this run, or the sections of the round of the correction.
export type SpecWork =
  | { step: "divide"; startedAt: number }
  | { step: "plan"; startedAt: number }
  | { step: "section"; sectionId: string; n: number; of: number; startedAt: number; reading?: Reading }
  | { step: "sections"; running: readonly string[]; waiting: readonly string[]; startedAt: number; reading?: Reading }
  // Only calls that read the text of a section are left.
  | { step: "read"; startedAt: number; reading: Reading }
  | { step: "correct"; round: number; sectionId: string; n: number; of: number; startedAt: number }
  | { step: "suggest"; startedAt: number };

// The calls that read the questions in the text of a section, in this run.
export type Reading = { done: number; of: number; atWork: number };

// True while the work can change the build. The last calls only suggest questions, so the person can use the build.
export const isBuilding = (work: SpecWork | undefined): boolean => work !== undefined && work.step !== "suggest";

// The sections of a specification with no heading. why is present when code made them, or a part of them, and says why the model did not.
// replies has the reply for each part of the text, so a new plan asks again only for a part that failed.
export type SpecDivision = Division & { why?: string; replies: readonly (SubjectsReply | null)[] };

// The calls that list questions and that started beside the plan call. ids has their sections, and done counts the ones that ended.
export type EarlyReading = { ids: readonly string[]; done: number; isEnded: boolean };
// The same calls outside of React. reads has their results, also before React shows them.
type Reader = { controller: AbortController; calls: EarlyCalls<ListResult>; reads: TextReads; hasEnded: boolean; isActive: boolean };

type State = {
  source: SpecSource | undefined;
  reference: LoadedReference | undefined;
  // Absent for a specification with headings, and before the first plan.
  division?: SpecDivision;
  plan?: SpecPlan;
  // Why the last plan call gave no usable plan.
  planProblems: string[];
  // Set by the Confirm of the plan.
  build?: SpecBuild;
  // The replies of the sections since the start, or since the last correction. build is put together from them. The correction and the
  // options of the person change the build itself, so each of them removes the draft. The draft stays when a second call waits (giveOptions).
  draft?: SpecDraft;
  // The questions that the model read in the text of the sections, or why it gave none.
  reads?: TextReads;
  early?: EarlyReading;
  // The correction of the build, from the end of the first run of the sections. Its build is then the same as build.
  corrections?: CorrectionState;
  // The suggested questions, from the start of the first run of calls that suggest them. build never has them, also after an Accept.
  suggest?: SuggestState;
  leftOut: LeftOut;
  work?: SpecWork;
  // The calls in progress that Assist makes one more time, because the model gave no sign (again-if-silent.ts).
  tryingAgain?: number;
  // Why the last run stopped before its end.
  stopped?: "person" | "failures";
  // The options that the person added last, for the status. The next action removes it.
  optionsAdded?: { question: string; count: number };
};

export type SpecBuildState = Omit<State, "source" | "reference" | "draft" | "reads"> & {
  base: QuestionSet;
  // The sections of the build: those of the headings, or those of the division.
  sections: readonly SpecSection[];
  // The sections that named a need, and whose second call did not end yet (spec-assemble.ts).
  buildsAgain: AgainCall[];
  // The sections that the plan leaves out, but that ask for something. It is empty for a specification with headings.
  leftOutAsks: readonly LeftOutAsks[];
  // The count of the calls that read a text and that start after the Confirm.
  readsLeft: number;
  result: SpecResult | undefined;
  makePlan: () => void;
  confirm: () => void;
  // Builds each section that has no result and no reason of the person, then corrects the faults that are left.
  goOn: () => void;
  // True when a stopped run left a section or a correction.
  canGoOn: boolean;
  // Sends the faults again that have no reason of the model, or whose reason is from before a change of the questions.
  correctAgain: () => void;
  canCorrectAgain: boolean;
  // Makes the calls again that must read the text of a section and gave no list, and then compares the build again.
  readAgain: () => void;
  canReadAgain: boolean;
  // Gives options to a list with no options, by its form name. It makes no call. The result says why the build does not take
  // them, or null. While a run is in progress it changes nothing.
  addOptions: (name: string, question: string, options: readonly string[]) => NotKept | null;
  // Makes the calls that suggest questions now: for the parts that failed, or for a build that is not complete.
  suggestAgain: () => void;
  canSuggestAgain: boolean;
  accept: (id: string) => void;
  undo: (id: string) => void;
  runAgain: (sectionId: string) => void;
  stop: () => void;
  // Gives a reason not to build some sections. No reason sets them back.
  leaveOut: (sectionIds: readonly string[], reason: string | undefined) => void;
};

const NO_SECTIONS: readonly SpecSection[] = [];
const NO_ASKS: readonly LeftOutAsks[] = [];

// onCall tells if the last call failed, for the usage job of the build.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; source: SpecSource | undefined; reference: LoadedReference | undefined };

export function useSpecBuild({ send, onCall, onSessionEnded, source, reference }: Options): SpecBuildState {
  const [held, setState] = useState<State>({ source, reference, planProblems: [], leftOut: {} });
  let state = held;
  if (state.source !== source || state.reference !== reference) {
    // The sections of the text and the questions in them do not depend on the reference.
    const { division, reads } = state.source === source ? state : {};
    state = { source, reference, planProblems: [], leftOut: {}, ...(division === undefined ? {} : { division, ...(reads === undefined ? {} : { reads }) }) };
    setState(state);
  }
  const base = useMemo(() => reference?.set ?? newSchemeSet(), [reference]);
  const latest = useRef(state);
  latest.current = state;
  const callers = useRef({ send, onCall, onSessionEnded });
  callers.current = { send, onCall, onSessionEnded };
  const run = useRef<AbortController | null>(null);

  const reader = useRef<Reader | null>(null);

  const abort = useCallback(() => {
    run.current?.abort();
    run.current = null;
    reader.current?.controller.abort();
    reader.current = null;
  }, []);
  useEffect(() => abort, [source, reference, abort]);

  // Starts a run, or gives undefined while another run is in progress. job gets the signal, a function that changes the
  // state only while the run is the current one, and the send of the run.
  const start = useCallback(
    (job: (signal: AbortSignal, change: (edit: (old: State) => State) => void, send: FetchLike) => Promise<void>) => {
      if (run.current !== null) return;
      const controller = new AbortController();
      run.current = controller;
      setState((old) => (old.optionsAdded === undefined && old.tryingAgain === undefined ? old : { ...old, optionsAdded: undefined, tryingAgain: undefined }));
      const change = (edit: (old: State) => State) => {
        if (!controller.signal.aborted) setState((old) => (old.source === source && old.reference === reference ? edit(old) : old));
      };
      const send = againIfSilent(callers.current.send, (isOn) => change((old) => ({ ...old, tryingAgain: (old.tryingAgain ?? 0) + (isOn ? 1 : -1) })));
      void job(controller.signal, change, send).finally(() => {
        if (run.current !== controller) return;
        run.current = null;
        change((old) => ({ ...old, work: undefined }));
      });
    },
    [source, reference],
  );

  // The divided sections stay the same object until the next division, as the ones of the source.
  const sections = state.division?.sections ?? source?.read.sections ?? NO_SECTIONS;

  // Makes the calls that list the questions in the text of the sections, beside the plan call. They go on after it. The build takes
  // over the ones that are in progress at the Confirm.
  const startReading = useCallback(
    (own: readonly SpecSection[], { general }: Division, reads: TextReads) => {
      if (reader.current?.isActive === true) return;
      const checklist = specChecklist(own);
      const ids = unread(earlySections(checklist, own), reads);
      if (ids.length === 0) return;
      const controller = new AbortController();
      const change = (edit: (old: State) => State) => {
        if (!controller.signal.aborted) setState((old) => (old.source === source && old.reference === reference ? edit(old) : old));
      };
      const send = againIfSilent(callers.current.send, () => undefined);
      const calls = startEarly(ids, (id) => listCall(send, controller.signal, { ...listInput(checklist, own, id), ...generalOf(general, own.find((section) => section.id === id)) }), {
        // One place stays for the plan call.
        limit: CALLS_IN_FLIGHT - 1,
        onEnd: (id, { read, hasFailed, ended }) => {
          if (controller.signal.aborted) return "stop";
          mine.reads = { ...mine.reads, [id]: read };
          change((old) => ({ ...old, reads: { ...old.reads, [id]: read }, ...(old.early === undefined ? {} : { early: { ...old.early, done: old.early.done + 1 } }) }));
          if (ended && !mine.hasEnded) callers.current.onSessionEnded();
          mine.hasEnded ||= ended;
          return ended ? "stop" : hasFailed ? "failed" : "next";
        },
      });
      const mine: Reader = { controller, calls, reads: {}, hasEnded: false, isActive: true };
      reader.current = mine;
      change((old) => ({ ...old, early: { ids, done: 0, isEnded: false } }));
      const end = () => {
        mine.isActive = false;
        change((old) => (old.early === undefined ? old : { ...old, early: { ...old.early, isEnded: true } }));
      };
      calls.ended.then(end, end);
    },
    [source, reference],
  );

  const makePlan = useCallback(() => {
    if (source === undefined || latest.current.build !== undefined) return;
    start(async (signal, change, send) => {
      const { read } = source;
      const known = latest.current.division;
      // The sections of the model stay for the next plan. For a part of the text with no reply, the call runs again.
      const isDivided = !read.startOnly || (known?.by === "model" && known.failedParts === 0);
      let division: Division | undefined = known;
      let own = known?.sections ?? read.sections;
      let reads = latest.current.reads ?? {};
      change((old) => ({ ...old, plan: undefined, planProblems: [], stopped: undefined, work: { step: isDivided ? "plan" : "divide", startedAt: Date.now() } }));
      if (!isDivided) {
        // The next sections can have other ids.
        reader.current?.controller.abort();
        reader.current = null;
        const parts = partsToDivide(read.text);
        const replies = parts.map((_, index) => (known?.by === "model" ? (known.replies[index] ?? null) : null));
        const whys: string[] = [];
        let hasEnded = false;
        await runPool(
          parts.flatMap((part, index) => (replies[index] === null ? [{ ...part, index }] : [])),
          async ({ from, to, index }) => {
            const found = await sectionsCall(send, signal, read.text.slice(from, to), parts.length === 1 ? undefined : { n: index + 1, of: parts.length });
            if (signal.aborted) return "stop";
            callers.current.onCall?.(!found.ok);
            if (found.ok) replies[index] = { starts: found.starts, general: found.general };
            else whys.push(found.why);
            hasEnded ||= !found.ok && found.ended;
            return hasEnded ? "stop" : "next";
          },
        );
        if (signal.aborted) return;
        if (hasEnded) return callers.current.onSessionEnded();
        const made = divideParts(read.text, parts, replies);
        const why = whys.length > 0 ? [...new Set(whys)].join(" ") : made.by === "model" ? undefined : made.tooMany ? SPEC_READ_TEXT.tooMany : SPEC_READ_TEXT.noPlace;
        const next: SpecDivision = { ...made, replies, ...(why === undefined ? {} : { why }) };
        division = next;
        own = next.sections;
        // What the model read in a section with the same text stays.
        reads = Object.fromEntries((known?.sections ?? []).flatMap((old) => {
          const [same, had] = [next.sections.find((one) => one.start === old.start && one.end === old.end && one.title === old.title), reads[old.id]];
          return same === undefined || had === undefined ? [] : [[same.id, had] as const];
        }));
        const kept = reads;
        change((old) => ({ ...old, division: next, reads: kept, early: undefined, work: { step: "plan", startedAt: Date.now() } }));
      }
      const plan = planCall(send, signal, own, base, generalOf(division?.general));
      if (division !== undefined) startReading(own, division, reads);
      const outcome = await plan;
      if (signal.aborted) return;
      callers.current.onCall?.(!outcome.ok);
      change((old) => (outcome.ok ? { ...old, plan: outcome.plan } : { ...old, planProblems: outcome.texts }));
      if (!outcome.ok && outcome.ended && reader.current?.hasEnded !== true) callers.current.onSessionEnded();
      if (!outcome.ok && outcome.ended && reader.current !== null) reader.current.hasEnded = true;
    });
  }, [start, startReading, source, base]);

  // Makes the calls that suggest questions for the finished build, one for each part with no reply. A failure goes in the
  // state of the suggestions only. onCall does not get it, because the usage job would then say that the build failed.
  const suggest = useCallback(
    async (signal: AbortSignal, change: (edit: (old: State) => State) => void, send: FetchLike, { set }: SpecBuild) => {
      const old = latest.current.suggest;
      if (source === undefined || !needsSuggestions(old, set)) return;
      change((state) => ({ ...state, suggest: beginSuggestions(state.suggest, set, sections), work: { step: "suggest", startedAt: Date.now() } }));
      const edit = (next: (state: SuggestState) => SuggestState) => change((state) => (state.suggest === undefined ? state : { ...state, suggest: next(state.suggest) }));
      // Accept is off while the calls run, so each call gets the same questions.
      const asked = withAccepted(set, acceptedOf(old)).set;
      let hasEnded = false;
      await runParts(openParts(beginSuggestions(old, set, sections)), async (part) => {
        const { outcome, ended } = await suggestCall(send, signal, suggestInput(asked, sections, part));
        if (signal.aborted) return "stop";
        edit((state) => recordSuggested(state, set, sections, part.id, outcome));
        if (ended && !hasEnded) callers.current.onSessionEnded();
        hasEnded ||= ended;
        return ended ? "stop" : "failure" in outcome && outcome.failure.kind === "call-failed" ? "failed" : "next";
      });
      // A part is still open here only when the run stopped before its call.
      edit((state) => stopSuggestions(state, hasEnded ? { kind: "call-failed", message: CALL_TEXT.ended } : { kind: "failures" }));
    },
    [source, sections],
  );

  const checklist = useMemo(() => (source === undefined ? undefined : specChecklist(sections)), [source, sections]);

  // Builds the sections, then corrects the faults. again starts the correction with round 1 also when no section is built.
  const buildSections = useCallback(
    (from: SpecBuild, sectionIds: readonly string[], again = false) => {
      if (source === undefined || checklist === undefined) return;
      // A run keeps the send of its start, so a later section never gets the job of a new file (slice 14 Task 13).
      const { onCall } = callers.current;
      start(async (signal, change, send) => {
        const { plan, corrections: before, leftOut, division } = latest.current;
        const general = division?.general;
        // The calls that started beside the plan call and that did not end yet. No other one of them starts.
        const early = reader.current?.calls.close() ?? new Map<string, Promise<ListResult>>();
        const known = { ...latest.current.reads, ...reader.current?.reads };
        const needs = plan === undefined ? null : planNeeds(plan);
        let draft = startRun(latest.current.draft ?? startDraft(from, needs, { fault: APPLY_FAULT, given: new Set(before?.given.map(({ name }) => name)) }), sectionIds);
        let isNew = again;
        let hasEnded = false;
        const running = new Set<string>();
        const called = new Set<string>();
        // Each section of the plan can have a second call. It starts only when its first reply named a need. A stopped run can leave one.
        const builds = [...sectionIds.map((sectionId) => ({ sectionId, again: false })), ...(needs === null ? [] : [...needs.keys()].map((sectionId) => ({ sectionId, again: true })))];
        // The calls that read a text come last, so they take only the places that no section needs at that time.
        const toRead = textsToRead(checklist, plan, leftOut);
        let reads = known;
        const texts = unread(toRead, reads).filter((id) => !early.has(id));
        // A call in progress holds its place from the start.
        const items: { sectionId: string; again: boolean; isText?: true }[] = [...early.keys()].map((sectionId) => ({ sectionId, again: false, isText: true as const }));
        items.push(...builds, ...texts.map((sectionId) => ({ sectionId, again: false, isText: true as const })));
        const readCount = early.size + texts.length;
        const startedAt = Date.now();
        const reading: Reading = { done: 0, of: readCount, atWork: 0 };
        let failedReads = 0;
        const withReading = () => (readCount === 0 ? {} : { reading: { ...reading } });
        let n = 0;
        let sectionAt = startedAt;
        const workOf = (sectionId: string): SpecWork =>
          needs === null ? { step: "section", sectionId, n, of: sectionIds.length, startedAt: sectionAt, ...withReading() } : { step: "sections", running: [...running], waiting: sectionIds.filter((id) => !called.has(id)), startedAt, ...withReading() };
        // The work after the end of a call. It is absent when the next step sets it.
        const isStarted = new Set<object>();
        const isReady = (item: { sectionId: string; again: boolean }) => canCall(draft, leftOut, item.sectionId, item.again) && (needs !== null || running.size === 0);
        const workLeft = (): SpecWork | undefined => {
          const [sectionId] = running;
          if (sectionId !== undefined) return workOf(sectionId);
          return reading.atWork === 0 || items.some((item) => item.isText !== true && !isStarted.has(item) && isReady(item)) ? undefined : { step: "read", startedAt, reading: { ...reading } };
        };
        // work is absent when no call is in progress. The next step then sets it.
        const show = (work?: SpecWork) => {
          const [now, build] = [draft, draftBuild(draft)];
          change((old) => ({ ...old, draft: now, build, stopped: undefined, work: work ?? old.work }));
        };
        const { left, stopped } = await runPool(
          items,
          async (item) => {
            const { sectionId, again } = item;
            isStarted.add(item);
            const section = sections.find(({ id }) => id === sectionId);
            if (item.isText === true) {
              reading.atWork += 1;
              show(workLeft());
              // The call does not change the build, so the usage job does not get its failure.
              const { read, hasFailed, ended } = await (early.get(sectionId) ?? listCall(send, signal, { ...listInput(checklist, sections, sectionId), ...generalOf(general, section) }));
              if (signal.aborted) return "stop";
              reading.atWork -= 1;
              reading.done += 1;
              reads = { ...reads, [sectionId]: read };
              isNew ||= "questions" in read && toRead.includes(sectionId);
              const now = reads;
              change((old) => ({ ...old, reads: { ...old.reads, ...now } }));
              show(workLeft());
              if (ended && !hasEnded) callers.current.onSessionEnded();
              hasEnded ||= ended;
              failedReads = hasFailed ? failedReads + 1 : 0;
              return ended ? "stop" : "apart";
            }
            // checkPlanCoverage accepted the plan, so each id is a section.
            if (section === undefined) return "next";
            running.add(sectionId);
            called.add(sectionId);
            n += 1;
            sectionAt = Date.now();
            show(workOf(sectionId));
            const { outcome, ended } = await sectionCall(send, signal, section, draft, sections, again, generalOf(general, section));
            if (signal.aborted) return "stop";
            onCall?.("failure" in outcome);
            running.delete(sectionId);
            // At the end of the session, a second call has no outcome, so "Go on" makes it again.
            if (!ended || !again) draft = withOutcome(draft, sectionId, outcome, again);
            isNew ||= endedWell(draft, sectionId);
            show(workLeft());
            if (ended && !hasEnded) callers.current.onSessionEnded();
            hasEnded ||= ended;
            return ended ? "stop" : "failure" in outcome && outcome.failure.kind === "call-failed" ? "failed" : "next";
          },
          {
            limit: needs === null && readCount === 0 ? 1 : CALLS_IN_FLIGHT,
            isReady: (item) => (item.isText === true ? early.has(item.sectionId) || failedReads < MAX_FAILED_CALLS : isReady(item)),
            isAside: (item) => item.isText === true && !early.has(item.sectionId),
            waits: (item) => !item.again || pendingAgain(draft, leftOut).some(({ sectionId }) => sectionId === item.sectionId),
          },
        );
        if (signal.aborted || hasEnded) return;
        const isLeft = (item: { sectionId: string; again: boolean; isText?: true }) => item.isText !== true && (!item.again || pendingAgain(draft, leftOut).some(({ sectionId }) => sectionId === item.sectionId));
        if (stopped === "failures" && left.some(isLeft)) return change((old) => ({ ...old, stopped }));
        // "Run again" of one section can leave a second call that waits for a section with no result. The draft then stays, as after Stop.
        if (pendingAgain(startRun(draft, []), leftOut).length > 0) return;
        const build = draftBuild(draft);

        const old = latest.current.corrections;
        // A section that a stopped run built also starts the correction again. A section that only failed does not.
        // A stop during the calls of an earlier run can leave a reading that the correction does not have yet.
        const isUnused = old !== undefined && toRead.some((id) => "questions" in (reads[id] ?? {}) && old.checklist.sections.find(({ sectionId }) => sectionId === id)?.model?.state !== "read");
        let corrections = old === undefined || isNew || isUnused || old.build.set !== build.set ? startCorrected(build, withReads(checklist, sections, toRead, reads), old) : { ...old, build };
        let failedCalls = 0;
        change((held) => ({ ...held, draft: undefined, build: corrections.build, corrections, stopped: undefined }));
        for (let next = corrections.next; next !== null; next = corrections.next) {
          const { round, sectionId } = next;
          change((held) => ({ ...held, work: { step: "correct", round, sectionId, ...roundPlace(corrections), startedAt: Date.now() } }));
          const input = correctionInputOf(corrections, sections);
          if (input === null) return;
          const { outcome, durationMs, ended } = await correctionCall(send, signal, { ...input, ...generalOf(general, sections.find(({ id }) => id === sectionId)) });
          if (signal.aborted) return;
          onCall?.("failure" in outcome);
          if (ended) return callers.current.onSessionEnded();
          corrections = recordCorrected(corrections, outcome, durationMs);
          const held = corrections;
          change((state) => ({ ...state, build: held.build, corrections: held }));
          failedCalls = "failure" in outcome && outcome.failure === "call-failed" ? failedCalls + 1 : 0;
          if (failedCalls >= MAX_FAILED_CALLS && corrections.next !== null) return change((state) => ({ ...state, stopped: "failures" }));
        }
        // A failed section can ask what looks missing now, so the calls wait until each section is built or has a reason.
        if (hasBuilt(corrections.build) && openSections({ build: corrections.build, leftOut: latest.current.leftOut }).length === 0) await suggest(signal, change, send, corrections.build);
      });
    },
    [start, source, sections, checklist, suggest],
  );

  const confirm = useCallback(() => {
    const { plan, build } = latest.current;
    if (plan === undefined || build !== undefined) return;
    const start = startBuild(base, plan.pages);
    buildSections(start, sectionsToRun(start, planNeeds(plan), {}));
  }, [buildSections, base]);

  const goOn = useCallback(() => {
    const { build, plan, leftOut } = latest.current;
    if (build !== undefined && plan !== undefined && isOpen(latest.current)) buildSections(build, sectionsToRun(build, planNeeds(plan), leftOut));
  }, [buildSections]);

  const correctAgain = useCallback(() => {
    const { build, corrections } = latest.current;
    if (build !== undefined && corrections !== undefined) buildSections(build, [], true);
  }, [buildSections]);

  const readAgain = useCallback(() => {
    const { build, corrections } = latest.current;
    if (build !== undefined && corrections !== undefined) buildSections(build, []);
  }, [buildSections]);

  const giveOptions = useCallback((name: string, question: string, options: readonly string[]): NotKept | null => {
    const { build, corrections } = latest.current;
    if (build === undefined || corrections === undefined || run.current !== null) return null;
    // After a stopped run, the build on the page can have sections that the correction does not have yet.
    const isOld = corrections.build.set !== build.set;
    const from = isOld ? startCorrected(build, corrections.checklist, corrections) : { ...corrections, build };
    const added = addOptions(from, name, options);
    if ("notKept" in added) return added.notKept;
    // A second call that waits still needs the replies of the stopped run. The list is in the start of that run, so the start gets the options too.
    const { draft } = latest.current;
    const start = draft === undefined || againOf(latest.current).length === 0 ? undefined : addOptions({ ...corrections, build: draft.start }, name, options);
    const kept = draft === undefined || start === undefined || "notKept" in start ? undefined : withStart(draft, start.state.build, name);
    setState((old) => (old.corrections === corrections && old.build === build ? { ...old, draft: kept, build: added.state.build, corrections: added.state, optionsAdded: { question, count: options.length } } : old));
    return null;
  }, []);

  const suggestAgain = useCallback(() => {
    const { build } = latest.current;
    if (build === undefined || !hasBuilt(build)) return;
    start((signal, change, send) => suggest(signal, change, send, build));
  }, [start, suggest]);

  const editSuggestions = useCallback((edit: (state: SuggestState, id: string) => SuggestState) => (id: string) => setState((old) => (old.suggest === undefined ? old : { ...old, optionsAdded: undefined, suggest: edit(old.suggest, id) })), []);
  const accept = useMemo(() => editSuggestions(acceptSuggestion), [editSuggestions]);
  const undo = useMemo(() => editSuggestions(undoSuggestion), [editSuggestions]);

  const runAgain = useCallback(
    (sectionId: string) => {
      const { build, plan, leftOut } = latest.current;
      if (build !== undefined && plan !== undefined) buildSections(build, sectionsToRun(build, planNeeds(plan), leftOut, [sectionId]));
    },
    [buildSections],
  );

  const stop = useCallback(() => {
    if (run.current === null) return;
    abort();
    // The build is complete before the last calls, so a stop there does not stop the build.
    setState((old) =>
      old.work?.step === "suggest" && old.suggest !== undefined
        ? { ...old, work: undefined, suggest: stopSuggestions(old.suggest) }
        : { ...old, work: undefined, early: undefined, stopped: "person" },
    );
  }, [abort]);

  const leaveOut = useCallback((sectionIds: readonly string[], reason: string | undefined) => {
    setState((old) => {
      const kept = Object.entries(old.leftOut).filter(([id]) => !sectionIds.includes(id));
      return { ...old, optionsAdded: undefined, leftOut: Object.fromEntries([...kept, ...(reason === undefined ? [] : sectionIds.map((id) => [id, reason] as const))]) };
    });
  }, []);

  const { draft, reads, ...shown } = state;
  const { plan, build, leftOut, suggest: suggested, corrections, work, division, early } = shown;
  const asks = useMemo(() => (division === undefined || plan === undefined || checklist === undefined ? NO_ASKS : leftOutAsks(checklist, sections, plan, reads ?? {})), [division, plan, checklist, sections, reads]);
  const readsLeft = useMemo(() => (checklist === undefined ? 0 : unread(textsToRead(checklist, plan, leftOut), reads ?? {}).filter((id) => early === undefined || early.isEnded || !early.ids.includes(id)).length), [checklist, plan, leftOut, reads, early]);
  const buildsAgain = useMemo(() => againOf({ draft, leftOut, work }), [draft, leftOut, work]);
  // The form for the options is on the page only for a list that the compare found.
  const canGiveOptions = useMemo(() => corrections !== undefined && compareBuild(corrections.checklist, corrections.build).some(({ faults }) => faults.some(({ kind }) => kind === "no-options")), [corrections]);
  const result = useMemo(() => (source === undefined || plan === undefined || build === undefined ? undefined : specResult({ sections, plan, build, leftOut, accepted: acceptedOf(suggested), canGiveOptions })), [source, sections, plan, build, leftOut, suggested, canGiveOptions]);
  const canSuggestAgain = useMemo(() => build !== undefined && hasBuilt(build) && needsSuggestions(suggested, build.set), [build, suggested]);
  const canCorrectAgain = useMemo(() => corrections !== undefined && canCorrect(corrections), [corrections]);
  const canReadAgain = useMemo(() => corrections !== undefined && corrections.next === null && checklist !== undefined && unread(textsToRead(checklist, plan, leftOut), reads ?? {}).length > 0, [corrections, checklist, plan, leftOut, reads]);
  return { ...shown, base, sections, buildsAgain, leftOutAsks: asks, readsLeft, result, makePlan, confirm, goOn, canGoOn: work === undefined && isOpen(state), correctAgain, canCorrectAgain: work === undefined && canCorrectAgain, readAgain, canReadAgain: work === undefined && canReadAgain, addOptions: giveOptions, suggestAgain, canSuggestAgain: work === undefined && canSuggestAgain, accept, undo, runAgain, stop, leaveOut };
}

// The sections whose text a model must read, without the ones that the person left out.
const textsToRead = (checklist: Checklist, plan: SpecPlan | undefined, leftOut: LeftOut) => (plan === undefined ? [] : sectionsToRead(checklist, plan).filter((id) => leftOut[id] === undefined));
const unread = (sectionIds: readonly string[], reads: TextReads) => sectionIds.filter((id) => !("questions" in (reads[id] ?? {})));

// A fault of the code that checks the questions must not lose the build. The checklist then has the questions of the tables only.
function withReads(checklist: Checklist, sections: readonly SpecSection[], sectionIds: readonly string[], reads: TextReads): Checklist {
  try {
    return withTextReads(checklist, sections, sectionIds, reads);
  } catch {
    return withTextReads(checklist, sections, sectionIds, {});
  }
}

// The sections that failed or did not run, and that have no reason of the person.
function openSections({ build, leftOut }: Pick<State, "build" | "leftOut">): SectionState[] {
  return (build?.pages ?? []).flatMap((page) => page.sections).filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined);
}

// With no work in progress, no section waits for a new first call.
const againOf = ({ draft, leftOut, work }: Pick<State, "draft" | "leftOut" | "work">) => (draft === undefined ? [] : pendingAgain(work === undefined ? startRun(draft, []) : draft, leftOut));

const hasNotRun = (state: State) => openSections(state).some((section) => section.state === "not-run");

// True when a section did not run, or the correction did not start or did not end.
function isOpen(state: State): boolean {
  return state.build !== undefined && (hasNotRun(state) || againOf(state).length > 0 || state.corrections === undefined || state.corrections.next !== null);
}

// With no built section, each question of the specification is missing, and the sections show that already.
const hasBuilt = ({ pages }: SpecBuild) => pages.some(({ sections }) => sections.some(({ state }) => state === "built"));

function recordSuggested(old: SuggestState, set: QuestionSet, sections: readonly SpecSection[], id: string, outcome: SuggestOutcome): SuggestState {
  try {
    return recordPart(old, set, sections, id, outcome);
  } catch {
    return recordPart(old, set, sections, id, { failure: { kind: "unreadable" } });
  }
}

// A fault of the correction code must not lose the build of the sections. The build then has no correction, but the options of
// the person keep their mark.
function startCorrected(build: SpecBuild, checklist: Checklist, old: CorrectionState | undefined): CorrectionState {
  try {
    return startCorrections(build, checklist, old);
  } catch {
    return { ...startCorrections(build, { sections: [] }), given: old?.given ?? [] };
  }
}

function recordCorrected(state: CorrectionState, outcome: CorrectionOutcome, durationMs: number): CorrectionState {
  try {
    return recordCorrection(state, outcome, durationMs);
  } catch {
    return recordCorrection(state, { failure: "unreadable" }, durationMs);
  }
}

// A fault of the apply code fails the section. It must not end the run with no word to the person.
const APPLY_FAULT: SectionFailure = { kind: "call-failed", error: "fault", message: "Assist has a fault: it could not apply the reply of the model." };
