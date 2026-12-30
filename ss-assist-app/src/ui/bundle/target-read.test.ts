import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET } from "../../../test/import-plan";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { TARGET_TEXT } from "../../domain/bundle/target-scheme";
import { readTargetScheme as readWith, TARGET_READ_TEXT } from "./target-read";

// Slice 10 Task 4: the read of an existing target scheme. Each read is a GET. A fake Core on dev holds scheme 1501.
// Every value is synthetic.

const SCHEME = 501 + OFFSET;
// The MasterAccountId claim of fakeAccessToken. The fake scheme record has the same owner account.
const ACCOUNT = 7;
const readTargetScheme = (api: Parameters<typeof readWith>[0], schemeId: number) => readWith(api, schemeId, ACCOUNT);

type Answers = Partial<Record<"scheme" | "published" | "saved" | "riskGroups" | "rules" | "endorsements" | "templates" | "ratings", Response>> & {
  rating?: (id: number) => Response | undefined;
};

// Slice 12 Task 6: the saved set has a charge and a modifier on question Town, and risk group 1011 with the modifier
// NoClaims. The post accepts each as a name (RatingsApi/BLL/RatingsService.cs:83-119).
function savedSet() {
  const base = validSet();
  const stock = base.questionPages[0].questions[2];
  const [group] = base.riskGroups;
  const town = {
    ...question("Town", "Text", [column("Code")]),
    charges: [{ ...stock.charges[0], formName: "Excess" }],
    modifiers: [{ ...stock.modifiers[0], formName: "Load" }],
  };
  return { ...setWithPages([town, question("Extra")]), riskGroups: [{ ...group, id: 1011, modifiers: [{ ...group.modifiers[0], formName: "NoClaims" }] }] };
}

const SAVED_RATING_NAMES = ["Town", "Town_Code", "Town_Excess", "Town_Load", "Extra", "Basic_1011", "Net_1011", "Commission_1011", "CommissionFromInsurer_1011", "NoClaims"];

// A live rating of the target scheme, as GET /ratings/{id} gives it.
function liveRating(ratingId: number, insurerId: number, riskGroupId: number, recordType: string) {
  return { ratingId, isMainRiskGroup: riskGroupId === 0, schemeId: SCHEME, insurerId, riskGroupId, recordType, tables: [] };
}

const LIVE = new Map([
  [7001, liveRating(7001, 1007, 1011, "Renewal")],
  [7002, liveRating(7002, 1007, 0, "First Premium")],
]);

// The list item of GET /ratings?schemes={id}: the rating ids by record type, insurer, and risk group.
const RATING_LIST = {
  schemeId: SCHEME,
  recordTypes: {
    FirstPremium: { main: [{ ratingId: 7002, insurerId: 1007 }], riskGroups: {} },
    Adjustment: { main: [], riskGroups: {} },
    Renewal: { main: [], riskGroups: { "1011": [{ ratingId: 7001, insurerId: 1007 }] } },
  },
};

