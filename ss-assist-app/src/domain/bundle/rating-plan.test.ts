import { describe, expect, it } from "vitest";
import { RATING_IMPORT_TEXT } from "./rating-import";
import { RATING_STRIP_TEXT } from "./rating-strip";
import { RATING_CSV_TEXT } from "./rating-csv";
import { fileReasonsOf, isFirstPremium, planRatings, RATING_PLAN_TEXT, RATING_POST_RULE_TEXT, rateNames, ratingRoute, ratingRouteCounts, ratingTargets, stripApplies, type RatingPlanInput } from "./rating-plan";
import { ratingRecord } from "./ratings";
import type { Resolve } from "./remap";
import { parseRatingRead } from "../change/rating-names";
import type { LiveContent, TargetRating, TargetScheme } from "./target-scheme";
import type { BundleRecord, ManifestRating } from "./types";

// The ratings of the import plan, slice 12 Task 5. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 5.
// Synthetic reads of GET /ratings/{id}: scheme 101, insurers 5 and 6, risk group 9501. Each target id is the source
// id + 10000. No value comes from inputs/.

type Json = Record<string, unknown>;

function rating(ratingId: number, insurerId: number, riskGroupId: number): { record: BundleRecord; entry: ManifestRating } {
  const raw: Json = {
    ratingId,
    isMainRiskGroup: riskGroupId === 0,
    schemeId: 101,
    insurerId,
    riskGroupId,
    recordType: "First Premium",
    tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Years", value: "3", columnIndex: 0 }], actions: [] }] }],
  };
  const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

const resolve: Resolve = (idKind, sourceId) => (typeof sourceId === "number" ? sourceId + 10000 : undefined);

function input(ratings: { record: BundleRecord; entry: ManifestRating }[], fields: Partial<RatingPlanInput> = {}): RatingPlanInput {
  return {
    records: ratings.map(({ record }) => ({ key: `r${String(record.unit.sourceId)}`, label: `Rating ${String(record.unit.sourceId)}`, record })),
    entries: ratings.map(({ entry }) => entry),
    resolve,
    pending: () => undefined,
    targetInsurers: new Set([10005, 10006]),
    targetNames: ["Years"],
    targetRatings: { live: [] },
    questionNames: {},
    ...fields,
  };
}

describe("planRatings", () => {
  it("groups the ratings by their target ids, so two source insurers with one target are one group", () => {
    const sameTarget: Resolve = (idKind, sourceId) => (idKind === "insurer" ? 10005 : resolve(idKind, sourceId));
    const plan = planRatings(input([rating(1, 5, 9501), rating(2, 6, 9501), rating(3, 5, 0)], { resolve: sameTarget }));
    expect(plan.map(({ groupSize }) => groupSize)).toEqual([2, 2, 1]);
    expect(plan[0].group).toBe(plan[1].group);
  });

  it("gives the mapped body when each id has a target and the names are known", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)]));
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.mapping.state === "mapped" && [planned.mapping.body.schemeId, planned.mapping.body.insurerId, planned.mapping.body.riskGroupId]).toEqual([10101, 10005, 19501]);
    expect([planned.insurer, planned.riskGroup]).toEqual([{ id: 10005 }, { id: 19501 }]);
  });

  it("keeps the mapping pending when the import creates an id, and names what it waits for", () => {
    const later: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([rating(1, 5, 9501)], { resolve: later, pending: (idKind) => (idKind === "risk-group" ? "Risk group Buildings" : undefined) }));
    expect(planned.mapping).toEqual({ state: "pending", waitsFor: ["Risk group Buildings"] });
    expect(planned.riskGroup).toEqual({ pending: "Risk group Buildings" });
  });

  it("blocks a rating with an id that has no target and that the import does not create", () => {
    const none: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([rating(1, 5, 9501)], { resolve: none }));
    expect(planned.mapping.state).toBe("blocked");
    expect(planned.riskGroup).toEqual({ missing: true });
  });

  it("gives the rate names of a risk group", () => {
    expect(rateNames([7])).toEqual(["Basic_7", "Net_7", "Commission_7", "CommissionFromInsurer_7"]);
  });
});

