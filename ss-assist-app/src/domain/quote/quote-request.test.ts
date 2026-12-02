import { describe, expect, it } from "vitest";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import { expiryLeftOut, leftOutNames, parseQuoteRequest, requestFitsStart, readCoverDate, requestCover, requestIssues, requestNote, type QuoteRequest } from "./quote-request";

// Slice 5 Task 21: code reads the JSON body of a POST /quote/ call. Synthetic bodies only.

const OPEN = { schemeId: 55 };
const CASE_ID = 910001;
// The open scheme, the open case, and the purpose that the person picked.
const CASE_OPEN = (purpose: "new-business" | "adjustment" | "renewal") => ({ schemeId: 55, caseId: CASE_ID, purpose });

function body(value: unknown): string {
  return JSON.stringify(value);
}

function newBusiness(overrides: Record<string, unknown> = {}) {
  return {
    SchemeId: 55,
    Answers: [
      { questionName: "PolicyholderType", value: "Company" },
      { questionName: "RolloverYN", value: "No" },
    ],
    ...overrides,
  };
}

describe("parseQuoteRequest", () => {
  it("reads a new business body", () => {
    const result = parseQuoteRequest(
      body(newBusiness({ InceptionDate: "2026-12-08", ExpiryDate: "2027-12-07", ClientId: 700001, AgentId: 600001 })),
      OPEN,
    );
    expect(result).toEqual({
      ok: true,
      request: {
        kind: "new-business",
        schemeId: 55,
        answers: [
          { questionName: "PolicyholderType", value: "Company" },
          { questionName: "RolloverYN", value: "No" },
        ],
        nullNames: [],
        cover: { inceptionDate: "2026-12-08", expiryDate: "2027-12-07" },
        clientId: 700001,
        agentId: 600001,
      },
    });
  });

  it("matches each key with no regard to case", () => {
    for (const keys of [
      { scheme: "schemeId", answers: "answers", name: "questionName", value: "value" },
      { scheme: "SCHEMEID", answers: "ANSWERS", name: "QUESTIONNAME", value: "VALUE" },
      { scheme: "SchemeId", answers: "Answers", name: "QuestionName", value: "Value" },
    ]) {
      const text = body({ [keys.scheme]: 55, [keys.answers]: [{ [keys.name]: "RolloverYN", [keys.value]: "No" }], inceptiondate: "2026-12-08" });
      const result = parseQuoteRequest(text, OPEN);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.request.answers).toEqual([{ questionName: "RolloverYN", value: "No" }]);
      expect(result.request.cover).toEqual({ inceptionDate: "2026-12-08" });
    }
  });

  it("leaves out an answer whose value is null, and names it", () => {
    const result = parseQuoteRequest(
      body(newBusiness({ Answers: [{ questionName: "RolloverYN", value: "No" }, { questionName: "BrokerName", value: null }, { questionName: "Detail" }] })),
      OPEN,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.request.answers).toEqual([{ questionName: "RolloverYN", value: "No" }]);
    expect(result.request.nullNames).toEqual(["BrokerName", "Detail"]);
    expect(requestNote(result.request)).toBe("1 answer read. Left out, because the value is null: BrokerName, Detail.");
  });

  it("reads SchemeId, ClientId, and AgentId as a number or a string of digits, as Newtonsoft binds an int", () => {
    const result = parseQuoteRequest(body(newBusiness({ SchemeId: "55", ClientId: "700001", AgentId: "600001" })), OPEN);
    expect(result.ok && result.request).toMatchObject({ schemeId: 55, clientId: 700001, agentId: 600001 });
    const open = parseQuoteRequest(body(newBusiness({ SchemeId: "71616" })), { schemeId: 71616 });
    expect(open.ok && open.request.schemeId).toBe(71616);
  });

  it("keeps an empty string value, because Core stores it", () => {
    const result = parseQuoteRequest(body(newBusiness({ Answers: [{ questionName: "RolloverYN", value: "" }] })), OPEN);
    expect(result.ok && result.request.answers).toEqual([{ questionName: "RolloverYN", value: "" }]);
  });

  describe("refuses the whole file", () => {
    it("when the text is not valid JSON", () => {
      expect(parseQuoteRequest("{ SchemeId: 55", OPEN)).toEqual({ ok: false, refusal: { kind: "not-json" } });
    });

    it("when the top level is not an object", () => {
      expect(parseQuoteRequest("[]", OPEN)).toEqual({ ok: false, refusal: { kind: "not-object" } });
      expect(parseQuoteRequest("null", OPEN)).toEqual({ ok: false, refusal: { kind: "not-object" } });
      expect(parseQuoteRequest('"text"', OPEN)).toEqual({ ok: false, refusal: { kind: "not-object" } });
    });

    it("when Answers is missing or is not a list", () => {
      expect(parseQuoteRequest(body({ SchemeId: 55 }), OPEN)).toEqual({ ok: false, refusal: { kind: "no-answers" } });
      expect(parseQuoteRequest(body({ SchemeId: 55, Answers: {} }), OPEN)).toEqual({ ok: false, refusal: { kind: "no-answers" } });
    });

    it("when an answer has no string questionName", () => {
      expect(parseQuoteRequest(body(newBusiness({ Answers: [{ value: "No" }] })), OPEN)).toEqual({ ok: false, refusal: { kind: "no-name", position: 1 } });
      expect(parseQuoteRequest(body(newBusiness({ Answers: [{ questionName: "A", value: "x" }, { questionName: 7, value: "No" }] })), OPEN)).toEqual({
        ok: false,
        refusal: { kind: "no-name", position: 2 },
      });
      expect(parseQuoteRequest(body(newBusiness({ Answers: ["RolloverYN"] })), OPEN)).toEqual({ ok: false, refusal: { kind: "no-name", position: 1 } });
    });

    it("when a value is not a string or null, and names the answer", () => {
      for (const value of [12, true, ["No"], { text: "No" }]) {
        expect(parseQuoteRequest(body(newBusiness({ Answers: [{ questionName: "SumInsured", value }] })), OPEN)).toEqual({
          ok: false,
          refusal: { kind: "value", name: "SumInsured" },
        });
      }
    });

    it("when two answers have the same name with no regard to case, and names them", () => {
      const text = body(newBusiness({ Answers: [{ questionName: "RolloverYN", value: "No" }, { questionName: "rolloveryn", value: "Yes" }] }));
      expect(parseQuoteRequest(text, OPEN)).toEqual({ ok: false, refusal: { kind: "duplicate", names: ["RolloverYN", "rolloveryn"] } });
    });

    it("when SchemeId is not the open scheme, and names both ids", () => {
      expect(parseQuoteRequest(body(newBusiness({ SchemeId: 71616 })), OPEN)).toEqual({ ok: false, refusal: { kind: "other-scheme", given: 71616, open: 55 } });
      expect(parseQuoteRequest(body(newBusiness({ SchemeId: "71616" })), OPEN)).toEqual({ ok: false, refusal: { kind: "other-scheme", given: 71616, open: 55 } });
    });

    it("when SchemeId is not a scheme id, and holds no value of the body", () => {
      for (const value of ["scheme 55", "5.5", "-55", "", 5.5, -55, true, { id: 55 }, ["55"], "x".repeat(5000)]) {
        expect(parseQuoteRequest(body(newBusiness({ SchemeId: value })), OPEN)).toEqual({ ok: false, refusal: { kind: "not-scheme-id" } });
      }
    });

    it("when the body has both a SchemeId and a CaseId", () => {
      expect(parseQuoteRequest(body({ caseid: 910001, SchemeId: 55, Answers: [] }), OPEN)).toEqual({ ok: false, refusal: { kind: "both-ids" } });
      expect(parseQuoteRequest(body({ CaseId: 910001, SchemeId: 55, Answers: [] }), CASE_OPEN("adjustment"))).toEqual({ ok: false, refusal: { kind: "both-ids" } });
    });

    it("when the body has no SchemeId and no CaseId", () => {
      expect(parseQuoteRequest(body({ Answers: [] }), OPEN)).toEqual({ ok: false, refusal: { kind: "no-ids" } });
      expect(parseQuoteRequest(body({ SchemeId: null, CaseId: null, Answers: [] }), CASE_OPEN("renewal"))).toEqual({ ok: false, refusal: { kind: "no-ids" } });
    });

    it("when the text is longer than the submission limit", () => {
      const padding = " ".repeat(SUBMISSION_MAX_CHARACTERS);
      expect(parseQuoteRequest(`${body(newBusiness())}${padding}`, OPEN)).toEqual({ ok: false, refusal: { kind: "too-long" } });
    });
  });
});

