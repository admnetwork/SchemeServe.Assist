import type { Checklist, ChecklistSection } from "./spec-checklist";
import type { SpecPlan } from "./spec-plan";
import { generalItems, isItemOf, type GeneralItems } from "./spec-place-words";
import { allNeeds, planNeeds } from "./spec-schedule";
import { plainWords } from "./spec-texts";

// The needs that a sentence such as "Cover is arranged boat by boat" gives (slice 11 Task 35). A section of the covers must then see the
// table of the boats, or the model puts the covers on a page of the policy. The plan call does not always give that need, so code adds it.

const COVER_WORDS = /\b(?:covers?|coverage|covered|insured?|insurance|sums?|values?|limits?|indemnity|rebuild(?:ing)?|reinstatement)\b/;

type Asked = Pick<ChecklistSection, "title" | "items">;
const namesItem = (text: string, noun: string) => isItemOf(noun, text);

// The section that probably makes the table of the items: the one that names them and that most other sections need. With no such need, only
// a title that no other section shares is enough. Else null, because a wrong need only costs time and helps nobody.
function tableSection(sectionIds: readonly string[], known: ReadonlyMap<string, Asked>, needs: ReadonlyMap<string, readonly string[]>, noun: string): string | null {
  const titled = sectionIds.filter((id) => namesItem(known.get(id)?.title ?? "", noun));
  const naming = sectionIds.filter((id) => titled.includes(id) || known.get(id)?.items.some(({ text }) => namesItem(text, noun)) === true);
  const countOf = (id: string) => [...needs.values()].filter((own) => own.includes(id)).length;
  const most = Math.max(0, ...naming.map(countOf));
  const best = most === 0 ? titled : naming.filter((id) => countOf(id) === most);
  return best.length === 1 ? best[0]! : null;
}

function usesItem(section: Asked | undefined, { about }: GeneralItems): boolean {
  if (section === undefined || section.items.length === 0) return false;
  return about === "questions" || [section.title, ...section.items.map(({ text }) => text)].some((text) => COVER_WORDS.test(plainWords(text)));
}

// The plan with the need for the section of the table, for each later section with questions that the sentence is about. checklist has the
// questions that the calls found. It adds no need that the section has already, also through another section, and none that makes a circle. A plan
// whose needs are not usable stays as it is, because its sections run one after the other. It never changes the input.
export function withItemNeeds(plan: SpecPlan, checklist: Checklist): SpecPlan {
  const usable = planNeeds(plan);
  const general = generalItems(checklist);
  if (usable === null || general.length === 0) return plan;
  const ids = plan.pages.flatMap(({ sectionIds }) => sectionIds);
  const known = new Map<string, Asked>(checklist.sections.map((section) => [section.sectionId, section]));
  const needs = new Map(usable);
  const added = new Map<string, string[]>();
  for (const one of general) {
    const table = tableSection(ids, known, usable, one.noun);
    if (table === null) continue;
    for (const id of ids.slice(ids.indexOf(table) + 1)) {
      if (!usesItem(known.get(id), one) || allNeeds(needs, id).has(table) || allNeeds(needs, table).has(id)) continue;
      needs.set(id, [...needs.get(id)!, table]);
      added.set(id, [...(added.get(id) ?? []), table]);
    }
  }
  if (added.size === 0) return plan;
  return { ...plan, needs: { ...plan.needs, ...Object.fromEntries([...added].map(([id, more]) => [id, [...plan.needs![id]!, ...more]])) } };
}
