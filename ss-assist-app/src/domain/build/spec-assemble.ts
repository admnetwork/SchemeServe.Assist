import { RESERVED_PAGE_IDS, type NewQuestion } from "../change/one-change";
import { buildNameIndex } from "../question-set/names";
import { isReservedName } from "../question-set/reserved-names";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { findSection, namesOf, recordSection, sectionPlace, specNameIndex, type BuildChange, type JoinRecord, type SectionFailure, type SectionOutcome, type SectionReply, type SectionState, type SpecBuild, type SpecNameIndex } from "./spec-build";
import { MAX_INDEX_NAME_CHARS } from "./spec-index";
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
// - A question that both sections ask is there two times. Code never joins the two, because it cannot know that they ask for the
//   same thing, and a lost question is not visible. The record of the rename has alsoIn when the text is also the same.
// - A condition can show only a question of its own section or of a section that it saw.
// - A section can add an answer to a list, or a column to a table, only when it saw the list or the table. Code leaves out each other one, with a report.
//   If not, the section would be built here but not in the view of a section that needs it.
//
// When the needs of the plan are not usable, needs is null. The sections then run one after the other, and each one sees all
// sections before it, as before Task 39. Each reply applies to the build in the order of arrival.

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
  options: DraftOptions;
  order: readonly string[];
  outcomes: ReadonlyMap<string, SectionOutcome>;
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

// The first free name: the name, or the name with a number from 2. The number goes before the end "YN", which says that the
// answer is yes or no.
function freeName(name: string, isTaken: (name: string) => boolean): string {
  const [, stem = name, end = ""] = /^(.+?)(YN)?$/.exec(name) ?? [];
  const cut = stem.slice(0, MAX_INDEX_NAME_CHARS - 10);
  let free = name;
  // A digit at the end of the name would join the number, such as "Page4" and 2.
  for (let n = 2; isTaken(free); n += 1) free = `${cut}${/\d$/.test(cut) ? "No" : ""}${n}${end}`;
  return free;
}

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
  return { start, needs, options, order, outcomes: new Map(), serial: start, pageIds: planPageIds(start), memo: { ids: new WeakMap(), count: 0, made: new Map() } };
}

// The draft with the outcome of one call. A new outcome of a section replaces the old one. It never changes the input.
export function withOutcome(draft: SpecDraft, sectionId: string, outcome: SectionOutcome): SpecDraft {
  const outcomes = new Map(draft.outcomes).set(sectionId, outcome);
  return { ...draft, outcomes, serial: draft.needs === null ? recorded(draft, draft.serial, sectionId, outcome) : draft.serial };
}

// The build of the outcomes so far.
export function draftBuild(draft: SpecDraft): SpecBuild {
  return draft.needs === null ? draft.serial : assembled(draft, draft.order).build;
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
  const seen = allNeeds(draft.needs, sectionId);
  return assembled(draft, draft.order.filter((id) => seen.has(id) || (withItself && id === sectionId)));
}

// What the call of a section gets, as sectionPlace in spec-build.ts. With usable needs, the page of the plan is always there, so the model never
// adds it, and two sections of the page use the same id.
export function placeOf(draft: SpecDraft, sectionId: string): { pageTitle: string; pageId: string | null; index: SpecNameIndex } {
  const { build } = viewOf(draft, sectionId);
  const place = sectionPlace(build, sectionId);
  if (draft.needs === null || place.pageId !== null) return place;
  const taken = pageIdsOf(build.set);
  const pageId = freeName(draft.pageIds.get(pageKey(place.pageTitle))!, (id) => taken.has(lower(id)));
  return { ...place, pageId, index: { ...place.index, pages: [...place.index.pages, { id: pageId, title: place.pageTitle, questions: [] }] } };
}

const isWell = ({ state }: SectionState) => state === "built" || state === "not-built";

// True when a section that needs this one can start. The model can also give a reason to build nothing.
export const endedWell = (draft: SpecDraft, sectionId: string): boolean => isWell(findSection(viewOf(draft, sectionId, true).build, sectionId).state);

type Reasons = Readonly<Record<string, string>>;

// The sections that a section waits for: those that it needs, that are not built, and that have no reason of the person.
export function waitsFor(build: SpecBuild, needs: SectionNeeds, leftOut: Reasons, sectionId: string): { sectionId: string; state: SectionState["state"] }[] {
  const own = needs?.get(sectionId) ?? [];
  return build.pages
    .flatMap(({ sections }) => sections)
    .filter((section) => own.includes(section.sectionId) && !isWell(section) && leftOut[section.sectionId] === undefined)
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
    keyed.push({ id, outcome, key: `${keyed.at(-1)?.key ?? ""}|${id}#${memo.ids.get(outcome)}` });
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
  try {
    joined = joinReply(draft, now, sectionId, outcome.reply);
  } catch (error) {
    if (draft.options.fault === undefined) throw error;
    return { ...now, build: recorded(draft, now.build, sectionId, { failure: draft.options.fault }) };
  }
  const build = recorded(draft, now.build, sectionId, { reply: joined.reply }, joined.seen);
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
  const taken = new Set([...buildNameIndex(set).entries, ...buildNameIndex(set).addedByCore].map(({ name }) => lower(name)));
  const picked = pickedItems(reply.operations);
  // The final name of a name that the reply uses: its own one, or the one of a section that it saw.
  const finalOf = (name: string): string => {
    const own = names.get(lower(name));
    const origin = view.names.origins.get(lower(name));
    return own ?? (origin === undefined ? undefined : now.names.finals.get(origin)) ?? name;
  };
  // A free name is also not one of this reply. The table of a column can have a new name too.
  const isPicked = (full: string) => picked.some(({ table, name }) => lower(table === null ? name : `${finalOf(table)}_${name}`) === lower(full));
  const free = (name: string, fullName: (one: string) => string) => freeName(name, (one) => taken.has(lower(fullName(one))) || isPicked(fullName(one)) || isReservedName(fullName(one)));

  // The name for a new question or column. It is a free name when another section has the name. fullName gives the full name.
  const nameFor = (field: NewQuestion, fullName = (one: string) => one, pickedName = field.formName): string => {
    const full = fullName(field.formName);
    // A second question of the reply with one name fails, as before.
    if (names.has(lower(pickedName))) return field.formName;
    const origin = now.names.origins.get(lower(full));
    if (origin === undefined) {
      names.set(lower(pickedName), full);
      return field.formName;
    }
    const next = free(field.formName, fullName);
    taken.add(lower(fullName(next)));
    names.set(lower(pickedName), fullName(next));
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

  const { pageTitle, pageId: seenPageId, index } = placeOf(draft, sectionId);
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
        for (const column of operation.question.columns) names.set(lower(`${old}_${column.formName}`), `${formName}_${column.formName}`);
        push({ ...operation, page: pageOf(operation.page, place), question: { ...operation.question, formName } }, place);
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
