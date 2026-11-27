import { describe, expect, it } from "vitest";
import historyRaw from "../../test/fixtures/case/history.json?raw";
import recordPageRaw from "../../test/fixtures/case/record-page.json?raw";
import referralsRaw from "../../test/fixtures/case/referrals.json?raw";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { isReferred } from "../domain/rule-test/case";
import { createApiClient, type ApiClient } from "./api";
import {
  CASE_ENDORSEMENTS_PAGE_SIZE,
  caseHistoryPath,
  caseRecordPath,
  getAnswers,
  getCaseEndorsements,
  getCaseHistory,
  getCaseRecord,
  getLatestCaseRecord,
  getMatrix,
  getReferrals,
  listCaseRecords,
  parseCaseId,
  referralsPath,
} from "./cases";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";
const CASE_ID = 790001;

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

// The client, and a guard that fails the test if any method other than get is used.
function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

// A synthetic case record in the camelCase shape of CaseRecord (CasesApi/Models/CaseRecord.cs:14-32, :69-117).
function record(fields: Record<string, unknown> = {}) {
  return {
    lcid: 2057,
    status: "On Cover",
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: 3,
    caseRecordRiskGroups: [{ riskGroupId: 1721, paymentFlow: 0 }],
    tags: [],
    caseRecordId: CASE_ID,
    clientId: 5,
    schemeId: 55,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremiumNet: 100,
    ...fields,
  };
}

// A synthetic matrix in the shape of Matrix (CasesApi/Models/Matrix.cs:151-158).
function matrix() {
  return {
    caseRecordId: CASE_ID,
    riskGroups: [
      {
        riskGroupId: 1721,
        insurerId: 41,
        riskGroupName: "Main",
        isAddOn: false,
        paymentFlow: 0,
        questions: [{ questionId: 1, rate: 0.5, result: 50, value: 10000, name: "BuildingSI", type: "Currency", displayName: "Buildings" }],
        modifiers: [],
        commissions: [],
      },
    ],
    commissions: [],
  };
}

function endorsement(id: number) {
  return { caseRecordId: CASE_ID, title: `Synthetic ${id}`, body: "<p>Synthetic</p>", identifier: `SYN${id}A`, endorsementType: 1, endorsementLibId: id, endorsementId: id, createdById: 42, createdDate: "2026-01-01T00:00:00" };
}

function range<T>(from: number, count: number, make: (id: number) => T): T[] {
  return Array.from({ length: count }, (_value, index) => make(from + index));
}

function page(skip: number, items: unknown[], totalItemCount: number) {
  return { skip, size: CASE_ENDORSEMENTS_PAGE_SIZE, sortBy: "EndorsementsForCaseRecordsId", sortDirection: "ASC", totalItemCount, items };
}

function query(url: string, name: string): string | null {
  return new URL(url).searchParams.get(name);
}

describe("parseCaseId", () => {
  it("reads a whole number from 1, with spaces around it", () => {
    expect(parseCaseId("790001")).toBe(790001);
    expect(parseCaseId("  42 ")).toBe(42);
  });

  it("refuses text that is not a whole number from 1 to the largest id", () => {
    for (const text of ["", "abc", "1.5", "-3", "0", "07", "1e3", "12 34", "0x10", "2147483648"]) {
      expect(parseCaseId(text)).toBeNull();
    }
  });
});

