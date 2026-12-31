import { describe, expect, it } from "vitest";
import { BLOCKED_UNITS, MANIFEST, OFFSET, RECORDS, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { buildImportPlan, IMPORT_OPERATION, NO_EDITS, PLAN_TEXT, planUnitKey, type ImportEdits, type ImportPlan } from "./import-plan";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "./mapping";
import { RATING_LIMIT_TEXT } from "../change/rating-names";
import { RATING_IMPORT_TEXT } from "./rating-import";
import { RATING_PLAN_TEXT, RATING_POST_RULE_TEXT, ratingRoute } from "./rating-plan";
import { RATING_STRIP_TEXT } from "./rating-strip";
import { ratingRecord } from "./ratings";
import { riskGroupItems } from "./risk-group-map";
import type { TargetScheme } from "./target-scheme";
import type { BundleRecord, Manifest, ManifestRating, SourceId } from "./types";

// Slice 12 Task 10b: a name warning in existing mode names the set of the target scheme.
const SET = RATING_IMPORT_TEXT.savedSet(TARGET_SCHEME_ID);

// The ratings step of the import plan, slice 12 Task 5. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 5. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", steps 1, 2, 6, and 8.
// The ratings are synthetic reads of GET /ratings/{id} for the fixture of test/import-plan.ts: scheme 501, insurers 7
// (Synth Insurer) and 9 (Calder Re), risk group 11 (Buildings). No value comes from inputs/. Every target id differs from
// its source id by OFFSET.

type Json = Record<string, unknown>;

const BATCH = "ratings-1.json";
const EXPORT_DATE = "2026-12-18T10:00:00.000Z";

function item(name: string, parameter: string | null, value: string | null, columnIndex: number): Json {
  return { name, parameter, value, columnIndex };
}

function rawRating(ratingId: number, insurerId: number, riskGroupId: number, recordType: string, fields: Json = {}): Json {
  return {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 501,
    insurerId,
    riskGroupId,
    recordType,
    effectiveFromDate: "2026-01-01T00:00:00",
    tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetRate", "Basic_11", "1.5", 1)] }] }],
    ...fields,
  };
}

// A main rating: risk group 0 and no risk group token.
const MAIN_TABLES = [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Zone", "2", 1)] }] }];

type Rating = { record: BundleRecord; entry: ManifestRating };

function recordOf(raw: Json): Rating {
  const result = ratingRecord(raw, new Set([11]), EXPORT_DATE);
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

// 6101 and 6102 are in one group: insurer 7, risk group 11. 6103 is the main rating of insurer 7. 6104 is the main
// rating of insurer 9. 6102 has ended.
const R1 = recordOf(rawRating(6101, 7, 11, "First Premium"));
const R2 = recordOf(rawRating(6102, 7, 11, "Renewal", { effectiveToDate: "2026-06-30T00:00:00" }));
const R3 = recordOf(rawRating(6103, 7, 0, "First Premium", { tables: MAIN_TABLES }));
const R4 = recordOf(rawRating(6104, 9, 0, "First Premium", { tables: MAIN_TABLES }));
const ALL = [R1, R2, R3, R4];

const key = (id: number) => planUnitKey({ kind: "rating", sourceId: id });

function bundleWith(ratings: readonly Rating[]): { manifest: Manifest; records: BundleRecord[] } {
  return {
    manifest: {
      ...MANIFEST,
      cut: { ...MANIFEST.cut, kinds: [...MANIFEST.cut.kinds, "ratings"] },
      units: [...MANIFEST.units, ...ratings.map(({ record }) => ({ ...record.unit, batch: BATCH }))],
      batches: [...MANIFEST.batches, { file: BATCH, kinds: [], unitCount: ratings.length, bytes: 1, sha256: "0", dependsOn: [] }],
      ratings: ratings.map(({ entry }) => entry),
    },
    records: [...RECORDS, ...ratings.map(({ record }) => record)],
  };
}

type Choices = (keyOf: (idKind: string, sourceId: SourceId | null) => string) => [string, MappingChoice][];

// Create Calder Re and the empty lookup Synth Flood, as RESOLVING of test/import-plan.ts. Rule 45 stays blocked, so the
// person leaves it out.
const RESOLVE: Choices = (keyOf) => [
  [keyOf("insurer", 9), { kind: "create" }],
  [keyOf("lookup", 14), { kind: "create" }],
];

// The plan of the fixture with the ratings. With a target scheme, the plan imports into that existing scheme, and the
// mapping review has its risk groups.
function planOf(ratings: readonly Rating[] = ALL, edits: Partial<ImportEdits> = {}, choices: Choices = RESOLVE, scheme?: TargetScheme): ImportPlan {
  const { manifest, records } = bundleWith(ratings);
  const target = scheme ? { ...TARGET, riskGroups: riskGroupItems(scheme) } : TARGET;
  const mappings = buildMappings(manifest, records, target);
  const keyOf = (idKind: string, sourceId: SourceId | null) => {
    const found = mappings.find((mapping) => mapping.idKind === idKind && mapping.sourceId === sourceId);
    if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
    return found.key;
  };
  return buildImportPlan({
    manifest,
    records,
    review: reviewMappings(mappings, new Map(choices(keyOf)), target),
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, ...edits },
    ...(scheme ? { targetScheme: scheme } : {}),
  });
}

const newPlan = (ratings: readonly Rating[] = ALL, edits: Partial<ImportEdits> = {}, choices: Choices = RESOLVE) => planOf(ratings, edits, choices);

const ratingsStep = (plan: ImportPlan) => plan.steps.find(({ kind }) => kind === "ratings");
const publishStep = (plan: ImportPlan) => plan.steps.find(({ kind }) => kind === "publish");
const planned = (plan: ImportPlan, id: number) => plan.ratings?.find((rating) => rating.key === key(id));

describe("buildImportPlan: the ratings step", () => {
  it("gives a ratings step after the publish step, with each rating", () => {
    const plan = newPlan();
    const step = ratingsStep(plan);
    const publish = publishStep(plan);
    expect(step).toMatchObject({ kind: "ratings", batch: BATCH, count: 4, included: true });
    expect(publish).toBeDefined();
    expect((step?.n ?? 0) > (publish?.n ?? Infinity)).toBe(true);
    expect(plan.unitSteps[key(6101)]).toEqual([step?.n]);
    expect(plan.ratings?.map(({ key: ratingKey }) => ratingKey)).toEqual([6101, 6102, 6103, 6104].map(key));
    expect(IMPORT_OPERATION.ratings).toBe("create");
  });

  it("gives no ratings step and no ratings for a bundle with no ratings", () => {
    const plan = newPlan([]);
    expect(ratingsStep(plan)).toBeUndefined();
    expect(plan.ratings).toBeUndefined();
  });

  it("makes Publish required for a rating of a risk group, with the existing text", () => {
    const plan = newPlan([R1]);
    expect(publishStep(plan)).toMatchObject({ included: true, required: PLAN_TEXT.publishRequired(["Buildings"], false) });
    expect(ratingsStep(plan)?.dependsOn).toContain(publishStep(plan)?.n);
  });

  it("makes Publish required for a main rating that names a risk group token", () => {
    const token = recordOf(rawRating(6105, 7, 0, "First Premium"));
    expect(publishStep(newPlan([token]))?.required).toBe(PLAN_TEXT.publishRequired(["Buildings"], false));
  });

  it("does not make Publish required for a main rating", () => {
    const plan = newPlan([R3, R4]);
    expect(publishStep(plan)).toMatchObject({ included: false, leftOut: { by: "off" } });
    expect(publishStep(plan)?.required).toBeUndefined();
  });

  it("marks each group of target scheme, insurer, and risk group with more than one rating", () => {
    const plan = newPlan();
    const [r1, r2, r3, r4] = [6101, 6102, 6103, 6104].map((id) => planned(plan, id));
    expect(r1?.group).toBe(r2?.group);
    expect([r1?.groupSize, r2?.groupSize, r3?.groupSize, r4?.groupSize]).toEqual([2, 2, 1, 1]);
    expect(new Set([r1?.group, r3?.group, r4?.group]).size).toBe(3);
  });

  it("leaves out a rating that the person leaves out, and counts the group without it", () => {
    const plan = newPlan(ALL, { leftOutUnits: [...BLOCKED_UNITS, key(6102)] });
    expect(ratingsStep(plan)?.count).toBe(3);
    expect(planned(plan, 6102)).toBeUndefined();
    expect(plan.leftOut).toContainEqual({ key: key(6102), label: "Rating 6102", by: "you", reason: PLAN_TEXT.you });
    expect(planned(plan, 6101)?.groupSize).toBe(1);
  });

  it("leaves out by dependency each rating when the person leaves out the insurers step", () => {
    const plan = newPlan(ALL, { leftOutSteps: ["insurers"] });
    const by = (id: number) => plan.leftOut.find(({ key: unitKey }) => unitKey === key(id))?.by;
    expect([by(6103), by(6104)]).toEqual(["dependency", "dependency"]);
    expect(plan.leftOut.find(({ key: unitKey }) => unitKey === key(6104))?.reason).toBe(PLAN_TEXT.needs("Insurer Calder Re"));
    expect(plan.ratings).toEqual([]);
    expect(ratingsStep(plan)?.included).toBe(false);
  });

  it("leaves out a rating whose insurer the person removes from the new scheme", () => {
    const plan = newPlan(ALL, {}, (keyOf) => [[keyOf("lookup", 14), { kind: "create" }]]);
    const removed = newPlan(ALL, { removedInsurers: [mappingKey("insurer", 9)] }, (keyOf) => [[keyOf("lookup", 14), { kind: "create" }]]);
    expect(plan.leftOut.map(({ key: unitKey }) => unitKey)).not.toContain(key(6104));
    expect(removed.leftOut).toContainEqual({ key: key(6104), label: "Rating 6104", by: "insurer", reason: PLAN_TEXT.insurer("Calder Re") });
  });

  it("gives each rating its marks, dates, size, and targets", () => {
    const plan = newPlan();
    expect(planned(plan, 6102)).toMatchObject({
      label: "Rating 6102",
      sourceId: 6102,
      recordType: "Renewal",
      effectiveFromDate: "2026-01-01T00:00:00",
      effectiveToDate: "2026-06-30T00:00:00",
      tables: 1,
      rows: 1,
      expired: true,
      insurer: { id: 7 + OFFSET },
      riskGroup: { pending: "Risk group Buildings" },
    });
    expect(planned(plan, 6103)).toMatchObject({ expired: false, riskGroup: { id: 0 } });
    expect(planned(plan, 6104)?.insurer).toEqual({ pending: "Insurer Calder Re" });
  });

  it("keeps the mapping of a new-scheme rating pending, not blocked, and the plan ready", () => {
    const plan = newPlan();
    expect(planned(plan, 6101)?.mapping).toEqual({ state: "pending", waitsFor: ["Scheme Synth Home", "Risk group Buildings", RATING_PLAN_TEXT.names] });
    expect(plan.blocked).toEqual([]);
    expect(plan.ready).toBe(true);
  });

  it("blocks a new-scheme rating for a check that needs no target id", () => {
    const runIndex = recordOf(rawRating(6106, 7, 0, "First Premium", { tables: [{ runIndex: 2, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [] }] }] }));
    expect(planned(newPlan([runIndex]), 6106)?.mapping).toEqual({ state: "blocked", reasons: [RATING_LIMIT_TEXT.runIndex] });
  });

  // Slice 12 Task 10: a colon is a limit of the rating file only, so it does not block the plan of a rating.
  it("does not block a new-scheme rating with a colon in a parameter", () => {
    const colon = recordOf(rawRating(6106, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town|a:b", "A", 0)], actions: [] }] }] }));
    expect(planned(newPlan([colon]), 6106)?.mapping.state).toBe("pending");
  });
});

describe("buildImportPlan: the ratings step of an existing scheme", () => {
  const existing = (ratings: readonly Rating[], choices: Choices = () => []) => planOf(ratings, {}, choices, TARGET_SCHEME);

  it("gives the mapped body with the target ids, and no Publish", () => {
    const plan = existing([R1]);
    expect(publishStep(plan)).toBeUndefined();
    expect(ratingsStep(plan)).toMatchObject({ included: true, count: 1 });
    expect(planned(plan, 6101)?.mapping).toEqual({
      state: "mapped",
      body: {
        schemeId: TARGET_SCHEME.schemeId,
        insurerId: 7 + OFFSET,
        riskGroupId: 11 + OFFSET,
        recordType: "First Premium",
        effectiveFromDate: "2026-01-01T00:00:00",
        tables: [{ rows: [{ conditions: [{ name: "Answer", parameter: "Town", value: "A", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: `Basic_${11 + OFFSET}`, value: "1.5", columnIndex: 1 }] }] }],
      },
    });
    expect(planned(plan, 6101)?.riskGroup).toEqual({ id: 11 + OFFSET });
  });

  // Slice 12 Task 10d: a name that the saved set does not hold makes its table historic. The post strips the table. With
  // no table left, Assist does not post the rating, and the rating file keeps each table (review item 1). The person's
  // Keep, kept in the edits, sends the rating to the rating files too.
  it("does not post a First Premium rating whose only table refers to a name that the saved set of the target does not hold", () => {
    const roof = recordOf(rawRating(6107, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Roof", "A", 0)], actions: [] }] }] }));
    const rating = planned(existing([roof]), 6107);
    expect(rating?.mapping).toMatchObject({ state: "mapped", strip: { tables: [{ table: 1, names: ["Roof"] }], blocks: [RATING_STRIP_TEXT.noTable] } });
    expect(rating?.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.noTable });
    const kept = planned(planOf([roof], { keptRatings: [key(6107)] }, () => [], TARGET_SCHEME), 6107);
    expect(kept?.kept).toBe(true);
    expect(kept?.mapping).toMatchObject({ state: "mapped", warnings: [RATING_IMPORT_TEXT.missingQuestion("Roof", SET)] });
    expect(kept?.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.kept });
  });

  // Slice 12 Part B Task 21: the person takes the file and uploads it, in place of the post.
  it("sends a rating to the rating files when the person chose the file, also in a new scheme", () => {
    const rating = planned(planOf([R1], { fileRatings: [key(6101)] }, () => [], TARGET_SCHEME), 6101);
    expect(rating).toMatchObject({ asFile: true, post: { post: false, reason: RATING_POST_RULE_TEXT.asFile } });
    expect(ratingRoute(rating!)).toEqual({ route: "files", reason: RATING_POST_RULE_TEXT.asFile });
    const fresh = planned(planOf([R1], { fileRatings: [key(6101)] }), 6101);
    expect(fresh?.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.asFile });
    expect(planned(existing([R1]), 6101)?.post).toEqual({ post: true });
  });

  it("blocks a rating whose insurer is not on the target scheme", () => {
    const plan = existing([R4], (keyOf) => [[keyOf("insurer", 9), { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]);
    expect(planned(plan, 6104)?.mapping).toEqual({ state: "blocked", reasons: [RATING_IMPORT_TEXT.insurer(50 + OFFSET)] });
  });

  it("blocks a rating whose insurer the import creates, because a created insurer never joins an existing scheme", () => {
    // Endorsement 22 is under insurer 9, so the plan creates insurer 9 for it (slice 10, R12).
    const plan = existing([R4], (keyOf) => [[keyOf("insurer", 9), { kind: "create" }]]);
    expect(planned(plan, 6104)?.mapping).toEqual({ state: "blocked", reasons: [RATING_PLAN_TEXT.newInsurer("Calder Re")] });
  });

  // Review R1: a temporary id stands in for lookup 14, which the import creates. No reason may show it.
  const withLookup = (conditions: Json[], actions: Json[] = []) => {
    const record = recordOf(rawRating(6109, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions, actions }] }] }));
    return planned(existing([record], (keyOf) => [[keyOf("lookup", 14), { kind: "create" }]]), 6109)?.mapping;
  };
  it.each([
    ["an unknown name", [item("DATALOOKUP_ID_14", "Town", "A", 0)], [], RATING_IMPORT_TEXT.unknownName("DATALOOKUP_ID_14")],
    ["a missing question", [item("Answer", "DATALOOKUP_ID_14", "A", 0)], [], RATING_IMPORT_TEXT.missingQuestion("DATALOOKUP_ID_14", SET)],
  ])("shows the source text, not the temporary id, in the reason for %s", (_kind, conditions, actions, reason) => {
    const mapping = withLookup(conditions, actions);
    // The import creates lookup 14, so the rating is pending, with the warning.
    expect(mapping?.state).toBe("pending");
    expect(mapping?.state === "pending" && mapping.warnings).toContain(reason);
    expect(JSON.stringify(mapping)).not.toMatch(/[0-9]{10}/);
  });

  it("keeps the mapping pending when the import creates a lookup that the rating names", () => {
    const lookup = recordOf(
      rawRating(6108, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetRateFromLookup", "Town|14[Rate]", "1", 1)] }] }] }),
    );
    const plan = existing([lookup], (keyOf) => [[keyOf("lookup", 14), { kind: "create" }]]);
    expect(planned(plan, 6108)?.mapping).toEqual({ state: "pending", waitsFor: ["Lookup Synth Flood"] });
  });
});

