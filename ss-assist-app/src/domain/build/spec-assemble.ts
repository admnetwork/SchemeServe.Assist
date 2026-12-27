import { RESERVED_PAGE_IDS, type NewQuestion, type NewTableColumn } from "../change/one-change";
import { isMultiRow, parseControlType } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import { isReservedName } from "../question-set/reserved-names";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { findSection, namesOf, recordSection, sectionPlace, specNameIndex, type BuildChange, type JoinRecord, type SectionFailure, type SectionOutcome, type SectionReply, type SectionState, type SkippedPart, type SpecBuild, type SpecNameIndex } from "./spec-build";
import { NO_QUESTION } from "./spec-compare";
import { freeName, takenIn, withFreeNames } from "./spec-free-names";
import { canMisread, readNames } from "./spec-names";
import { pageKey } from "./spec-plan";
import { allNeeds, buildOrder, type SectionNeeds } from "./spec-schedule";
import { plainWords } from "./spec-texts";

// The build of sections that run at the same time (slice 11 Task 39). The browser and E4 use the same functions.
//
// The draft keeps the reply of each section. The build is always put together again from the start, in one order that comes
// from the plan only (buildOrder). So it does not depend on which call ends first. A section sees the start, the page
// of the plan, and only the sections that it needs, directly or through another one.
//
// Two sections that do not see each other can pick the same system name or the same page id. Code then changes the reply of the
// later one before recordSection applies it (joinReply):
// - A new page of the plan is there one time. Each section of the page uses it, also when each reply adds it.
// - The later question gets a free name, and each reference of the same reply follows it. A section that needs a renamed one
//   saw the old name, so its references follow too (Names).
// - A question also gets a free name when a column of a table has it as its short name, and a new column when a question has it.
// - A question that both sections ask is there two times. Code never joins the two, because it cannot know that they ask for the
//   same thing, and a lost question is not visible. The record of the rename has alsoIn when the text is also the same.
// - A condition can show only a question of its own section or of a section that it saw.
// - A section can add an answer to a list, or a column to a table, only when it saw the list or the table. Code leaves out each other one, with a report.
//   If not, the section would be built here but not in the view of a section that needs it.
//
// When the needs of the plan are not usable, needs is null. The sections then run one after the other, and each one sees all
// sections before it, as before Task 39. Each reply applies to the build in the order of arrival.

// The plan sees only the titles of the sections, so it can miss a need. The reply of a section can then name the sections that it needs (needs in
// SectionReply). Its call runs one more time, after these sections (calls below), and its first reply is not used. The first reply stays
// when the second call cannot start or fails.
//
// The state of each call is not stored. calls() works it out from the plan, the recorded outcomes, and the sections that this run builds again (redo).
// It goes through the outcomes in the order of the needs, not in the order of arrival. So the calls that run, the page, and the build
// agree with each other, for each order of the replies.

export type DraftOptions = {
  // The questions whose options the person gave (BuildOptions.given in spec-build.ts).
  given?: ReadonlySet<string>;
  // The failure of a section when the apply code has a fault. With none, the fault goes to the caller.
  fault?: SectionFailure;
};

// finals has the final name for each name that a section picked, by pickedKey. origins has the first pickedKey for each final name, in lower
// case. Each name is the full one, "<table>_<column>" for a column.
type Names = { finals: ReadonlyMap<string, string>; origins: ReadonlyMap<string, string> };
type Assembled = { build: SpecBuild; names: Names };

export type SpecDraft = {
  start: SpecBuild;
  needs: SectionNeeds;
  // The needs of the plan only. withNamedNeeds adds the needs that the replies named to needs.
  planned: SectionNeeds;
  options: DraftOptions;
  order: readonly string[];
  outcomes: ReadonlyMap<string, SectionOutcome>;
  // The outcomes of the second calls. withNamedNeeds puts them in place of the first ones.
  again: ReadonlyMap<string, SectionOutcome>;
  // The sections whose first call this run makes again (startRun). Until the new first reply, the old replies of the section decide no call.
  redo: ReadonlySet<string>;
  // The build so far when the sections run one after the other.
  serial: SpecBuild;
  // The id of code for each page of the plan, by pageKey.
  pageIds: ReadonlyMap<string, string>;
  memo: Memo;
};

// The builds that were put together before, by the sections in them and their outcomes. It only saves time.
type Memo = { ids: WeakMap<SectionOutcome, number>; count: number; made: Map<string, Assembled> };
const MAX_MADE = 60;

const lower = (text: string) => text.toLowerCase();
const pickedKey = (sectionId: string, name: string) => `${sectionId}\n${lower(name)}`;
const sectionOf = (key: string) => key.slice(0, key.indexOf("\n"));
const sectionIdsOf = ({ pages }: SpecBuild) => pages.flatMap(({ sections }) => sections.map(({ sectionId }) => sectionId));

const isReservedPage = (id: string) => RESERVED_PAGE_IDS.some((reserved) => lower(reserved) === lower(id));
const pageIdsOf = (set: QuestionSet) => new Set(set.questionPages.map(({ questionPageId }) => lower(questionPageId ?? "")));

