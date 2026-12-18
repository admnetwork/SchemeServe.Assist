import { describe, expect, it } from "vitest";
import { planRatings, rateNames, type RatingPlanInput } from "./rating-plan";
import { ratingRecord } from "./ratings";
import type { Resolve } from "./remap";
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
