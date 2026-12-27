import type { SpecBuild } from "./spec-build";
import { ownGivenTexts } from "./spec-alone";
import type { Checklist, ChecklistItem, ChecklistSection } from "./spec-checklist";
import { NO_QUESTION, builtFields, canHaveType, compareBuild, type BuiltField } from "./spec-compare";
import { parseControlType } from "../question-set/control-types";
import { plainWords, withoutNote } from "./spec-texts";

// The text that the specification gives for a question stays exactly (Nic). The prompt says it (QUESTION_TEXT_RULE in build-page.ts), but the model
// can still write "Is vet cover required?" for the row "Vet cover required?". Code then puts the text of the specification back (slice 11
// Task 35). It changes the text only.
//
// Code must be certain that the two texts are one question:
// - The build has each word of the given text, in the same order, and only words with no meaning of their own beside them.
// - The answer types agree. "Dogs" with a number is not "Are there any dogs?".
// - Exactly one question of the section and exactly one given text fit, and the compare has no other candidate for one of them.
// Else nothing changes, and the compare gives its doubt, as before. A lost note is not put back, because a rule of SchemeServe can say to leave
// it out. The text that code writes has no Markdown signs.

export type GivenText = { sectionId: string; name: string; from: string; text: string };

// The words that a model adds to make a sentence. "Not", "previous", and "for" are not here, because they can change what the question asks.
const ADDED = new Set("is are was were be been do does did has have had the a an any there what please".split(" "));
// "Walks required?" in a list of covers and "Is walks cover required?" are one question. But "What is the vet cover?" is not the question "Vet".
const AFTER_COVER = new Set(["required", "needed", "wanted", "requested"]);
// "For this dog" in a column says no more than its table.
const OF_ROW = / (?:for|of|at|in|to|on) (?:this|each) \w+$/;

// The texts that the specification gives for the item. A row also counts without its note.
const textsOf = (item: ChecklistItem): string[] => [...new Set(ownGivenTexts(item).flatMap((text) => (item.from === undefined ? [text, withoutNote(text)] : [text])))];

// True when the built text is the given text with other words that add nothing.
function isGiven(given: string, { text, table }: BuiltField): boolean {
  const own = plainWords(text);
  const words = (table === null ? own : own.replace(OF_ROW, "")).split(" ");
  const asked = plainWords(given).split(" ");
  let at = 0;
  for (const word of words) {
    if (word === asked[at]) at += 1;
    else if (!ADDED.has(word) && !(word === "cover" && AFTER_COVER.has(asked[at] ?? ""))) return false;
  }
  return at === asked.length;
}

// A later sentence of the specification changes the question, so the given text can be the old one.
function isChanged({ model }: ChecklistSection, { changed, text }: ChecklistItem): boolean {
  return changed !== undefined || (model?.state === "read" && model.refused.some((one) => one.why === "change-unclear" && plainWords(one.text) === plainWords(text)));
}

export function keepGivenTexts(build: SpecBuild, checklist: Checklist): { build: SpecBuild; changes: GivenText[] } {
  const states = new Map(build.pages.flatMap((page) => page.sections).map((state) => [state.sectionId, state]));
  const fields = new Map([...states.values()].flatMap((state) => builtFields(build.set, state)).map((one) => [one.name, one]));
  const items = new Map(checklist.sections.flatMap((section) => section.items).map((item) => [item.id, item]));
  const pairs = checklist.sections.flatMap((section) => {
    const state = states.get(section.sectionId);
    const built = state === undefined ? [] : builtFields(build.set, state).filter(({ field }) => !NO_QUESTION.includes(parseControlType(field.controlType)));
    const all = section.items.flatMap((item) => textsOf(item).flatMap((text) => built.filter((one) => plainWords(text) !== "" && isGiven(text, one)).map((one) => ({ section, item, text, one }))));
    return all.filter((pair) => canHaveType(pair.item, pair.one) && all.every((other) => (other.item === pair.item) === (other.one === pair.one)));
  });
  const isSame = ({ text, one }: (typeof pairs)[number]) => plainWords(text) === plainWords(one.text);
  if (pairs.every(isSame)) return { build, changes: [] };
  const comparisons = compareBuild(checklist, build);
  const matches = comparisons.flatMap((one) => one.matches);
  // Each item with the questions that can be its question. A row that code did not read has no item.
  const doubts = comparisons.flatMap(({ unsure }) => unsure.flatMap(({ item, built }) => (item === null ? [] : built.map(({ name }) => ({ itemId: item.id, name })))));
  // True when the item and the question have no other candidate. One that has its own pair is no candidate, and one with another type is none.
  const isOnlyOne = ({ item, one }: (typeof pairs)[number]) =>
    matches.every(({ itemId, name }) => (itemId === item.id) === (name === one.name)) &&
    doubts.every(({ itemId, name }) => {
      if ((itemId === item.id) === (name === one.name)) return true;
      if (pairs.some((pair) => (itemId === item.id ? pair.one.name === name : pair.item.id === itemId))) return true;
      const [other, field] = [items.get(itemId), fields.get(name)];
      return other !== undefined && field !== undefined && !canHaveType(other, field);
    });
  const changes = pairs.flatMap((pair): GivenText[] => {
    const { section, item, text, one } = pair;
    const own = pairs.filter((other) => other.one === one);
    if (own[0] !== pair || own.some(isSame) || isChanged(section, item) || !isOnlyOne(pair)) return [];
    return [{ sectionId: section.sectionId, name: one.name, from: one.text, text }];
  });
  if (changes.length === 0) return { build, changes };
  const texts = new Map(changes.map(({ name, text }) => [name, text]));
  const questionPages = build.set.questionPages.map((page) => ({
    ...page,
    questions: page.questions.map((question) => ({
      ...question,
      text: texts.get(question.formName ?? "") ?? question.text,
      columns: question.columns.map((column) => ({ ...column, text: texts.get(`${question.formName ?? ""}_${column.formName ?? ""}`) ?? column.text })),
    })),
  }));
  return { build: { ...build, set: { ...build.set, questionPages } }, changes };
}

// The changes of both lists by question, with the first text of the model.
export function mergeGivenTexts(old: readonly GivenText[], next: readonly GivenText[]): GivenText[] {
  const byName = new Map(old.map((change) => [change.name, change]));
  for (const change of next) byName.set(change.name, { ...change, from: byName.get(change.name)?.from ?? change.from });
  return [...byName.values()];
}
