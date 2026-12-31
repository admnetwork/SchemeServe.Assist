import { describe, expect, it } from "vitest";
import answersRaw from "../../../test/fixtures/quote/record-answers.json?raw";
import initialiseRaw from "../../../test/fixtures/quote/initialise.json?raw";
import invalidRaw from "../../../test/fixtures/quote/quote-invalid.json?raw";
import replyRaw from "../../../test/fixtures/quote/quote-reply.json?raw";
import type { CaseAnswer } from "../rule-test/case";
import type { ClientDetail } from "../case/clients";
import { page, q, setOf } from "../../../test/property-owners-set";
import { proposedClient } from "./proposed-client";
import { parseInitialise, quoteAnswers, type QuoteAnswer, type QuoteDraft } from "./quote-answers";
import {
  compareAnswers,
  comparedAnswers,
  compareClient,
  ADJUSTMENT_TEXT,
  compareQuote,
  parseQuoteReply,
  QUOTE_TEXT,
  RENEWAL_TEXT,
  type QuoteReadBack,
  type QuoteReply,
  type QuoteSendReply,
} from "./quote-read-back";

// The fixtures copy the shape of the saved dev requests 8a (the reply of POST /quote/) and 10a (GET
// /cases/caserecords/{id}/answers) of 2026-11-27. Every value is synthetic.

const TODAY = "2030-02-01";

function reply(): QuoteReply {
  const parsed = parseQuoteReply(JSON.parse(replyRaw));
  if (parsed === null) throw new Error("The reply fixture does not parse.");
  return parsed;
}

function stored(): CaseAnswer[] {
  return (JSON.parse(answersRaw) as Array<{ questionName: string; value: string }>).map(({ questionName, value }) => ({
    questionName,
    value,
  }));
}

function sent200(data: QuoteReply = reply()): QuoteSendReply {
  return { ok: true, data };
}

function withRecord(change: Partial<NonNullable<QuoteReply["caseRecord"]>>): QuoteReply {
  const base = reply();
  return { ...base, caseRecord: { ...base.caseRecord!, ...change } };
}

const READ: QuoteReadBack = { ok: true, answers: stored() };

// The body of the write, built as Assist builds it: the :initialise defaults with the draft over them.
function sentBody(): QuoteAnswer[] {
  const init = parseInitialise(JSON.parse(initialiseRaw));
  if (init === null) throw new Error("The initialise fixture does not parse.");
  const draft: QuoteDraft = new Map([
    ["UnitType", { value: "Flat", source: "person" }],
    ["PolicyholderType", { value: "Limited company", source: "person" }],
  ]);
  return quoteAnswers(init.answers, draft, { today: TODAY, ratingFigures: new Set(["grosstotal", "buildingsload"]) });
}

describe("parseQuoteReply", () => {
  it("reads the record of a quote that Core made", () => {
    const parsed = reply();
    expect(parsed.caseRecord).toMatchObject({ caseRecordId: 920001, recordStatus: "Quotation", referred: false });
    expect(parsed.validationErrors).toEqual([]);
  });

  it("reads the validation errors of a reply with no record", () => {
    const parsed = parseQuoteReply(JSON.parse(invalidRaw));
    expect(parsed?.caseRecord).toBeNull();
    expect(parsed?.validationErrors).toHaveLength(3);
    expect(parsed?.validationErrors[0]).toEqual({ questionName: "UnitType", errorMessage: "This question is required for UnitType" });
  });

  it("reads an empty object as a reply with no record and no errors", () => {
    expect(parseQuoteReply({})).toEqual({ caseRecord: null, validationErrors: [] });
  });

  it.each<[string, unknown]>([
    ["a list", []],
    ["null", null],
    ["a record of the wrong shape", { caseRecord: { caseRecordId: "920001" } }],
    ["errors that are not a list", { validationErrors: { a: "b" } }],
    ["an error with no message", { validationErrors: [{ questionName: "A" }] }],
  ])("gives null for %s", (_name, value) => {
    expect(parseQuoteReply(value)).toBeNull();
  });
});

