import type { Checklist } from "./spec-checklist";
import { resolveCondition } from "./spec-condition-text";
import type { SpecPlan } from "./spec-plan";
import { allNeeds, planNeeds } from "./spec-schedule";
import { tableConditions } from "./spec-table-condition";

// The needs that the conditions of the specification give (slice 11 Task 39). The plan call sees the titles of the sections, so it can miss that
// "Show the table only if K1 is Yes" is about a question of another section. The call of the table then does not see K1, and the condition is lost.

// The plan with a need for each section whose question a condition names for certain. It only adds. It adds no need that the section has already,
// also through another section, and none that makes a circle. The needs for an earlier section come first, because most conditions
// go back. The compare finds a condition that is lost in a circle (spec-compare.ts). A plan whose needs are not usable stays as it is, because its
// sections run one after the other. It never changes the input.
export function withConditionNeeds(plan: SpecPlan, checklist: Checklist): SpecPlan {
  const usable = planNeeds(plan);
  if (usable === null) return plan;
  const place = new Map(plan.pages.flatMap(({ sectionIds }) => sectionIds).map((id, index) => [id, index]));
  const items = checklist.sections.flatMap((section) => section.items);
  const sectionOf = new Map(items.map(({ id, sectionId }) => [id, sectionId]));
  const wanted = checklist.sections.flatMap((section) => {
    const shownBy = [...section.items.map((item) => (item.condition === null ? null : resolveCondition(item.condition, item, items))), ...tableConditions(section, items).map((one) => one.shownBy)];
    const needed = new Set(shownBy.flatMap((one) => (one === null ? [] : (sectionOf.get(one.itemId) ?? []))));
    return [...needed].filter((need) => need !== section.sectionId && place.has(need) && place.has(section.sectionId)).map((need) => ({ id: section.sectionId, need }));
  });
  const isBack = ({ id, need }: { id: string; need: string }) => place.get(need)! < place.get(id)!;
  const needs = new Map(usable);
  const added = new Map<string, string[]>();
  for (const { id, need } of [...wanted.filter(isBack), ...wanted.filter((one) => !isBack(one))]) {
    if (allNeeds(needs, id).has(need) || allNeeds(needs, need).has(id)) continue;
    needs.set(id, [...needs.get(id)!, need]);
    added.set(id, [...(added.get(id) ?? []), need]);
  }
  if (added.size === 0) return plan;
  return { ...plan, needs: { ...plan.needs, ...Object.fromEntries([...added].map(([id, more]) => [id, [...plan.needs![id]!, ...more]])) } };
}