// The id of each page of the plan: the id of the page with that title in the start, or an id from the title.
function planPageIds({ set, pages }: SpecBuild): Map<string, string> {
  const listed = specNameIndex(set).pages;
  const taken = pageIdsOf(set);
  return new Map(
    pages.map(({ title }) => {
      const words = (title.match(/[A-Za-z0-9]+/g) ?? []).map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
      const id = listed.find((page) => pageKey(page.title) === pageKey(title))?.id ?? freeName(`Page${words.slice(0, 100) || "New"}`, (name) => taken.has(lower(name)) || isReservedPage(name));
      taken.add(lower(id));
      return [pageKey(title), id];
    }),
  );
}

// A draft of a build with no outcome yet. start can hold sections that are built, for example after the correction.
export function startDraft(start: SpecBuild, needs: SectionNeeds, options: DraftOptions = {}): SpecDraft {
  const order = needs === null ? sectionIdsOf(start) : buildOrder(sectionIdsOf(start), needs);
  return { start, needs, planned: needs, options, order, outcomes: new Map(), again: new Map(), redo: new Set(), serial: start, pageIds: planPageIds(start), memo: { ids: new WeakMap(), count: 0, made: new Map() } };
}

// The draft at the start of a run that makes the first calls of sectionIds. With none, it is the draft with no run in progress.
export const startRun = (draft: SpecDraft, sectionIds: readonly string[]): SpecDraft => ({ ...draft, redo: new Set(sectionIds) });

// The draft with another start, for example after the person gave options to a list of the start. name is that list. The replies stay.
export function withStart(draft: SpecDraft, start: SpecBuild, name: string): SpecDraft {
  const options = { ...draft.options, given: new Set([...(draft.options.given ?? []), name]) };
  return { ...startDraft(start, draft.needs, options), outcomes: draft.outcomes, again: draft.again };
}

// The draft with the outcome of one call. again says that it is the second call of the section. A new outcome of a section replaces the old one, and a new
// first one also removes the second one. It never changes the input.
export function withOutcome(draft: SpecDraft, sectionId: string, outcome: SectionOutcome, again = false): SpecDraft {
  if (again) return { ...draft, again: new Map(draft.again).set(sectionId, outcome) };
  const second = new Map(draft.again);
  second.delete(sectionId);
  const outcomes = new Map(draft.outcomes).set(sectionId, outcome);
  const redo = new Set([...draft.redo].filter((id) => id !== sectionId));
  return { ...draft, outcomes, again: second, redo, serial: draft.needs === null ? recordedNext(draft, draft.serial, sectionId, outcome) : draft.serial };
}

// The build of the outcomes so far.
export function draftBuild(draft: SpecDraft): SpecBuild {
  if (draft.needs === null) return draft.serial;
  const used = withNamedNeeds(draft);
  // The row of a section says when the build has its first reply, because that reply is from before the sections that it named. The second call failed,
  // or it cannot start. While it can still start, the page says that in place of this (SpecSectionNotes.tsx).
  const notSeen = againRecords(draft).filter(({ result }) => result !== "used");
  return notSeen.reduce((build, { sectionId, needs }) => {
    const { state } = findSection(build, sectionId);
    if (state.state !== "built" && state.state !== "not-built") return build;
    return withState(build, { ...state, joined: [...(state.joined ?? []), { kind: "need-not-seen", sectionIds: needs }] });
  }, assembled(used, used.order).build);
}

// The questions of a section that stay on the page, when the call that sees the sections of its needs failed, and the lists of those sections. The
// questions can belong to each item of such a list. tables is empty when the needs have no list, and questions is empty when none is on the page.
export function questionsBesideList(build: SpecBuild, sectionId: string, needs: readonly string[]): { questions: string[]; tables: string[] } {
  const byName = new Map(build.set.questionPages.flatMap((page) => page.questions).map((question) => [question.formName, question]));
  const ownOf = (id: string) => {
    const { state } = findSection(build, id);
    return state.state === "built" ? state.items.flatMap((item) => (item.kind === "question" || item.kind === "table" ? (byName.get(item.formName) ?? []) : [])) : [];
  };
  const isList = ({ controlType }: Question) => parseControlType(controlType) === "MultiPage";
  return {
    questions: ownOf(sectionId).flatMap((question) => (isList(question) || NO_QUESTION.includes(parseControlType(question.controlType)) ? [] : [question.text ?? ""])),
    tables: needs.flatMap(ownOf).flatMap((question) => (isList(question) ? [question.text ?? ""] : [])),
  };
}

// True when the start holds the result of the section, and no call replaces it. A section that is not built can have a new call.
function isInStart({ start, outcomes, redo }: SpecDraft, sectionId: string): boolean {
  const { state } = findSection(start, sectionId).state;
  return state === "built" || (state === "not-built" && !redo.has(sectionId) && !outcomes.has(sectionId));
}

// The sections that the first call of a section does not see, in plan order.
function unseenOf(draft: SpecDraft, sectionId: string): string[] {
  if (draft.needs === null) return [];
  const seen = allNeeds(draft.needs, sectionId);
  return sectionIdsOf(draft.start).filter((id) => id !== sectionId && !seen.has(id) && !isInStart(draft, id));
}

// The sections that the first reply of a section names, without each one that waits for this section in the plan.
function namedNeeds(draft: SpecDraft, sectionId: string): string[] {
  const { needs } = draft;
  const outcome = draft.outcomes.get(sectionId);
  if (needs === null || outcome === undefined || "failure" in outcome || outcome.reply.needs === undefined || isInStart(draft, sectionId)) return [];
  const named = outcome.reply.needs;
  return unseenOf(draft, sectionId).filter((id) => named.includes(id) && !allNeeds(needs, id).has(sectionId));
}