describe("compareQuote", () => {
  it("gives done for a record at Quotation that is not referred", () => {
    const result = compareQuote(sent200(), READ, [], TODAY);
    expect(result).toMatchObject({ kind: "done", record: { caseRecordId: 920001, totalPremium: 512 }, differences: [] });
  });

  // A referred quote shows the figures as 0 (QA/BLL/CaseRecordCreationService.cs:2438-2446).
  it("gives held for a referred quote with figures of 0", () => {
    const data = withRecord({ referred: true, totalPremium: 0, policyFee: 0, commissionToAgent: 0, tax: 0 });
    const result = compareQuote(sent200(data), READ, [], TODAY);
    expect(result).toMatchObject({ kind: "held", record: { referred: true, totalPremium: 0 } });
  });

  // A decline shows only as RecordStatus Declined (CaseResponse.cs:53-65).
  it("gives held for a declined quote that is not referred", () => {
    const result = compareQuote(sent200(withRecord({ recordStatus: "Declined" })), READ, [], TODAY);
    expect(result).toMatchObject({ kind: "held", record: { recordStatus: "Declined", referred: false } });
  });

  // A 200 is not success: Core returns validation errors with a 200 and no record (CaseRecordCreationService.cs:602-605).
  it("gives failed with each error for a 200 with validation errors", () => {
    const parsed = parseQuoteReply(JSON.parse(invalidRaw))!;
    const result = compareQuote(sent200(parsed), null, [], TODAY);
    expect(result).toEqual({ kind: "failed", reason: QUOTE_TEXT.invalid, errors: parsed.validationErrors });
  });

  // Core cannot send both (CaseRecordCreationService.cs:604). A record means that a case may exist, so it is not failed.
  it("gives unknown for a 200 with validation errors and a record", () => {
    const parsed = parseQuoteReply(JSON.parse(invalidRaw))!;
    const result = compareQuote(sent200({ ...reply(), validationErrors: parsed.validationErrors }), READ, [], TODAY);
    expect(result).toEqual({ kind: "unknown", reason: QUOTE_TEXT.errorsWithRecord });
  });

  // A 2xx with no record and no errors is unknown, as a 2xx that does not parse is. A case may exist.
  it("gives unknown for a 200 with no record and no errors", () => {
    expect(compareQuote(sent200({ caseRecord: null, validationErrors: [] }), null, [], TODAY)).toEqual({
      kind: "unknown",
      reason: QUOTE_TEXT.noRecord,
    });
    expect(compareQuote(sent200(parseQuoteReply({})!), null, [], TODAY)).toEqual({ kind: "unknown", reason: QUOTE_TEXT.noRecord });
  });

  // A 4xx can come after Core made or changed the client (CaseRecordCreationService.cs:630-643).
  it("says in the refusal text that the client may have been made or changed", () => {
    expect(QUOTE_TEXT.refused(400)).toContain("SchemeServe may have created or updated the client.");
  });

  it.each(["signed-out", "unknown-base", "bad-path", "auth-route", "read-only", "no-token"])(
    "gives failed when the client did not send the quote (%s)",
    (kind) => {
      expect(compareQuote({ ok: false, kind }, null, [], TODAY)).toEqual({ kind: "failed", reason: QUOTE_TEXT.notSent, errors: [] });
    },
  );

  it.each([400, 403, 404, 409])("gives failed for a refusal with status %i", (status) => {
    expect(compareQuote({ ok: false, kind: "http", status }, null, [], TODAY)).toEqual({
      kind: "failed",
      reason: QUOTE_TEXT.refused(status),
      errors: [],
    });
  });

  it("keeps Core's message of a refusal", () => {
    const result = compareQuote({ ok: false, kind: "http", status: 400, message: "Synthetic refusal" }, null, [], TODAY);
    expect(result).toEqual({ kind: "failed", reason: QUOTE_TEXT.refused(400), errors: [], message: "Synthetic refusal" });
  });

  // A 5xx can come after Core made the case. Assist has no record id to read, so it makes no claim, as compareStatus
  // does for a 5xx. A failed result could lead the person to send the quote again and make a second case.
  it.each([500, 502, 503])("gives unknown for a server error with status %i", (status) => {
    expect(compareQuote({ ok: false, kind: "http", status }, null, [], TODAY)).toEqual({
      kind: "unknown",
      reason: QUOTE_TEXT.serverError(status),
    });
  });

  it("gives unknown for a 2xx reply that does not parse", () => {
    expect(compareQuote({ ok: false, kind: "bad-json", status: 200 }, null, [], TODAY)).toEqual({
      kind: "unknown",
      reason: QUOTE_TEXT.unreadable,
    });
  });

  it("gives unknown for a time-out", () => {
    expect(compareQuote({ ok: false, kind: "timeout" }, null, [], TODAY)).toEqual({ kind: "unknown", reason: QUOTE_TEXT.timeout });
  });

  it.each(["network", "unauthorized-after-send", "session-ended", "something-new"])("gives unknown for %s", (kind) => {
    expect(compareQuote({ ok: false, kind }, null, [], TODAY)).toEqual({ kind: "unknown", reason: QUOTE_TEXT.unclear });
  });

  it("gives differences of null when the answers could not be read", () => {
    expect(compareQuote(sent200(), { ok: false }, sentBody(), TODAY)).toMatchObject({ kind: "done", differences: null });
    expect(compareQuote(sent200(), null, sentBody(), TODAY)).toMatchObject({ kind: "done", differences: null });
  });

  // Requests 8a and 10a: every answer sent is stored with the same value. Core stores the question's own FormName,
  // so PolicyholderType sent comes back as PolicyHolderType.
  it("finds no difference on the shape of requests 8a and 10a", () => {
    const body = sentBody();
    expect(body.map((answer) => answer.questionName)).toContain("PolicyholderType");
    expect(compareQuote(sent200(), READ, body, TODAY)).toMatchObject({ kind: "done", differences: [] });
  });

  it("lists each difference for a held quote too", () => {
    const sent = [{ questionName: "UnitType", value: "House" }];
    expect(compareQuote(sent200(withRecord({ referred: true })), READ, sent, TODAY)).toMatchObject({
      kind: "held",
      differences: [{ questionName: "UnitType", sent: "House", stored: "Flat" }],
    });
  });
});

