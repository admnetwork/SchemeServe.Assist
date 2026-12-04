import type { SchemeInsurer } from "./import-plan";
import { mappingKey, type ReviewedMapping } from "./mapping";
import type { Manifest } from "./types";

// The insurers of held templates in an import. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md, Task 12.
// Each insurer of a held template that is not on the source scheme and that the person creates. The insurers step
// creates it, but the scheme step does not add it to the new scheme. A later batch can create it too, because no scheme
// gets it. `needed` says whether a unit that the person did not leave out names the insurer: an insurer that no such unit
// needs is not created. `inMap` says whether a later batch finds the insurer in the import map of an earlier run. The step would only
// read it back, so the plan shows no create for it, as for an empty lookup.
export function templateInsurerCreates(
  manifest: Manifest,
  byKey: ReadonlyMap<string, ReviewedMapping>,
  needed: (key: string) => boolean,
  inMap: (key: string) => boolean,
): SchemeInsurer[] {
  const onScheme = new Set(manifest.scheme.insurers.map(({ sourceId }) => mappingKey("insurer", sourceId)));
  const creates: SchemeInsurer[] = [];
  for (const insurer of manifest.scheme.templateInsurers ?? []) {
    const key = mappingKey("insurer", insurer.sourceId);
    const mapping = byKey.get(key);
    if (onScheme.has(key) || creates.some((item) => item.key === key) || !needed(key) || inMap(key)) continue;
    if (mapping?.state !== "create" || mapping.create?.kind !== "insurer") continue;
    creates.push({ key, name: mapping.create.fields.name, create: true, open: false });
  }
  return creates;
}

// The mapping keys of the insurers of held templates that are not on the source scheme.
export function templateInsurerKeys(manifest: Manifest): Set<string> {
  const onScheme = new Set(manifest.scheme.insurers.map(({ sourceId }) => mappingKey("insurer", sourceId)));
  return new Set((manifest.scheme.templateInsurers ?? []).map(({ sourceId }) => mappingKey("insurer", sourceId)).filter((key) => !onScheme.has(key)));
}

// The note of the insurers step: the new scheme does not get these insurers. Names of the bundle only.
export function templateInsurerNote(names: readonly string[]): string {
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `The new scheme does not get ${list}. ${names.length === 1 ? "It is not an insurer" : "They are not insurers"} of the source scheme. Only templates of the bundle use ${names.length === 1 ? "it" : "them"}.`;
}