function withNeeds(draft: SpecDraft, added: readonly (readonly [string, readonly string[]])[]): SpecDraft {
  const needs = new Map(draft.needs);
  for (const [id, own] of added) {
    // The calls below never make a circle. A new try of a failed section could, and the need then has no effect.
    for (const need of own) if (!allNeeds(needs, need).has(id)) needs.set(id, [...(needs.get(id) ?? []), need]);
  }
  return { ...draft, needs, order: buildOrder(sectionIdsOf(draft.start), needs) };
}

const USED = new WeakMap<SpecDraft, SpecDraft>();

// The draft with each second reply that applies in place of the first one, and with the needs that it saw.
function withNamedNeeds(draft: SpecDraft): SpecDraft {
  if (draft.needs === null || draft.again.size === 0) return draft;
  const known = USED.get(draft);
  if (known !== undefined) return known;
  const second = new Map([...draft.again].filter(([, outcome]) => !("failure" in outcome)));
  for (;;) {
    const named = sectionIdsOf(draft.start).filter((id) => second.has(id));
    const usedWith = (replies: ReadonlyMap<string, SectionOutcome>) => ({ ...withNeeds(draft, named.map((id) => [id, namedNeeds(draft, id)] as const)), outcomes: new Map([...draft.outcomes, ...replies]), again: new Map() });
    const used = usedWith(second);
    const stateIn = (one: SpecDraft, id: string) => findSection(viewOf(one, id, true).build, id).state;
    const isWorse = (id: string) => {
      const state = stateIn(used, id);
      // The first reply stays when the second one loses more parts.
      return !isWell(state) || (skippedIn(state) > 0 && skippedIn(state) > skippedIn(stateIn(usedWith(new Map([...second].filter(([other]) => other !== id))), id)));
    };
    const wrong = used.order.find((id) => second.has(id) && isWorse(id));
    if (wrong === undefined) {
      USED.set(draft, used);
      return used;
    }
    second.delete(wrong);
  }
}

type Reasons = Readonly<Record<string, string>>;

// - first, again: the first or the second call of the section can start, or it is in progress.
// - waits: it waits for the sections of waitsOn. hasReply says that it has its first reply.
// - final: its reply does not change. failed: it has no usable reply, or it needs a failed section. out: it has a reason of the person.
type CallState = { kind: "first" | "again" | "final" | "failed" | "out" } | { kind: "waits"; waitsOn: string[]; hasReply: boolean };
const isPending = (state: CallState) => state.kind === "again" || (state.kind === "waits" && state.hasReply);
const CALLS = new WeakMap<SpecDraft, { leftOut: Reasons; states: ReadonlyMap<string, CallState> }>();