// Slice 12 Task 6: the live ratings of the target group of each rating. Plan: docs/specs/doing/slice-12-ratings-plan.md,
// Task 6. A post deletes the newest live rating of the same scheme, insurer, and risk group (spec, Core facts 4 and 5).
describe("planRatings: the live ratings of the target group", () => {
  const live = (id: number, insurerId: number, riskGroupId: number, recordType: string): TargetRating => ({ id, insurerId, riskGroupId, recordType });
  const LIVE = [live(40, 10005, 19501, "Renewal"), live(45, 10005, 19501, "First Premium"), live(50, 10006, 19501, "First Premium"), live(60, 10005, 0, "Renewal")];

  it("gives the live ratings of the group, newest first, and the rating that a post would replace", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)], { targetRatings: { live: LIVE } }));
    expect(planned.target).toEqual({ state: "read", live: [LIVE[1], LIVE[0]], replaces: LIVE[1] });
  });

  it("gives no rating to replace when the group has no live rating", () => {
    const [planned] = planRatings(input([rating(1, 6, 0)], { targetRatings: { live: LIVE } }));
    expect(planned.target).toEqual({ state: "read", live: [] });
  });

  it("marks the group unread, with the reason, when Assist could not read the live ratings", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)], { targetRatings: { unread: "The read failed." } }));
    expect(planned.target).toEqual({ state: "unread", reason: "The read failed." });
  });

  it("marks the group new when the import creates the scheme or the risk group", () => {
    const newScheme: Resolve = (idKind, sourceId) => (idKind === "scheme" ? undefined : resolve(idKind, sourceId));
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const pending = () => "New item";
    expect(planRatings(input([rating(1, 5, 9501)], { resolve: newScheme, pending, targetRatings: { unread: "x" } }))[0].target).toEqual({ state: "new" });
    expect(planRatings(input([rating(1, 5, 9501)], { resolve: newGroup, pending, targetRatings: { live: LIVE } }))[0].target).toEqual({ state: "new" });
  });

  it("marks the group unread when an id of the group has no target", () => {
    const none: Resolve = (idKind, sourceId) => (idKind === "insurer" ? undefined : resolve(idKind, sourceId));
    expect(planRatings(input([rating(1, 5, 9501)], { resolve: none, targetRatings: { live: LIVE } }))[0].target).toEqual({ state: "unread", reason: RATING_PLAN_TEXT.noGroup });
  });
});

describe("ratingTargets", () => {
  const scheme: TargetScheme = {
    schemeId: 10101,
    name: "Synth",
    insurers: [10005],
    published: ["Years"],
    saved: ["Years"],
    ratingNames: ["Years", "Years_Excess", "Years_Load", "Basic_19501", "NoClaims"],
    riskGroups: [{ id: 19501, name: "Buildings" }],
    rules: [],
    endorsements: [],
    templates: [],
    ratings: { ok: true, list: [{ id: 40, insurerId: 10005, riskGroupId: 19501, recordType: "Renewal" }] },
  };

  it("gives the names that the post accepts, the charge and modifier names included, and the live ratings of an existing scheme", () => {
    expect(ratingTargets({ existing: scheme })).toEqual({ targetInsurers: new Set([10005]), targetNames: scheme.ratingNames, targetRatings: { live: scheme.ratings.ok ? scheme.ratings.list : [] } });
  });

  it("gives no names when the existing scheme has no saved set", () => {
    expect(ratingTargets({ existing: { ...scheme, ratingNames: null } }).targetNames).toEqual([]);
  });

  it("marks the live ratings unread when the read of an existing scheme failed or did not run", () => {
    expect(ratingTargets({ existing: { ...scheme, ratings: { ok: false, reason: "The read failed." } } }).targetRatings).toEqual({ unread: "The read failed." });
    expect(ratingTargets({ existing: undefined }).targetRatings).toEqual({ unread: RATING_PLAN_TEXT.ratingsNotRead });
    expect(ratingTargets({ later: [10005] }).targetRatings).toEqual({ unread: RATING_PLAN_TEXT.ratingsNotRead });
    expect(ratingTargets({ later: [10005], ratings: { ok: true, list: [] } }).targetRatings).toEqual({ live: [] });
  });

  it("gives the live ratings of a scheme that an earlier run created, and claims no name of its set", () => {
    const list = [{ id: 40, insurerId: 10005, riskGroupId: 19501, recordType: "First Premium" }];
    expect(ratingTargets({ later: [10005], ratings: { ok: true, list } })).toEqual({ targetInsurers: new Set([10005]), targetRatings: { live: list }, isContinued: true });
    expect(ratingTargets({ later: [10005], ratings: { ok: false, reason: "The read failed." } }).targetRatings).toEqual({ unread: "The read failed." });
    expect(ratingTargets({ later: undefined, ratings: undefined }).targetRatings).toEqual({ unread: RATING_PLAN_TEXT.ratingsNotRead });
  });

  it("does not claim that a scheme of the import map has no rating before a batch is done", () => {
    const insurers = new Set([10005]);
    expect(ratingTargets({ insurers, inScheme: { ratings: undefined } }).targetRatings).toEqual({ unread: RATING_PLAN_TEXT.ratingsNotRead });
    expect(ratingTargets({ insurers, inScheme: { ratings: { ok: false, reason: "The read failed." } } }).targetRatings).toEqual({ unread: "The read failed." });
    expect(ratingTargets({ insurers, inScheme: { ratings: { ok: true, list: [] } } })).toEqual({ targetInsurers: insurers, targetRatings: { live: [] }, isContinued: true });
  });

  it("gives no live rating for a new scheme", () => {
    expect(ratingTargets({ insurers: new Set([10005]) }).targetRatings).toEqual({ live: [] });
  });
});

