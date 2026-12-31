import { parseControlType } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet, Rule } from "../question-set/types";
import { conditionRecords, type SpecBuild } from "./spec-build";
import { isChangeOf, laterThan, takesBack, type Change } from "./spec-changes";
import { SENTENCE_END } from "./spec-checklist-text";
import type { Checklist } from "./spec-checklist";
import { boxFieldsOf, builtFields, NO_QUESTION, type BuiltField } from "./spec-compare";
import { mapSetReferences } from "../change/remove-effects";
import { isListType } from "./spec-conditions";
import { conditionWords } from "./spec-fault-words";
import type { SpecSection } from "./spec-sections";
import { withoutMarkup } from "./spec-quote";
import { canBeSame, contentWords, plainWords } from "./spec-texts";

// A question that two sections built (slice 11). The page calls do not see each other. When a later sentence adds a new question, more than one
// section can build it. The broker then answers it two times.
//
// The same words do not prove that two questions are one: "Full name" can be the name of the owner and of the driver, and the owner can also be the
// driver. So code never takes a question out by itself. It keeps both and asks the person. Only the tick boxes that are answers of one question
// get no line.
//
// Two calls can also ask for one fact in other words. Code sees that only when the two calls gave the question the same system name (joined in
// spec-assemble.ts), and the two texts have most of their words in common.
//
// This is a step between the build and all that reads it: the rules, the rates, the documents, and the bundle get the set without the question that
// the person took out. The build itself keeps both, so the person can change the choice at any time and loses nothing.

// keep: the id of the section whose question stays.
export type TwiceChoice = { keep: string | "both" };
export type TwiceChoices = ReadonlyMap<string, TwiceChoice>;

// shows: the condition in words, or null for a question that always shows. words: the words of the specification for it, or null when code finds none.
// later: the later sentence that asks for the question, when no section with the question has other words for it.
export type TwiceQuestion = { text: string; later: string | null; copies: { sectionId: string; name: string; text: string; shows: string | null; words: string | null }[] };
// A question and its follow-up questions are one group. sides has each section with a part of the group, in the order of the
// specification, but the section that holds the later sentence is first.
// page: the title of its page, also when another side is on the same page. canKeep is false when the question of that side would then wait for its own
// answer. waits: the texts of the questions and the titles of the pages that come before that question and need its answer.
export type TwiceSide = { sectionId: string; page: string; canKeep: boolean; waits: string[] };
// differs: the questions show for different answers.
export type TwiceGroup = { id: string; state: "kept" | "open" | "both"; kept: string | null; differs: boolean; sides: TwiceSide[]; questions: TwiceQuestion[] };
// names: each removed question with the one that has its place.
export type AskedTwice = { set: QuestionSet; groups: TwiceGroup[]; names: ReadonlyMap<string, string> };

const NO_NAMES: ReadonlyMap<string, string> = new Map();
export const TWICE_NONE: { groups: readonly TwiceGroup[]; names: ReadonlyMap<string, string> } = { groups: [], names: NO_NAMES };

type Input = { build: SpecBuild; checklist: Checklist; sections: readonly SpecSection[]; changes?: readonly Change[]; choices: TwiceChoices };
type Copy = { sectionId: string; built: BuiltField; page: number };
type Class = { key: string; copies: Copy[] };

const pagesOf = (set: QuestionSet) => new Map(set.questionPages.flatMap(({ questions }, page) => questions.map((question) => [question.formName ?? "", page] as const)));

// The tick boxes that are answers of one question: the ones that the checklist gives, and two or more boxes of one section with no question between them.
function tickBoxes(build: SpecBuild, checklist: Checklist): ReadonlySet<string> {
  const found = new Set(boxFieldsOf(checklist, build).map(({ built }) => built.name));
  const sectionOf = new Map(build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(build.set, state).map(({ name }) => [name, state.sectionId] as const)));
  const near = (table: string | null, fields: readonly { formName: string | null; controlType: string | null }[]) => {
    const names = fields.map(({ formName, controlType }) => ({ name: table === null ? (formName ?? "") : `${table}_${formName ?? ""}`, isBox: parseControlType(controlType) === "CheckBox" }));
    names.forEach((one, index) => {
      const next = names[index + 1];
      if (one.isBox && next?.isBox && sectionOf.get(one.name) === sectionOf.get(next.name)) for (const { name } of [one, next]) found.add(name);
    });
  };
  for (const { questions } of build.set.questionPages) {
    near(null, questions);
    for (const { formName, columns } of questions) near(formName ?? "", columns);
  }
  return found;
}

