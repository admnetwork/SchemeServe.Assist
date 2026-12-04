import type { SchemeInsurer } from "./import-plan";
import { mappingKey, type ReviewedMapping } from "./mapping";
import type { Manifest } from "./types";

// The insurers of held templates in an import. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md, Task 12.
// Each insurer of a held template that is not on the source scheme and that the person creates. The
// insurers step creates it, but the scheme step does not add it to the new scheme. A later batch creates no insurer, as
// for the insurers of the scheme.
export function templateInsurerCreates(manifest: Manifest, byKey: ReadonlyMap<string, ReviewedMapping>, later: boolean): SchemeInsurer[] {
  if (later) return [];
  const onScheme = new Set(manifest.scheme.insurers.map(({ sourceId }) => mappingKey("insurer", sourceId)));
  const creates: SchemeInsurer[] = [];
  for (const insurer of manifest.scheme.templateInsurers ?? []) {
    const key = mappingKey("insurer", insurer.sourceId);
    const mapping = byKey.get(key);
    if (onScheme.has(key) || creates.some((item) => item.key === key)) continue;
    if (mapping?.state !== "create" || mapping.create?.kind !== "insurer") continue;
    creates.push({ key, name: mapping.create.fields.name, create: true, open: false });
  }
  return creates;
}

// The note of the insurers step: the new scheme does not get these insurers. Names of the bundle only.
export function templateInsurerNote(names: readonly string[]): string {
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `The new scheme does not get ${list}. ${names.length === 1 ? "It is not an insurer" : "They are not insurers"} of the source scheme. Only templates of the bundle use ${names.length === 1 ? "it" : "them"}.`;
}