// The state of the calls of each section. It comes only from the plan, the outcomes, the sections of redo, and the reasons of the person.
//
// The function starts with no reply. In each step it finds the calls that can start, and then it uses the outcomes of those calls that ended. So a
// decision never depends on an outcome that a slower call could still give.
//
// Sections can wait for each other in a circle, for example when two sections name each other. No other call can change that, so the last
// section of the circle in the plan that named a need keeps its first reply. The others then go on.
function calls(draft: SpecDraft, leftOut: Reasons): ReadonlyMap<string, CallState> {
  const known = CALLS.get(draft);
  if (known?.leftOut === leftOut) return known.states;
  const ids = sectionIdsOf(draft.start);
  const needs = draft.needs ?? new Map<string, readonly string[]>();
  const named = new Map(ids.map((id) => [id, namedNeeds(draft, id)]));
  const hasFirst = (id: string) => draft.outcomes.has(id) && !draft.redo.has(id);
  const hasAgain = (id: string) => draft.again.has(id) && !draft.redo.has(id);
  const isSeen = (id: string) => !hasAgain(id) && ids.some((other) => (hasFirst(other) && needs.get(other)?.includes(id)) || (hasAgain(other) && named.get(other)!.includes(id)));
  const well = new Map(ids.map((id) => [id, hasFirst(id) && endedWell(draft, id)]));
  // The sections whose first or second outcome the function used so far.
  const first = new Set<string>();
  const again = new Set<string>();
  const keeps = new Set<string>();
  for (;;) {
    const ended = new Map<string, CallState>();
    const isOpen = (id: string) => !ended.has(id);
    const stateOf = (id: string): CallState => {
      if (isInStart(draft, id)) return { kind: "final" };
      const kindOf = (need: string) => ended.get(need)?.kind;
      const isAway = (need: string) => kindOf(need) === "failed" || kindOf(need) === "out";
      // A section also sees the needs of a needed section that is left out or that failed, so it waits for them too.
      const waitFor = (own: readonly string[]) => {
        const all = new Set(own);
        for (const need of all) if (isAway(need)) for (const next of needs.get(need) ?? []) if (next !== id) all.add(next);
        return [...all].filter((need) => isOpen(need) || kindOf(need) === "first" || kindOf(need) === "again");
      };
      if (!first.has(id)) {
        if (!hasFirst(id)) {
          if (leftOut[id] !== undefined) return { kind: "out" };
          // It failed before this run, and this run does not build it again.
          if (!draft.redo.has(id) && findSection(draft.start, id).state.state === "failed") return { kind: "failed" };
        }
        const own = needs.get(id) ?? [];
        // A new try of the needed section can fail after this one had its reply. The reply then stays.
        if (own.some((need) => kindOf(need) === "failed")) return { kind: hasFirst(id) ? "first" : "failed" };
        const waitsOn = waitFor(own);
        return waitsOn.length === 0 ? { kind: "first" } : { kind: "waits", waitsOn, hasReply: false };
      }
      const reply: CallState = { kind: well.get(id) ? "final" : leftOut[id] !== undefined ? "out" : "failed" };
      if (again.has(id) || keeps.has(id) || leftOut[id] !== undefined) return reply;
      const usable = named.get(id)!.filter((need) => !isAway(need));
      const waitsOn = waitFor(named.get(id)!);
      return usable.length === 0 ? reply : waitsOn.length === 0 ? { kind: "again" } : { kind: "waits", waitsOn, hasReply: true };
    };
    const waits = new Map<string, CallState & { kind: "waits" }>();
    for (;;) {
      for (let hasChange = true; hasChange; ) {
        hasChange = false;
        for (const id of ids.filter(isOpen)) {
          const state = stateOf(id);
          if (state.kind === "waits") waits.set(id, state);
          else hasChange = ended.set(id, state).size > 0;
        }
      }
      const open = ids.filter(isOpen);
      const circles = open.map((id) => [...allNeeds(new Map(open.map((one) => [one, waits.get(one)!.waitsOn])), id)]).filter((all) => all.every(isOpen) && all.some((id) => waits.get(id)!.hasReply));
      const smallest = circles.sort((a, b) => a.length - b.length)[0];
      if (smallest === undefined) break;
      keeps.add(ids.filter((id) => smallest.includes(id) && waits.get(id)!.hasReply).at(-1)!);
    }
    const next = ids.filter((id) => (ended.get(id)?.kind === "first" && hasFirst(id)) || (ended.get(id)?.kind === "again" && hasAgain(id)));
    if (next.length > 0) {
      for (const id of next) (ended.get(id)!.kind === "first" ? first : again).add(id);
      continue;
    }
    const states = new Map(ids.map((id) => [id, ended.get(id) ?? waits.get(id)!]));
    // A section of an earlier run can have seen a first reply that a second one would now replace, for example after "Run again" of the
    // named section. That first reply must stay. In one run this never occurs.
    const seen = ids.find((id) => isPending(states.get(id)!) && isSeen(id));
    if (seen !== undefined) {
      keeps.add(seen);
      continue;
    }
    CALLS.set(draft, { leftOut, states });
    return states;
  }
}

// True when a call of a section can start. again says that it is the second one.
export function canCall(draft: SpecDraft, leftOut: Reasons, sectionId: string, again: boolean): boolean {
  if (draft.needs === null) return !again;
  return calls(draft, leftOut).get(sectionId)?.kind === (again ? "again" : "first");
}

export type AgainCall = { sectionId: string; needs: string[] };

// The sections with a reply whose second call did not end yet, in plan order, with the sections that they named.
export function pendingAgain(draft: SpecDraft, leftOut: Reasons): AgainCall[] {
  if (draft.needs === null) return [];
  const states = calls(draft, leftOut);
  return sectionIdsOf(draft.start).filter((id) => isPending(states.get(id)!)).map((sectionId) => ({ sectionId, needs: namedNeeds(draft, sectionId) }));
}

export type AgainRecord = AgainCall & { result: "used" | "failed" | "not-started" };

// Each section that named a need, and what became of its second call.
export function againRecords(draft: SpecDraft): AgainRecord[] {
  const used = withNamedNeeds(draft);
  return sectionIdsOf(draft.start).flatMap((sectionId) => {
    const needs = namedNeeds(draft, sectionId);
    const second = draft.again.get(sectionId);
    return needs.length === 0 ? [] : [{ sectionId, needs, result: second === undefined ? "not-started" : used !== draft && used.outcomes.get(sectionId) === second ? "used" : "failed" }];
  });
}

const FREED = new WeakMap<SectionOutcome, { start: SpecBuild; freed: ReturnType<typeof withFreeNames> }>();

// The reply with only names that SchemeServe accepts. taken has the names of the base set, and not those that the sections of the start built,
// because joinReply knows them. So each view of the draft gets the same names.
function freed({ start }: SpecDraft, outcome: SectionOutcome & { reply: SectionReply }): ReturnType<typeof withFreeNames> {
  const known = FREED.get(outcome);
  if (known?.start === start) return known.freed;
  const built = namesOfStart(start).origins;
  const made = withFreeNames(outcome.reply, new Set([...takenIn(start.set)].filter((name) => !built.has(name))));
  FREED.set(outcome, { start, freed: made });
  return made;
}

// The build with the parts of the reply that are not clear (withFreeNames) in the list of the section.
function withUnclear(build: SpecBuild, sectionId: string, unclear: readonly SkippedPart[]): SpecBuild {
  const { state } = findSection(build, sectionId);
  return unclear.length > 0 && state.state === "built" ? withState(build, { ...state, skipped: [...(state.skipped ?? []), ...unclear] }) : build;
}