// Slice 5 Task 25: the kind of the body and the purpose that the person picked.
describe("the kind and the purpose", () => {
  function caseBody(overrides: Record<string, unknown> = {}) {
    return { CaseId: CASE_ID, Answers: [{ questionName: "RolloverYN", value: "Yes" }], ...overrides };
  }

  it("reads a body with CaseId and no SchemeId as an adjustment when the person picked Adjustment for the open case", () => {
    const result = parseQuoteRequest(body(caseBody({ InceptionDate: "2026-12-01", ExpiryDate: "2027-09-30" })), CASE_OPEN("adjustment"));
    expect(result).toEqual({
      ok: true,
      request: {
        kind: "adjustment",
        schemeId: 55,
        caseId: CASE_ID,
        answers: [{ questionName: "RolloverYN", value: "Yes" }],
        nullNames: [],
        cover: { inceptionDate: "2026-12-01", expiryDate: "2027-09-30" },
      },
    });
  });

  it("reads a body with CaseId and no SchemeId as a renewal when the person picked Renewal for the open case", () => {
    const result = parseQuoteRequest(body(caseBody({ caseid: String(CASE_ID), CaseId: undefined })), CASE_OPEN("renewal"));
    expect(result.ok && result.request).toMatchObject({ kind: "renewal", caseId: CASE_ID, answers: [{ questionName: "RolloverYN", value: "Yes" }] });
  });

  it("refuses a CaseId that is not the open case, and names both cases", () => {
    expect(parseQuoteRequest(body(caseBody({ CaseId: 910099 })), CASE_OPEN("adjustment"))).toEqual({
      ok: false,
      refusal: { kind: "other-case", given: 910099, open: CASE_ID },
    });
  });

  it("refuses a CaseId with no open case, and names the case to open", () => {
    expect(parseQuoteRequest(body(caseBody()), { schemeId: 55, purpose: "adjustment" })).toEqual({ ok: false, refusal: { kind: "other-case", given: CASE_ID } });
    expect(parseQuoteRequest(body(caseBody()), OPEN)).toEqual({ ok: false, refusal: { kind: "other-case", given: CASE_ID } });
  });

  it("refuses a body for the open case when the person picked New business, and says to pick Adjustment or Renewal", () => {
    expect(parseQuoteRequest(body(caseBody()), CASE_OPEN("new-business"))).toEqual({ ok: false, refusal: { kind: "pick-case-purpose", caseId: CASE_ID } });
  });

  it("refuses a CaseId that is not a case id, and holds no value of the body", () => {
    for (const value of ["case 1", "1.5", -4, 1.5, true, {}, ["910001"]]) {
      expect(parseQuoteRequest(body(caseBody({ CaseId: value })), CASE_OPEN("adjustment"))).toEqual({ ok: false, refusal: { kind: "not-case-id" } });
    }
  });

  it("refuses a body with a SchemeId when the person picked Adjustment or Renewal, and says to pick New business", () => {
    expect(parseQuoteRequest(body(newBusiness()), CASE_OPEN("adjustment"))).toEqual({ ok: false, refusal: { kind: "pick-new-business" } });
    expect(parseQuoteRequest(body(newBusiness()), CASE_OPEN("renewal"))).toEqual({ ok: false, refusal: { kind: "pick-new-business" } });
  });

  it("reads a new business body with a case open when the person picked New business", () => {
    const result = parseQuoteRequest(body(newBusiness()), CASE_OPEN("new-business"));
    expect(result.ok && result.request.kind).toBe("new-business");
  });

  it("keeps ClientId and AgentId of an adjustment or a renewal body as ids that Core does not use, and reads no id", () => {
    for (const purpose of ["adjustment", "renewal"] as const) {
      const result = parseQuoteRequest(body(caseBody({ ClientId: 700001, agentid: "x" })), CASE_OPEN(purpose));
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.request.unusedIds).toEqual(["clientId", "agentId"]);
      expect(result.request).not.toHaveProperty("clientId");
      expect(result.request).not.toHaveProperty("agentId");
    }
  });
});

