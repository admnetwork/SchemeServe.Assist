import { describe, expect, it } from "vitest";
import { BUILT_ORIGIN, builtBundle } from "../../../test/built-bundle";
import { bundleSummary, SUMMARY_TEXT } from "./summary";
import type { ExportedManifest, Manifest } from "./types";
import { HISTORIC_TEXT } from "./historic";
import { SCHEME_LEFT_OUT_TEXT } from "./scheme-record";

// summary.md: the cut, the counts, the references, and the unmoved list in words.
// Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3. Synthetic data only.

function manifest(fields: Partial<ExportedManifest> = {}): ExportedManifest {
  return {
    format: { name: "schemeserve-assist-bundle", version: 1 },
    bundleId: "b-summary-1",
    source: { environment: "live", schemeId: 101, schemeName: "Synth Shop", questionSetVersion: "published", readAt: "2026-11-27T10:00:00.000Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set"], riskGroups: [{ sourceId: 12, name: "Contents" }], insurers: [] },
    units: [
      { kind: "question-set", sourceId: 101, batch: "question-set-1.json" },
      { kind: "page", sourceId: "Page1", batch: "question-set-1.json" },
      { kind: "page", sourceId: "PageContents", batch: "question-set-1.json" },
    ],
    batches: [{ file: "question-set-1.json", kinds: ["question-set"], unitCount: 3, bytes: 2048, sha256: "ab", dependsOn: [] }],
    references: [
      { kind: "risk-group", sourceId: 12, name: "Contents", held: true },
      { kind: "risk-group", sourceId: 13, name: "Buildings", held: false },
      { kind: "lookup", sourceId: 321, name: "", held: false },
    ],
    unmoved: [{ kind: "page", sourceId: 4, reason: "The page has no page id, so the bundle cannot name it." }],
    ...fields,
  };
}

describe("bundleSummary", () => {
  it("names the source, the cut, and the counts", () => {
    const text = bundleSummary(manifest());
    expect(text).toContain("# Bundle of Synth Shop");
    expect(text).toContain("Source: live, scheme 101, published question set, read at 2026-11-27T10:00:00.000Z.");
    expect(text).toContain("- Risk groups: Contents. Main and every main page always go with the cut.");
    expect(text).toContain("- 3 units in 1 batch. The batch files have a total size of 2048 bytes. The size does not include manifest.json.");
    expect(text).toContain("- 1 question-set settings unit, 2 pages.");
    expect(text).toContain("- question-set-1.json: 3 units, 2048 bytes. It depends on no other batch.");
  });

  it("says that the cut holds every risk group when the person chose none", () => {
    expect(bundleSummary(manifest({ cut: { kinds: ["question-set"], riskGroups: [], insurers: [] } }))).toContain("- Risk groups: all.");
  });

  it("says that a bundle may hold staff names from scheme configuration", () => {
    expect(bundleSummary(manifest())).toContain(SUMMARY_TEXT.names);
    expect(SUMMARY_TEXT.names).toMatch(/staff names/);
  });

  it("lists each reference, and whether the bundle holds it", () => {
    const text = bundleSummary(manifest());
    expect(text).toContain("| Risk group | 12 | Contents | Yes |");
    expect(text).toContain("| Risk group | 13 | Buildings | No |");
    expect(text).toContain("| Lookup | 321 | (no name read) | No |");
  });

  it("lists each unmoved item with its reason", () => {
    expect(bundleSummary(manifest())).toContain("- Page 4: The page has no page id, so the bundle cannot name it.");
    expect(bundleSummary(manifest({ unmoved: [] }))).toContain("Every unit of the cut is in the bundle.");
  });

  it("lists a trigger or a validator that lost its target with its item, its unit, and its target", () => {
    const text = bundleSummary(
      manifest({ unmoved: [{ kind: "page", sourceId: "Page1", item: "question-trigger", name: "BuildingsSum", reason: "The target is not in the cut." }] }),
    );
    expect(text).toContain("- Question trigger of page Page1 (BuildingsSum): The target is not in the cut.");
  });

  it("escapes Markdown characters in names from the record", () => {
    const text = bundleSummary(
      manifest({
        source: { ...manifest().source, schemeName: "Shop *A* | <B>" },
        references: [{ kind: "risk-group", sourceId: 13, name: "Out|door_s", held: false }],
      }),
    );
    expect(text).toContain("# Bundle of Shop \\*A\\* \\| \\<B\\>");
    expect(text).toContain("| Risk group | 13 | Out\\|door\\_s | No |");
  });
});