// The questions with one type and list of options, in two or more sections, and with one text or one name of the model.
function classesOf({ build, checklist, sections }: Input): Class[] {
  const boxes = tickBoxes(build, checklist);
  const order = new Map(sections.map(({ id }, index) => [id, index]));
  const pages = pagesOf(build.set);
  const found = new Map<string, Copy[]>();
  const asked = new Map<string, { copy: Copy; key: string; keyFor: (words: string) => string }>();
  const states = build.pages.flatMap((page) => page.sections).sort((a, b) => (order.get(a.sectionId) ?? 0) - (order.get(b.sectionId) ?? 0));
  for (const state of states) {
    for (const built of builtFields(build.set, state)) {
      const { field, table, text } = built;
      const type = parseControlType(field.controlType);
      const options = (field.options ?? []).map(({ key, value }) => [key, value]);
      const isTable = "columns" in field && field.columns.length > 0;
      // The key column names the row, so it is not a second question. A list with no option has a fault, so nobody can compare it.
      if (boxes.has(built.name) || isTable || NO_QUESTION.includes(type) || type === "Total" || plainWords(text) === "" || (table !== null && "key" in field && field.key === true) || (type !== "YesNo" && type !== "YesNoDropDown" && isListType(field.controlType) && options.length === 0)) continue;
      const times = [field.showOnFirstPremiumQuote, field.showOnMtaQuote, field.showOnRenewalQuote];
      const keyFor = (words: string) => JSON.stringify([table?.formName ?? null, plainWords(words), type, options, times]);
      const key = keyFor(text);
      const copy = { sectionId: state.sectionId, built, page: pages.get(table?.formName ?? built.name) ?? 0 };
      asked.set(built.name, { copy, key, keyFor });
      found.set(key, [...(found.get(key) ?? []), copy]);
    }
  }
  // One section can ask "Give details" two times, and it saw both.
  const same = [...found].flatMap(([key, copies]) => (copies.length > 1 && new Set(copies.map(({ sectionId }) => sectionId)).size === copies.length ? [{ key, copies }] : []));
  // Each near pair is a class of its own, so that it takes no question out of a class with one text. A pair that other classes join already
  // gets no class, because the choices could then go round in a circle.
  const near: Class[] = [];
  const joined = new Map<string, Set<string>>();
  const join = (names: readonly string[]) => {
    const all = new Set(names.flatMap((name) => [name, ...(joined.get(name) ?? [])]));
    for (const name of all) joined.set(name, all);
  };
  for (const { copies } of same) join(copies.map(({ built }) => built.name));
  for (const record of states.flatMap((state) => ("joined" in state ? (state.joined ?? []) : []))) {
    if (record.kind !== "renamed" || record.why !== undefined) continue;
    const [one, other] = [asked.get(record.from), asked.get(record.to)];
    if (one === undefined || other === undefined || one.copy.sectionId === other.copy.sectionId || joined.get(record.from)?.has(record.to)) continue;
    // The type, the options, and the place are the same.
    if (one.keyFor(other.copy.built.text) !== other.key || !canBeSame(one.copy.built.text, other.copy.built.text)) continue;
    near.push({ key: JSON.stringify(["near", one.key, other.key]), copies: [one.copy, other.copy].sort((a, b) => (order.get(a.sectionId) ?? 0) - (order.get(b.sectionId) ?? 0)) });
    join([record.from, record.to]);
  }
  return [...near, ...same];
}

// All that decides when a question shows: its conditions and those of its page. Two copies of one question have one name here.
function whenOf(set: QuestionSet, { built, page }: Copy, nameOf: (name: string) => string): string {
  const rules = (list: readonly Rule[]) => list.map(({ testQuestionName, testType, testValue }) => JSON.stringify([nameOf(testQuestionName ?? ""), testType, testValue])).sort();
  const own = set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).filter(({ targetQuestion }) => targetQuestion === built.name);
  const ofPage = set.pageTriggers.filter(({ pageName }) => pageName === set.questionPages[page]?.questionPageId);
  return JSON.stringify([own, ofPage].map((triggers) => triggers.map((one) => JSON.stringify([one.action, rules(one.rules)])).sort()));
}

// The questions that a condition of the question tests.
const testedBy = (set: QuestionSet, name: string) => set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).filter(({ targetQuestion }) => targetQuestion === name).flatMap(({ rules }) => rules.map(({ testQuestionName }) => testQuestionName ?? ""));

