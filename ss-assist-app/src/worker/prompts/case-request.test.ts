import { describe, expect, it } from "vitest";
import { CASE_REQUEST_SCHEMA } from "../../domain/case/case-request-schema";
import { CASE_DATE_TYPES, CASE_TYPES, READ_ONLY_STATUSES, TARGET_STATUSES } from "../../domain/case/statuses";
import { CASE_REQUEST_OUTPUT_NAME, caseRequestFixedPart, caseRequestMessages } from "./case-request";

const CONTEXT = { today: "2026-11-26", schemeId: 9901, caseId: 912345 };

describe("caseRequestMessages", () => {
  it("puts the fixed part first as the system message, then the context and the request", () => {
    expect(caseRequestMessages(CONTEXT, "Put case 913377 on cover")).toEqual([
      { role: "system", content: caseRequestFixedPart() },
      { role: "user", content: `The context:\n${JSON.stringify(CONTEXT)}\n\nThe request:\nPut case 913377 on cover` },
    ]);
  });

  it("sends the context keys in the fixed order, so that the same context gives the same text", () => {
    const shuffled = { caseId: 912345, today: "2026-11-26", schemeId: 9901 };
    expect(caseRequestMessages(shuffled, "x")).toEqual(caseRequestMessages(CONTEXT, "x"));
  });

  it("sends null for no open scheme and no open case", () => {
    const user = caseRequestMessages({ today: "2026-11-26", schemeId: null, caseId: null }, "x")[1]!.content;
    expect(user).toContain('{"today":"2026-11-26","schemeId":null,"caseId":null}');
  });

  it("keeps the same system message for each request, so that cached input applies", () => {
    const one = caseRequestMessages(CONTEXT, "Open case 913377");
    const two = caseRequestMessages({ ...CONTEXT, caseId: null }, "Cases for Pemberton");
    expect(one[0]).toEqual(two[0]);
  });
});

describe("caseRequestFixedPart", () => {
  const fixed = caseRequestFixedPart();

  it("names the output, and holds the schema of one CaseRequest", () => {
    expect(CASE_REQUEST_OUTPUT_NAME).toBe("case_request");
    expect(fixed).toContain(JSON.stringify(CASE_REQUEST_SCHEMA));
  });

  it("lists each target status, each read-only status, each type, and each date type", () => {
    for (const label of [...TARGET_STATUSES, ...READ_ONLY_STATUSES, ...CASE_TYPES, ...CASE_DATE_TYPES]) expect(fixed, label).toContain(`"${label}"`);
  });

  it("says that Invited is Pending, that a read-only status is never a target, and that a typed yes never confirms", () => {
    expect(fixed).toMatch(/Invited/);
    expect(fixed).toMatch(/Error and Imminent/);
    expect(fixed).toMatch(/never confirms/);
  });

  it("has no token cap or reasoning setting, and no value from a record", () => {
    for (const word of ["max_tokens", "reasoning_effort", "answers", "clientRef"]) expect(fixed).not.toContain(word);
  });
});