// The outcome of a section applied to the build so far, when the sections run one after the other.
function recordedNext(draft: SpecDraft, build: SpecBuild, sectionId: string, outcome: SectionOutcome): SpecBuild {
  if ("failure" in outcome || findSection(build, sectionId).state.state === "built") return recorded(draft, build, sectionId, outcome);
  const { reply, renamed, unclear } = withFreeNames(outcome.reply, takenIn(build.set));
  const next = withUnclear(recorded(draft, build, sectionId, { reply }), sectionId, unclear);
  const { state } = findSection(next, sectionId);
  return renamed.length > 0 && (state.state === "built" || state.state === "not-built") ? withState(next, { ...state, joined: renamed }) : next;
}

function recorded({ options: { given, fault } }: SpecDraft, build: SpecBuild, sectionId: string, outcome: SectionOutcome, seen?: ReadonlySet<string>): SpecBuild {
  try {
    return recordSection(build, sectionId, outcome, { ...(given === undefined ? {} : { given }), ...(seen === undefined ? {} : { seen }) });
  } catch (error) {
    if (fault === undefined) throw error;
    return recordSection(build, sectionId, { failure: fault });
  }
}

// The start and the sections that a section needs. When the sections run one after the other, it is the build so far.
function viewOf(draft: SpecDraft, sectionId: string, withItself = false): Assembled {
  if (draft.needs === null) return { build: draft.serial, names: NO_NAMES };
  const { needs, planned } = draft;
  const seen = allNeeds(needs, sectionId);
  const isIn = (id: string) => seen.has(id) || id === sectionId;
  const ids = sectionIdsOf(draft.start);
  // A need that a section outside the view named must not change the order of the view, because its reply can come at any time.
  const order = needs === planned ? draft.order : buildOrder(ids, new Map(ids.map((id) => [id, (isIn(id) ? needs : planned)?.get(id) ?? []])));
  return assembled(draft, order.filter((id) => seen.has(id) || (withItself && id === sectionId)));
}

// others has the ids of the sections that the call does not see. The second call can name none, so it gets none.
export function placeOf(draft: SpecDraft, sectionId: string, again = false): Place & { others: string[] } {
  if (!again) return { ...placeIn(withNamedNeeds(draft), sectionId), others: unseenOf(draft, sectionId) };
  return { ...placeIn(withNeeds(withNamedNeeds(draft), [[sectionId, namedNeeds(draft, sectionId)]]), sectionId), others: [] };
}

type Place = { pageTitle: string; pageId: string | null; index: SpecNameIndex };

// What the call of a section gets, as sectionPlace in spec-build.ts. With usable needs, the page of the plan is always there, so the model never
// adds it, and two sections of the page use the same id.
function placeIn(draft: SpecDraft, sectionId: string): Place {
  const { build } = viewOf(draft, sectionId);
  const place = sectionPlace(build, sectionId);
  if (draft.needs === null || place.pageId !== null) return place;
  const taken = pageIdsOf(build.set);
  const pageId = freeName(draft.pageIds.get(pageKey(place.pageTitle))!, (id) => taken.has(lower(id)));
  return { ...place, pageId, index: { ...place.index, pages: [...place.index.pages, { id: pageId, title: place.pageTitle, questions: [] }] } };
}

const isWell = ({ state }: SectionState) => state === "built" || state === "not-built";
const skippedIn = (state: SectionState) => (state.state === "built" ? (state.skipped?.length ?? 0) : 0);

// True when a section that needs this one can start. The model can also give a reason to build nothing.
export const endedWell = (draft: SpecDraft, sectionId: string): boolean => isWell(findSection(viewOf(withNamedNeeds(draft), sectionId, true).build, sectionId).state);

// The sections that a section waits for: those that it needs, that are not built, and that have no reason of the person.
// again has the sections whose second call did not end yet.
export function waitsFor(build: SpecBuild, needs: SectionNeeds, leftOut: Reasons, sectionId: string, again: readonly string[] = []): { sectionId: string; state: SectionState["state"] }[] {
  const own = needs?.get(sectionId) ?? [];
  return build.pages
    .flatMap(({ sections }) => sections)
    .filter((section) => own.includes(section.sectionId) && (!isWell(section) || again.includes(section.sectionId)) && leftOut[section.sectionId] === undefined)
    .map(({ sectionId: id, state }) => ({ sectionId: id, state }));
}

// The sections of a run, in plan order. With again, they are these sections and the ones that waited for them. With none, they are
// each section that did not start, and each failed one that such a section needs.
export function sectionsToRun(build: SpecBuild, needs: SectionNeeds, leftOut: Reasons, again?: readonly string[]): string[] {
  const open = build.pages.flatMap(({ sections }) => sections).filter(({ sectionId }) => leftOut[sectionId] === undefined);
  const notRun = open.filter(({ state }) => state === "not-run").map(({ sectionId }) => sectionId);
  const needsOf = (id: string) => (needs === null ? new Set<string>() : allNeeds(needs, id));
  const wanted = new Set(again === undefined ? [...notRun, ...notRun.flatMap((id) => [...needsOf(id)])] : [...again, ...notRun.filter((id) => again.some((one) => needsOf(id).has(one)))]);
  return open.filter((section) => wanted.has(section.sectionId) && (again?.includes(section.sectionId) || !isWell(section))).map(({ sectionId }) => sectionId);
}