function core(answers: Answers = {}) {
  const page = (items: unknown[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const set = setWithPages([question("Town", "Text", [column("Code")]), question("Zone")]);
  const fake = fakeFetch(async (url, init) => {
    const { pathname } = new URL(url);
    if ((init.method ?? "GET") !== "GET") return json(405, {});
    if (pathname === `/schemes/${SCHEME}`) return answers.scheme ?? json(200, { schemeId: SCHEME, name: "Synth Home Dev", insurers: [1007, 1050], masterAccountId: ACCOUNT, isSharedScheme: false, sharedToMasterAccountId: null });
    if (pathname === `/questionsets/scheme/${SCHEME}/published`) return answers.published ?? json(200, set);
    if (pathname === `/questionsets/scheme/${SCHEME}/saved`) return answers.saved ?? json(200, savedSet());
    if (pathname === `/riskgroups/scheme/${SCHEME}`) return answers.riskGroups ?? json(200, [{ riskGroupId: 1011, schemeId: SCHEME, name: "Buildings", defaultInsurer: 0 }]);
    if (pathname === "/rules/") return answers.rules ?? json(200, [{ ruleId: 90001, schemeId: SCHEME, insurerId: 1007, conditions: [], actions: [] }]);
    if (pathname === "/endorsements/") return answers.endorsements ?? page([{ endorsementLibId: 2001, schemeId: SCHEME, insurerId: 1007, identifier: "END1", title: "Flood", body: "<p>x</p>", type: "Conditions" }]);
    if (pathname === "/documenttemplates/") return answers.templates ?? page([{ documentTemplateId: 3001, name: "Schedule", insurerId: 1007 }]);
    if (pathname === "/ratings/") return answers.ratings ?? page([RATING_LIST]);
    const ratingId = /^\/ratings\/([0-9]+)$/.exec(pathname)?.[1];
    if (ratingId !== undefined) {
      const answer = answers.rating?.(Number(ratingId));
      if (answer) return answer;
      const live = LIVE.get(Number(ratingId));
      return live ? json(200, live) : json(404, {});
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), fake };
}

describe("readTargetScheme", () => {
  it("reads the insurers, both question sets, the risk groups, the rules by the list route, the endorsements, and the templates", async () => {
    const { api, fake } = core();
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target).toEqual({
      schemeId: SCHEME,
      name: "Synth Home Dev",
      insurers: [1007, 1050],
      published: ["Town", "Town_Code", "Zone"],
      saved: ["Town", "Town_Code", "Extra"],
      ratingNames: SAVED_RATING_NAMES,
      riskGroups: [{ id: 1011, name: "Buildings" }],
      rules: [{ id: 90001, rule: { ruleId: 90001, schemeId: SCHEME, insurerId: 1007, conditions: [], actions: [] } }],
      endorsements: [{ id: 2001, identifier: "END1", insurerId: 1007, title: "Flood", body: "<p>x</p>", type: "Conditions" }],
      templates: [{ id: 3001, name: "Schedule", insurerId: 1007 }],
      ratings: {
        ok: true,
        list: [
          { id: 7002, insurerId: 1007, riskGroupId: 0, recordType: "First Premium" },
          { id: 7001, insurerId: 1007, riskGroupId: 1011, recordType: "Renewal" },
        ],
      },
      // Slice 10 Task 18: the two sets as Core gave them, for the pages that the import adds.
      sets: { saved: savedSet(), published: setWithPages([question("Town", "Text", [column("Code")]), question("Zone")]) },
    });
    expect(fake.calls.every(({ init }) => (init.method ?? "GET") === "GET")).toBe(true);
    // The rules come from the list route, in one call (R9: the read by id comes in Task 7, for the matched rules only).
    expect(fake.calls.filter(({ url }) => new URL(url).pathname.startsWith("/rules"))).toHaveLength(1);
  });

  it("gives no published set for a scheme that was never published", async () => {
    const { api } = core({ published: json(404, {}) });
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.published).toBeNull();
    expect(read.target.sets?.published).toBeNull();
  });

  it("marks the scheme gone when the target has no such scheme", async () => {
    const { api } = core({ scheme: json(404, {}) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read).toMatchObject({ ok: false, gone: true });
    if (!read.ok) expect(read.reason).toContain(TARGET_READ_TEXT.failed(SCHEME, "the scheme"));
  });

  it("fails the whole read when one part cannot be read, and names the part", async () => {
    const { api } = core({ rules: json(500, {}) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read).toMatchObject({ ok: false, gone: false });
    if (!read.ok) expect(read.reason).toContain(TARGET_READ_TEXT.failed(SCHEME, "the rules"));
  });

  it("fails the read when the published set does not parse", async () => {
    const { api } = core({ published: json(200, { questionPages: "x" }) });
    const read = await readTargetScheme(api, SCHEME);
    expect(read.ok).toBe(false);
  });

  // Slice 12 Task 6: the live ratings of the target scheme. A failed read of the ratings does not fail the read of the
  // scheme. The plan shows it as a warning, and no rating looks safe to post.
  it("lists the live ratings once each, and leaves out a rating that SchemeServe deleted after the list read", async () => {
    const list = { ...RATING_LIST, recordTypes: { ...RATING_LIST.recordTypes, Adjustment: { main: [{ ratingId: 7003, insurerId: 1007 }], riskGroups: {} } } };
    const { api, fake } = core({ ratings: json(200, { skip: 0, size: 100, totalItemCount: 1, items: [list] }) });
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratings).toEqual({ ok: true, list: [LIVE.get(7002), LIVE.get(7001)].map((rating) => ({ id: rating?.ratingId, insurerId: rating?.insurerId, riskGroupId: rating?.riskGroupId, recordType: rating?.recordType })) });
    expect(fake.calls.filter(({ url }) => new URL(url).pathname === "/ratings/7003")).toHaveLength(1);
  });

  it("gives no live rating for a scheme with no rating", async () => {
    const { api } = core({ ratings: json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] }) });
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratings).toEqual({ ok: true, list: [] });
  });

  it.each([
    ["the list read fails", { ratings: json(500, {}) }],
    ["a rating read fails", { rating: (id: number) => (id === 7001 ? json(500, {}) : undefined) }],
    ["a rating does not have the form of a rating", { rating: (id: number) => (id === 7001 ? json(200, { ratingId: 7001 }) : undefined) }],
    ["a rating is of another scheme", { rating: (id: number) => (id === 7001 ? json(200, { ...LIVE.get(7001), schemeId: SCHEME + 1 }) : undefined) }],
  ])("keeps the scheme read but marks the ratings unread when %s", async (_case, answers: Answers) => {
    const { api } = core(answers);
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratings.ok).toBe(false);
    if (!read.target.ratings.ok) expect(read.target.ratings.reason).toContain(TARGET_READ_TEXT.failed(SCHEME, "the ratings"));
    expect(read.target.insurers).toEqual([1007, 1050]);
  });

  it("gives no rating names when the scheme has no saved set", async () => {
    const { api } = core({ saved: json(404, {}) });
    const read = await readTargetScheme(api, SCHEME);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratingNames).toBeNull();
  });

  // Review C1: the ratings list holds only the schemes of the user's master account (RatingsApi/DAL/RatingsDb.cs:92).
  // For a scheme of another account or a shared scheme, an empty list does not mean no live rating.
  const record = (fields: Record<string, unknown>) => json(200, { schemeId: SCHEME, name: "Synth Home Dev", insurers: [1007, 1050], ...fields });
  it.each([
    ["another account owns the scheme", record({ masterAccountId: 8, isSharedScheme: false }), ACCOUNT, TARGET_TEXT.otherAccount(SCHEME)],
    ["the record has no owner account", record({}), ACCOUNT, TARGET_TEXT.otherAccount(SCHEME)],
    ["the session has no account", record({ masterAccountId: ACCOUNT }), undefined, TARGET_TEXT.otherAccount(SCHEME)],
    ["the account of the session receives a share of the scheme", record({ masterAccountId: 8, isSharedScheme: true, sharedToMasterAccountId: ACCOUNT }), ACCOUNT, TARGET_TEXT.otherAccount(SCHEME)],
  ])("marks the ratings unread and reads no rating when %s", async (_case, scheme, accountId, reason) => {
    const { api, fake } = core({ scheme });
    const read = await readWith(api, SCHEME, accountId);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratings).toEqual({ ok: false, reason });
    expect(fake.calls.some(({ url }) => new URL(url).pathname.startsWith("/ratings"))).toBe(false);
  });

  it("reads the live ratings of a scheme that the account of the session owns and shares out", async () => {
    const { api } = core({ scheme: record({ masterAccountId: ACCOUNT, isSharedScheme: true, sharedToMasterAccountId: 9 }) });
    const read = await readWith(api, SCHEME, ACCOUNT);
    if (!read.ok) throw new Error(read.reason);
    expect(read.target.ratings).toMatchObject({ ok: true });
  });
});
