import { describe, expect, it } from "vitest";
import { planRatings, RATING_PLAN_TEXT, rateNames, ratingTargets, type RatingPlanInput } from "./rating-plan";
import { ratingRecord } from "./ratings";
import type { Resolve } from "./remap";
import type { TargetRating, TargetScheme } from "./target-scheme";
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
  });

  it("gives no live rating for a new scheme", () => {
    expect(ratingTargets({ insurers: new Set([10005]) }).targetRatings).toEqual({ live: [] });
  });
});
