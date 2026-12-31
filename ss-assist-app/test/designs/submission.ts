import { fireEvent, within } from "@testing-library/dom";
import type { Disposition } from "../../src/domain/ingest/facts";
import { json, type FetchHandler } from "../fake-fetch";
import { col, page as questionPage, q, setOf } from "../property-owners-set";
import { sampleReviewDefaults, sampleReviewSet } from "../sample-review-set";
import type { BoardState } from "./board";
import { ACCOUNT_ID, page, SCHEME_ID, SCHEME_NAME } from "./scheme";
import { openScheme, press, proposal, type } from "./steps";

// The submission, the quote, the adjustment, and the renewal. The facts are those of the sample submission of the product.
// No state for S12, S13a, and S13b. S12 needs a made-up PDF with scanned pages. S13a and S13b need the read-only login on
// live, and the page of the pictures signs in with a session that can write.

type Answer = { questionName: string; value: string };
type Body = { answers: Answer[] };

const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const MODEL = "@cf/zai-org/glm-5.3";
const CASE_ID = 811204;
const RECORD_ID = 2440871;
const OLD_RECORD_ID = 2420116;
const CLIENT_ID = 131877;
const AGENT_ID = 19200;

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Body;

// The answers for the open scheme. `failing` gives the message of Core for a question, from its value.
function schemeRoutes(set: object, defaults: Answer[], failing: (values: Map<string, string>) => Record<string, string>, renewable = true): Record<string, FetchHandler> {
  const scheme = { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Made-up scheme", lcid: 2057, currencyCode: "GBP", masterAccountId: ACCOUNT_ID, insurers: [], viaAgent: true, renewable };
  const questions = { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, masterAccountId: ACCOUNT_ID };
  const ids = { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
  return {
    "GET /schemes/": () => json(200, page([scheme])),
    [`GET /schemes/${SCHEME_ID}`]: () => json(200, scheme),
    [`GET /questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questions),
    [`GET /questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questions),
    [`GET /questionsets/${QUESTION_SET_ID}`]: () => json(200, questions),
    [`GET /quote/schemes/${SCHEME_ID}:initialise`]: (url) => json(200, { ...ids, answers: defaults, quoteType: new URL(url).searchParams.get("quoteType") ?? "First Premium", quoteStage: "Quote" }),
    [`POST /quote/${REQUEST_ID}:validate-all`]: (_url, init) => {
      const messages = Object.entries(failing(new Map(bodyOf(init).answers.map(({ questionName, value }) => [questionName, value]))));
      return json(200, { ...ids, status: messages.length === 0 ? "Valid" : "Invalid", pages: {}, questions: Object.fromEntries(messages.map(([name, validationError]) => [name, { isVisible: true, isValid: false, validationError }])) });
    },
    "GET /insurers/": () => json(200, page([])),
    "GET /datalookups/": () => json(200, page([])),
    "GET /clients/": () => json(200, page([{ clientId: CLIENT_ID, agentId: AGENT_ID, masterAccountId: ACCOUNT_ID, clientRef: "CL-1", name: "Larchmont Lettings Ltd", title: "", firstname: "", surname: "", badClient: false }])),
    [`GET /clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "CL-1", name: "Ms Rhona Pell", title: "Ms", firstname: "Rhona", surname: "Pell", badClient: false }),
    "GET /agents/": () => json(200, page([{ agentId: AGENT_ID, masterAccountId: ACCOUNT_ID, accountRef: "AG-1", name: "Fenwick & Lowe Insurance Brokers", insurer: "", badBroker: false, importBatchId: 0, sendAgentStatementsTo: null }])),
  };
}

const required = (name: string) => `This question is required for ${name}`;

function reviewFailing(values: Map<string, string>): Record<string, string> {
  const failing: Record<string, string> = {};
  const year = values.get("YearBuilt") ?? "";
  if (year === "") failing.YearBuilt = required("YearBuilt");
  else if (!/^\d+$/.test(year)) failing.YearBuilt = "Please enter a numeric value for YearBuilt";
  if (values.get("Legal_Expenses_Required") === "Yes" && !values.get("LegalNotes")) failing.LegalNotes = required("LegalNotes");
  return failing;
}

const record = (change: object = {}) => ({
  siteId: 1, agentId: AGENT_ID, clientId: CLIENT_ID, schemeId: SCHEME_ID, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: "Quotation",
  inceptionDate: "2027-02-01T00:00:00", expiryDate: "2028-01-31T23:59:59", totalPremium: 3486.2, policyFee: 25, commissionToAgent: 0, tax: 59, currency: "GBP", referred: false, ...change,
});

const DOCUMENT = {
  documentId: 55102, body: "", fileUrl: "https://storage.invalid/55102.md", type: "File", emailed: false, visibleToSubAccount: true, fileName: "sample.md", documentTemplateId: 0, claimId: null, attachmentSortOrder: 0,
  history: 0, fileExtension: "md", fileLocationAccountId: null, fileSizeInBytes: 600, caseId: CASE_ID, caseRecordId: RECORD_ID, generatedAtStatus: null, accountId: ACCOUNT_ID, masterAccountId: ACCOUNT_ID, clientId: CLIENT_ID, schemeId: SCHEME_ID, storagePath: "made-up/55102.md",
};

// The answers for new business, with the reply of the write. The record stores one answer in other letters.
function newBusiness(reply: () => Response): Record<string, FetchHandler> {
  let sent: Answer[] = [];
  return {
    ...schemeRoutes(sampleReviewSet(), sampleReviewDefaults(), reviewFailing),
    "POST /quote/": (_url, init) => {
      sent = bodyOf(init).answers;
      return reply();
    },
    [`GET /cases/caserecords/${RECORD_ID}/answers`]: () => json(200, sent.map((answer) => (answer.questionName === "LegalNotes" ? { ...answer, value: answer.value.toUpperCase() } : answer))),
    [`GET /cases/caserecords/${RECORD_ID}/referrals`]: () =>
      json(200, ["Made-up sum insured over the limit", "Made-up property near water"].map((reason, index) => ({ referralId: index + 1, caseRecordId: RECORD_ID, reason, referralAuthLevel: 2, masterAccountId: ACCOUNT_ID, createdById: 1, deletedById: 0, deletedDate: null }))),
    "POST /fileuploads/upload": () => json(202, { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b", correlationUri: "x", messageUri: "y" }),
    "POST /documents/": () => json(200, DOCUMENT),
  };
}

// The review of the sample submission.

async function openDrop() {
  await press("Add a submission");
  await proposal().findByRole("group", { name: "Submission drop" });
}

const openSchemeDrop = async () => {
  await openScheme(SCHEME_NAME, SCHEME_ID);
  await openDrop();
};

const check = async () => within(await proposal().findByRole("status", { name: "Validation check" }));
const decision = async (name: RegExp) => within(await proposal().findByRole("group", { name }));

async function openSample() {
  await press("Use the sample submission", proposal());
  await (await check()).findByText(/^Invalid/);
}

// One accepted choice, and one that the person changed. The group of the closed decisions is open.
async function closeTwo() {
  await press("Micro Enterprise customer", await decision(/^D1 /));
  await press("No", await decision(/^D4 /));
  (await proposal().findByText("Done: 2 decisions")).closest("details")!.open = true;
  proposal().getAllByRole("group", { name: /^D[14] / }).forEach((row) => (row.closest("details")!.open = true));
}

const answerAll = (year: string) => async () => {
  await press("Micro Enterprise customer", await decision(/^D1 /));
  await press("£5,000,000", await decision(/^D2 /));
  await press("4200", await decision(/^D3 /));
  await press("Yes", await decision(/^D4 /));
  await type("In what year was the building built?", year, proposal());
  await type("Legal expenses notes", "Made-up notes", proposal());
};

async function invalid() {
  await (await check()).findByText("Invalid: 1 question");
}

async function valid() {
  await (await check()).findByText("Valid");
  await proposal().findByRole("button", { name: /^Confirm 2 changes on / });
}

async function pickClientAndAgent() {
  await press(/^Pick Larchmont Lettings Ltd/, proposal());
  await press("Find an agent", proposal());
  await type("Agent name", "Fenwick", proposal());
  await press("Search agents", proposal());
  await press(/^Pick Fenwick/, proposal());
}

const confirm = (text: RegExp) => async () => {
  await press(/^Confirm 2 changes on /, proposal());
  await within(await proposal().findByRole("group", { name: "Attach result" })).findByText(text);
};

// The model run of S02: four units, and the last one does not end.
function largeSet() {
  const set = sampleReviewSet();
  for (const n of [1, 2, 3]) {
    set.questionPages.push(questionPage(`Extra${n}`, Array.from({ length: 90 }, (_, index) => q(`Extra${n}_${index}`, "Text", { text: `Made-up question ${index + 1}` })), [], { pageTitle: `Made-up page ${n}` }));
  }
  return set;
}

type ActBody = { task: string; context?: { pages: { pageId: string }[] } };

const never = () => new Promise<Response>(() => {});

function model(facts: readonly object[], dispositions: readonly Disposition[], hold: (pageIds: string[]) => boolean = () => false): FetchHandler {
  return (_url, init) => {
    const { task, context } = JSON.parse(String(init.body)) as ActBody;
    const pageIds = (context?.pages ?? []).map(({ pageId }) => pageId);
    if (task === "map-submission" && hold(pageIds)) return never();
    const reply = { dropped: [], model: MODEL, durationMs: 6000, issues: [] };
    return json(200, task === "extract-facts" ? { ...reply, facts } : { ...reply, dispositions, pageIds });
  };
}

const QUOTES = { from: "Please amend the policy from 1 December 2026", flats: "the block is now 14 flats", sum: "Buildings sum insured to increase to 2650000", alarm: "The alarm is now Monitored" };
const fact = (id: string, label: string, value: string, quote: string) => ({ id, topic: "submission", label, value, source: "submission", quote });
const FACTS = [fact("fact-1", "Effective date", "2026-12-01", QUOTES.from), fact("fact-2", "Flats", "14", QUOTES.flats), fact("fact-3", "Buildings sum insured", "2650000", QUOTES.sum), fact("fact-4", "Alarm", "Monitored", QUOTES.alarm)];
const DISPOSITIONS: Disposition[] = [
  { factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-12-01" },
  { factId: "fact-2", state: "mapped", destination: { kind: "question", name: "FlatCount" }, value: "14" },
  { factId: "fact-3", state: "mapped", destination: { kind: "cell", table: "MP", column: "BuildingSI", row: 0 }, value: "2650000" },
  { factId: "fact-4", state: "mapped", destination: { kind: "question", name: "AlarmType" }, value: "Monitored" },
];

function dropText(name: string, text: string) {
  fireEvent.change(proposal().getByLabelText("Submission file"), { target: { files: [new File([text], name, { type: "text/markdown" })] } });
}

async function dropAndMap() {
  dropText("made-up-submission.md", `${Object.values(QUOTES).join(".\n")}.\n`);
  await proposal().findByText(/^Mapping the facts: [1-9]/);
}

// The open case of S10, S11, and A07.
function caseAnswers(renewable: boolean): Record<string, FetchHandler> {
  const alarm = ["Bells only", "Monitored"].map((value) => ({ key: value, value }));
  const set = setOf([
    questionPage("Page1", [
      q("FlatCount", "Number", { required: true, text: "Number of flats" }),
      q("AlarmType", "DropDown", { required: true, text: "What type of intruder alarm is fitted?", options: alarm }),
      q("MP", "MultiPage", { text: "Buildings", columns: [col("BuildingSI", "Number", { text: "Buildings sum insured" })] }),
    ]),
  ]);
  const cover = { status: "On Cover", type: "First Premium", inceptionDate: "2026-10-01T00:00:00", expiryDate: "2027-09-30T23:59:59" };
  const row = { ...cover, caseRecordId: OLD_RECORD_ID, caseId: CASE_ID, clientId: CLIENT_ID, schemeId: SCHEME_ID, masterAccountId: ACCOUNT_ID, referred: false, totalPremium: 1200, createdDate: "2026-09-20T00:00:00", caseRecordRiskGroups: null, tags: null };
  return {
    ...schemeRoutes(set, [{ questionName: "FlatCount", value: "" }, { questionName: "AlarmType", value: "" }, { questionName: "MP_BuildingSI_Row0", value: "" }], () => ({}), renewable),
    "POST /apps/assist/api/act": model(FACTS, DISPOSITIONS),
    "GET /cases/caserecords/": () => json(200, page([row])),
    [`GET /cases/caserecords/${OLD_RECORD_ID}`]: () => json(200, { ...row, lcid: 2057, questionSetId: QUESTION_SET_ID, caseRecordRiskGroups: [], tags: [], agentId: AGENT_ID, schemeSiteId: 1 }),
    [`GET /cases/${CASE_ID}/history`]: () => json(200, page([row])),
    [`GET /cases/caserecords/${OLD_RECORD_ID}/referrals`]: () => json(200, []),
    [`GET /cases/caserecords/${OLD_RECORD_ID}/answers`]: () =>
      json(200, Object.entries({ FlatCount: "12", AlarmType: "Bells only", "MP_BuildingSI_Row#0": "2400000", MP_RowCount: "1" }).map(([questionName, value]) => ({ questionName, value }))),
  };
}

async function openCaseDrop() {
  await openScheme(SCHEME_NAME, SCHEME_ID);
  await press("Open or find");
  await press("List the cases of this scheme");
  await press("Case id");
  await type("Case id", String(CASE_ID));
  await press("Open case");
  await proposal().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
  await openDrop();
}

const purpose = (name: "Adjustment" | "Renewal") => async () => {
  await press(name, proposal());
  dropText("made-up-change-request.md", `${Object.values(QUOTES).join(".\n")}.\n`);
};

const done = newBusiness(() => json(200, { caseRecord: record() }));
const dev = { environment: "dev" as const, answers: done, at: "2026-11-25T10:14:00Z" };
const REVIEW = [openSchemeDrop, openSample];
const CHANGE = [...REVIEW, answerAll("1990"), valid];
const caseOpen = { environment: "dev" as const, answers: caseAnswers(true), at: "2026-11-25T11:40:00Z" };
// The replies of the write in S09. A refused quote is a 200 with no record.
const held = newBusiness(() => json(200, { caseRecord: record({ referred: true, totalPremium: 0 }) }));
const refused = newBusiness(() => json(200, { caseRecord: null, validationErrors: [{ questionName: "Start_Date", errorMessage: "Made-up message: the start date is too early." }, { questionName: "EL_Limit", errorMessage: "Made-up message: the limit is not on this scheme." }] }));

export const SUBMISSION_BOARDS: Record<string, BoardState> = {
  S01: { ...dev, at: "2026-11-25T10:10:00Z", steps: [openSchemeDrop] },
  S02: {
    environment: "dev",
    at: "2026-11-25T10:13:00Z",
    answers: { ...schemeRoutes(largeSet(), sampleReviewDefaults(), reviewFailing), "POST /apps/assist/api/act": model(FACTS, [], (pageIds) => pageIds.includes("Extra3")) },
    steps: [openSchemeDrop, dropAndMap],
  },
  S03: { ...dev, steps: REVIEW },
  S04: { ...dev, steps: [...REVIEW, closeTwo] },
  // The person answered each decision, and SchemeServe refuses one of the answers.
  S05: { ...dev, at: "2026-11-25T10:19:00Z", steps: [...REVIEW, answerAll("1990.5"), invalid] },
  S06: { ...dev, at: "2026-11-25T10:22:00Z", steps: CHANGE },
  S07: { ...dev, environment: "labs", at: "2026-11-25T10:22:00Z", steps: [...CHANGE, pickClientAndAgent] },
  S08: { ...dev, at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Done$/)] },
  S09: { ...dev, answers: held, at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Done$/)] },
  S09Failed: { ...dev, like: "S09", answers: refused, at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Not run$/)] },
  S10: { ...caseOpen, steps: [openCaseDrop, purpose("Adjustment"), valid] },
  // The dark theme and the narrow window of the result and of the adjustment (slice 19 Task 13). No artboard has these states.
  S08Dark: { ...dev, like: "S08", theme: "dark", at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Done$/)] },
  S09Dark: { ...dev, like: "S09", theme: "dark", answers: held, at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Done$/)] },
  S10Dark: { ...caseOpen, like: "S10", theme: "dark", steps: [openCaseDrop, purpose("Adjustment"), valid] },
  S08Narrow: { ...dev, like: "S14b", at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Done$/)] },
  S09Narrow: { ...dev, like: "S14b", answers: refused, at: "2026-11-25T10:24:00Z", steps: [...CHANGE, confirm(/^Not run$/)] },
  S10Narrow: { ...caseOpen, like: "S14b", steps: [openCaseDrop, purpose("Adjustment"), valid] },
  // Assist does not offer the renewal, so the drop is the last state.
  S11: { ...caseOpen, answers: caseAnswers(false), steps: [openCaseDrop] },
  S14a: { ...dev, steps: REVIEW },
  S14b: { ...dev, at: "2026-11-25T10:22:00Z", steps: CHANGE },
  S15a: { ...dev, steps: REVIEW },
  S15b: { ...dev, at: "2026-11-25T10:22:00Z", steps: CHANGE },
  A06: { ...dev, at: "2026-11-25T10:22:00Z", steps: REVIEW },
  A07: { ...caseOpen, steps: [openCaseDrop, purpose("Renewal"), valid] },
};