describe("bundleSummary counts of split lookups", () => {
  it("counts each lookup once by source id, and says how many parts a split lookup has", () => {
    const text = bundleSummary(
      manifest({
        cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
        units: [
          { kind: "lookup", sourceId: 3301, part: 0, parts: 3, batch: "lookups-1.json" },
          { kind: "lookup", sourceId: 3301, part: 1, parts: 3, batch: "lookups-2.json" },
          { kind: "lookup", sourceId: 3301, part: 2, parts: 3, batch: "lookups-3.json" },
          { kind: "lookup", sourceId: 3302, batch: "lookups-3.json" },
        ],
        batches: [
          { file: "lookups-1.json", kinds: ["lookups"], unitCount: 1, bytes: 900, sha256: "a1", dependsOn: [] },
          { file: "lookups-2.json", kinds: ["lookups"], unitCount: 1, bytes: 900, sha256: "a2", dependsOn: ["lookups-1.json"] },
          { file: "lookups-3.json", kinds: ["lookups"], unitCount: 2, bytes: 900, sha256: "a3", dependsOn: ["lookups-1.json", "lookups-2.json"] },
        ],
      }),
    );
    expect(text).toContain("- 2 lookups.");
    expect(text).toContain("- Lookup 3301 is in 3 parts.");
  });
});

describe("bundleSummary reference-only lookups", () => {
  it("lists each reference-only lookup with its row count at export", () => {
    const text = bundleSummary(
      manifest({
        references: [
          { kind: "lookup", sourceId: 3399, name: "Big list", held: false, reason: "synthetic", lookup: { columns: [], rowCount: 400000 } },
          { kind: "lookup", sourceId: 3301, name: "Trades", held: true },
        ],
      }),
    );
    expect(text).toContain("- Lookup 3399 is a reference only. It had 400000 rows at export.");
    expect(text).not.toContain("Lookup 3301 is a reference only");
  });
});

describe("bundleSummary counts of historic items", () => {
  it("gives the count of each historic group that the bundle left out", () => {
    const text = bundleSummary(
      manifest({
        unmoved: [
          { kind: "rule", sourceId: 4003, reason: HISTORIC_TEXT["other-insurer"] },
          { kind: "rule", sourceId: 4006, reason: HISTORIC_TEXT["other-insurer"] },
          { kind: "rule", sourceId: 4005, reason: HISTORIC_TEXT.disabled },
          { kind: "endorsement", sourceId: 2203, reason: HISTORIC_TEXT["other-insurer-endorsement"] },
        ],
      }),
    );
    expect(text).toContain(`- 2 items left out. ${HISTORIC_TEXT["other-insurer"]}`);
    expect(text).toContain(`- 1 item left out. ${HISTORIC_TEXT.disabled}`);
    expect(text).toContain(`- 1 item left out. ${HISTORIC_TEXT["other-insurer-endorsement"]}`);
    expect(text).not.toContain(HISTORIC_TEXT["missing-question"]);
  });
});

