import { entryOf, type ImportMap, type ImportMapEntry } from "./import-map";
import { mappingKey, type MappingChoice, type MappingReview, type MappingState, type ReviewedMapping, type TargetItem } from "./mapping";
import { mapResolver, type Resolve } from "./remap";
import type { TargetTemplate } from "./target-scheme";

// A template in place of a template id that the bundle does not hold, slice 10 Task 11. Plan: docs/specs/doing/
// slice-10-copy-gaps-plan.md, Task 11. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part C, point 1.
// Such an id is on a document control, or in a field with other text (unheld-templates.ts clears the others). Slice 7
// blocks each unit that needs it. Now the person can pick a template in its place:
// - For a new scheme: a held template of the bundle. The template step creates it, and the import map then gives its
//   target id. The run then records the picked id in the import map as matched to that target id (pickEntries), so
//   that every batch uses one target for it. A later batch with another pick stops before any write.
// - In existing mode: a template of the target scheme, from the target read of this session (target-scheme.ts). The run
//   adds it to the import map as matched, as for an insurer or a lookup.
// Leaving out the units that need the id stays a choice. A target id never comes from the bundle.

// The mode of the pick. Undefined in existing mode before Assist reads the target scheme: nothing can be picked.
// In existing mode the list holds the templates of every insurer of the scheme, so each label names the insurer, by
// the insurers that Assist read from the target.
export type TemplatePickMode = { kind: "new" } | { kind: "existing"; templates: readonly TargetTemplate[]; insurers?: readonly TargetItem[] };

// One item of the picker: the value of its option, its label, and the choice that it gives.
export type TemplatePickItem = { value: string; label: string; choice: MappingChoice };

// Fixed text from code.
export const TEMPLATE_PICK_TEXT = {
  pick: "Pick a template",
  none: "No template can be picked in its place. Leave out each unit that needs it.",
  held: (name: string) => `The import creates held template ${name} and uses its new id in each place that names this id.`,
  scheme: (name: string) => `Each place that names this id uses template ${name} of the target scheme.`,
} as const;

// True for a template id that the bundle does not hold and that the names left not resolved. A broken reference or a
// template by name only is not such an id.
export function needsTemplatePick(mapping: ReviewedMapping): boolean {
  return mapping.idKind === "template" && mapping.sourceId !== null && !mapping.held && mapping.byName === "unresolved";
}

function heldTemplates(mappings: readonly ReviewedMapping[]): ReviewedMapping[] {
  return mappings.filter((mapping) => mapping.idKind === "template" && mapping.held && mapping.sourceId !== null);
}

function schemeName(template: TargetTemplate): string {
  return template.name ?? `Template ${template.id}`;
}

export function pickValue(choice: MappingChoice | undefined): string {
  if (choice?.kind === "held") return `held:${choice.key}`;
  if (choice?.kind === "use") return `id:${choice.target.id}`;
  return "";
}

// The templates that the person can pick, in the order of the review or of the target read.
export function templatePickItems(mappings: readonly ReviewedMapping[], mode: TemplatePickMode | undefined): TemplatePickItem[] {
  if (!mode) return [];
  if (mode.kind === "new") {
    return heldTemplates(mappings).map((mapping) => {
      const choice: MappingChoice = { kind: "held", key: mapping.key };
      return { value: pickValue(choice), label: `${mapping.name || "No name"} (bundle template ${String(mapping.sourceId)})`, choice };
    });
  }
  const insurerText = (id: number) => {
    if (id === 0) return "any insurer";
    const name = mode.insurers?.find((item) => item.id === id)?.name;
    return name ? `insurer ${name} (${id})` : `insurer ${id}`;
  };
  return mode.templates.map((template) => {
    const choice: MappingChoice = { kind: "use", target: { id: template.id, name: schemeName(template) } };
    return { value: pickValue(choice), label: `${schemeName(template)} (${template.id}), ${insurerText(template.insurerId)}`, choice };
  });
}

function picked(mapping: ReviewedMapping, mappings: readonly ReviewedMapping[], mode: TemplatePickMode | undefined): ReviewedMapping {
  const choice = mapping.choice;
  if (!mode || !choice || !needsTemplatePick(mapping)) return mapping;
  if (mode.kind === "new" && choice.kind === "held") {
    const held = heldTemplates(mappings).find(({ key }) => key === choice.key);
    if (!held || held.sourceId === null) return mapping;
    const { target: _none, ...rest } = mapping;
    const name = held.name || String(held.sourceId);
    return { ...rest, state: "create", create: { kind: "held-template", key: held.key, sourceId: held.sourceId, name: held.name }, chosen: true, reason: TEMPLATE_PICK_TEXT.held(name) };
  }
  if (mode.kind === "existing" && choice.kind === "use") {
    const template = mode.templates.find(({ id }) => id === choice.target.id);
    if (!template) return mapping;
    const target = { id: template.id, name: schemeName(template) };
    return { ...mapping, state: "matched", target, chosen: true, reason: TEMPLATE_PICK_TEXT.scheme(target.name) };
  }
  return mapping;
}

// The review with each template pick that the mode allows. A pick that the mode does not allow leaves the id not
// resolved, so the units that need it stay blocked.
export function withTemplatePicks(review: MappingReview, mode: TemplatePickMode | undefined): MappingReview {
  const mappings = review.mappings.map((mapping) => picked(mapping, review.mappings, mode));
  const counts: Record<MappingState, number> = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const mapping of mappings) counts[mapping.state] += 1;
  return { mappings, counts };
}

// The import-map entries of the held-template picks, for a new scheme. A pick whose held template the map has gets a
// matched entry with the target id of that template. `changed` names the first pick that the map already records with
// another target, or with a target before its held template is in the map: the run stops, as for a matched insurer.
export function pickEntries(map: ImportMap, mappings: readonly ReviewedMapping[]): { entries: ImportMapEntry[]; changed?: ReviewedMapping } {
  const entries: ImportMapEntry[] = [];
  for (const mapping of mappings) {
    if (mapping.create?.kind !== "held-template" || mapping.sourceId === null) continue;
    const held = entryOf(map, mapping.create.key);
    const found = entryOf(map, mapping.key);
    if (found) {
      if (!held || held.targetId !== found.targetId) return { entries, changed: mapping };
      continue;
    }
    if (held) entries.push({ key: mapping.key, idKind: "template", sourceId: mapping.sourceId, name: mapping.name, targetId: held.targetId, how: "matched" });
  }
  return { entries };
}

// The keys of the picks of the held templates in `keys`. A create again of such a template drops their entries too.
export function pickKeysOf(mappings: readonly ReviewedMapping[], keys: ReadonlySet<string>): string[] {
  return mappings.filter((mapping) => mapping.create?.kind === "held-template" && keys.has(mapping.create.key)).map(({ key }) => key);
}

// The resolver of the run: the import map (mapResolver), and for a picked held template the target id of that template
// in the import map. With no such entry yet, the id has no target, and the unit blocks (rule 2 of "Id switching").
export function pickResolver(map: ImportMap, mappings: readonly ReviewedMapping[]): Resolve {
  const base = mapResolver(map);
  const picks = new Map<string, string>();
  for (const mapping of mappings) if (mapping.create?.kind === "held-template") picks.set(mapping.key, mapping.create.key);
  return (idKind, sourceId) => {
    const found = base(idKind, sourceId);
    if (found !== undefined || idKind !== "template") return found;
    const from = picks.get(mappingKey("template", sourceId));
    return from === undefined ? undefined : entryOf(map, from)?.targetId;
  };
}