// Slice 5 Task 22: the issues that block Confirm. A synthetic set with a question and a multi-page with one column.
function issueSet() {
  return setOf([
    page("Page1", [
      q("PolicyholderType", "DropDown"),
      q("RolloverYN", "Radio"),
      q("Properties", "MultiPage", { columns: [col("Type", "Text"), col("Value", "Money"), col("Location", "Address")] }),
      q("Extras", "Text", { columns: [col("Note", "Text")] }),
      q("Address", "Address"),
    ]),
  ]);
}

function requestOf(answers: { questionName: string; value: string }[], cover: QuoteRequest["cover"] = {}): QuoteRequest {
  return { kind: "new-business", schemeId: 55, answers, nullNames: [], cover };
}

function answer(questionName: string, value = "x") {
  return { questionName, value };
}

describe("requestIssues", () => {
  it("gives no issue for names of the set, without regard to case", () => {
    const request = requestOf([answer("PolicyholderType"), answer("rolloveryn"), answer("PROPERTIES_TYPE_ROW#0")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([]);
  });

  it("gives an issue for a name that is not in the set, and names it", () => {
    const request = requestOf([answer("PolicyholderType"), answer("PolicyholderTyp")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([{ key: "name:policyholdertyp", kind: "unknown-name", name: "PolicyholderTyp" }]);
  });

  it("matches a _Row<n> and a _Row#<n> cell to its column", () => {
    const request = requestOf([answer("Properties_Type_Row0"), answer("properties_value_row#0"), answer("Properties_Type_Row#1"), answer("Properties_Value_Row12")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([]);
  });

  it("gives an issue for a row suffix on a name that is not a column of a multi-row question", () => {
    const request = requestOf([answer("RolloverYN_Row0"), answer("Extras_Note_Row#0"), answer("Properties_Row0")]);
    expect(requestIssues(request, issueSet(), "new-business").map((issue) => issue.key)).toEqual(["name:rolloveryn_row0", "name:extras_note_row#0", "name:properties_row0"]);
  });

  it("gives an issue for a column of a multi-row question with no row suffix, because it is not a cell", () => {
    const request = requestOf([answer("Properties_Type")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([{ key: "name:properties_type", kind: "unknown-name", name: "Properties_Type" }]);
  });

  it("gives no issue for a generated name of a composite question, or for a column of a question that is not multi-row", () => {
    const request = requestOf([answer("Address_AddressLine1"), answer("Extras_Note")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([]);
  });

  it("knows a generated name of a composite column of a multi-row question only with a row suffix", () => {
    const known = requestOf([answer("Properties_Location_AddressLine1_Row#0"), answer("properties_location_postcode_row1")]);
    expect(requestIssues(known, issueSet(), "new-business")).toEqual([]);
    const bare = requestOf([answer("Properties_Location_AddressLine1")]);
    expect(requestIssues(bare, issueSet(), "new-business")).toEqual([
      { key: "name:properties_location_addressline1", kind: "unknown-name", name: "Properties_Location_AddressLine1" },
    ]);
  });

  it("gives an issue for a row cell of a column that the set does not have", () => {
    const request = requestOf([answer("Properties_Colour_Row0")]);
    expect(requestIssues(request, issueSet(), "new-business")).toEqual([{ key: "name:properties_colour_row0", kind: "unknown-name", name: "Properties_Colour_Row0" }]);
  });

  it("gives an issue when one body names the same cell in both row forms", () => {
    const request = requestOf([answer("Properties_Type_Row0", "a"), answer("Properties_Type_Row1", "b"), answer("properties_type_Row#0", "c")]);
    const issues = requestIssues(request, issueSet(), "new-business");
    expect(issues).toEqual([{ key: "row:properties_type_row#0", kind: "same-cell", names: ["Properties_Type_Row0", "properties_type_Row#0"] }]);
    // Leave out drops the _Row<n> form. Core drops it on the write too.
    expect(leftOutNames(issues, new Set(["row:properties_type_row#0"]))).toEqual(["Properties_Type_Row0"]);
  });

  it("reads both forms of a cover date, and gives an issue for any other form", () => {
    const readable = requestOf([], { inceptionDate: "2026-12-08", expiryDate: "2027-12-07T00:00:00.0000000Z" });
    expect(requestIssues(readable, issueSet(), "new-business")).toEqual([]);
    expect(requestCover(readable)).toEqual({ inceptionDate: "2026-12-08", expiryDate: "2027-12-07" });

    const unreadable = requestOf([], { inceptionDate: "08/12/2026", expiryDate: "2027-12-07T10:30:00" });
    expect(requestIssues(unreadable, issueSet(), "new-business")).toEqual([
      { key: "date:inceptionDate", kind: "cover-date", field: "inceptionDate" },
      { key: "date:expiryDate", kind: "cover-date", field: "expiryDate" },
    ]);
    // A date that Assist cannot read is never sent.
    expect(requestCover(unreadable)).toEqual({});
  });

  it("gives the names to leave out for the left-out issues only", () => {
    const request = requestOf([answer("Nope1"), answer("Nope2")], { inceptionDate: "soon" });
    const issues = requestIssues(request, issueSet(), "new-business");
    expect(issues.map((issue) => issue.key)).toEqual(["name:nope1", "name:nope2", "date:inceptionDate"]);
    expect(leftOutNames(issues, new Set(["name:nope2", "date:inceptionDate"]))).toEqual(["Nope2"]);
    expect(leftOutNames(issues, new Set())).toEqual([]);
  });
});

// Slice 5 Task 25: a cover date on a renewal body, and ids that an adjustment or a renewal does not use.
describe("the issues of an adjustment or a renewal body", () => {
  function caseRequest(kind: "adjustment" | "renewal", extra: Partial<QuoteRequest> = {}): QuoteRequest {
    return { kind, schemeId: 55, caseId: CASE_ID, answers: [answer("RolloverYN")], nullNames: [], cover: {}, ...extra };
  }

  it("gives a date-on-renewal issue for each cover date of a renewal body, readable or not, and no cover-date issue", () => {
    const request = caseRequest("renewal", { cover: { inceptionDate: "2027-10-01", expiryDate: "soon" } });
    expect(requestIssues(request, issueSet(), "renewal")).toEqual([
      { key: "renewal-date:inceptionDate", kind: "renewal-date", field: "inceptionDate" },
      { key: "renewal-date:expiryDate", kind: "renewal-date", field: "expiryDate" },
    ]);
  });

  it("gives a date-on-renewal issue for a cover date of a renewal body that is not text", () => {
    const result = parseQuoteRequest(body({ CaseId: CASE_ID, Answers: [], ExpiryDate: 20271001 }), CASE_OPEN("renewal"));
    expect(result.ok && requestIssues(result.request, issueSet(), "renewal")).toEqual([{ key: "renewal-date:expiryDate", kind: "renewal-date", field: "expiryDate" }]);
  });

  it("gives no date-on-renewal issue for a renewal body with no cover date, or with a null one", () => {
    expect(requestIssues(caseRequest("renewal"), issueSet(), "renewal")).toEqual([]);
    const result = parseQuoteRequest(body({ CaseId: CASE_ID, Answers: [], InceptionDate: null }), CASE_OPEN("renewal"));
    expect(result.ok && requestIssues(result.request, issueSet(), "renewal")).toEqual([]);
  });

  it("reads the cover dates of an adjustment body as for new business", () => {
    const request = caseRequest("adjustment", { cover: { inceptionDate: "2026-12-01T00:00:00", expiryDate: "30/09/2027" } });
    expect(requestIssues(request, issueSet(), "adjustment")).toEqual([{ key: "date:expiryDate", kind: "cover-date", field: "expiryDate" }]);
    expect(requestCover(request)).toEqual({ inceptionDate: "2026-12-01" });
  });

  it("gives an issue for each id that Core's model for an adjustment or a renewal does not have", () => {
    for (const purpose of ["adjustment", "renewal"] as const) {
      const request = caseRequest(purpose, { unusedIds: ["clientId", "agentId"] });
      expect(requestIssues(request, issueSet(), purpose)).toEqual([
        { key: "unused:clientId", kind: "unused-id", field: "clientId", purpose },
        { key: "unused:agentId", kind: "unused-id", field: "agentId", purpose },
      ]);
      // Leave out on such an issue leaves out no answer.
      expect(leftOutNames(requestIssues(request, issueSet(), purpose), new Set(["unused:clientId", "unused:agentId"]))).toEqual([]);
    }
  });

  it("leaves out no answer for a left-out date-on-renewal issue", () => {
    const request = caseRequest("renewal", { cover: { inceptionDate: "2027-10-01" } });
    expect(leftOutNames(requestIssues(request, issueSet(), "renewal"), new Set(["renewal-date:inceptionDate"]))).toEqual([]);
  });
});

describe("a cover date that is not text", () => {
  it("gives a cover-date issue, and the date is not sent", () => {
    for (const value of [20261208, true, {}, ["2026-12-08"]]) {
      const result = parseQuoteRequest(body(newBusiness({ InceptionDate: value, ExpiryDate: "2027-12-07" })), OPEN);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(requestIssues(result.request, issueSet(), "new-business")).toEqual([{ key: "date:inceptionDate", kind: "cover-date", field: "inceptionDate" }]);
      expect(requestCover(result.request)).toEqual({ expiryDate: "2027-12-07" });
    }
  });

  it("gives no issue for a null cover date", () => {
    const result = parseQuoteRequest(body(newBusiness({ InceptionDate: null })), OPEN);
    expect(result.ok && requestIssues(result.request, issueSet(), "new-business")).toEqual([]);
  });
});

describe("readCoverDate", () => {
  it("reads yyyy-MM-dd as it is", () => {
    expect(readCoverDate("2026-12-08")).toBe("2026-12-08");
  });

  it("reads yyyy-MM-ddT00:00:00 with an optional fraction and an optional Z as its date part", () => {
    for (const value of ["2026-12-08T00:00:00", "2026-12-08T00:00:00Z", "2026-12-08T00:00:00.000", "2026-12-08T00:00:00.0000000Z"]) {
      expect(readCoverDate(value)).toBe("2026-12-08");
    }
  });

  it("reads no other form", () => {
    for (const value of ["", "08/12/2026", "2026-12-8", "2026-12-08T10:30:00", "2026-12-08T00:00:00+01:00", "2026-12-08 00:00:00", "2026-12-08T00:00", "2026-12-08T00:00:00.Z", " 2026-12-08"]) {
      expect(readCoverDate(value)).toBeNull();
    }
  });

  it("reads no date that the calendar does not have", () => {
    for (const value of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-12-32T00:00:00"]) expect(readCoverDate(value)).toBeNull();
  });
});

// The points of the review of Task 25.
describe("the expiry order of an adjustment body", () => {
  function adjustmentOf(cover: QuoteRequest["cover"]): QuoteRequest {
    return { kind: "adjustment", schemeId: 55, caseId: CASE_ID, answers: [], nullNames: [], cover };
  }

  it("gives an issue for an ExpiryDate on or before the InceptionDate", () => {
    const issues = requestIssues(adjustmentOf({ inceptionDate: "2026-12-01", expiryDate: "2026-11-01" }), issueSet(), "adjustment", "2026-11-15");
    expect(issues).toEqual([{ key: "expiry-order:expiryDate", kind: "expiry-order", expiry: "2026-11-01", from: "2026-12-01" }]);
    expect(requestIssues(adjustmentOf({ inceptionDate: "2026-12-01", expiryDate: "2026-12-01" }), issueSet(), "adjustment", "2026-11-15")).toHaveLength(1);
    expect(leftOutNames(issues, new Set(["expiry-order:expiryDate"]))).toEqual([]);
    expect(expiryLeftOut(new Set(["expiry-order:expiryDate"]))).toBe(true);
    expect(expiryLeftOut(new Set())).toBe(false);
  });

  it("compares with today when the body has no InceptionDate", () => {
    expect(requestIssues(adjustmentOf({ expiryDate: "2026-12-02" }), issueSet(), "adjustment", "2026-12-02")).toEqual([
      { key: "expiry-order:expiryDate", kind: "expiry-order", expiry: "2026-12-02", from: "2026-12-02" },
    ]);
    expect(requestIssues(adjustmentOf({ expiryDate: "2027-09-30" }), issueSet(), "adjustment", "2026-12-02")).toEqual([]);
  });

  it("gives no issue for an ExpiryDate after the InceptionDate, or on a new business body", () => {
    expect(requestIssues(adjustmentOf({ inceptionDate: "2026-12-01", expiryDate: "2027-09-30" }), issueSet(), "adjustment", "2026-12-02")).toEqual([]);
    expect(requestIssues(requestOf([], { inceptionDate: "2026-12-01", expiryDate: "2026-11-01" }), issueSet(), "new-business", "2026-11-15")).toEqual([]);
  });
});

describe("requestFitsStart", () => {
  const adjustment: QuoteRequest = { kind: "adjustment", schemeId: 55, caseId: CASE_ID, answers: [], nullNames: [], cover: {} };
  const newBusinessRequest: QuoteRequest = { kind: "new-business", schemeId: 55, answers: [], nullNames: [], cover: {} };

  it("fits a body of the same kind and case", () => {
    expect(requestFitsStart(adjustment, { purpose: "adjustment", caseId: CASE_ID })).toBe(true);
    expect(requestFitsStart(newBusinessRequest, { purpose: "new-business" })).toBe(true);
  });

  it("does not fit another kind or another case, so the start stops", () => {
    expect(requestFitsStart(adjustment, { purpose: "renewal", caseId: CASE_ID })).toBe(false);
    expect(requestFitsStart(adjustment, { purpose: "adjustment", caseId: 910099 })).toBe(false);
    expect(requestFitsStart(adjustment, { purpose: "new-business" })).toBe(false);
    expect(requestFitsStart(newBusinessRequest, { purpose: "adjustment", caseId: CASE_ID })).toBe(false);
  });
});
