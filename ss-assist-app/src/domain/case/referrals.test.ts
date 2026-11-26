import { describe, expect, it } from "vitest";
import referralsRaw from "../../../test/fixtures/case/referrals.json?raw";
import { parseReferrals, REFERRED_NO_READABLE_REASON, referralReasons } from "./referrals";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture. It has the shape of GET /cases/caserecords/{id}/referrals
// (CA/Models/Referral.cs:7-26): two live referrals and one deleted referral.
function fixture(): Node[] {
  return JSON.parse(referralsRaw) as Node[];
}

const REFERRAL_FIELDS: [string, unknown, string][] = [
  ["referralId", "950002", "expected a whole number"],
  ["caseRecordId", null, "expected a whole number"],
  ["reason", 12, "expected a string or null"],
  ["referralAuthLevel", "3", "expected a whole number"],
  ["deletedById", null, "expected a whole number"],
  ["deletedDate", 0, "expected a string or null"],
];

describe("parseReferrals", () => {
  it("keeps the live referrals and counts the deleted ones", () => {
    expect(parseReferrals(fixture())).toEqual({
      deletedDateOnly: 0,
      live: [
        { referralId: 950001, caseRecordId: 900003, reason: "Sum insured above the scheme limit", referralAuthLevel: 1 },
        { referralId: 950002, caseRecordId: 900003, reason: "Claims history needs review", referralAuthLevel: 3 },
      ],
      deleted: 1,
      problems: [],
    });
  });

  it("treats a referral with a deletedById that is not 0 as deleted", () => {
    const json = fixture();
    json[0]!.deletedById = 300002;
    const { live, deleted } = parseReferrals(json);
    expect(live.map((referral) => referral.referralId)).toEqual([950002]);
    expect(deleted).toBe(2);
  });

  it("treats a referral with a deletedDate as deleted", () => {
    const json = fixture();
    json[1]!.deletedDate = "2030-01-16T11:00:00";
    const { live, deleted } = parseReferrals(json);
    expect(live.map((referral) => referral.referralId)).toEqual([950001]);
    expect(deleted).toBe(2);
  });

  it("reads a null reason as null", () => {
    const json = fixture();
    json[0]!.reason = null;
    expect(parseReferrals(json).live[0]?.reason).toBeNull();
  });

  it("reads an empty list as no referrals", () => {
    expect(parseReferrals([])).toEqual({ live: [], deleted: 0, deletedDateOnly: 0, problems: [] });
  });

  it.each(REFERRAL_FIELDS)("leaves out a referral with a wrong %s and names it in a problem", (key, value, message) => {
    const json = fixture();
    json[1]![key] = value;
    const { live, deleted, problems } = parseReferrals(json);
    expect(live.map((referral) => referral.referralId)).toEqual([950001]);
    expect(deleted).toBe(1);
    expect(problems).toEqual([
      { index: 1, id: key === "referralId" ? null : 950002, issues: [{ path: `$[1].${key}`, message }] },
    ]);
  });

  it.each(REFERRAL_FIELDS.map(([key]) => key))("leaves out a referral with no %s and names it in a problem", (key) => {
    const json = fixture();
    delete json[0]![key];
    const { live, problems } = parseReferrals(json);
    expect(live.map((referral) => referral.referralId)).toEqual([950002]);
    expect(problems).toEqual([
      { index: 0, id: key === "referralId" ? null : 950001, issues: [{ path: `$[0].${key}`, message: "missing" }] },
    ]);
  });

  it("reads no referrals from null", () => {
    expect(parseReferrals(null)).toEqual({
      live: [],
      deleted: 0,
      deletedDateOnly: 0,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected a list" }] }],
    });
  });

  it("reads no referrals from an object", () => {
    expect(parseReferrals({ items: fixture() })).toEqual({
      live: [],
      deleted: 0,
      deletedDateOnly: 0,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected a list" }] }],
    });
  });

  it("gives one problem for each item of a list of numbers", () => {
    expect(parseReferrals([950001, 950002])).toEqual({
      live: [],
      deleted: 0,
      deletedDateOnly: 0,
      problems: [
        { index: 0, id: null, issues: [{ path: "$[0]", message: "expected an object" }] },
        { index: 1, id: null, issues: [{ path: "$[1]", message: "expected an object" }] },
      ],
    });
  });
});

describe("referralReasons", () => {
  it("gives the live referrals as the reasons", () => {
    const parsed = parseReferrals(fixture());
    expect(referralReasons(parsed, true)).toEqual({ kind: "reasons", referrals: parsed.live, notRead: 0 });
  });

  it("counts the items that did not parse beside the reasons", () => {
    const json = fixture();
    json[1]!.referralAuthLevel = "3";
    const parsed = parseReferrals(json);
    expect(referralReasons(parsed, true)).toEqual({ kind: "reasons", referrals: parsed.live, notRead: 1 });
  });

  it("counts a referral with deletedById 0 and a deletedDate as not read beside the reasons", () => {
    const json = fixture();
    json[1]!.deletedDate = "2030-01-16T11:00:00";
    const parsed = parseReferrals(json);
    expect(parsed.deletedDateOnly).toBe(1);
    expect(referralReasons(parsed, true)).toEqual({ kind: "reasons", referrals: parsed.live, notRead: 1 });
  });

  it("reports not read, not the authority words, for a referral with deletedById 0 and a deletedDate", () => {
    const json = fixture().slice(0, 1);
    json[0]!.deletedDate = "2030-01-16T11:00:00";
    const parsed = parseReferrals(json);
    expect(parsed.live).toEqual([]);
    expect(referralReasons(parsed, true)).toEqual({ kind: "not-read" });
  });

  it("reports referred with no readable reason when referred is true and no referral is live", () => {
    const json = fixture().filter((referral) => referral.deletedById !== 0);
    expect(referralReasons(parseReferrals(json), true)).toEqual({ kind: "referred-no-readable-reason" });
    expect(referralReasons(parseReferrals([]), true)).toEqual({ kind: "referred-no-readable-reason" });
  });

  it("says why no reason is readable, and never says that the case has no referrals", () => {
    expect(REFERRED_NO_READABLE_REASON).toBe(
      "Referred. The reasons are above your referral authority level, so Assist cannot read them.",
    );
    expect(REFERRED_NO_READABLE_REASON.toLowerCase()).not.toContain("no referrals");
  });

  it("reports not read when no referral is live and the list had a problem", () => {
    expect(referralReasons(parseReferrals(null), true)).toEqual({ kind: "not-read" });
    expect(referralReasons(parseReferrals([1]), false)).toEqual({ kind: "not-read" });
  });

  it("reports not referred when referred is false and no referral is live", () => {
    expect(referralReasons(parseReferrals([]), false)).toEqual({ kind: "not-referred" });
  });
});