// A class and each class with a condition on it are one group.
function groupsOf(set: QuestionSet, classes: readonly Class[]): Class[][] {
  const classOf = new Map(classes.flatMap((one) => one.copies.map(({ built }) => [built.name, one] as const)));
  const groupOf = new Map(classes.map((one) => [one, [one]]));
  for (const one of classes) {
    for (const other of one.copies.flatMap(({ built }) => testedBy(set, built.name)).flatMap((name) => classOf.get(name) ?? [])) {
      const [to, from] = [groupOf.get(other)!, groupOf.get(one)!];
      if (to === from) continue;
      to.push(...from);
      for (const moved of from) groupOf.set(moved, to);
    }
  }
  return [...new Set(groupOf.values())];
}

// The sentences, the lines, and the rows of a text.
function sentencesOf(text: string): string[] {
  const ends = [...text.matchAll(SENTENCE_END)].map((found) => found.index + found[0].length);
  return [0, ...ends].map((start, index) => text.slice(start, ends[index])).filter((one) => plainWords(one) !== "");
}

const sharedOf = (words: ReadonlySet<string>, sentence: string) => {
  const own = contentWords(sentence);
  return [...words].filter((word) => own.has(word)).length;
};
const hasAll = (question: string, sentence: string) => {
  const words = contentWords(question);
  return words.size > 0 && sharedOf(words, sentence) === words.size;
};

type Texts = { sections: ReadonlyMap<string, SpecSection>; changes: readonly Change[] };

const shownWords = (words: string) => withoutMarkup(words).replace(/\s+/g, " ").replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, "").trim();

// The words of the specification for the question: the best sentence of its section, or else of the later sentences.
function wordsOf({ sectionId, built }: Copy, { sections, changes }: Texts): string | null {
  const section = sections.get(sectionId);
  if (section === undefined) return null;
  const words = contentWords(built.text);
  const best = (list: readonly string[]) => list.filter((one) => isChangeOf(one, built.text)).sort((a, b) => sharedOf(words, b) - sharedOf(words, a))[0];
  const found = best(sentencesOf(section.text)) ?? best(laterThan(changes, section).map(({ text }) => text));
  return found === undefined ? null : shownWords(found);
}

// The later sentence that asks for the question of the class, when no section with the question has other words for it. The first sentence of a
// section can also have its heading.
function laterOf({ copies }: Class, { sections, changes }: Texts): Change | undefined {
  const asking = copies.flatMap(({ sectionId, built }) => sentencesOf(sections.get(sectionId)?.text ?? "").filter((one) => isChangeOf(one, built.text))).map(plainWords);
  return changes.find((change) => copies.every(({ built }) => hasAll(built.text, change.text)) && !takesBack(change.text) && asking.every((one) => one.includes(plainWords(change.text))));
}

// The types that show no question to a person.
const HEADINGS: readonly (string | null)[] = ["Title", "SmallTitle", "Spacer"];

// The set with one question in place of each pair. Only these fields change, because each one holds the name of a question (mapSetReferences): the target
// of a condition, its test question, the other question that it compares with, percentageOf, and the source column of a charge. No other field of
// a set has a formula or a name.
function withoutQuestions(set: QuestionSet, names: ReadonlyMap<string, string>, required: ReadonlySet<string>): QuestionSet {
  const nameIn = (table: string | null, name: string | null) => (table === null ? (name ?? "") : `${table}_${name ?? ""}`);
  const settled = <T extends { formName: string | null; required: boolean }>(one: T, table: string | null): T => (required.has(nameIn(table, one.formName)) && !one.required ? { ...one, required: true } : one);
  const next = structuredClone({
    ...set,
    questionPages: set.questionPages.map((page) => ({
      ...page,
      questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => !names.has(targetQuestion ?? "")),
      questions: page.questions
        .filter(({ formName }) => !names.has(nameIn(null, formName)))
        .map((question) => ({ ...settled(question, null), columns: question.columns.filter(({ formName }) => !names.has(nameIn(question.formName, formName))).map((column) => settled(column, question.formName)) })),
    })),
  });
  // Also each name that SchemeServe makes from the name of a question, such as a part of an address.
  const known = buildNameIndex(set).entries.map(({ name }) => name).filter((name) => !names.has(name));
  const made = [...names].flatMap(([gone, kept]) => [[gone, kept] as const, ...known.filter((name) => name.startsWith(`${gone}_`)).map((name) => [name, kept + name.slice(gone.length)] as const)]);
  const [exact, byCase] = [new Map(made), new Map(made.map(([from, to]) => [from.toLowerCase(), to] as const))];
  const changed = (name: string, ignoreCase: boolean) => (ignoreCase ? byCase.get(name.toLowerCase()) : exact.get(name));
  mapSetReferences(next, ({ place, name, pageIndex, questionIndex, ignoreCase }) => {
    if (place === "cover-source-column") {
      // This field has the name of the column alone.
      const table = `${next.questionPages[pageIndex!]!.questions[questionIndex!]!.formName ?? ""}_`;
      return changed(table + name, ignoreCase)?.slice(table.length) ?? name;
    }
    const [, base = name, row = ""] = /^(.*)(_Row#\d+)$/.exec(name) ?? [];
    const to = changed(base, ignoreCase);
    return to === undefined ? name : to + row;
  });
  const once = <T>(list: readonly T[]) => [...new Map(list.map((one) => [JSON.stringify(one), one])).values()];
  // A page that lost a question and that has only titles now. A broker would see a page with nothing to answer.
  const empty = new Set(next.questionPages.flatMap(({ questionPageId, questions, questionTriggers }, index) => {
    const own = new Set(questions.map(({ formName }) => formName));
    const isEmpty = questions.length < set.questionPages[index]!.questions.length && questions.every(({ controlType }) => HEADINGS.includes(parseControlType(controlType))) && questionTriggers.every(({ targetQuestion }) => own.has(targetQuestion));
    return isEmpty ? [questionPageId] : [];
  }));
  return {
    ...next,
    pageTriggers: once(next.pageTriggers).filter(({ pageName }) => !empty.has(pageName)),
    questionPages: next.questionPages.filter(({ questionPageId }) => !empty.has(questionPageId)).map((page) => ({ ...page, questionTriggers: once(page.questionTriggers) })),
  };
}