// Slice 12 Task 6: the live ratings of the target scheme. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 6. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Import plan", step 7.
describe("buildImportPlan: the live ratings of the target", () => {
  const existing = (ratings: readonly Rating[], scheme: TargetScheme) => planOf(ratings, {}, () => [], scheme);
  const targetCheck = (plan: ImportPlan) => plan.checks.find(({ id }) => id === "import:target-ratings");
  const LIVE = [
    { id: 9101, insurerId: 7 + OFFSET, riskGroupId: 11 + OFFSET, recordType: "First Premium" },
    { id: 9105, insurerId: 7 + OFFSET, riskGroupId: 11 + OFFSET, recordType: "Renewal" },
    { id: 9110, insurerId: 7 + OFFSET, riskGroupId: 0, recordType: "First Premium" },
  ];

  it("names the live target rating that a post would replace, with each live rating of the group", () => {
    const plan = existing([R1, R3], { ...TARGET_SCHEME, ratings: { ok: true, list: LIVE } });
    expect(planned(plan, 6101)?.target).toEqual({ state: "read", live: [LIVE[1], LIVE[0]], replaces: LIVE[1] });
    expect(planned(plan, 6103)?.target).toEqual({ state: "read", live: [LIVE[2]], replaces: LIVE[2] });
    expect(targetCheck(plan)).toMatchObject({ level: "warn", state: "passed" });
  });

  it("gives none when the group has no live rating", () => {
    expect(planned(existing([R1], TARGET_SCHEME), 6101)?.target).toEqual({ state: "read", live: [] });
  });

  it("shows a warning on the step when the read of the target ratings failed, and does not block the plan", () => {
    const reason = "Assist could not read the ratings of scheme 1501 on the target.";
    const plan = existing([R1], { ...TARGET_SCHEME, ratings: { ok: false, reason } });
    expect(planned(plan, 6101)?.target).toEqual({ state: "unread", reason });
    expect(ratingsStep(plan)?.notes).toContain(RATING_PLAN_TEXT.unreadNote(reason));
    expect(targetCheck(plan)).toMatchObject({ level: "warn", state: "failed", findings: [{ target: key(6101), message: RATING_PLAN_TEXT.unreadNote(reason) }] });
    expect(plan.issues).toEqual([]);
    expect(planned(plan, 6101)?.mapping.state).toBe("mapped");
  });

  it("reads no target rating for a new scheme: each group is new", () => {
    const plan = newPlan();
    expect(plan.ratings?.map(({ target }) => target)).toEqual([{ state: "new" }, { state: "new" }, { state: "new" }, { state: "new" }]);
    expect(targetCheck(plan)).toMatchObject({ state: "passed" });
    expect(ratingsStep(plan)?.notes).toBeUndefined();
  });

  it("maps a rating that names a charge or a modifier of the saved set", () => {
    const charge = recordOf(
      rawRating(6110, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town_Excess", "A", 0)], actions: [item("SetValue", "NoClaims", "2", 1)] }] }] }),
    );
    const scheme = { ...TARGET_SCHEME, ratingNames: [...(TARGET_SCHEME.ratingNames ?? []), "Town_Excess", "NoClaims"] };
    expect(planned(existing([charge], scheme), 6110)?.mapping.state).toBe("mapped");
    // Slice 12 Task 10d: without the charge and the modifier, the only table is historic.
    expect(planned(existing([charge], TARGET_SCHEME), 6110)?.mapping).toMatchObject({ state: "mapped", strip: { tables: [{ table: 1, names: ["Town_Excess", "NoClaims"] }] } });
  });
});

// Slice 12 Task 10h: the proposal shows a warning for a number in a rating item that equals a source risk group id and
// has no slot.
describe("buildImportPlan: a risk group id with no slot", () => {
  it("gives the warning on the mapped rating", () => {
    const odd = recordOf(
      rawRating(6111, 7, 0, "First Premium", { tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Zone", "Group 11", 1)] }] }] }),
    );
    const scheme = { ...TARGET_SCHEME, ratingNames: [...(TARGET_SCHEME.ratingNames ?? []), "Zone"] };
    const rating = planned(planOf([odd], {}, () => [], scheme), 6111);
    expect(rating?.mapping).toMatchObject({ state: "mapped", warnings: [RATING_IMPORT_TEXT.unmappedRiskGroupId(1, 1, 2, 11)] });
  });

  it("gives the warning with the strip too, so the proposal shows it for a rating with a historic table", () => {
    const odd = recordOf(
      rawRating(6112, 7, 0, "First Premium", {
        tables: [
          { runIndex: 0, rows: [{ conditions: [item("Answer", "Roof", "A", 0)], actions: [] }] },
          { runIndex: 1, rows: [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Zone", "Group 11", 1)] }] },
        ],
      }),
    );
    const rating = planned(planOf([odd], {}, () => [], TARGET_SCHEME), 6112);
    expect(rating?.mapping).toMatchObject({ state: "mapped", strip: { tables: [{ table: 1, names: ["Roof"] }], warnings: [RATING_IMPORT_TEXT.unmappedRiskGroupId(2, 1, 2, 11)] } });
  });
});