describe("comparedAnswers", () => {
  it("gives each sent answer with its match, in the order of the send, and an unread name as no match", () => {
    const sent = [
      { questionName: "TP_Excess_Row#0", value: "2500" },
      { questionName: "PolicyholderType", value: "Limited company" },
      { questionName: "NotOnTheRecord", value: "Yes" },
      { questionName: "NotOnTheRecordEmpty", value: "" },
    ];
    const compared = comparedAnswers(sent, stored(), TODAY);
    expect(compared.map(({ questionName, matches }) => [questionName, matches])).toEqual([["TP_Excess_Row#0", false], ["PolicyholderType", true], ["NotOnTheRecord", false], ["NotOnTheRecordEmpty", true]]);
    expect(compared[2]).toEqual({ questionName: "NotOnTheRecord", sent: "Yes", stored: null, matches: false });
    expect(compareAnswers(sent, stored(), TODAY).map(({ questionName }) => questionName)).toEqual(["TP_Excess_Row#0", "NotOnTheRecord"]);
  });
});

describe("compareAnswers", () => {
  it("matches names without regard to case", () => {
    const sent = [
      { questionName: "PolicyholderType", value: "Limited company" },
      { questionName: "brokername", value: "Example Broker" },
    ];
    expect(compareAnswers(sent, stored(), TODAY)).toEqual([]);
  });

  it("makes a _Row<n> name the same as its _Row#<n> name", () => {
    expect(compareAnswers([{ questionName: "TP_Alarm_Row0", value: "No" }], stored(), TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "tp_alarm_row#0", value: "No" }], stored(), TODAY)).toEqual([]);
  });

  it("makes a date token the same as the date of today", () => {
    expect(compareAnswers([{ questionName: "CoverStartDate", value: "Today" }], stored(), TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "CoverStartDate", value: "[Now]" }], stored(), TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "CoverStartDate", value: "Today" }], stored(), "2030-02-02")).toEqual([
      { questionName: "CoverStartDate", sent: "Today", stored: "2030-02-01" },
    ]);
  });

  // On dev, a Money default "0" came back as "0.00" (request 10a of 2026-11-27).
  it("makes a number the same as the number with trailing zeros after the point", () => {
    expect(compareAnswers([{ questionName: "WageBill", value: "0" }], stored(), TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "TP_Excess_Row#0", value: "250" }], stored(), TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "TP_Excess_Row#0", value: "250.0" }], stored(), TODAY)).toEqual([]);
  });

  it("keeps a difference between numbers that differ", () => {
    expect(compareAnswers([{ questionName: "TP_Excess_Row#0", value: "2500" }], stored(), TODAY)).toEqual([
      { questionName: "TP_Excess_Row#0", sent: "2500", stored: "250.00" },
    ]);
    expect(compareAnswers([{ questionName: "TP_Excess_Row#0", value: "0250" }], stored(), TODAY)).toEqual([
      { questionName: "TP_Excess_Row#0", sent: "0250", stored: "250.00" },
    ]);
  });

  it("compares other values as exact text", () => {
    expect(compareAnswers([{ questionName: "UnitType", value: "flat" }], stored(), TODAY)).toEqual([
      { questionName: "UnitType", sent: "flat", stored: "Flat" },
    ]);
    expect(compareAnswers([{ questionName: "UnitType", value: "Flat " }], stored(), TODAY)).toEqual([
      { questionName: "UnitType", sent: "Flat ", stored: "Flat" },
    ]);
  });

  it("lists a sent answer that is not stored, with stored null", () => {
    expect(compareAnswers([{ questionName: "NotThere", value: "x" }], stored(), TODAY)).toEqual([
      { questionName: "NotThere", sent: "x", stored: null },
    ]);
  });

  // An unticked CheckBox is stored as an empty value (request 10b of 2026-11-27).
  it("makes a null stored value the same as an empty value", () => {
    const answers: CaseAnswer[] = [{ questionName: "MarketingOptIn", value: null }];
    expect(compareAnswers([{ questionName: "MarketingOptIn", value: "" }], answers, TODAY)).toEqual([]);
    expect(compareAnswers([{ questionName: "MarketingOptIn", value: "" }], stored(), TODAY)).toEqual([]);
  });

  it("ignores stored answers that were not sent", () => {
    expect(compareAnswers([], stored(), TODAY)).toEqual([]);
  });

  it("refuses a today that is not a yyyy-MM-dd date", () => {
    expect(() => compareAnswers([], stored(), "01/02/2030")).toThrow();
  });
});

