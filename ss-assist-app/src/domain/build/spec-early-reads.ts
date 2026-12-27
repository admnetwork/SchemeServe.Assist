import { canAskIn } from "./spec-asks";
import type { Change } from "./spec-changes";
import { asksNothing, type Checklist, type ChecklistItem, type ChecklistSection } from "./spec-checklist";
import { hasChangedRow, needsRead, withTextReads, type TextReads } from "./spec-checklist-text";
import { withConditionNeeds } from "./spec-condition-needs";
import { unclearItems, withItemNeeds, type UnclearItems } from "./spec-item-needs";
import type { PlanSection, SpecPlan } from "./spec-plan";
import type { SpecSection } from "./spec-sections";

// The calls that list the questions in a text with no heading, before the plan call (slice 11 Task 35). A title does not say what a section
// asks, so a plan from the titles alone can lose questions. The plan call gets the questions, and code then checks that each section with
// questions is on a page. After the plan, the build makes the calls that are left. The browser and E4 use the same functions.

const CONTROLS = /[\u0000-\u001f\u007f]/g;

// The model says that a section asks nothing only with asks: false. The words of its text show that it can be wrong.
const canAsk = ({ asks, text }: SpecSection) => asks !== false || canAskIn(text);

// The sections that get a call before the plan. A specification with headings has none, because nothing says there which section asks.
export function earlySections(checklist: Checklist, sections: readonly SpecSection[], changes: readonly Change[] = []): string[] {
  const asked = new Set(sections.filter((section) => section.isMadeTitle === true && canAsk(section)).map(({ id }) => id));
  return checklist.sections.filter((one) => asked.has(one.sectionId) && (needsRead(one) || hasChangedRow(one, sections, changes))).map(({ sectionId }) => sectionId);
}

// The limit of a text in the plan call. The text of a question comes from a model, so it can be long.
export const MAX_ASKED_CHARS = 300;
const inLimit = (text: string) => {
  const line = text.replace(CONTROLS, " ").replace(/\s+/g, " ").trim();
  return line.length > MAX_ASKED_CHARS ? `${line.slice(0, MAX_ASKED_CHARS - 1)}\u2026` : line;
};

const readOf = (checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]) => new Map(withTextReads(checklist, sections, sections.map(({ id }) => id), reads, changes).sections.map((one) => [one.sectionId, one]));
// The questions of a section are known when a call read them, or when code read them in a table. They are not known when code refused each
// question of the call, because the section then asks for something.
const isKnown = ({ items, model }: ChecklistSection) => items.length > 0 || (model?.state === "read" && model.refused.every(asksNothing));
const conditionOf = ({ condition, doubt }: ChecklistItem) => condition ?? (doubt?.canHide === true ? doubt.text : null);

// The sections for the plan call of a specification with no heading: each with the questions that the calls found, or with asks when no
// call gave them. onlyWhen has the words that say when a question applies, so that the plan can give the needs.
export function planQuestions(checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]): PlanSection[] {
  const read = readOf(checklist, sections, reads, changes);
  return sections.map((section): PlanSection => {
    const { id, title } = section;
    const asks = section.asks === false && canAsk(section) ? true : section.asks;
    const own = read.get(id);
    if (own === undefined || !isKnown(own)) return { id, title, ...(asks === undefined ? {} : { asks }) };
    return {
      id,
      title,
      questions: own.items.map((item) => {
        const words = conditionOf(item);
        return { text: inLimit(item.text), ...(words === null ? {} : { onlyWhen: inLimit(words) }) };
      }),
    };
  });
}

// A section that the plan leaves out, but that code put on a page because it has questions. reason is the reason of the plan.
export type PlacedSection = { sectionId: string; page: string; reason: string };

// Puts each section with questions on a page: the one of the nearest section before it that the plan put on a page, or else of the nearest
// one after it. A wrong plan would otherwise lose the questions.
// The section gets the needs of the one before it, and that one too, because its questions are often about the same items. It gets none
// when a section of the plan needs it, because two sections must not need each other.
//
// At the end, code adds the needs that a general sentence of the specification gives (withItemNeeds), and those of the conditions
// (withConditionNeeds). unclear has the sentences that gave none, because code cannot say which section makes the table.
export function placeAsked(plan: SpecPlan, checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]): { plan: SpecPlan; placed: PlacedSection[]; unclear: UnclearItems[] } {
  const all = withAsked(plan, checklist, sections, reads, changes);
  // The checklist has no title that a model made. It is good enough for a need, which only gives the order and what a call can see.
  const titles = new Map(sections.map(({ id, title }) => [id, title]));
  const read = [...readOf(checklist, sections, reads, changes).values()].map((section) => ({ ...section, title: titles.get(section.sectionId) ?? section.title }));
  return { ...all, plan: withConditionNeeds(withItemNeeds(all.plan, { sections: read }), { sections: read }), unclear: unclearItems(all.plan, { sections: read }) };
}

