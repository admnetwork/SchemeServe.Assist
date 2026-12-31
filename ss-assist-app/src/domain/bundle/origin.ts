import type { Manifest, SourceId } from "./types";

// The scheme of a bundle, slice 11 Task 9. An export names it in `source`. A built bundle has no source environment and
// no source scheme, so it names it in `origin`.

// The source id of the scheme, for its mapping key. A built bundle uses its own bundle id, because the workbook gives no
// scheme id. The scheme id of the reference bundle is the same for each build, so it cannot be the key.
export function sourceSchemeId(manifest: Manifest): SourceId {
  return manifest.origin ? manifest.bundleId : manifest.source.schemeId;
}

// The name of the scheme. Import offers it as the name of the new scheme.
export function sourceSchemeName(manifest: Manifest): string {
  return (manifest.origin ?? manifest.source).schemeName;
}

// For the origin mark withoutRatings, in the same places as the text below.
export const NO_RATINGS_TEXT = "You chose to import with no ratings. The bundle has no rate, rating, or risk group from the specification.";

// For the origin mark withoutRules. The hand over, summary.md, and the import proposal use the same text.
export const NO_RULES_TEXT = "You chose to import with no rules. The bundle has no rule, endorsement, or question for a warning from the specification.";