// Slice 12 Task 10: the First Premium post rule (spec, "Part A, The post"). Until R21, Core's post deletes the newest
// live rating of the same scheme, insurer, and risk group, of any record type (RA/BLL/RatingsService.cs:35, :55-58,
// RA/DAL/RatingsDb.cs:340-345). So the plan posts a First Premium rating only when no rating that the import needs can
// be deleted.
describe("planRatings: the First Premium post rule", () => {
  const typed = (ratingId: number, insurerId: number, riskGroupId: number, recordType: string) => {
    const raw: Json = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 101,
      insurerId,
      riskGroupId,
      recordType,
      tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Years", value: "3", columnIndex: 0 }], actions: [] }] }],
    };
    const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };
  const live = (id: number, insurerId: number, riskGroupId: number, recordType: string): TargetRating => ({ id, insurerId, riskGroupId, recordType });

  it("posts a mapped First Premium rating whose group has no live rating", () => {
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")]));
    expect(planned.post).toEqual({ post: true });
  });

  it("reads the enum name FirstPremium of a read as a First Premium rating", () => {
    expect(isFirstPremium("FirstPremium")).toBe(true);
    expect(isFirstPremium("First Premium")).toBe(true);
    expect(isFirstPremium("Renewal")).toBe(false);
    expect(isFirstPremium("All")).toBe(false);
    expect(planRatings(input([typed(1, 5, 9501, "FirstPremium")]))[0].post).toEqual({ post: true });
  });

  it("posts a rating whose group is new, while its mapping is pending", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")], { resolve: newGroup, pending: () => "Risk group Buildings" }));
    expect(planned.target).toEqual({ state: "new" });
    expect(planned.post).toEqual({ post: true });
  });

  it("posts a rating whose newest live rating of the group is a First Premium rating", () => {
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")], { targetRatings: { live: [live(40, 10005, 19501, "Renewal"), live(45, 10005, 19501, "FirstPremium")] } }));
    expect(planned.post).toEqual({ post: true });
  });

  it("does not post a rating whose newest live rating of the group is of another record type", () => {
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")], { targetRatings: { live: [live(45, 10005, 19501, "First Premium"), live(50, 10005, 19501, "Renewal")] } }));
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.newestOther(50, "Renewal") });
  });

  it("lets the person choose the post over the newest live rating of a continued import only, and only when Assist could compare it", () => {
    const read = parseRatingRead({ ratingId: 50, isMainRiskGroup: false, schemeId: 10101, insurerId: 10005, riskGroupId: 19501, recordType: "First Premium", tables: [] });
    if (read === undefined) throw new Error("Assist cannot read the rating.");
    const newest = { ...live(50, 10005, 19501, "First Premium"), read };
    const planned = (own: readonly LiveContent[], more: Partial<RatingPlanInput> = {}) => planRatings(input([typed(1, 5, 9501, "First Premium")], { targetRatings: { live: own }, isContinued: true, postsOver: () => true, ...more }))[0];
    expect(planned([newest], { postsOver: () => false }).post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.otherContent });
    expect(planned([newest]).post).toEqual({ post: true });
    expect(planned([newest, live(45, 10005, 19501, "First Premium")]).post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.notOfImport(45) });
    expect(planned([live(50, 10005, 19501, "First Premium")]).post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.notOfImport(50) });
    // A rating that the import map names is on the target already, so there is no choice.
    expect(planned([newest], { postedId: () => 50, postedFor: () => 1 })).toMatchObject({ posted: 50 });
    expect(planned([newest], { postedId: () => 50, postedFor: () => 1 }).otherContent).toBeUndefined();
  });

  it("never posts to an unread group", () => {
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")], { targetRatings: { unread: "The read failed." } }));
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.unread });
  });

  it.each(["Adjustment", "Renewal"])("never posts a rating of record type %s", (recordType) => {
    const [planned] = planRatings(input([typed(1, 5, 9501, recordType)]));
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.recordType(recordType) });
  });

  it("does not post a blocked rating", () => {
    const none: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([typed(1, 5, 9501, "First Premium")], { resolve: none }));
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.blocked });
  });

  it("posts neither First Premium rating of a group that has two, and still posts the First Premium rating of another group", () => {
    const plan = planRatings(input([typed(1, 5, 9501, "First Premium"), typed(2, 5, 9501, "First Premium"), typed(3, 5, 9501, "Renewal"), typed(4, 6, 9501, "First Premium")]));
    expect(plan.map(({ post }) => post)).toEqual([
      { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) },
      { post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) },
      { post: false, reason: RATING_POST_RULE_TEXT.recordType("Renewal") },
      { post: true },
    ]);
  });

  it("counts two source insurers with one target insurer as one group", () => {
    const sameTarget: Resolve = (idKind, sourceId) => (idKind === "insurer" ? 10005 : resolve(idKind, sourceId));
    const plan = planRatings(input([typed(1, 5, 9501, "First Premium"), typed(2, 6, 9501, "First Premium")], { resolve: sameTarget }));
    expect(plan.map(({ post }) => post.post)).toEqual([false, false]);
  });

  it("counts a First Premium rating of the same group in a batch that is not loaded, from the manifest", () => {
    const other = typed(2, 5, 9501, "First Premium");
    const [planned] = planRatings({ ...input([typed(1, 5, 9501, "First Premium")]), entries: [typed(1, 5, 9501, "First Premium").entry, other.entry] });
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
  });

  it("does not count a First Premium rating that the person left out", () => {
    const other = typed(2, 5, 9501, "First Premium");
    const [planned] = planRatings({ ...input([typed(1, 5, 9501, "First Premium")]), entries: [typed(1, 5, 9501, "First Premium").entry, other.entry], leftOut: (sourceId) => sourceId === 2 });
    expect(planned.post).toEqual({ post: true });
  });

  // Review O1: two source groups with one target group, with their First Premium ratings in different batches.
  it("counts a First Premium rating of another source group with the same target group in a batch that is not loaded", () => {
    const sameTarget: Resolve = (idKind, sourceId) => (idKind === "insurer" ? 10005 : resolve(idKind, sourceId));
    const other = typed(2, 6, 9501, "First Premium");
    const [planned] = planRatings({ ...input([typed(1, 5, 9501, "First Premium")], { resolve: sameTarget }), entries: [typed(1, 5, 9501, "First Premium").entry, other.entry] });
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
  });

  it("fails closed when the target group of a First Premium rating in another batch is not known", () => {
    const unknown: Resolve = (idKind, sourceId) => (idKind === "insurer" && sourceId === 6 ? undefined : resolve(idKind, sourceId));
    const other = typed(2, 6, 9501, "First Premium");
    const [planned] = planRatings({ ...input([typed(1, 5, 9501, "First Premium")], { resolve: unknown }), entries: [typed(1, 5, 9501, "First Premium").entry, other.entry] });
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.unknownGroup });
  });

  it("counts a First Premium rating of an insurer that the import creates as another group", () => {
    const created: Resolve = (idKind, sourceId) => (idKind === "insurer" && sourceId === 6 ? undefined : resolve(idKind, sourceId));
    const other = typed(2, 6, 9501, "First Premium");
    const pending = (idKind: string, sourceId: unknown) => (idKind === "insurer" && sourceId === 6 ? "Insurer Calder Re" : undefined);
    const [planned] = planRatings({ ...input([typed(1, 5, 9501, "First Premium")], { resolve: created, pending }), entries: [typed(1, 5, 9501, "First Premium").entry, other.entry] });
    expect(planned.post).toEqual({ post: true });
  });
});