// The notes about the questions that stay. A note about a question that goes is then about the one in its place.
export function notesOfKept<T extends { name: string; note: string }>(notes: readonly T[], names: ReadonlyMap<string, string>): T[] {
  const all = notes.map((one) => (names.has(one.name) ? { ...one, name: names.get(one.name)! } : one));
  return all.filter((one, index) => all.findIndex((other) => other.name === one.name && other.note === one.note) === index);
}

export function askedTwice(input: Input): AskedTwice {
  const { build, checklist, sections, changes = [], choices } = input;
  const { set } = build;
  const from: Texts = { sections: new Map(sections.map((one) => [one.id, one])), changes };
  const classes = classesOf(input);
  if (classes.length === 0) return { set, groups: [], names: NO_NAMES };
  const keyOf = new Map(classes.flatMap(({ key, copies }) => copies.map(({ built }) => [built.name, key] as const)));
  const records = conditionRecords(build).filter(({ state }) => state === "built");
  const texts = new Map(build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(set, state)).map(({ name, text }) => [name, text]));
  const pages = pagesOf(set);
  const pageIndexes = new Map(set.questionPages.map(({ questionPageId }, index) => [questionPageId, index]));
  // Each question and each page that waits for the answer to a question.
  const waiting = [
    ...set.questionPages.flatMap(({ questionTriggers }, page) => questionTriggers.map(({ targetQuestion, rules }) => ({ target: targetQuestion ?? "", ofPage: false, page: pages.get(targetQuestion ?? "") ?? page, text: texts.get(targetQuestion ?? "") ?? "", rules }))),
    ...set.pageTriggers.map(({ pageName, rules }) => ({ target: "", ofPage: true, page: pageIndexes.get(pageName) ?? 0, text: set.questionPages[pageIndexes.get(pageName) ?? -1]?.pageTitle ?? "", rules })),
  ].flatMap(({ rules, ...one }) => rules.map(({ testQuestionName }) => ({ ...one, name: testQuestionName ?? "" })));
  const names = new Map<string, string>();
  const required = new Set<string>();

  // Each question that goes, with all the questions that a choice put in its place.
  const placed = new Map<string, Set<string>>();

  const groupView = (group: Class[]): TwiceGroup => {
    const copies = group.flatMap((one) => one.copies);
    const inGroup = new Set(copies.map(({ built }) => built.name));
    const keptOf = ({ copies: all }: Class, sectionId: string) => all.find((one) => one.sectionId === sectionId) ?? all[0]!;
    const sideOf = (sectionId: string, page: number): TwiceSide => {
      const kept = group.map((one) => ({ stays: keptOf(one, sectionId), all: new Set(one.copies.map(({ built }) => built.name)) }));
      const stayOf = (name: string) => kept.find(({ all }) => all.has(name))?.stays.built.name;
      // The questions of the group that each one that stays waits for, also through its page.
      const needs = new Map(kept.map(({ stays }) => [stays.built.name, waiting.filter((one) => (one.ofPage ? one.page === stays.page : one.target === stays.built.name)).flatMap(({ name }) => stayOf(name) ?? [])] as const));
      const reaches = (name: string, seen = new Set<string>()): ReadonlySet<string> => {
        for (const next of needs.get(name) ?? []) if (!seen.has(next)) reaches(next, seen.add(next));
        return seen;
      };
      const early = kept.flatMap(({ stays, all }) => waiting.filter((one) => all.has(one.name) && one.name !== stays.built.name && !inGroup.has(one.target) && one.page < stays.page).map(({ text }) => text));
      return { sectionId, page: set.questionPages[page]?.pageTitle ?? "", canKeep: [...needs.keys()].every((name) => !reaches(name).has(name)), waits: [...new Set(early)] };
    };
    const sides = sections.flatMap(({ id }) => {
      const first = copies.find(({ sectionId }) => sectionId === id);
      return first === undefined ? [] : [sideOf(id, first.page)];
    });
    const showsOf = ({ built }: Copy) => conditionWords(records.filter(({ target }) => target === built.name), (name) => texts.get(name) ?? "");
    // All that the person saw. The key has the text, the type, and the options. When a section runs again and one of these changes, the choice
    // is not for this pair, so the person gets the question again.
    const id = JSON.stringify(group.map(({ key, copies: all }) => [key, all.map((copy) => [copy.sectionId, copy.built.name, copy.built.text, set.questionPages[copy.page]?.pageTitle ?? "", whenOf(set, copy, (name) => name), showsOf(copy)])]));
    const canKeep = (sectionId: string | undefined) => sides.some((side) => side.sectionId === sectionId && side.canKeep);
    const later = group.map((one) => laterOf(one, from));
    const holder = later.flatMap((one) => (one === undefined ? [] : sections.filter(({ start, end }) => start <= one.start && one.start < end))).find((one) => canKeep(one.id));
    const choice = choices.get(id)?.keep;
    const kept = choice !== undefined && choice !== "both" && canKeep(choice) ? choice : null;
    if (kept !== null) {
      for (const one of group) {
        const stays = keptOf(one, kept).built.name;
        if (one.copies.some(({ built }) => built.field.required)) required.add(stays);
        for (const { built } of one.copies) {
          if (built.name === stays) continue;
          names.set(built.name, stays);
          placed.set(built.name, (placed.get(built.name) ?? new Set()).add(stays));
        }
      }
    }
    return {
      id,
      state: choice === "both" ? "both" : kept === null ? "open" : "kept",
      kept,
      differs: group.some((one) => new Set(one.copies.map((copy) => whenOf(set, copy, (name) => keyOf.get(name) ?? name))).size > 1),
      sides: [...sides.filter(({ sectionId }) => sectionId === holder?.id), ...sides.filter(({ sectionId }) => sectionId !== holder?.id)],
      questions: group.map((one, index) => ({
        text: one.copies[0]!.built.text,
        later: later[index] === undefined ? null : shownWords(later[index]!.text),
        copies: one.copies.map((copy) => ({ sectionId: copy.sectionId, name: copy.built.name, text: copy.built.text, shows: showsOf(copy), words: wordsOf(copy, from) })),
      })),
    };
  };
  const groups = groupsOf(set, classes).map(groupView);
  // A question can be in a near pair and in a class with one text. The one that stays in the first can then go in the second.
  const lastOf = (name: string): string => (names.has(name) ? lastOf(names.get(name)!) : name);
  // Two choices about one question can also leave two questions for its fact. These two then get a line of their own, until one or both stay by a choice.
  const copyOf = new Map(classes.flatMap(({ copies }) => copies.map((copy) => [copy.built.name, copy] as const)));
  const shown = new Set<string>();
  const leftPair = (): Class | undefined => {
    for (const stays of placed.values()) {
      const left = [...new Set([...stays].map(lastOf))].map((name) => copyOf.get(name)!).sort((a, b) => sections.findIndex(({ id }) => id === a.sectionId) - sections.findIndex(({ id }) => id === b.sectionId));
      const key = JSON.stringify(["left", ...left.map(({ built }) => built.name)]);
      // One section that asks two questions saw both.
      if (new Set(left.map(({ sectionId }) => sectionId)).size < 2 || shown.has(key)) continue;
      shown.add(key);
      return { key, copies: left.filter((one, index) => left.findIndex(({ sectionId }) => sectionId === one.sectionId) === index) };
    }
    return undefined;
  };
  for (let left = leftPair(); left !== undefined; left = leftPair()) groups.push(groupView([left]));
  for (const [gone, kept] of names) names.set(gone, lastOf(kept));
  for (const name of [...required]) required.add(lastOf(name));
  return { set: names.size === 0 ? set : withoutQuestions(set, names, required), groups, names };
}
