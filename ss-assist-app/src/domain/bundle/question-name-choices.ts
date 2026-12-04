import type { ImportMap, SavedQuestionName } from "./import-map";
import type { QuestionTargets } from "./question-map";

// The question-name choices in the import map, slice 10 Task 16. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md,
// Task 16 (Nic, 2026-12-04).
// A run into an existing scheme saves each question name that the person mapped, with its target name and the target
// scheme. A later batch or a resumed run into the same scheme starts with the saved choices. The person can change
// each one, and the next run then replaces the saved choice. A saved choice of another target scheme does not apply.
// The plan uses a saved target name only when the published set of the target still has it (questionTargetsOf).
// A question name is scheme configuration, not case or client data. The map keeps the scheme id and the two names only.
// Pure functions. No request, no model.

// The saved choices for the target scheme: source name to target name.
export function savedQuestionNames(map: ImportMap | undefined, schemeId: number): Record<string, string> {
  return Object.fromEntries((map?.questionNames ?? []).filter((item) => item.schemeId === schemeId).map(({ name, target }) => [name, target]));
}

// The choices of the plan: the saved choices first, then the choices of the person over them. An empty target is the
// choice "Not mapped" of the person (withQuestionName), so a saved choice does not apply to that name.
export function chosenQuestionNames(chosen: QuestionTargets | undefined, saved: QuestionTargets): Record<string, string> {
  return { ...saved, ...chosen };
}

// Each name that the person set to "Not mapped" (an empty target in the edits).
export function clearedQuestionNames(chosen: QuestionTargets | undefined): string[] {
  return Object.entries(chosen ?? {}).flatMap(([name, target]) => (target === "" ? [name] : []));
}

// The map with the choice of each mapped row saved for the target scheme. A changed choice replaces the saved one. The
// saved choice of each cleared name leaves the map, also when no kept rule tests that name. The other saved choices
// stay. With no change, the same map.
export function withSavedQuestionNames(map: ImportMap, schemeId: number, rows: readonly { name: string; target?: string }[], cleared: readonly string[] = []): ImportMap {
  const gone = new Set(cleared);
  const list: SavedQuestionName[] = (map.questionNames ?? []).filter((item) => item.schemeId !== schemeId || !gone.has(item.name));
  let changed = list.length !== (map.questionNames ?? []).length;
  for (const { name, target } of rows) {
    if (target === undefined || target === "") continue;
    const at = list.findIndex((item) => item.schemeId === schemeId && item.name === name);
    if (at >= 0 && list[at].target === target) continue;
    if (at >= 0) list[at] = { schemeId, name, target };
    else list.push({ schemeId, name, target });
    changed = true;
  }
  return changed ? { ...map, questionNames: list } : map;
}