// Core's source checks these names (RA/BLL/RatingsService.cs:83-158). Slice 12 Task 10d (Nic and Ben, 2026-12-21): for a
// First Premium rating, a name that the target set does not hold makes its table historic, and the post strips the table
// (rating-strip.ts). An item name that is not in Core's enums blocks the post. A rating of another record type, and a
// pending rating, keep the name warnings.
describe("planRatings: the name warnings", () => {
  const custom = (ratingId: number, insurerId: number, riskGroupId: number, recordType: string, action: { name: string; parameter: string }) => {
    const raw: Json = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 101,
      insurerId,
      riskGroupId,
      recordType,
      tables: [
        {
          runIndex: 0,
          rows: [{ conditions: [{ name: "Answer", parameter: "Years", value: "3", columnIndex: 0 }], actions: [{ ...action, value: "1", columnIndex: 1 }] }],
        },
      ],
    };
    const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };
  const unknownName = { name: "SynthCustomAction", parameter: "Years" };
  const systemName = { name: "SetValue", parameter: "SynthSystemCount" };

  it("keeps a First Premium rating with an item name that is not in Core's enums mapped, and does not post it", () => {
    const [planned] = planRatings(input([custom(1, 5, 9501, "First Premium", unknownName)]));
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.mapping.state === "mapped" && planned.mapping.body.insurerId).toBe(10005);
    // The mapping keeps each warning of the bundle body. The strip gives the warnings of the post body.
    expect(planned.mapping.state === "mapped" && planned.mapping.warnings).toEqual([RATING_IMPORT_TEXT.unknownName("SynthCustomAction")]);
    expect(planned.mapping.state === "mapped" && planned.mapping.strip?.warnings).toEqual([]);
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.unknownName("SynthCustomAction") });
    expect(ratingRoute(planned)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.unknownName("SynthCustomAction") });
  });

  it("keeps the name warnings of a rating of another record type", () => {
    const [unknown, missing] = planRatings(input([custom(1, 5, 9501, "Renewal", unknownName), custom(2, 6, 9501, "Renewal", systemName)]));
    expect(unknown.mapping.state === "mapped" && unknown.mapping.warnings).toEqual([RATING_IMPORT_TEXT.unknownName("SynthCustomAction")]);
    expect(missing.mapping.state === "mapped" && missing.mapping.warnings).toEqual([RATING_IMPORT_TEXT.missingQuestion("SynthSystemCount")]);
  });

  // Review item 1: no table left blocks the post only. The rating file keeps each table.
  it("does not post a First Premium rating whose only table has a name that the target set does not hold, and puts it in the files", () => {
    const [planned] = planRatings(input([custom(1, 5, 9501, "First Premium", systemName)]));
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.mapping.state === "mapped" && planned.mapping.strip?.tables).toEqual([{ table: 1, names: ["SynthSystemCount"] }]);
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.noTable });
    expect(ratingRoute(planned)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.noTable });
  });

  it("keeps the warning of a rating that is pending", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([custom(1, 5, 9501, "First Premium", systemName)], { resolve: newGroup, pending: () => "Risk group Buildings" }));
    expect(planned.mapping).toMatchObject({ state: "pending", waitsFor: ["Risk group Buildings"], warnings: [RATING_IMPORT_TEXT.missingQuestion("SynthSystemCount")] });
    // Review item 2: the proposal shows the strip of a pending rating too.
    expect(planned.mapping.state === "pending" && planned.mapping.strip?.tables).toEqual([{ table: 1, names: ["SynthSystemCount"] }]);
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.noTable });
  });

  it("gives no warning when each name is known", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)]));
    expect(planned.mapping.state === "mapped" && planned.mapping.warnings).toBeUndefined();
  });

  it("blocks a rating whose insurer is not on the target scheme, also with a name that gives a warning", () => {
    const [planned] = planRatings(input([custom(1, 5, 9501, "First Premium", unknownName)], { targetInsurers: new Set([10006]) }));
    expect(planned.mapping).toEqual({ state: "blocked", reasons: [RATING_IMPORT_TEXT.insurer(10005)] });
    expect(planned.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.blocked });
  });
});

