import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { setWithPages, question } from "../../../test/question-set-builder";
import type { OutsideReads } from "../../domain/change/system-id-references";
import { readFlaggedEndorsements, readOutsidePlaces } from "./system-id-outside-read";

// The read of the places outside the question set for a system id change, slice 15 Task 3. Each read is a GET. A fake
// Core on dev holds scheme 77. Every value is synthetic.

const SCHEME = 77;
const FILE_URL = "https://schemeservedevuk.blob.core.windows.net/archive/synthetic/schedule.docx?sig=x";

type Answers = Partial<Record<"rules" | "ratings" | "rating" | "drafts" | "endorsements" | "emails" | "email" | "templates" | "template" | "file", Response>>;

function docx(text: string): Uint8Array {
  return zipSync({ "word/document.xml": strToU8(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`) });
}

function core(answers: Answers = {}) {
  const page = (items: unknown[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const ratingScheme = (key: "ratingId" | "draftRatingId", id: number) => ({ schemeId: SCHEME, recordTypes: { FirstPremium: { main: [{ [key]: id }], riskGroups: {} } } });
  const tables = (value: string) => [{ runIndex: 0, rows: [{ conditions: [], actions: [{ name: "Formula", parameter: null, value }] }] }];
  const fake = fakeFetch(async (url, init) => {
    const parsed = new URL(url);
    const { pathname } = parsed;
    if ((init.method ?? "GET") !== "GET") return json(405, {});
    if (url.startsWith(FILE_URL)) return answers.file ?? new Response(new Blob([docx("[Alpha_Value]") as Uint8Array<ArrayBuffer>]), { status: 200 });
    if (pathname === "/rules/") return answers.rules ?? json(200, [{ ruleId: 901, schemeId: SCHEME, insurerId: 0, enabled: true, priority: 1, caseRecordType: null, caseRecordStatus: null, masterAccountId: 7, conditions: [{ conditionId: 1, conditionTypeId: 1, conditionTypeName: "Get Answer", operator: "Equal_To", testValue: "Yes", parameters: [{ parameterValueId: 1, name: "QuestionName", value: "Alpha" }] }], actions: [] }]);
    if (pathname === "/ratings/") return answers.ratings ?? page([ratingScheme("ratingId", 801)]);
    if (pathname === "/ratings/801") return answers.rating ?? json(200, { ratingId: 801, tables: tables("[Alpha_Value]") });
    if (pathname === "/ratings/drafts" || pathname === "/ratings/drafts/") return answers.drafts ?? page([ratingScheme("draftRatingId", 802)]);
    if (pathname === "/ratings/drafts/802") return json(200, { draftRatingId: 802, tables: tables("[Bravo]") });
    if (pathname === "/endorsements/") return answers.endorsements ?? page([{ endorsementLibId: 701, schemeId: SCHEME, insurerId: 0, identifier: "E1", title: "Clause", body: "<p>[Alpha]</p>", type: "Conditions" }]);
    if (pathname === "/emails/templates") return answers.emails ?? page([{ emailTemplateId: 601, schemeId: SCHEME, displayName: "Quote", subject: "Quote" }]);
    if (pathname === "/emails/templates/601") return answers.email ?? json(200, { emailTemplateId: 601, subject: "Quote [Alpha]", body: "<p>x</p>", bodyJson: "" });
    if (pathname === "/documenttemplates/") return answers.templates ?? page([{ documentTemplateId: 501, name: "Schedule", insurerId: 0 }]);
    if (pathname === "/documenttemplates/501") return answers.template ?? json(200, { documentTemplateId: 501, name: "Schedule", fileExtension: "docx", fileUrl: FILE_URL });
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), send: fake.fetch, fake };
}

describe("readOutsidePlaces", () => {
  it("reads the rules, the ratings and draft ratings, the endorsements, the email templates, and the document templates", async () => {
    const { api, send, fake } = core();
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(reads.rules).toMatchObject({ status: "read", records: [{ ruleId: 901 }] });
    expect(reads.ratings).toEqual({
      status: "read",
      records: [
        { ratingId: 801, draft: false, items: [{ name: "Formula", parameter: null, value: "[Alpha_Value]" }] },
        { ratingId: 802, draft: true, items: [{ name: "Formula", parameter: null, value: "[Bravo]" }] },
      ],
    });
    expect(reads.endorsements).toEqual({ status: "read", records: [{ endorsementLibId: 701, title: "Clause", body: "<p>[Alpha]</p>" }] });
    expect(reads.emailTemplates).toEqual({ status: "read", records: [{ emailTemplateId: 601, subject: "Quote [Alpha]", body: "<p>x</p>", bodyJson: "" }] });
    expect(reads.documentTemplates).toMatchObject({ status: "read", records: [{ documentTemplateId: 501, name: "Schedule", texts: [{ part: "word/document.xml" }] }] });
    if (reads.documentTemplates.status !== "read") throw new Error("The templates did not read.");
    expect(reads.documentTemplates.records[0]?.texts[0]?.text).toContain("[Alpha_Value]");
    // Each call is a GET. The file read sends no cookie.
    expect(fake.calls.every(({ init }) => (init.method ?? "GET") === "GET")).toBe(true);
    expect(fake.calls.find(({ url }) => url.startsWith(FILE_URL))?.init.credentials).toBe("omit");
  });

  it("does not read the rates", async () => {
    const { api, send, fake } = core();
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(Object.keys(reads).sort()).toEqual(["documentTemplates", "emailTemplates", "endorsements", "ratings", "rules"]);
    expect(fake.calls.some(({ url }) => new URL(url).pathname.startsWith("/rates"))).toBe(false);
  });

  it("gives the ratings as not read when a draft rating list item has a form that Assist does not expect", async () => {
    const draft = { schemeId: SCHEME, recordTypes: { FirstPremium: { main: null, riskGroups: {} } } };
    const { api, send } = core({ drafts: json(200, { skip: 0, size: 100, totalItemCount: 1, items: [draft] }) });
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(reads.ratings).toEqual({ status: "not-read", reason: "Assist could not read the draft ratings of the scheme from SchemeServe. The answer is not JSON that Assist can read." });
  });

  it("gives a place as not read when its read fails", async () => {
    const { api, send } = core({ rules: json(500, {}), emails: json(403, {}), drafts: json(500, {}) });
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(reads.rules).toEqual({ status: "not-read", reason: "Assist could not read the rules of the scheme from SchemeServe. SchemeServe returned status 500." });
    expect(reads.emailTemplates).toEqual({
      status: "not-read",
      reason: "Assist could not read the email templates. Your role may not have access to email templates. SchemeServe returned status 403.",
    });
    expect(reads.ratings).toEqual({ status: "not-read", reason: "Assist could not read the draft ratings of the scheme from SchemeServe. SchemeServe returned status 500." });
  });

  it("gives a record as not read when Assist cannot read its file or its form", async () => {
    const { api, send } = core({ template: json(200, { documentTemplateId: 501, name: "Schedule", fileExtension: "pdf", fileUrl: FILE_URL }), rating: json(200, { ratingId: 801, tables: "x" }) });
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(reads.documentTemplates).toEqual({
      status: "read",
      records: [],
      notRead: [{ recordId: 501, name: "Schedule", reason: "Assist does not read a file of the type pdf." }],
    });
    expect(reads.ratings).toMatchObject({ status: "read", notRead: [{ recordId: 801, reason: "SchemeServe sent the rating in a form that Assist does not expect." }] });
  });

  // Slice 15 Task 8: the ratings step posts a rating that Assist rebuilds from the read. So a live rating keeps its full
  // read. A draft rating does not, because Assist does not post draft ratings.
  it("keeps the full read of a live rating for the ratings step", async () => {
    const full = {
      ratingId: 801,
      schemeId: SCHEME,
      insurerId: 3,
      riskGroupId: 0,
      isMainRiskGroup: true,
      recordType: "FirstPremium",
      tables: [{ runIndex: 0, rows: [{ conditions: [{ name: "Answer", parameter: "Alpha", value: "Yes", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] }] }],
      masterAccountId: 7,
    };
    const { api, send } = core({ rating: json(200, full) });
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    if (reads.ratings.status !== "read") throw new Error("The ratings did not read.");
    const [live, draft] = reads.ratings.records;
    expect(live.read).toEqual({
      ratingId: 801,
      isMainRiskGroup: true,
      runIndexes: [0],
      body: { schemeId: SCHEME, insurerId: 3, riskGroupId: 0, recordType: "FirstPremium", tables: [{ rows: full.tables[0].rows }] },
    });
    expect(draft.read).toBeUndefined();
  });
});

// Slice 15 Task 9, review item 1: the endorsement step compares the single read GET /endorsements/{id} with the planned
// text before. The list read can give another text (EndorsementsApi/DAL/EndorsementLibsDb.cs:141-160). So Assist takes
// the text before of each endorsement that the finder flags from the single read.
describe("readFlaggedEndorsements", () => {
  const SET = setWithPages([question("Alpha", "Text"), question("Bravo", "Text")]);
  const none = { status: "read", records: [] } as const;
  const reads = (records: { endorsementLibId: number; title: string | null; body: string | null }[]): OutsideReads => ({
    rules: none,
    ratings: none,
    endorsements: { status: "read", records },
    emailTemplates: none,
    documentTemplates: none,
  });

  function single(answers: Record<number, Response>) {
    const fake = fakeFetch(async (url, init) => {
      if ((init.method ?? "GET") !== "GET") return json(405, {});
      const match = /^\/endorsements\/(\d+)$/.exec(new URL(url).pathname);
      return (match && answers[Number(match[1])]) ?? json(404, {});
    });
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    return { api: createApiClient(opened.session, { fetch: fake.fetch }), fake };
  }

  it("takes the title and the body of each flagged endorsement from the single read, and reads no other endorsement", async () => {
    const { api, fake } = single({ 701: json(200, { endorsementLibId: 701, title: "Clause", body: "<p>[Alpha] full text</p>" }) });
    const result = await readFlaggedEndorsements(api, SET, ["Alpha"], reads([
      { endorsementLibId: 701, title: "Clause", body: "<p>[Alpha] cut</p>" },
      { endorsementLibId: 702, title: "Other", body: "<p>[Bravo]</p>" },
    ]));
    expect(result.endorsements).toEqual({
      status: "read",
      records: [
        { endorsementLibId: 701, title: "Clause", body: "<p>[Alpha] full text</p>" },
        { endorsementLibId: 702, title: "Other", body: "<p>[Bravo]</p>" },
      ],
    });
    expect(fake.calls.map(({ url }) => new URL(url).pathname)).toEqual(["/endorsements/701"]);
  });

  it("gives the endorsements as not read when a single read fails", async () => {
    const { api } = single({ 701: json(500, {}) });
    const result = await readFlaggedEndorsements(api, SET, ["Alpha"], reads([{ endorsementLibId: 701, title: "Clause", body: "<p>[Alpha]</p>" }]));
    expect(result.endorsements).toEqual({
      status: "not-read",
      reason: "Assist could not read the endorsement library of the scheme from SchemeServe. SchemeServe returned status 500.",
    });
  });

  it("drops a flagged endorsement that SchemeServe no longer has", async () => {
    const { api } = single({});
    const result = await readFlaggedEndorsements(api, SET, ["Alpha"], reads([{ endorsementLibId: 701, title: "Clause", body: "<p>[Alpha]</p>" }]));
    expect(result.endorsements).toEqual({ status: "read", records: [] });
  });

  it("changes nothing when the endorsements were not read", async () => {
    const { api, fake } = single({});
    const before: OutsideReads = { ...reads([]), endorsements: { status: "not-read", reason: "Synthetic reason." } };
    expect(await readFlaggedEndorsements(api, SET, ["Alpha"], before)).toEqual(before);
    expect(fake.calls).toEqual([]);
  });
});

// Slice 15 Task 9, review item 2: a default email template of SchemeServe has MasterAccountId 0. A PATCH makes a new
// template of the account (EmailsApi/BLL/EmailTemplatesService.cs:99-104).
describe("readOutsidePlaces: a default email template", () => {
  it.each([
    ["masterAccountId 0", { masterAccountId: 0 }],
    ["isDefaultSystemTemplate", { masterAccountId: 7, isDefaultSystemTemplate: true }],
  ])("marks the template as a default template for %s", async (_name, extra) => {
    const { api, send } = core({ email: json(200, { emailTemplateId: 601, subject: "Quote [Alpha]", body: "<p>x</p>", bodyJson: "", ...extra }) });
    const reads = await readOutsidePlaces(api, send, SCHEME, "dev");
    expect(reads.emailTemplates).toEqual({ status: "read", records: [{ emailTemplateId: 601, subject: "Quote [Alpha]", body: "<p>x</p>", bodyJson: "", systemTemplate: true }] });
  });
});