const NO_NAMES: Names = { finals: new Map(), origins: new Map() };

// The names that the sections of the start built. The start can come from a correction.
function namesOfStart({ pages }: SpecBuild): Names {
  const finals = new Map<string, string>();
  const origins = new Map<string, string>();
  for (const section of pages.flatMap(({ sections }) => sections)) {
    for (const name of section.state === "built" ? namesOf(section.items) : []) {
      finals.set(pickedKey(section.sectionId, name), name);
      origins.set(lower(name), pickedKey(section.sectionId, name));
    }
  }
  return { finals, origins };
}

// The build of the sections in ids that have an outcome. ids is a part of the order that has the needs of each of its sections.
function assembled(draft: SpecDraft, ids: readonly string[]): Assembled {
  const { memo, outcomes, start } = draft;
  const keyed: { id: string; outcome: SectionOutcome; key: string }[] = [];
  for (const id of ids) {
    const outcome = outcomes.get(id);
    if (outcome === undefined) continue;
    if (!memo.ids.has(outcome)) memo.ids.set(outcome, (memo.count += 1));
    // The needs are in the key, because they decide what the section saw.
    keyed.push({ id, outcome, key: `${keyed.at(-1)?.key ?? ""}|${id}#${memo.ids.get(outcome)}<${(draft.needs?.get(id) ?? []).join()}` });
  }
  let at = keyed.length - 1;
  while (at >= 0 && !memo.made.has(keyed[at]!.key)) at -= 1;
  let now = at === -1 ? { build: start, names: namesOfStart(start) } : memo.made.get(keyed[at]!.key)!;
  for (const { id, outcome, key } of keyed.slice(at + 1)) {
    now = withSection(draft, now, id, outcome);
    memo.made.set(key, now);
    if (memo.made.size > MAX_MADE) memo.made.delete(memo.made.keys().next().value!);
  }
  return now;
}

function withSection(draft: SpecDraft, now: Assembled, sectionId: string, outcome: SectionOutcome): Assembled {
  // A section that the start holds as built keeps its result (recordSection).
  if ("failure" in outcome || findSection(now.build, sectionId).state.state === "built") return { ...now, build: recorded(draft, now.build, sectionId, outcome) };
  let joined: Joined;
  let unclear: SkippedPart[];
  try {
    const { reply, renamed, unclear: parts } = freed(draft, outcome);
    unclear = parts;
    joined = joinReply(draft, now, sectionId, reply);
    joined.records.unshift(...renamed);
  } catch (error) {
    if (draft.options.fault === undefined) throw error;
    return { ...now, build: recorded(draft, now.build, sectionId, { failure: draft.options.fault }) };
  }
  const build = withUnclear(recorded(draft, now.build, sectionId, { reply: joined.reply }, joined.seen), sectionId, unclear);
  const { state } = findSection(build, sectionId);
  const next = withJoins(state, joined);
  if (!isWell(next)) return { ...now, build: withState(build, next) };
  const finals = new Map(now.names.finals);
  const origins = new Map(now.names.origins);
  for (const [picked, final] of joined.names) {
    finals.set(pickedKey(sectionId, picked), final);
    if (!origins.has(lower(final))) origins.set(lower(final), pickedKey(sectionId, picked));
  }
  return { build: withState(build, next), names: { finals, origins } };
}

const withState = (build: SpecBuild, state: SectionState): SpecBuild => ({ ...build, pages: build.pages.map((page) => ({ ...page, sections: page.sections.map((section) => (section.sectionId === state.sectionId ? state : section)) })) });

// The state with the report of the joins. The failure of a change names its place in the reply of the model.
function withJoins(state: SectionState, { places, records }: Joined): SectionState {
  if (state.state === "failed" && state.failure.kind === "not-applied") {
    return { ...state, failure: { ...state.failure, operations: state.failure.operations.map((one) => ({ ...one, index: places[one.index] ?? one.index })) } };
  }
  return records.length > 0 && (state.state === "built" || state.state === "not-built") ? { ...state, joined: records } : state;
}

// names has the final name for each name that the reply picked, in lower case. places has, for each operation, its place in the reply of the model.
// seen has the final names of the questions that the section saw.
type Joined = { seen: ReadonlySet<string>; reply: SectionReply; places: number[]; names: Map<string, string>; records: JoinRecord[] };

function fieldOf(set: QuestionSet, name: string): Question | TableColumn | undefined {
  const questions = set.questionPages.flatMap((page) => page.questions);
  const key = lower(name);
  return questions.find(({ formName }) => lower(formName ?? "") === key) ?? questions.flatMap((question) => question.columns.filter(({ formName }) => lower(`${question.formName ?? ""}_${formName ?? ""}`) === key))[0];
}

// A name that a reply picks. table is the picked name of the table of a column, or null.
type Picked = { table: string | null; name: string };

function pickedItems(operations: readonly BuildChange[]): Picked[] {
  const columnsOf = (table: string, columns: readonly { formName: string }[]) => columns.map(({ formName }) => ({ table, name: formName }));
  return operations.flatMap((operation) => {
    if (operation.op === "add-question") return [{ table: null, name: operation.question.formName }];
    if (operation.op === "add-table") return [{ table: null, name: operation.question.formName }, ...columnsOf(operation.question.formName, operation.question.columns)];
    return operation.op === "add-columns" ? columnsOf(operation.formName, operation.columns) : [];
  });
}

