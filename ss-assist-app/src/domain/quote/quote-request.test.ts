import { describe, expect, it } from "vitest";
import { SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import { parseQuoteRequest, requestNote } from "./quote-request";

// Slice 5 Task 21: code reads the JSON body of a POST /quote/ call. Synthetic bodies only.

const OPEN = { schemeId: 55 };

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

    it("when the body has a CaseId, because adjustment and renewal bodies come in a later task", () => {
      expect(parseQuoteRequest(body({ CaseId: 910001, Answers: [] }), OPEN)).toEqual({ ok: false, refusal: { kind: "case-later" } });
      expect(parseQuoteRequest(body({ caseid: 910001, SchemeId: 55, Answers: [] }), OPEN)).toEqual({ ok: false, refusal: { kind: "case-later" } });
    });

    it("when the body has no SchemeId and no CaseId", () => {
      expect(parseQuoteRequest(body({ Answers: [] }), OPEN)).toEqual({ ok: false, refusal: { kind: "no-scheme" } });
    });

    it("when the text is longer than the submission limit", () => {
      const padding = " ".repeat(SUBMISSION_MAX_CHARACTERS);
      expect(parseQuoteRequest(`${body(newBusiness())}${padding}`, OPEN)).toEqual({ ok: false, refusal: { kind: "too-long" } });
    });
  });
});