describe("the case reads", () => {
  it("sends four GET calls to the four case routes", async () => {
    const { api, fake } = client((url) => {
      const path = new URL(url).pathname;
      if (path === `/cases/caserecords/${CASE_ID}`) return json(200, record());
      if (path.endsWith("/answers")) return json(200, [{ questionId: 1, questionName: "ShopType", value: "Synthetic", questionType: "DropDown" }]);
      if (path.endsWith("/matrix")) return json(200, matrix());
      if (path.endsWith("/endorsements")) return json(200, page(0, [endorsement(1)], 1));
      return json(404, {});
    });
    const results = [
      await getCaseRecord(api, CASE_ID),
      await getAnswers(api, CASE_ID),
      await getMatrix(api, CASE_ID),
      await getCaseEndorsements(api, CASE_ID),
    ];
    expect(results.every((result) => result.ok)).toBe(true);
    expect(fake.calls.map((call) => new URL(call.url).pathname)).toEqual([
      `/cases/caserecords/${CASE_ID}`,
      `/cases/caserecords/${CASE_ID}/answers`,
      `/cases/caserecords/${CASE_ID}/matrix`,
      `/cases/caserecords/${CASE_ID}/endorsements`,
    ]);
    expect(fake.calls.every((call) => call.init.method === "GET" && call.url.startsWith(`${DEV}/`))).toBe(true);
    expect(caseRecordPath(CASE_ID)).toBe(`/cases/caserecords/${CASE_ID}`);
  });

  it("sends no call for an id that is not a whole number from 1", async () => {
    const { api, fake } = client(() => json(200, record()));
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(await getCaseRecord(api, id)).toEqual({ ok: false, kind: "bad-path" });
      expect(await getAnswers(api, id)).toEqual({ ok: false, kind: "bad-path" });
      expect(await getMatrix(api, id)).toEqual({ ok: false, kind: "bad-path" });
      expect(await getCaseEndorsements(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("keeps only the record fields that the test needs", async () => {
    const { api } = client(() => json(200, record()));
    const result = await getCaseRecord(api, CASE_ID);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: {
        record: {
          caseRecordId: CASE_ID,
          schemeId: 55,
          riskGroupIds: [1721],
          values: {
            LCID: 2057,
            Status: "On Cover",
            Type: "First Premium",
            InceptionDate: "2026-01-01T00:00:00",
            ExpiryDate: "2026-12-31T00:00:00",
            QuestionSetId: 9,
            CaseId: 3,
            CaseRecordId: CASE_ID,
            ClientId: 5,
            SchemeId: 55,
            AgentId: 6,
            MasterAccountId: 7,
            SchemeSiteId: 1,
            Referred: false,
            TotalPremiumNet: 100,
          },
        },
        fields: Object.keys(record()),
      },
    });
  });

  it("keeps referred from the record, and reads a value that is not true or false as false", async () => {
    const referred = client(() => json(200, record({ referred: true })));
    const result = await getCaseRecord(referred.api, CASE_ID);
    expect(result.ok && isReferred(result.data.record)).toBe(true);
    const odd = client(() => json(200, record({ referred: "yes" })));
    const oddResult = await getCaseRecord(odd.api, CASE_ID);
    expect(oddResult.ok && isReferred(oddResult.data.record)).toBe(false);
  });

  it("keeps each case record field of its own kind, and leaves out a value of another kind", async () => {
    const { api } = client(() => json(200, record({ totalPremium: "100", renewalDueDate: "2027-01-01T00:00:00", createdByIp: 7, accountId: 99 })));
    const result = await getCaseRecord(api, CASE_ID);
    const values = result.ok ? result.data.record.values : {};
    expect(values).toHaveProperty("RenewalDueDate", "2027-01-01T00:00:00");
    expect(values).not.toHaveProperty("TotalPremium");
    expect(values).not.toHaveProperty("CreatedByIp");
    expect(values).not.toHaveProperty("AccountId");
    expect(values).not.toHaveProperty("CaseRecordRiskGroups");
  });

  it("refuses a record with no scheme id, or a record of another case", async () => {
    const noScheme = client(() => json(200, record({ schemeId: null })));
    expect(await getCaseRecord(noScheme.api, CASE_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    const other = client(() => json(200, record({ caseRecordId: CASE_ID + 1 })));
    expect(await getCaseRecord(other.api, CASE_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("reads the answers, and counts each item that has no question name", async () => {
    const { api } = client(() =>
      json(200, [
        { questionId: 1, questionName: "ShopType", value: "Synthetic", questionType: "DropDown" },
        { questionId: 2, questionName: "Stock_Value_Row#0", value: null, questionType: "Currency" },
        { questionId: 3, questionName: null, value: "x", questionType: "Text" },
      ]),
    );
    expect(await getAnswers(api, CASE_ID)).toEqual({
      ok: true,
      status: 200,
      data: {
        answers: [
          { questionName: "ShopType", value: "Synthetic" },
          { questionName: "Stock_Value_Row#0", value: null },
        ],
        unread: 1,
      },
    });
  });

  it("gives bad-json when the answers are not a list", async () => {
    const { api } = client(() => json(200, { items: [] }));
    expect(await getAnswers(api, CASE_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("reads the risk groups of the matrix with their insurer and question values", async () => {
    const { api } = client(() => json(200, matrix()));
    expect(await getMatrix(api, CASE_ID)).toEqual({
      ok: true,
      status: 200,
      data: {
        riskGroups: [
          {
            riskGroupId: 1721,
            insurerId: 41,
            questions: [{ name: "BuildingSI", insurerId: 0, cover: 10000, result: 50, rate: 0.5, rows: [] }],
          },
        ],
      },
    });
  });

  it("names a multi-row matrix question by the part before the first underscore, as Core keys it", async () => {
    const cell = { questionId: 2, rate: 0.01, result: 1, value: 100, name: "Value", type: "Currency" };
    const parent = { questionId: 2, rate: null, result: 0, value: 0, name: "Stock_Value_Row#0", type: "Currency", rows: [{ rowIndex: 0, questions: [cell] }] };
    const { api } = client(() => json(200, { ...matrix(), riskGroups: [{ ...matrix().riskGroups[0], questions: [parent] }] }));
    const result = await getMatrix(api, CASE_ID);
    expect(result.ok && result.data.riskGroups[0].questions).toEqual([
      {
        name: "Stock",
        insurerId: 0,
        cover: 0,
        result: 0,
        rate: null,
        rows: [{ rowIndex: 0, questions: [{ name: "Value", insurerId: 0, cover: 100, result: 1, rate: 0.01, rows: [] }] }],
      },
    ]);
  });

  it("reads every page of the case endorsements, sorted by id, ascending", async () => {
    const all = range(1, 230, endorsement);
    const { api, fake } = client((url) => {
      const skip = Number(query(url, "Skip"));
      return json(200, page(skip, all.slice(skip, skip + CASE_ENDORSEMENTS_PAGE_SIZE), all.length));
    });
    const result = await getCaseEndorsements(api, CASE_ID);
    expect(result.ok && result.data.items.length).toBe(230);
    expect(result.ok && result.data.reported).toBe(230);
    expect(result.ok && result.data.items[0]).toEqual({ endorsementId: 1, identifier: "SYN1A", deleted: false });
    expect(fake.calls.map((call) => query(call.url, "Skip"))).toEqual(["0", "100", "200"]);
    for (const call of fake.calls) {
      expect(query(call.url, "Size")).toBe("100");
      expect(query(call.url, "SortBy")).toBe("EndorsementsForCaseRecordsId");
      expect(query(call.url, "SortDirection")).toBe("ASC");
    }
  });

  it("reads past a full page when Core reports the page count as the total", async () => {
    // Core sets totalItemCount from @@ROWCOUNT after the paged select, so it is the count of rows on the page
    // (CasesApi/DAL/CaseRecordsDb.cs:106-113).
    const all = range(1, 150, endorsement);
    const { api, fake } = client((url) => {
      const skip = Number(query(url, "Skip"));
      const items = all.slice(skip, skip + CASE_ENDORSEMENTS_PAGE_SIZE);
      return json(200, page(skip, items, items.length));
    });
    const result = await getCaseEndorsements(api, CASE_ID);
    expect(result.ok && result.data.items.length).toBe(150);
    expect(result.ok && result.data.reported).toBe(150);
    expect(fake.calls.map((call) => query(call.url, "Skip"))).toEqual(["0", "100"]);
  });

  it("reads one more empty page when the last page is full", async () => {
    const all = range(1, 100, endorsement);
    const { api, fake } = client((url) => {
      const skip = Number(query(url, "Skip"));
      const items = all.slice(skip, skip + CASE_ENDORSEMENTS_PAGE_SIZE);
      return json(200, page(skip, items, items.length));
    });
    const result = await getCaseEndorsements(api, CASE_ID);
    expect(result.ok && result.data.items.length).toBe(100);
    expect(fake.calls.map((call) => query(call.url, "Skip"))).toEqual(["0", "100"]);
  });

  it("marks an endorsement with a deleted date as deleted", async () => {
    const { api } = client(() => json(200, page(0, [{ ...endorsement(1), deletedById: 42, deletedDate: "2026-02-01T00:00:00" }], 1)));
    const result = await getCaseEndorsements(api, CASE_ID);
    expect(result.ok && result.data.items).toEqual([{ endorsementId: 1, identifier: "SYN1A", deleted: true }]);
  });

  it("stops between two pages when the read is no longer current", async () => {
    const all = range(1, 150, endorsement);
    const { api, fake } = client((url) => {
      const skip = Number(query(url, "Skip"));
      return json(200, page(skip, all.slice(skip, skip + CASE_ENDORSEMENTS_PAGE_SIZE), all.length));
    });
    expect(await getCaseEndorsements(api, CASE_ID, () => false)).toEqual({ ok: false, kind: "dropped" });
    expect(fake.calls).toHaveLength(1);
  });
});

// The case id that the SchemeServe case screen shows. Synthetic.
const CASE = 620001;

// One item of GET /cases/caserecords/?Cases={id}: a CaseRecord (CasesApi/Models/CaseRecord.cs:69-117).
function listItem(caseRecordId: number, caseId = CASE) {
  return { caseRecordId, caseId, schemeId: 55, status: "On Cover", type: "First Premium", masterAccountId: 7 };
}

// Core counts the whole list in totalItemCount (CasesApi/DAL/CaseRecordsDb.cs:339).
function listPage(skip: number, items: unknown[], total: number) {
  return { skip, size: 100, sortBy: "EndorsementId", sortDirection: "ASC", totalItemCount: total, items };
}

describe("the latest case record of a case id", () => {
  // SortBy=EndorsementId gives a 500 on this route (CasesApi/DAL/CaseRecordsDb.cs:208-218). So the read sends no sort.
  it("reads the list with Cases=<id> and no SortBy or SortDirection, and takes the latest record of the case", async () => {
    const { api, fake } = client(() => json(200, listPage(0, [listItem(790001), listItem(789500)], 2)));
    const result = await getLatestCaseRecord(api, CASE);
    expect(result).toEqual({ ok: true, status: 200, data: { caseRecordId: 790001, count: 2, unread: 0 } });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].url).toBe(`${DEV}/cases/caserecords/?Cases=${CASE}&Skip=0&Size=100`);
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("ignores the records of another case id", async () => {
    const { api } = client(() => json(200, listPage(0, [listItem(790001), listItem(799999, CASE + 1)], 2)));
    const result = await getLatestCaseRecord(api, CASE);
    expect(result.ok && result.data).toEqual({ caseRecordId: 790001, count: 1, unread: 0 });
  });

  it("gives no record for an empty list", async () => {
    const { api } = client(() => json(200, listPage(0, [], 0)));
    const result = await getLatestCaseRecord(api, CASE);
    expect(result.ok && result.data).toEqual({ caseRecordId: null, count: 0, unread: 0 });
  });

  it("reads every page when the case has more than 100 records", async () => {
    const all = range(1, 150, (id) => listItem(900000 + id));
    const { api, fake } = client((url) => {
      const skip = Number(query(url, "Skip"));
      return json(200, listPage(skip, all.slice(skip, skip + 100), all.length));
    });
    const result = await getLatestCaseRecord(api, CASE);
    expect(result.ok && result.data).toEqual({ caseRecordId: 900150, count: 150, unread: 0 });
    expect(fake.calls.map((call) => call.url)).toEqual([
      `${DEV}/cases/caserecords/?Cases=${CASE}&Skip=0&Size=100`,
      `${DEV}/cases/caserecords/?Cases=${CASE}&Skip=100&Size=100`,
    ]);
  });

  it("counts the items that it cannot read", async () => {
    const { api } = client(() => json(200, listPage(0, [listItem(790001), { caseId: CASE }], 2)));
    const result = await getLatestCaseRecord(api, CASE);
    expect(result.ok && result.data).toEqual({ caseRecordId: 790001, count: 1, unread: 1 });
  });

  it("sends no call for a case id that is not a whole number from 1", async () => {
    const { api, fake } = client(() => json(200, listPage(0, [], 0)));
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(await getLatestCaseRecord(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });
});

describe("the history and the referrals of a case", () => {
  it("reads one page of the history with GET, and sorts it newest first", async () => {
    const { api, fake } = client(() => json(200, JSON.parse(historyRaw)));
    const result = await getCaseHistory(api, 910001);
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/cases/910001/history?Skip=0&Size=100`]);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(caseHistoryPath(910001)).toBe("/cases/910001/history");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.page?.items.map((row) => row.caseRecordId)).toEqual([900004, 900002, 900001]);
    expect(result.data.latest?.caseRecordId).toBe(900004);
  });

  it("reads the referrals of a record with GET, and keeps the live ones apart", async () => {
    const { api, fake } = client(() => json(200, JSON.parse(referralsRaw)));
    const result = await getReferrals(api, 900003);
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/cases/caserecords/900003/referrals`]);
    expect(fake.calls[0].init.method).toBe("GET");
    expect(referralsPath(900003)).toBe("/cases/caserecords/900003/referrals");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.live.map((item) => item.referralId)).toEqual([950001, 950002]);
    expect(result.data.deleted).toBe(1);
  });

  it("gives bad-json when the history is not a page or the referrals are not a list", async () => {
    const history = client(() => json(200, { items: "none" }));
    expect(await getCaseHistory(history.api, 910001)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    const referrals = client(() => json(200, { items: [] }));
    expect(await getReferrals(referrals.api, 900003)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives a 403 as an http failure and sends the call once", async () => {
    const history = client(() => json(403, {}));
    expect(await getCaseHistory(history.api, 910001)).toEqual({ ok: false, kind: "http", status: 403 });
    expect(history.fake.calls).toHaveLength(1);
    const referrals = client(() => json(403, {}));
    expect(await getReferrals(referrals.api, 900003)).toEqual({ ok: false, kind: "http", status: 403 });
    expect(referrals.fake.calls).toHaveLength(1);
  });

  it("sends no call for an id that is not a whole number from 1", async () => {
    const { api, fake } = client(() => json(200, []));
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(await getCaseHistory(api, id)).toEqual({ ok: false, kind: "bad-path" });
      expect(await getReferrals(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });
});

describe("the case records of a scheme", () => {
  const SCHEME = 800001;
  const LIST = `${DEV}/cases/caserecords/`;
  const pageJson = () => JSON.parse(recordPageRaw) as Record<string, unknown>;

  async function urlOf(filter: Parameters<typeof listCaseRecords>[1], skip = 0): Promise<string> {
    const { api, fake } = client(() => json(200, pageJson()));
    const result = await listCaseRecords(api, filter, skip);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].init.method).toBe("GET");
    return fake.calls[0].url;
  }

  it("reads one page of 100 with Schemes=<id>, and sends no SortBy or SortDirection", async () => {
    const url = await urlOf({ schemeId: SCHEME });
    expect(url).toBe(`${LIST}?Schemes=${SCHEME}&Skip=0&Size=100`);
    expect(query(url, "SortBy")).toBeNull();
    expect(query(url, "SortDirection")).toBeNull();
  });

  it("sends the status filter as the text that Core reads", async () => {
    expect(await urlOf({ schemeId: SCHEME, statuses: ["On Cover"] })).toBe(`${LIST}?Schemes=${SCHEME}&Statuses=On%20Cover&Skip=0&Size=100`);
    expect(await urlOf({ schemeId: SCHEME, statuses: ["Imminent"] })).toBe(`${LIST}?Schemes=${SCHEME}&Statuses=Imminent&Skip=0&Size=100`);
    expect(await urlOf({ schemeId: SCHEME, statuses: ["Pending"] })).toBe(`${LIST}?Schemes=${SCHEME}&Statuses=Pending&Skip=0&Size=100`);
  });

  it("sends the type filter as the text that Core reads", async () => {
    expect(await urlOf({ schemeId: SCHEME, types: ["First Premium"] })).toBe(`${LIST}?Schemes=${SCHEME}&Types=First%20Premium&Skip=0&Size=100`);
  });

  // Core reads each repeated key and splits each value at commas (BaseApi/Middleware/CommaSeparatedListModelBinder.cs:54-69).
  it("sends two statuses and two types as repeated keys", async () => {
    expect(await urlOf({ schemeId: SCHEME, statuses: ["Quotation", "On Cover"], types: ["First Premium", "Renewal"] })).toBe(
      `${LIST}?Schemes=${SCHEME}&Statuses=Quotation&Statuses=On%20Cover&Types=First%20Premium&Types=Renewal&Skip=0&Size=100`,
    );
  });

  it("sends no Statuses or Types for an empty list", async () => {
    expect(await urlOf({ schemeId: SCHEME, statuses: [], types: [] })).toBe(`${LIST}?Schemes=${SCHEME}&Skip=0&Size=100`);
  });

  // Core compares EndDate as the end of that day (CasesApi/DAL/CaseRecordsDb.cs:327-332), so the date alone includes the whole day.
  it("sends the date type with the from date and the to date, as dates only", async () => {
    expect(await urlOf({ schemeId: SCHEME, dateType: "InceptionDate", from: "2026-11-20", to: "2026-11-26" })).toBe(
      `${LIST}?Schemes=${SCHEME}&DateType=InceptionDate&StartDate=2026-11-20&EndDate=2026-11-26&Skip=0&Size=100`,
    );
    expect(await urlOf({ schemeId: SCHEME, dateType: "CreatedDate", from: "2026-11-20" })).toBe(
      `${LIST}?Schemes=${SCHEME}&DateType=CreatedDate&StartDate=2026-11-20&Skip=0&Size=100`,
    );
    expect(await urlOf({ schemeId: SCHEME, dateType: "RenewalDate", to: "2026-11-26" })).toBe(
      `${LIST}?Schemes=${SCHEME}&DateType=RenewalDate&EndDate=2026-11-26&Skip=0&Size=100`,
    );
  });

  it("sends no date type when the filter has no date", async () => {
    expect(await urlOf({ schemeId: SCHEME, dateType: "InceptionDate" })).toBe(`${LIST}?Schemes=${SCHEME}&Skip=0&Size=100`);
  });

  it("sends every filter together, and Skip for a later page", async () => {
    const url = await urlOf(
      { schemeId: SCHEME, statuses: ["Quotation"], types: ["Renewal"], dateType: "CreatedDate", from: "2026-11-01", to: "2026-11-30" },
      100,
    );
    expect(url).toBe(
      `${LIST}?Schemes=${SCHEME}&Statuses=Quotation&Types=Renewal&DateType=CreatedDate&StartDate=2026-11-01&EndDate=2026-11-30&Skip=100&Size=100`,
    );
  });

  it("gives the parsed page and the path that it read", async () => {
    const { api } = client(() => json(200, pageJson()));
    const result = await listCaseRecords(api, { schemeId: SCHEME }, 0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.path).toBe(`/cases/caserecords/?Schemes=${SCHEME}&Skip=0&Size=100`);
    expect(result.data.problems).toEqual([]);
    expect(result.data.page.totalItemCount).toBe(3);
    expect(result.data.page.items.map((row) => [row.caseRecordId, row.caseId])).toEqual([
      [900003, 910002],
      [900002, 910001],
      [900001, 910001],
    ]);
  });

  it("gives bad-json for an answer that is not a page", async () => {
    const { api } = client(() => json(200, [{ caseRecordId: 1 }]));
    expect(await listCaseRecords(api, { schemeId: SCHEME }, 0)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives the 403 of Core as it is", async () => {
    const { api, fake } = client(() => json(403, {}));
    const result = await listCaseRecords(api, { schemeId: SCHEME }, 0);
    expect(result).toMatchObject({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(1);
  });

  it("sends no call for a filter or a skip that is not valid", async () => {
    const { api, fake } = client(() => json(200, pageJson()));
    const bad: [Parameters<typeof listCaseRecords>[1], number][] = [
      [{ schemeId: 0 }, 0],
      [{ schemeId: 1.5 }, 0],
      [{ schemeId: SCHEME }, -100],
      [{ schemeId: SCHEME }, 1.5],
      [{ schemeId: SCHEME, statuses: ["Referral" as never] }, 0],
      [{ schemeId: SCHEME, statuses: ["Quotation", "Quotation"] }, 0],
      [{ schemeId: SCHEME, types: ["Endorsement" as never] }, 0],
      [{ schemeId: SCHEME, from: "2026-11-27", to: "2026-11-26" }, 0],
      [{ schemeId: SCHEME, dateType: "QuoteDate" as never, from: "2026-11-20" }, 0],
      [{ schemeId: SCHEME, from: "20/11/2026" }, 0],
      [{ schemeId: SCHEME, to: "2026-02-30" }, 0],
      [{ schemeId: SCHEME, to: "2026-11-26&Cases=1" }, 0],
    ];
    for (const [filter, skip] of bad) expect(await listCaseRecords(api, filter, skip)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});
