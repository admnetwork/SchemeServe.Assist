import type { ExportedManifest } from "../src/domain/bundle/types";

// A manifest with many of the lines that summary.md can have, for the tests and the pictures of the file viewer. Each name is
// made up. lookupName goes in the table of the references, so a test can give a name with marks of Markdown.
export function buildSyntheticManifest(schemeName: string, lookupName = schemeName): ExportedManifest {
  const insurer = (sourceId: number, name: string) => ({ sourceId, name, prefix: "SYN", policyRefPrefix: "SYNP", fullname: `${name} Limited`, regulator: null, tradeDeclaration: null });
  const insurers = [insurer(5, "Harbourline Mutual"), insurer(6, "Synth & Sons_Specialty")];
  const batch = (file: string, kind: ExportedManifest["cut"]["kinds"][number], unitCount: number, bytes: number, dependsOn: string[] = []) => ({ file, kinds: [kind], unitCount, bytes, sha256: "ab", dependsOn });
  return {
    format: { name: "schemeserve-assist-bundle", version: 1 },
    bundleId: "b-7d31f0c2",
    source: { environment: "dev", schemeId: 48050, schemeName, questionSetVersion: "saved", readAt: "2026-11-25T09:20:00.000Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "Property" }, insurers },
    cut: { kinds: ["question-set", "rules", "endorsements", "lookups", "ratings"], riskGroups: [{ sourceId: 12, name: "Contents" }, { sourceId: 13, name: "Buildings" }], insurers: [] },
    units: [
      { kind: "question-set", sourceId: 48050, batch: "question-set-1.json" },
      ...["Page_Cover", "Page_Contents", "Page_Buildings"].map((sourceId) => ({ kind: "page" as const, sourceId, batch: "question-set-1.json" })),
      ...[901, 902, 903].map((sourceId) => ({ kind: "rule" as const, sourceId, batch: "rules-1.json" })),
      { kind: "endorsement", sourceId: 2201, batch: "endorsements-1.json" },
      { kind: "lookup", sourceId: 321, batch: "lookups-1.json" },
    ],
    batches: [
      batch("question-set-1.json", "question-set", 4, 48_211),
      batch("lookups-1.json", "lookups", 1, 118_940),
      batch("endorsements-1.json", "endorsements", 1, 3_120),
      batch("rules-1.json", "rules", 3, 9_874, ["question-set-1.json", "lookups-1.json", "endorsements-1.json"]),
    ],
    references: [
      { kind: "risk-group", sourceId: 12, name: "Contents", held: true },
      { kind: "risk-group", sourceId: 13, name: "Buildings", held: true },
      { kind: "insurer", sourceId: 5, name: "Harbourline Mutual", held: true },
      { kind: "insurer", sourceId: 6, name: "Synth & Sons_Specialty", held: true },
      { kind: "lookup", sourceId: 321, name: lookupName, held: true },
      { kind: "lookup", sourceId: 377, name: "", held: false },
      { kind: "template", sourceId: 71, name: "Policy schedule and statement of fact for property owners, version 4", held: false },
    ],
    unmoved: [
      { kind: "page", sourceId: 4, reason: "The page has no page id, so the bundle cannot name it." },
      { kind: "page", sourceId: "Page_Cover", item: "question-trigger", name: "Buildings_SumInsured", reason: "The target is not in the cut." },
    ],
  };
}