// A column that a section built or saw. name is its short name, and table and full are the final names.
type ShortName = { name: string; table: string; full: string };

// The full name of the one column with this short name, or undefined.
function fullNameOf(columns: readonly ShortName[], name: string): string | undefined {
  const found = columns.filter((column) => lower(column.name) === lower(name.trim()));
  return found.length === 1 ? found[0]!.full : undefined;
}

const ONLY_NOT_SEEN = "The section gives only answers or questions for a list or a table that it did not see, so Assist did not add them.";

// The reply of a section as it applies to the build of the sections before it in the order.
function joinReply(draft: SpecDraft, now: Assembled, sectionId: string, reply: SectionReply): Joined {
  const { set } = now.build;
  const view = viewOf(draft, sectionId);
  const operations: BuildChange[] = [];
  const places: number[] = [];
  const names = new Map<string, string>();
  const records: JoinRecord[] = [];
  const taken = takenIn(set);
  const picked = pickedItems(reply.operations);
  // The final name of a name that the reply uses: its own one, or the one of a section that it saw.
  const finalOf = (name: string): string => {
    const own = names.get(lower(name));
    const origin = view.names.origins.get(lower(name));
    return own ?? (origin === undefined ? undefined : now.names.finals.get(origin)) ?? name;
  };
  // A free name is also not one of this reply. The table of a column can have a new name too.
  const isPicked = (full: string) => picked.some(({ table, name }) => lower(table === null ? name : `${finalOf(table)}_${name}`) === lower(full));
  // The names of the set, and the new ones of this reply, for canMisread (spec-names.ts).
  const inSet = readNames(set);
  const questionNames = [...inSet.questions];
  const columnNames = [...inSet.columns, ...picked.flatMap(({ table, name }) => (table === null ? [] : [`${table}_${name}`]))];
  // The questions of the reply count only for a free name of a column, because the question itself gets the free name in one reply.
  const ownNames = reply.operations.flatMap((operation) => (operation.op === "add-question" && !isMultiRow(operation.question.controlType) ? [operation.question.formName] : []));
  const isMisread = (field: NewQuestion, full: string, isColumn: boolean, questions = questionNames) => canMisread(full, isColumn ? "column" : isMultiRow(field.controlType) ? "table" : "question", { questions, columns: columnNames });

  // The name for a new question or column. It is a free name when another section has the name, or when Core would read it wrongly.
  // fullName gives the full name of a column.
  const nameFor = (field: NewQuestion | NewTableColumn, columnOf?: (one: string) => string, pickedName = field.formName): string => {
    const fullName = columnOf ?? ((one: string) => one);
    const isColumn = columnOf !== undefined;
    const full = fullName(field.formName);
    // A second question of the reply with one name fails, as before.
    if (names.has(lower(pickedName))) return field.formName;
    const origin = now.names.origins.get(lower(full));
    if (origin === undefined && !isMisread(field, full, isColumn)) {
      names.set(lower(pickedName), full);
      return field.formName;
    }
    const isUsed = (one: string) => taken.has(lower(one)) || isPicked(one) || isReservedName(one) || isMisread(field, one, isColumn, [...questionNames, ...ownNames]);
    const next = freeName(field.formName, (one) => isUsed(fullName(one)));
    taken.add(lower(fullName(next)));
    names.set(lower(pickedName), fullName(next));
    if (isColumn) columnNames.push(fullName(next));
    else if (!isMultiRow(field.controlType)) questionNames.push(next);
    // Only the system name changed, and no other section has the name, so the person needs no note.
    if (origin === undefined) return next;
    const isSameText = plainWords(field.text) !== "" && plainWords(field.text) === plainWords(fieldOf(set, full)?.text ?? "");
    records.push({ kind: "renamed", text: field.text.trim(), from: full, to: fullName(next), ...(isSameText ? { alsoIn: sectionOf(origin) } : {}) });
    return next;
  };

  const seenNames = new Set(buildNameIndex(view.build.set).entries.map(({ name }) => lower(name)));
  const isKnown = (name: string) => names.has(lower(name)) || seenNames.has(lower(name));
  const leaveOut = (what: "answers" | "questions", name: string, items: readonly string[]) => {
    const old = records.find((record) => record.kind === "not-seen" && record.what === what && record.name === name);
    if (old?.kind === "not-seen") old.items.push(...items);
    else records.push({ kind: "not-seen", what, name, items: [...items] });
  };

  const { pageTitle, pageId: seenPageId, index } = placeIn(draft, sectionId);
  const ids = pageIdsOf(set);
  const seenPages = pageIdsOf(view.build.set);
  const pages = new Map<string, string>();
  for (const { id, title } of [...specNameIndex(set).pages].reverse()) pages.set(pageKey(title), id);
  const placed = sectionPlace(now.build, sectionId).pageId;
  if (placed !== null) pages.set(pageKey(pageTitle), placed);
  const ownPages = new Map<string, string>();
  const newPageId = (id: string) => {
    const next = freeName(id, (one) => ids.has(lower(one)));
    ids.add(lower(next));
    return next;
  };
  const push = (operation: BuildChange, place: number) => {
    operations.push(operation);
    places.push(place);
  };
  // The final id of a page that the reply uses. The first question on a new page of the plan adds the page.
  const pageOf = (id: string, place: number): string => {
    const own = ownPages.get(id);
    if (own !== undefined) return own;
    const title = index.pages.find((page) => page.id === id)?.title;
    // A page that the section did not see is an unknown page, also when another section has one with this id. The change then fails.
    if (title === undefined) return seenPages.has(lower(id)) ? id : freeName(id, (one) => ids.has(lower(one)));
    if (id !== seenPageId && set.questionPages.some((page) => page.questionPageId === id && pageKey(page.pageTitle ?? "") === pageKey(title))) return id;
    const known = pages.get(pageKey(title));
    if (known !== undefined || id !== seenPageId) return known ?? id;
    const next = newPageId(id);
    pages.set(pageKey(title), next);
    push({ op: "add-page", page: { questionPageId: next, pageTitle, stubTitle: pageTitle, showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true } }, place);
    return next;
  };

  for (const [place, operation] of reply.operations.entries()) {
    switch (operation.op) {
      case "add-page": {
        const { questionPageId, pageTitle: title } = operation.page;
        const known = pages.get(pageKey(title));
        // A page id of Core stays, so that the build refuses it.
        const next = known ?? (isReservedPage(questionPageId) ? questionPageId : newPageId(pageKey(title) === pageKey(pageTitle) && ids.has(lower(questionPageId)) ? draft.pageIds.get(pageKey(title))! : questionPageId));
        ownPages.set(questionPageId, next);
        if (known !== undefined) break;
        pages.set(pageKey(title), next);
        push({ ...operation, page: { ...operation.page, questionPageId: next } }, place);
        break;
      }
      case "add-question": {
        const formName = nameFor(operation.question);
        push({ ...operation, page: pageOf(operation.page, place), question: { ...operation.question, formName } }, place);
        break;
      }
      case "add-table": {
        const old = operation.question.formName;
        const formName = nameFor(operation.question);
        const columns = operation.question.columns.map((column) => ({ ...column, formName: nameFor(column, (one) => `${formName}_${one}`, `${old}_${column.formName}`) }));
        const key = operation.question.columns.findIndex((column) => column.formName === operation.question.keyColumn);
        push({ ...operation, page: pageOf(operation.page, place), question: { ...operation.question, formName, columns, ...(key === -1 ? {} : { keyColumn: columns[key]!.formName }) } }, place);
        break;
      }
      case "add-columns": {
        if (!isKnown(operation.formName)) {
          leaveOut("questions", operation.formName, operation.columns.map(({ text }) => text.trim()));
          break;
        }
        const table = finalOf(operation.formName);
        const columns = operation.columns.map((column) => ({ ...column, formName: nameFor(column, (one) => `${table}_${one}`, `${operation.formName}_${column.formName}`) }));
        push({ ...operation, formName: table, columns }, place);
        break;
      }
      case "add-option": {
        if (!isKnown(operation.formName)) {
          leaveOut("answers", operation.formName, [operation.option.value]);
          break;
        }
        const formName = finalOf(operation.formName);
        // Another section added the same answer to the list.
        const has = (fieldOf(set, formName)?.options ?? []).some(({ value }) => plainWords(value ?? "") === plainWords(operation.option.value));
        if (!has) push({ ...operation, formName }, place);
        break;
      }
    }
  }

  // The names in the conditions. The model can give the short name of a column (spec-conditions.ts), so code puts the full name in place of it. If not,
  // the name could find a question of a section that this one did not see, or the column that has the short name now.
  const seenFields = view.build.set.questionPages.flatMap((page) => page.questions);
  const shortName = (table: string, name: string): ShortName => ({ name, table: finalOf(table), full: finalOf(`${table}_${name}`) });
  const own = picked.flatMap(({ table, name }) => (table === null || !names.has(lower(`${table}_${name}`)) ? [] : [shortName(table, name)]));
  const all = [...own, ...seenFields.flatMap(({ formName, columns }) => columns.map((column) => shortName(formName ?? "", column.formName ?? "")))];
  const shown = (name: string) => (names.has(lower(name)) ? finalOf(name) : (fullNameOf(own, name) ?? (isKnown(name) ? finalOf(name) : (fullNameOf(all, name) ?? name))));
  // A column in the table of a question that the condition shows comes first.
  const controlling = (name: string, show: readonly string[]) => {
    if (isKnown(name)) return finalOf(name);
    const tables = new Set(all.filter(({ full }) => show.includes(full)).map(({ table }) => table));
    return fullNameOf(all.filter(({ table }) => tables.has(table)), name) ?? fullNameOf(own, name) ?? name;
  };
  const conditions = reply.conditions?.map((condition) => {
    const show = condition.show.map(shown);
    return { ...condition, show, question: controlling(condition.question, show) };
  });
  const isOnlyNotSeen = operations.every(({ op }) => op === "add-page") && records.some(({ kind }) => kind === "not-seen");
  const seen = new Set([...view.names.origins.values()].flatMap((origin) => now.names.finals.get(origin) ?? []));
  return { reply: { operations, ...(conditions === undefined ? {} : { conditions }), notBuilt: reply.notBuilt ?? (isOnlyNotSeen ? ONLY_NOT_SEEN : null) }, places, names, records, seen };
}