// Slice 12 Task 10b: each rating has one route: the post, a rating file, or not moved (spec, "What the build found",
// "Review of a ratings-only import").
describe("planRatings: the route of each rating", () => {
  const withItems = (ratingId: number, riskGroupId: number, recordType: string, conditions: Json[], actions: Json[]) => {
    const raw: Json = { ratingId, isMainRiskGroup: riskGroupId === 0, schemeId: 101, insurerId: 5, riskGroupId, recordType, tables: [{ runIndex: 0, rows: [{ conditions, actions }] }] };
    const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };
  const years = { name: "Answer", parameter: "Years", value: "3", columnIndex: 0 };
  const emptyValue = { name: "SetValue", parameter: "Years", value: "", columnIndex: 1 };
  const ranged = { ...years, rangeMin: 1, rangeMax: 5 };
  const reserved = { name: "SetValue", parameter: "Commission_9501_IndexLevel0", value: "1", columnIndex: 1 };
  const tablesOfRoute = (ratingId: number, tables: { conditions: Json[]; actions: Json[] }[][]) => {
    const raw: Json = { ratingId, isMainRiskGroup: false, schemeId: 101, insurerId: 5, riskGroupId: 9501, recordType: "First Premium", tables: tables.map((rows, runIndex) => ({ runIndex, rows })) };
    const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };

  // Task 10c: an empty item gives a warning only. Core decides at the post.
  it("maps a rating with an empty value with a warning, and posts a First Premium rating with one", () => {
    const plan = planRatings(input([withItems(1, 9501, "First Premium", [years], [emptyValue]), withItems(2, 0, "Renewal", [years], [emptyValue])]));
    expect(plan.map(({ mapping }) => mapping.state)).toEqual(["mapped", "mapped"]);
    expect(plan.map(({ mapping }) => mapping.state === "mapped" && mapping.warnings)).toEqual([[RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)], [RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)]]);
    expect(plan[0].post).toEqual({ post: true });
    expect(ratingRoute(plan[0])).toEqual({ route: "post" });
    expect(ratingRoute(plan[1])).toEqual({ route: "files", reason: RATING_POST_RULE_TEXT.recordType("Renewal") });
    expect(ratingRouteCounts(plan)).toEqual({ post: 1, files: 1, notMoved: 0, blocked: 0, pending: 0 });
  });

  it("posts a First Premium rating with an empty value and a range condition, which no rating file can hold", () => {
    const [planned] = planRatings(input([withItems(1, 9501, "First Premium", [ranged], [emptyValue])]));
    expect(planned.mapping.state === "mapped" && planned.mapping.warnings).toEqual([RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)]);
    expect(ratingRoute(planned)).toEqual({ route: "post" });
  });

  // Task 10d: Core refuses a reserved name at the post. The name is not historic, so Assist does not strip its table.
  it("does not post a First Premium rating with a reserved name, and puts it in the rating files with no name warning", () => {
    const [planned] = planRatings(input([withItems(1, 9501, "First Premium", [years], [reserved])], { targetNames: ["Years", ...rateNames([19501])] }));
    expect(planned.mapping.state === "mapped" && planned.mapping.warnings).toBeUndefined();
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0") });
    expect(ratingRoute(planned)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0") });
  });

  // Nic, 2026-12-21: the person can strip a table with a reserved name. See R23.
  it("posts a First Premium rating after the person strips its table with a reserved name", () => {
    const [planned] = planRatings(
      input([withItems(1, 9501, "First Premium", [years], [reserved])], { targetNames: ["Years", ...rateNames([19501])], indexStrips: (key, table) => key === "r1" && table === 1 }),
    );
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.noTable });
    const twoTables = tablesOfRoute(1, [[{ conditions: [years], actions: [] }], [{ conditions: [years], actions: [reserved] }]]);
    const [stripped] = planRatings(input([twoTables], { targetNames: ["Years", ...rateNames([19501])], indexStrips: (key, table) => key === "r1" && table === 2 }));
    expect(stripped.mapping.state === "mapped" && stripped.mapping.strip?.indexTables).toEqual([{ table: 2, names: ["Commission_19501_IndexLevel0"], stripped: true }]);
    expect(stripped.mapping.state === "mapped" && stripped.mapping.strip?.body.tables).toHaveLength(1);
    expect(stripped.post).toEqual({ post: true });
  });

  // Task 10f: Nic, 2026-12-21: the person can strip a table with a name that Core does not know, as for an IndexLevel name.
  it("posts a First Premium rating after the person strips its table with an unknown name", () => {
    const flag = { name: "SynthFlag", parameter: null, value: "Yes", columnIndex: 0 };
    const twoTables = tablesOfRoute(1, [[{ conditions: [years], actions: [] }], [{ conditions: [flag], actions: [] }]]);
    const names = ["Years", ...rateNames([19501])];
    const [byDefault] = planRatings(input([twoTables], { targetNames: names }));
    expect(byDefault.mapping.state === "mapped" && byDefault.mapping.strip?.unknownTables).toEqual([{ table: 2, names: ["SynthFlag"], stripped: false }]);
    expect(byDefault.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.unknownName("SynthFlag") });
    const [stripped] = planRatings(input([twoTables], { targetNames: names, indexStrips: (key, table) => key === "r1" && table === 2 }));
    expect(stripped.mapping.state === "mapped" && stripped.mapping.strip?.unknownTables).toEqual([{ table: 2, names: ["SynthFlag"], stripped: true }]);
    expect(stripped.mapping.state === "mapped" && stripped.mapping.strip?.body.tables).toHaveLength(1);
    expect(stripped.post).toEqual({ post: true });
  });

  it("gives the route not moved to a First Premium rating with a reserved name that a rating file cannot hold", () => {
    const [planned] = planRatings(input([withItems(1, 9501, "First Premium", [ranged], [reserved])], { targetNames: ["Years", ...rateNames([19501])] }));
    expect(ratingRoute(planned)).toMatchObject({ route: "not moved" });
  });

  it("counts a First Premium rating with an empty item in its group, so neither First Premium rating of the group is posted", () => {
    const plan = planRatings(input([withItems(1, 9501, "First Premium", [years], [emptyValue]), withItems(2, 9501, "First Premium", [years], [])]));
    expect(plan[0].post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
    expect(plan[1].post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
  });

  it("gives the route not moved to a mapped rating that the import does not post and that a rating file cannot hold", () => {
    const plan = planRatings(
      input([
        withItems(1, 9501, "First Premium", [years], []),
        withItems(2, 0, "Renewal", [years], []),
        withItems(3, 9501, "Adjustment", [ranged], []),
        withItems(4, 0, "Renewal", [ranged], []),
      ]),
    );
    expect(plan.map((rating) => ratingRoute(rating).route)).toEqual(["post", "files", "not moved", "not moved"]);
    const notMoved = ratingRoute(plan[2]);
    expect(notMoved.route === "not moved" && notMoved.reasons).toContain(RATING_POST_RULE_TEXT.recordType("Adjustment"));
    expect(ratingRouteCounts(plan)).toEqual({ post: 1, files: 1, notMoved: 2, blocked: 0, pending: 0 });
  });

  // Task 10e: the value text of a range condition holds the range, so a rating file can hold the rating.
  it("gives the route files to a rating that the import does not post and whose ranges equal their value text", () => {
    const matched = { ...years, value: "1-5", rangeMin: 1, rangeMax: 5 };
    const plan = planRatings(input([withItems(1, 9501, "First Premium", [years], []), withItems(2, 9501, "Adjustment", [matched], []), withItems(3, 0, "Renewal", [ranged], [])]));
    expect(ratingRoute(plan[1])).toEqual({ route: "files", reason: RATING_POST_RULE_TEXT.recordType("Adjustment") });
    expect(ratingRoute(plan[2]).route).toBe("not moved");
    expect(ratingRouteCounts(plan)).toEqual({ post: 1, files: 1, notMoved: 1, blocked: 0, pending: 0 });
  });

  it("counts a blocked rating apart from not moved, and a pending rating that the import does not post as pending", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const blocked = planRatings(input([withItems(1, 9501, "Renewal", [years], [])], { targetInsurers: new Set([10006]) }));
    const pending = planRatings(input([withItems(2, 9501, "Renewal", [years], [])], { resolve: newGroup, pending: () => "Risk group Buildings" }));
    expect(ratingRoute(blocked[0]).route).toBe("blocked");
    expect(ratingRoute(pending[0]).route).toBe("pending");
    expect(ratingRouteCounts([...blocked, ...pending])).toEqual({ post: 0, files: 0, notMoved: 0, blocked: 1, pending: 1 });
  });

  // 2026-12-30: the proposal showed a rating as pending, and the run then refused its file. The check of the file does not
  // depend on the target, so the proposal gives its reasons.
  it("gives the route not moved, with the reason, to a pending rating that the import does not post and that a rating file cannot hold", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const plan = planRatings(
      input([withItems(1, 9501, "Renewal", [ranged], []), withItems(2, 9501, "Adjustment", [years], [])], { resolve: newGroup, pending: () => "Risk group Buildings", targetNames: undefined }),
    );
    const reason = RATING_CSV_TEXT.range(1, 1, 1, "3", 1, 5);
    expect(plan[0].mapping).toEqual({ state: "pending", waitsFor: ["Risk group Buildings", RATING_PLAN_TEXT.names], fileReasons: [reason] });
    expect(ratingRoute(plan[0])).toEqual({ route: "not moved", reasons: [RATING_POST_RULE_TEXT.recordType("Renewal"), reason] });
    expect(ratingRoute(plan[1])).toEqual({ route: "pending" });
    expect(ratingRouteCounts(plan)).toEqual({ post: 0, files: 0, notMoved: 1, blocked: 0, pending: 1 });
  });

  // Slice 19 Task 9, review O1: the plan of a pending rating keeps no body, so a flag says that SchemeServe refuses its post.
  it("flags a pending rating with an empty name or value, and not an empty value of a range", () => {
    const refused = (conditions: Json[], actions: Json[]) => {
      const [planned] = planRatings(input([withItems(1, 9501, "First Premium", conditions, actions)], { targetNames: undefined }));
      return planned.mapping.state === "pending" && [planned.mapping.isRefused === true, planned.mapping.warnings?.length];
    };
    expect(refused([years], [emptyValue])).toEqual([true, 1]);
    expect(refused([years], [{ ...emptyValue, name: " ", value: "1" }])).toEqual([true, 1]);
    expect(refused([{ ...ranged, value: "" }], [])).toEqual([false, 1]);
  });

  it("gives an answer text that SchemeServe stores as a range to a pending rating", () => {
    const metres = { ...years, value: "1 - 2 metres", rangeMin: 1, rangeMax: 0 };
    const [planned] = planRatings(input([withItems(1, 9501, "Renewal", [metres], [])], { targetNames: undefined }));
    expect(planned.mapping).toEqual({ state: "pending", waitsFor: [RATING_PLAN_TEXT.names], answerText: "1 - 2 metres" });
  });

  it("keeps the route post for a pending First Premium rating that a rating file cannot hold", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([withItems(1, 9501, "First Premium", [ranged], [])], { resolve: newGroup, pending: () => "Risk group Buildings" }));
    expect(ratingRoute(planned)).toEqual({ route: "post" });
    expect(fileReasonsOf(planned.mapping)).toEqual([RATING_CSV_TEXT.range(1, 1, 1, "3", 1, 5)]);
  });

  it("gives a post reason that does not say that the rating goes in the rating files", () => {
    expect(RATING_POST_RULE_TEXT.recordType("Adjustment")).not.toMatch(/rating files/);
    expect(RATING_POST_RULE_TEXT.twoInGroup(2)).not.toMatch(/rating files/);
    expect(RATING_POST_RULE_TEXT.unread).not.toMatch(/rating files/);
    expect(RATING_POST_RULE_TEXT.newestOther(40, "Renewal")).not.toMatch(/rating files/);
  });
});

