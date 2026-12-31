import { describe, expect, it } from "vitest";
import historyRaw from "../../../test/fixtures/case/history.json?raw";
import { parseCaseHistory } from "./history";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture. It has the shape of a saved GET /cases/{id}/history page:
// the items come oldest first, and caseRecordRiskGroups and tags are null.
function fixture(): Node {
  return JSON.parse(historyRaw) as Node;
}

function items(page: Node): Node[] {
  return page.items as Node[];
}

const RECORD_FIELDS: [string, unknown, string][] = [
  ["caseRecordId", null, "expected a whole number"],
  ["caseId", "910001", "expected a whole number"],
  ["clientId", 7.5, "expected a whole number"],
  ["schemeId", [], "expected a whole number"],
  ["referred", 0, "expected true or false"],
  ["status", 3, "expected a string"],
  ["type", null, "expected a string"],
  ["inceptionDate", {}, "expected a string"],
  ["expiryDate", null, "expected a string"],
  ["createdDate", 1, "expected a string"],
  ["totalPremium", null, "expected a number"],
  ["caseRecordRiskGroups", "none", "expected a list or null"],
  ["tags", 0, "expected a list or null"],
];

const PAGE_FIELDS: [string, unknown, string][] = [
  ["skip", null, "expected a whole number"],
  ["size", "20", "expected a whole number"],
  ["totalItemCount", "3", "expected a whole number"],
  ["items", null, "expected a list"],
];

describe("parseCaseHistory", () => {
  it("reads the history with null caseRecordRiskGroups and tags", () => {
    const { page, problems } = parseCaseHistory(fixture());
    expect(problems).toEqual([]);
    expect(page?.items).toHaveLength(3);
    for (const row of page?.items ?? []) {
      expect(row.riskGroupIds).toEqual([]);
      expect(row.tagIds).toEqual([]);
    }
  });

  it("sorts the records by caseRecordId, newest first, because Core returns them oldest first", () => {
    const { page } = parseCaseHistory(fixture());
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900004, 900002, 900001]);
    expect(page?.items[0]).toEqual({
      caseRecordId: 900004,
      caseId: 910001,
      clientId: 700001,
      schemeId: 800001,
      agentId: 600001,
      referred: true,
      status: "Quotation",
      type: "Renewal",
      inceptionDate: "2030-02-01T00:00:00",
      expiryDate: "2031-01-31T00:00:00",
      createdDate: "2031-01-02T08:00:00",
      totalPremium: 1033,
      riskGroupIds: [],
      tagIds: [],
    });
  });

  it("sorts records that come in any order", () => {
    const json = fixture();
    const [first, second, third] = items(json);
    json.items = [second, third, first];
    const { page } = parseCaseHistory(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900004, 900002, 900001]);
  });

  it("gives the newest record as the latest when the page holds the whole history", () => {
    const { latest } = parseCaseHistory(fixture());
    expect(latest?.caseRecordId).toBe(900004);
  });

  it("gives no latest record when a record did not parse", () => {
    const json = fixture();
    items(json)[2]!.status = null;
    const { page, latest, problems } = parseCaseHistory(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900002, 900001]);
    expect(problems).toHaveLength(1);
    expect(latest).toBeNull();
  });

  it("gives no latest record when the history has more records than the page", () => {
    const json = fixture();
    json.totalItemCount = 25;
    const { page, latest, problems } = parseCaseHistory(json);
    expect(problems).toEqual([]);
    expect(page?.items).toHaveLength(3);
    expect(latest).toBeNull();
  });

  it("gives no latest record when the response is not a page", () => {
    expect(parseCaseHistory(null).latest).toBeNull();
  });

  it("keeps the page fields", () => {
    const { page } = parseCaseHistory(fixture());
    expect(page).toEqual(expect.objectContaining({ skip: 0, size: 20, totalItemCount: 3 }));
  });

  it.each(RECORD_FIELDS)("leaves out a record with a wrong %s and names it in a problem", (key, value, message) => {
    const json = fixture();
    items(json)[0]![key] = value;
    const { page, problems } = parseCaseHistory(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900004, 900002]);
    expect(problems).toEqual([
      { index: 0, id: key === "caseRecordId" ? null : 900001, issues: [{ path: `$.items[0].${key}`, message }] },
    ]);
  });

  it.each(RECORD_FIELDS.map(([key]) => key))("leaves out a record with no %s and names it in a problem", (key) => {
    const json = fixture();
    delete items(json)[1]![key];
    const { page, problems } = parseCaseHistory(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900004, 900001]);
    expect(problems).toEqual([
      { index: 1, id: key === "caseRecordId" ? null : 900002, issues: [{ path: `$.items[1].${key}`, message: "missing" }] },
    ]);
  });

  it.each(PAGE_FIELDS)("reads no history when %s is wrong", (key, value, message) => {
    const json = fixture();
    json[key] = value;
    expect(parseCaseHistory(json)).toEqual({
      page: null,
      latest: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message }] }],
    });
  });

  it.each(PAGE_FIELDS.map(([key]) => key))("reads no history when %s is missing", (key) => {
    const json = fixture();
    delete json[key];
    expect(parseCaseHistory(json)).toEqual({
      page: null,
      latest: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message: "missing" }] }],
    });
  });

  it("reads no history from null", () => {
    expect(parseCaseHistory(null)).toEqual({
      page: null,
      latest: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("reads no history from an object with none of the page fields", () => {
    const { page, problems } = parseCaseHistory({ status: "Quotation" });
    expect(page).toBeNull();
    expect(problems[0]?.issues.map((issue) => issue.path)).toEqual(["$.skip", "$.size", "$.totalItemCount", "$.items"]);
  });

  it("reads no history from a list of numbers", () => {
    expect(parseCaseHistory([900001, 900002])).toEqual({
      page: null,
      latest: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("gives one problem for each item of a list of numbers", () => {
    const json = fixture();
    json.items = [900001];
    expect(parseCaseHistory(json)).toEqual({
      page: { skip: 0, size: 20, totalItemCount: 3, items: [] },
      latest: null,
      problems: [{ index: 0, id: null, issues: [{ path: "$.items[0]", message: "expected an object" }] }],
    });
  });
});