// Review O3: CreateAdjustment refuses some cases before it starts the adjustment record at CRCS:471
// (QA/BLL/CaseRecordCreationService.cs:182-225). For those messages the text says only that SchemeServe refused it.
describe("compareQuote, the refusal of an adjustment", () => {
  it.each([
    "You can't create an adjustment while there is one in progress for this policy.",
    "This case has an existing adjustment, it needs to be discarded, cancelled, declined or marked NTU to continue.",
    "Case must be on cover.",
    "This case has expired.",
    "This case has an adjustment created today, it needs to be discarded, cancelled, declined or marked NTU to continue.",
  ])("says only that SchemeServe refused it for %s", (message) => {
    const result = compareQuote({ ok: false, kind: "http", status: 400, message }, null, [], TODAY, ADJUSTMENT_TEXT);
    expect(result).toEqual({ kind: "failed", reason: ADJUSTMENT_TEXT.refused(400, message), errors: [], message });
    expect(result.kind === "failed" && result.reason).toBe("SchemeServe refused the adjustment. The reply status was 400. It did not change the case.");
  });

  it("says that a record may have started for another refusal, or with no message", () => {
    for (const message of ["Synthetic refusal after the start", undefined]) {
      const reply: QuoteSendReply = message === undefined ? { ok: false, kind: "http", status: 400 } : { ok: false, kind: "http", status: 400, message };
      const result = compareQuote(reply, null, [], TODAY, ADJUSTMENT_TEXT);
      expect(result.kind === "failed" && result.reason).toContain("SchemeServe may have updated the client, or started an adjustment record.");
    }
  });

  it("keeps the new business text for each refusal", () => {
    expect(QUOTE_TEXT.refused(400)).toContain("SchemeServe may have created or updated the client.");
  });
});