// Slice 12 Task 10d: the strip before the post (spec, "Import of scheme 4047 from labs into scheme 88393 on dev"). A table
// with a question name that the target names do not have is historic, and the post body has no historic table. The
// condition GetCover is Cover in the post body. The bundle body, and so the rating file, keeps each table and GetCover.
describe("planRatings: the strip before the post", () => {
  const tablesOf = (ratingId: number, riskGroupId: number, recordType: string, tables: { conditions: Json[]; actions: Json[] }[][]) => {
    const raw: Json = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 101,
      insurerId: 5,
      riskGroupId,
      recordType,
      tables: tables.map((rows, runIndex) => ({ runIndex, rows })),
    };
    const result = ratingRecord(raw, new Set([9501]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };
  const years = { name: "Answer", parameter: "Years", value: "3", columnIndex: 0 };
  const gone = { name: "Answer", parameter: "SynthOldQuestion", value: "A", columnIndex: 0 };
  const getCover = { name: "GetCover", parameter: "Years", value: "1", columnIndex: 1 };
  const ranged = { ...years, rangeMin: 1, rangeMax: 5 };
  const mixed = (recordType = "First Premium", first: Json = years) => tablesOf(1, 9501, recordType, [[{ conditions: [first, getCover], actions: [] }], [{ conditions: [gone], actions: [] }]]);

  it("posts a First Premium rating with its historic tables stripped and GetCover changed, and keeps the bundle body", () => {
    const [planned] = planRatings(input([mixed()]));
    expect(planned.mapping.state).toBe("mapped");
    if (planned.mapping.state !== "mapped") return;
    expect(planned.mapping.body.tables).toHaveLength(2);
    expect(planned.mapping.body.tables[0].rows[0].conditions[1].name).toBe("GetCover");
    expect(planned.mapping.strip?.tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
    expect(planned.mapping.strip?.covers).toEqual([{ table: 1, row: 1, column: 2 }]);
    expect(planned.mapping.strip?.body.tables).toEqual([{ rows: [{ conditions: [years, { ...getCover, name: "Cover" }], actions: [] }] }]);
    // The strip shows the missing names, so the post body has no name warning for them. The bundle body keeps them.
    expect(planned.mapping.strip?.warnings).toEqual([]);
    expect(planned.mapping.warnings).toEqual([RATING_IMPORT_TEXT.unknownName("GetCover"), RATING_IMPORT_TEXT.missingQuestion("SynthOldQuestion")]);
    expect(stripApplies(planned)).toBe(true);
    expect(planned.post).toEqual({ post: true });
    expect(ratingRoute(planned)).toEqual({ route: "post" });
  });

  it("gives no strip to a rating of another record type: it goes in the rating files as in the bundle", () => {
    const [planned] = planRatings(input([mixed("Renewal")]));
    expect(planned.mapping.state === "mapped" && planned.mapping.strip).toBeUndefined();
    expect(ratingRoute(planned).route).toBe("files");
  });

  it("gives no strip when the post body is the bundle body", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)]));
    expect(planned.mapping.state === "mapped" && planned.mapping.strip).toBeUndefined();
  });

  it("sends a rating that the person keeps to the rating files, with its name warnings and the strip that it does not use", () => {
    const [planned] = planRatings(input([mixed()], { kept: (key) => key === "r1" }));
    expect(planned.kept).toBe(true);
    expect(planned.mapping.state).toBe("mapped");
    expect(planned.mapping.state === "mapped" && planned.mapping.strip?.tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
    expect(planned.mapping.state === "mapped" && planned.mapping.warnings).toEqual([RATING_IMPORT_TEXT.unknownName("GetCover"), RATING_IMPORT_TEXT.missingQuestion("SynthOldQuestion")]);
    expect(planned.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.kept });
    expect(ratingRoute(planned)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.kept });
  });

  it("gives the route not moved to a kept rating that a rating file cannot hold", () => {
    const [planned] = planRatings(input([mixed("First Premium", ranged)], { kept: () => true }));
    const route = ratingRoute(planned);
    expect(route.route).toBe("not moved");
    expect(route.route === "not moved" && route.reasons[0]).toBe(RATING_STRIP_TEXT.kept);
  });

  it("ignores a keep for a rating with no historic table", () => {
    const [planned] = planRatings(input([rating(1, 5, 9501)], { kept: () => true }));
    expect(planned.kept).toBeUndefined();
    expect(planned.post).toEqual({ post: true });
  });

  it("puts a rating with no table left in the rating files, and a keep does too", () => {
    const allGone = tablesOf(1, 9501, "First Premium", [[{ conditions: [gone], actions: [] }]]);
    const [blocked] = planRatings(input([allGone]));
    expect(ratingRoute(blocked)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.noTable });
    expect(ratingRouteCounts([blocked])).toEqual({ post: 0, files: 1, notMoved: 0, blocked: 0, pending: 0 });
    const [kept] = planRatings(input([allGone], { kept: () => true }));
    expect(ratingRoute(kept)).toEqual({ route: "files", reason: RATING_STRIP_TEXT.kept });
    expect(ratingRouteCounts([kept])).toEqual({ post: 0, files: 1, notMoved: 0, blocked: 0, pending: 0 });
  });

  // Review item 3: the group rule comes first. A rating that it does not post shows no strip.
  it("gives the group reason first, and the strip does not apply to a rating that the group rule does not post", () => {
    const plan = planRatings(input([mixed(), tablesOf(2, 9501, "First Premium", [[{ conditions: [years], actions: [] }]])]));
    expect(plan[0].post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
    expect(stripApplies(plan[0])).toBe(false);
    const [kept] = planRatings(input([mixed(), tablesOf(2, 9501, "First Premium", [[{ conditions: [years], actions: [] }]])], { kept: (key) => key === "r1" }));
    expect(kept.post).toEqual({ post: false, reason: RATING_POST_RULE_TEXT.twoInGroup(2) });
  });

  it("applies the strip to a rating that it keeps from the post, and to a kept rating", () => {
    const [allGone] = planRatings(input([tablesOf(1, 9501, "First Premium", [[{ conditions: [gone], actions: [] }]])]));
    expect(stripApplies(allGone)).toBe(true);
    const [kept] = planRatings(input([mixed()], { kept: () => true }));
    expect(stripApplies(kept)).toBe(true);
    const [plain] = planRatings(input([rating(1, 5, 9501)]));
    expect(stripApplies(plain)).toBe(false);
  });

  // Review item 2a: with no target names, the strip of a pending rating uses the names of the bundle's question set.
  it("strips a pending rating with the names of the bundle's question set when the target names are not known", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const fields = { resolve: newGroup, pending: () => "Risk group Buildings", targetNames: undefined, stripNames: ["Years"] };
    const [planned] = planRatings(input([mixed()], fields));
    expect(planned.mapping.state).toBe("pending");
    if (planned.mapping.state !== "pending") return;
    expect(planned.mapping.strip?.tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
    expect(planned.mapping.strip?.covers).toEqual([{ table: 1, row: 1, column: 2 }]);
    expect("body" in (planned.mapping.strip ?? {})).toBe(false);
    expect(planned.post).toEqual({ post: true });
    expect(stripApplies(planned)).toBe(true);
    const [kept] = planRatings(input([mixed()], { ...fields, kept: () => true }));
    expect(kept.kept).toBe(true);
    expect(kept.post).toEqual({ post: false, reason: RATING_STRIP_TEXT.kept });
  });

  it("gives no strip to a pending rating when neither the target names nor the bundle names are known", () => {
    const newGroup: Resolve = (idKind, sourceId) => (idKind === "risk-group" ? undefined : resolve(idKind, sourceId));
    const [planned] = planRatings(input([mixed()], { resolve: newGroup, pending: () => "Risk group Buildings", targetNames: undefined }));
    expect(planned.mapping.state === "pending" && planned.mapping.strip).toBeUndefined();
  });
});