describe("bundleSummary scheme fields and settings (Task 10a)", () => {
  it("gives the count of fields and settings, the secondary category, and each item left out with the reason", () => {
    const text = bundleSummary(
      manifest({
        scheme: {
          primaryCategory: { sourceId: 4, name: "" },
          insurers: [],
          secondaryCategory: { sourceId: 9, name: "" },
          fields: [
            { name: "lcid", value: 2057 },
            { name: "renewable", value: true },
          ],
          settings: [
            { key: "DaysQuoteValid", value: "30" },
            { key: "AllowZeroPremium", value: "True" },
            { key: "RatingVersion", value: null },
            { key: "SynthLegacy_Key", value: "1" },
          ],
          leftOut: [
            { item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] },
            // Review R2: a crafted reason never reaches summary.md. The summary writes the text of the code.
            { item: "setting", name: "Synth_Key", code: "scheme:unknown-setting", reason: "**Click** <a href=x>here</a>" },
          ],
        },
      }),
    );
    expect(text).toContain("## Scheme");
    expect(text).toContain("- 2 fields and 4 settings of the scheme.");
    // Nic, 2026-11-30: kept, and listed.
    expect(text).toContain(`- ${SUMMARY_TEXT.undefinedSettings}: SynthLegacy\\_Key.`);
    expect(text).toContain("- Secondary category: source id 9.");
    expect(text).toContain(SUMMARY_TEXT.settingsAccess);
    expect(text).toContain(`- Field schemeSetLiveById: ${SCHEME_LEFT_OUT_TEXT["scheme:user-id"]}`);
    expect(text).toContain(`- Setting Synth\\_Key: ${SCHEME_LEFT_OUT_TEXT["scheme:unknown-setting"]}`);
    expect(text).not.toContain("Click");
    expect(text).not.toContain("<a");
  });

  it("says plainly that an export by an Administrator holds at most the AddressLookup setting (review O6)", () => {
    expect(SUMMARY_TEXT.settingsAccess).toContain("AddressLookup");
    expect(SUMMARY_TEXT.settingsAccess).toContain("AdmSuperUsers");
    expect(SUMMARY_TEXT.settingsAccess).toContain("Administrator");
  });

  it.each([
    ["OnCoverUserMode", "Select_people", SUMMARY_TEXT.onCoverSelectPeople],
    ["OnCoverUserMode", "Only_me", SUMMARY_TEXT.onCoverOnlyMe],
    ["CustomSchemeVisibility", "True", SUMMARY_TEXT.customVisibility],
  ])("adds a line when %s is %s, because a list of people does not move (review O4)", (key, value, line) => {
    const scheme = { primaryCategory: { sourceId: 4, name: "" }, insurers: [], fields: [], settings: [{ key, value }], leftOut: [] };
    expect(bundleSummary(manifest({ scheme }))).toContain(`- ${line}`);
  });

  it("adds no such line for another value", () => {
    const settings = [
      { key: "OnCoverUserMode", value: "Everyone" },
      { key: "CustomSchemeVisibility", value: "False" },
    ];
    const text = bundleSummary(manifest({ scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [], fields: [], settings, leftOut: [] } }));
    for (const line of [SUMMARY_TEXT.onCoverSelectPeople, SUMMARY_TEXT.onCoverOnlyMe, SUMMARY_TEXT.customVisibility]) expect(text).not.toContain(line);
  });

  it("says that a bundle from before Task 10a holds no fields and no settings of the scheme", () => {
    const text = bundleSummary(manifest());
    expect(text).toContain("## Scheme");
    expect(text).toContain(SUMMARY_TEXT.noSchemeSettings);
  });
});

// Slice 11 Task 9.
describe("bundleSummary of a built bundle", () => {
  it("names the file, the file kind, the build time, and the reference bundle in place of the source", async () => {
    const { manifest } = await builtBundle();
    const text = bundleSummary(manifest);
    expect(text).toContain("# Bundle of Synth Property");
    expect(text).toContain("Built from Synth Property.xlsx, an Acturis workbook, at 2026-12-16T10:00:00.000Z. The reference bundle is b-reference-1, scheme 8501.");
    expect(text).not.toContain("Source:");
  });

  it("escapes the file name, and names a specification", async () => {
    const { manifest } = await builtBundle();
    const text = bundleSummary({ ...manifest, origin: { ...BUILT_ORIGIN, file: "Synth *A*.docx", fileKind: "specification" } } as Manifest);
    expect(text).toContain("Built from Synth \\*A\\*.docx, a specification, at ");
  });
});

// Slice 12 Task 2: the ratings of the bundle in summary.md.
describe("bundleSummary and the ratings", () => {
  const insurer = { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null };

  it("lists each rating with its insurer, risk group, record type, dates, size, and expired mark", () => {
    const text = bundleSummary(
      manifest({
        scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [insurer] },
        cut: { kinds: ["question-set", "ratings"], riskGroups: [], insurers: [] },
        ratings: [
          { sourceId: 6101, insurerId: 5, riskGroupId: 0, recordType: "First Premium", effectiveFromDate: "2026-01-01T00:00:00", tables: 2, rows: 3, expired: false },
          { sourceId: 6102, insurerId: 9, riskGroupId: 12, recordType: "Renewal", effectiveToDate: "2020-01-01T00:00:00", tables: 1, rows: 1, expired: true },
        ],
      }),
    );
    expect(text).toContain("## Ratings");
    expect(text).toContain("- Rating 6101: insurer Synth Insurer, Main, First Premium, from 2026-01-01T00:00:00. 2 tables, 3 rows.");
    expect(text).toContain("- Rating 6102: insurer 9, risk group Contents, Renewal, to 2020-01-01T00:00:00. 1 table, 1 row. Expired.");
  });

  it("says that the bundle holds no rating when the cut has the Ratings kind and no rating", () => {
    const text = bundleSummary(manifest({ cut: { kinds: ["question-set", "ratings"], riskGroups: [], insurers: [] } }));
    expect(text).toContain(`## Ratings\n\n${SUMMARY_TEXT.noRatings}`);
  });

  it("has no ratings section without the Ratings kind", () => {
    expect(bundleSummary(manifest())).not.toContain("## Ratings");
  });
});
