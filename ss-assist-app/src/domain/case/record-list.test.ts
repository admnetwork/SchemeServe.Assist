import { describe, expect, it } from "vitest";
import pageRaw from "../../../test/fixtures/case/record-page.json?raw";
import { parseCaseRecordPage } from "./record-list";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture. It has the shape of a saved GET /cases/caserecords/?Schemes={id} page.
function fixture(): Node {
  return JSON.parse(pageRaw) as Node;
}

function items(page: Node): Node[] {
  return page.items as Node[];
}

const RECORD_FIELDS: [string, unknown, string][] = [
  ["caseRecordId", "900003", "expected a whole number"],
  ["caseId", 1.5, "expected a whole number"],
  ["clientId", null, "expected a whole number"],
  ["schemeId", "800001", "expected a whole number"],
  ["referred", "true", "expected true or false"],
  ["status", null, "expected a string"],
  ["type", 1, "expected a string"],
  ["inceptionDate", null, "expected a string"],
  ["expiryDate", 20310131, "expected a string"],
  ["createdDate", false, "expected a string"],
  ["totalPremium", "1033.00", "expected a number"],
  ["caseRecordRiskGroups", {}, "expected a list or null"],
  ["tags", "none", "expected a list or null"],
];

const PAGE_FIELDS: [string, unknown, string][] = [
  ["skip", "0", "expected a whole number"],
  ["size", null, "expected a whole number"],
  ["totalItemCount", 3.5, "expected a whole number"],
  ["items", {}, "expected a list"],
];

describe("parseCaseRecordPage", () => {
  it("reads the synthetic page with no problems", () => {
    const { page, problems } = parseCaseRecordPage(fixture());
    expect(problems).toEqual([]);
    expect(page).toEqual({
      skip: 0,
      size: 100,
      totalItemCount: 3,
      items: [
        {
          caseRecordId: 900003,
          caseId: 910002,
          clientId: 700001,
          schemeId: 800001,
          agentId: 600001,
          referred: true,
          status: "Quotation",
          type: "First Premium",
          inceptionDate: "2030-02-01T00:00:00",
          expiryDate: "2031-01-31T00:00:00",
          createdDate: "2030-01-15T10:00:00",
          totalPremium: 1033,
          riskGroupIds: [11, 12],
          tagIds: [],
        },
        expect.objectContaining({ caseRecordId: 900002, status: "On Cover", type: "Adjustment", tagIds: [31] }),
        expect.objectContaining({ caseRecordId: 900001, status: "User Saved", riskGroupIds: [11] }),
      ],
    });
  });

  it("keeps the order of the page, which Core gives newest first", () => {
    const { page } = parseCaseRecordPage(fixture());
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900003, 900002, 900001]);
  });

  it("keeps a status that is not a known label as text", () => {
    const json = fixture();
    items(json)[0]!.status = "Imminent";
    const { page, problems } = parseCaseRecordPage(json);
    expect(problems).toEqual([]);
    expect(page?.items[0]?.status).toBe("Imminent");
  });

  it("reads a record with no agent id, or with another shape of it", () => {
    const json = fixture();
    delete items(json)[0]!.agentId;
    items(json)[1]!.agentId = null;
    const { page, problems } = parseCaseRecordPage(json);
    expect(problems).toEqual([]);
    expect(page?.items.map((row) => row.agentId)).toEqual([undefined, undefined, 600001]);
  });

  it("reads null caseRecordRiskGroups and tags as empty lists", () => {
    const json = fixture();
    items(json)[1]!.caseRecordRiskGroups = null;
    items(json)[1]!.tags = null;
    const { page, problems } = parseCaseRecordPage(json);
    expect(problems).toEqual([]);
    expect(page?.items[1]).toEqual(expect.objectContaining({ riskGroupIds: [], tagIds: [] }));
  });

  it.each(RECORD_FIELDS)("leaves out a record with a wrong %s and names it in a problem", (key, value, message) => {
    const json = fixture();
    items(json)[1]![key] = value;
    const { page, problems } = parseCaseRecordPage(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900003, 900001]);
    expect(problems).toEqual([
      { index: 1, id: key === "caseRecordId" ? null : 900002, issues: [{ path: `$.items[1].${key}`, message }] },
    ]);
  });

  it.each(RECORD_FIELDS.map(([key]) => key))("leaves out a record with no %s and names it in a problem", (key) => {
    const json = fixture();
    delete items(json)[2]![key];
    const { page, problems } = parseCaseRecordPage(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900003, 900002]);
    expect(problems).toEqual([
      { index: 2, id: key === "caseRecordId" ? null : 900001, issues: [{ path: `$.items[2].${key}`, message: "missing" }] },
    ]);
  });

  it("names the path of a wrong risk group and a wrong tag", () => {
    const json = fixture();
    (items(json)[0]!.caseRecordRiskGroups as Node[])[1]!.riskGroupId = "12";
    (items(json)[1]!.tags as unknown[])[0] = 31;
    const { page, problems } = parseCaseRecordPage(json);
    expect(page?.items.map((row) => row.caseRecordId)).toEqual([900001]);
    expect(problems).toEqual([
      {
        index: 0,
        id: 900003,
        issues: [{ path: "$.items[0].caseRecordRiskGroups[1].riskGroupId", message: "expected a whole number" }],
      },
      { index: 1, id: 900002, issues: [{ path: "$.items[1].tags[0]", message: "expected an object" }] },
    ]);
  });

  it.each(PAGE_FIELDS)("reads no page when %s is wrong", (key, value, message) => {
    const json = fixture();
    json[key] = value;
    expect(parseCaseRecordPage(json)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message }] }],
    });
  });

  it.each(PAGE_FIELDS.map(([key]) => key))("reads no page when %s is missing", (key) => {
    const json = fixture();
    delete json[key];
    expect(parseCaseRecordPage(json)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: `$.${key}`, message: "missing" }] }],
    });
  });

  it("reads no page from null", () => {
    expect(parseCaseRecordPage(null)).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("reads no page from an object with none of the page fields", () => {
    const { page, problems } = parseCaseRecordPage({ caseRecordId: 900001 });
    expect(page).toBeNull();
    expect(problems).toEqual([
      {
        index: null,
        id: null,
        issues: [
          { path: "$.skip", message: "missing" },
          { path: "$.size", message: "missing" },
          { path: "$.totalItemCount", message: "missing" },
          { path: "$.items", message: "missing" },
        ],
      },
    ]);
  });

  it("reads no page from a list of numbers", () => {
    expect(parseCaseRecordPage([1, 2, 3])).toEqual({
      page: null,
      problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected an object" }] }],
    });
  });

  it("gives one problem for each item of a list of numbers", () => {
    const json = fixture();
    json.items = [1, 2];
    const { page, problems } = parseCaseRecordPage(json);
    expect(page?.items).toEqual([]);
    expect(page?.totalItemCount).toBe(3);
    expect(problems).toEqual([
      { index: 0, id: null, issues: [{ path: "$.items[0]", message: "expected an object" }] },
      { index: 1, id: null, issues: [{ path: "$.items[1]", message: "expected an object" }] },
    ]);
  });

  it("does not throw on any value", () => {
    for (const value of [undefined, 0, "", true, [], {}, [null], { items: [null] }]) {
      expect(() => parseCaseRecordPage(value)).not.toThrow();
    }
  });
});