function withAsked(plan: SpecPlan, checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]): { plan: SpecPlan; placed: PlacedSection[] } {
  const read = readOf(checklist, sections, reads, changes);
  const left = new Map(plan.notUsed.filter(({ sectionId }) => (read.get(sectionId)?.items.length ?? 0) > 0).map(({ sectionId, reason }) => [sectionId, reason]));
  if (left.size === 0) return { plan, placed: [] };
  const pages = plan.pages.map((page) => ({ ...page, sectionIds: [...page.sectionIds] }));
  const pageOf = (id: string) => pages.find(({ sectionIds }) => sectionIds.includes(id));
  const needs: Record<string, string[]> = { ...plan.needs };
  const named = new Set(Object.values(needs).flat());
  const placed: PlacedSection[] = [];
  // planned is the last section that the plan put on a page. last can also be one that code put after it.
  let planned: string | undefined;
  let last: string | undefined;
  sections.forEach(({ id }, index) => {
    const reason = left.get(id);
    if (reason === undefined) {
      if (pageOf(id) !== undefined) planned = last = id;
      return;
    }
    const beside = last ?? sections.slice(index).find((one) => pageOf(one.id) !== undefined)?.id;
    const page = beside === undefined ? undefined : pageOf(beside);
    if (beside === undefined || page === undefined) return;
    page.sectionIds.splice(page.sectionIds.indexOf(beside) + (last === undefined ? 0 : 1), 0, id);
    needs[id] = planned === undefined || named.has(id) ? [] : [planned, ...(needs[planned] ?? []).filter((need) => need !== planned && need !== id)];
    if (last !== undefined) last = id;
    placed.push({ sectionId: id, page: page.title, reason });
  });
  const isPlaced = new Set(placed.map(({ sectionId }) => sectionId));
  return { plan: { pages, notUsed: plan.notUsed.filter(({ sectionId }) => !isPlaced.has(sectionId)), ...(plan.needs === undefined ? {} : { needs }) }, placed };
}

// A section that asks nothing for the call that finds the sections, but whose list call gave questions. One of the two calls is wrong, and a rule such
// as "The certificate must state the name" can look like a question. So the person sees the questions.
export type AskedAgainst = { sectionId: string; questions: string[] };
export function askedAgainst(checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]): AskedAgainst[] {
  const read = readOf(checklist, sections, reads, changes);
  return sections.flatMap(({ id, asks }) => {
    const questions = asks === false ? (read.get(id)?.items ?? []).flatMap(({ from, text }) => (from === undefined ? [] : [text])) : [];
    return questions.length === 0 ? [] : [{ sectionId: id, questions }];
  });
}

// The questions of the list calls that code did not take, because their sentence asks a person for nothing: it is about a document, a message, or a
// rule. The person sees them in a closed list, with the sentence.
export type NoAsk = { sectionId: string; questions: { text: string; sentence: string }[] };
export function noAsks(checklist: Checklist, sections: readonly SpecSection[], reads: TextReads, changes?: readonly Change[]): NoAsk[] {
  return [...readOf(checklist, sections, reads, changes).values()].flatMap(({ sectionId, model }) => {
    const questions = model?.state === "read" ? model.refused.flatMap(({ text, why, sentence = "" }) => (why === "no-ask" ? [{ text, sentence }] : [])) : [];
    return questions.length === 0 ? [] : [{ sectionId, questions }];
  });
}

// A section on no page that asks the client for something. questions is null when no call gave its questions, or when code refused them.
export type LeftOutAsks = { sectionId: string; questions: string[] | null };

// The sections that the plan leaves out, but that ask for something. Without them, a wrong plan would lose questions with no word.
export function leftOutAsks(checklist: Checklist, sections: readonly SpecSection[], { notUsed }: { notUsed: readonly { sectionId: string }[] }, reads: TextReads, changes?: readonly Change[]): LeftOutAsks[] {
  const ids = new Set(notUsed.map(({ sectionId }) => sectionId));
  const read = withTextReads(checklist, sections, [...ids], reads, changes);
  return sections.flatMap((section): LeftOutAsks[] => {
    const { id, asks } = section;
    const own = read.sections.find(({ sectionId }) => sectionId === id);
    if (!ids.has(id) || own === undefined) return [];
    // A section with no text of its own can hold no question.
    if (own.model?.state !== "read") return asks === true || (canAsk(section) && (needsRead(own) || own.items.length > 0)) ? [{ sectionId: id, questions: null }] : [];
    const questions = own.items.flatMap(({ from, text }) => (from === undefined ? [] : [text]));
    if (questions.length > 0) return [{ sectionId: id, questions }];
    return own.model.refused.some((one) => !asksNothing(one)) ? [{ sectionId: id, questions: null }] : [];
  });
}