// Slice 5 Task 17: CreateRenewal refuses some cases before it starts the renewal record at CRCS:475
// (QA/BLL/CaseRecordCreationService.cs:249-281). For those messages the text says only that SchemeServe refused it.
describe("compareQuote, the refusal of a renewal", () => {
  it.each([
    "Cases on this scheme are not renewable.",
    "Case record must be on cover.",
    "Case record cannot be renewed until 01/10/2027 00:00:00.",
    "This case cannot be renewed by Agents.",
    "This case cannot be renewed by Clients.",
    "This case cannot currently be renewed.",
    "Cases by for this client cannot currently be renewed.",
  ])("says only that SchemeServe refused it for %s", (message) => {
    const result = compareQuote({ ok: false, kind: "http", status: 400, message }, null, [], TODAY, RENEWAL_TEXT);
    expect(result).toEqual({ kind: "failed", reason: RENEWAL_TEXT.refused(400, message), errors: [], message });
    expect(result.kind === "failed" && result.reason).toBe("SchemeServe refused the renewal. The reply status was 400. It did not change the case.");
  });

  it("says that a record may have started for another refusal, or with no message", () => {
    for (const message of ["Synthetic refusal after the start", "Case record cannot be renewed until", undefined]) {
      const reply: QuoteSendReply = message === undefined ? { ok: false, kind: "http", status: 400 } : { ok: false, kind: "http", status: 400, message };
      const result = compareQuote(reply, null, [], TODAY, RENEWAL_TEXT);
      expect(result.kind === "failed" && result.reason).toContain("SchemeServe may have updated the client, or started a renewal record.");
    }
  });

  it("gives failed for a 200 with errors, and unknown for a 5xx", () => {
    const invalid = compareQuote({ ok: true, data: { caseRecord: null, validationErrors: [{ questionName: "FlatCount", errorMessage: "This question is required" }] } }, null, [], TODAY, RENEWAL_TEXT);
    expect(invalid.kind).toBe("failed");
    expect(invalid.kind === "failed" && invalid.reason).toBe(RENEWAL_TEXT.invalid);
    expect(compareQuote({ ok: false, kind: "http", status: 500 }, null, [], TODAY, RENEWAL_TEXT)).toEqual({ kind: "unknown", reason: RENEWAL_TEXT.serverError(500) });
  });
});

// Slice 5 Task 20: the read-back of the new client. Synthetic data only.
describe("compareClient", () => {
  const set = setOf([
    page("Page1", [
      q("Firm", "Client.CompanyName"),
      q("Addr", "Client.Address"),
      q("Born", "Client.DOB"),
      q("Mail", "Client.Email"),
    ]),
  ]);
  const sent: QuoteAnswer[] = [
    { questionName: "Firm", value: "Synthetic Holdings Ltd" },
    { questionName: "Addr_AddressLine1", value: "1 Synthetic Street" },
    { questionName: "Addr_Postcode", value: "ZZ1 1ZZ" },
    { questionName: "Born", value: "1980-05-01" },
    { questionName: "Mail_Email", value: "sam@example.invalid" },
  ];

  function stored(change: Partial<ClientDetail> = {}): ClientDetail {
    return {
      clientId: 700005,
      name: "Synthetic Holdings Ltd",
      title: null,
      firstname: null,
      surname: null,
      phoneNo: null,
      address1: "1 Synthetic Street",
      address2: "",
      townCity: null,
      county: null,
      postcode: "ZZ1 1ZZ",
      businessDescription: null,
      mobileNumber: null,
      dateOfBirth: "1980-05-01T00:00:00",
      ...change,
    };
  }

  it("gives no field when every field agrees, with null and empty as the same", () => {
    expect(compareClient(proposedClient(set, sent), stored())).toEqual([]);
  });

  it("gives each field that differs", () => {
    expect(compareClient(proposedClient(set, sent), stored({ name: "TEMP", postcode: "ZZ9 9ZZ", dateOfBirth: null }))).toEqual(["name", "postcode", "dateOfBirth"]);
  });

  it("does not compare a date of birth that Core reads with the server culture", () => {
    const unsure = sent.map((answer) => (answer.questionName === "Born" ? { ...answer, value: "01/05/1980" } : answer));
    expect(compareClient(proposedClient(set, unsure), stored())).toEqual([]);
  });
});
