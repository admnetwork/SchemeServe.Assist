// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { col, page, q, rule, setOf, show } from "../../../test/property-owners-set";
import { SEARCH_SIZE } from "../../client/schemes";
import type { Disposition } from "../../domain/ingest/facts";
import { App } from "../App";

// A tick box of a submission, from the drop to the write. Core stores a ticked box as "checked" and an unticked box as
// an empty value, and a trigger of a set tests "checked". The model gives Yes or No for a tick box. The check and the
// write of each purpose send the stored form, and the review shows the value of the model with its quote.
// Synthetic data only. No value comes from inputs/.

const DEV = "https://api.dev.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic property owners";
const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const CHECK_URL = `${DEV}/quote/${REQUEST_ID}:validate-all`;
const CASE_ID = 910001;
const RECORD_ID = 920001;
const NEW_RECORD_ID = 920002;
const CLIENT_ID = 700001;

type Purpose = "New business" | "Adjustment" | "Renewal";
const WRITE_PATH: Record<Purpose, string> = { "New business": "/quote/", Adjustment: "/quote/adjustment", Renewal: "/quote/renewal" };
const RESULT: Record<Purpose, string> = { "New business": "Quote result", Adjustment: "Adjustment result", Renewal: "Renewal result" };

type Item = { label: string; value: string; quote: string; destination: Extract<Disposition, { state: "mapped" }>["destination"]; mapped?: string };

const ITEMS: Item[] = [
  { label: "Cladding", value: "Yes", quote: "Cladding on the building: Yes", destination: { kind: "question", name: "Cladding" } },
  { label: "Cladding type", value: "Synthetic timber", quote: "Cladding type: Synthetic timber", destination: { kind: "question", name: "CladdingType" } },
  { label: "Paperless", value: "No", quote: "Paperless documents: No", destination: { kind: "question", name: "Paperless" } },
  { label: "Listed", value: "Yes", quote: "Building 1 is listed: Yes", destination: { kind: "cell", table: "MP", column: "Listed", row: 0 } },
  { label: "Vacant", value: "No", quote: "Building 1 is vacant: No", destination: { kind: "cell", table: "MP", column: "Vacant", row: 0 } },
  { label: "Contact", value: "Post", quote: "Contact by: Post", destination: { kind: "question", name: "ContactBy" } },
];

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false, renewable: true };
}

function questionSet() {
  const set = setOf([
    page(
      "Page1",
      [
        q("InsuredName", "Client.CompanyName", { text: "Insured name", defaultValue: "Synthetic Holdings Ltd" }),
        q("Cladding", "CheckBox", { text: "Cladding on the building" }),
        q("CladdingType", "Text", { text: "Type of cladding" }),
        // The default of the scheme is a ticked box, so the No of the submission must take the tick off.
        q("Paperless", "CheckBox", { text: "Paperless documents", defaultChecked: true }),
        q("ContactBy", "CheckBox", { text: "Contact by", options: ["Email", "Post"].map((value) => ({ key: value, value })) }),
        q("MP", "MultiPage", { text: "Buildings", columns: [col("Listed", "CheckBox", { text: "Listed" }), col("Vacant", "CheckBox", { text: "Vacant" })] }),
      ],
      [show("CladdingType", rule("Cladding", "EQUAL", "String", "checked"))],
    ),
  ]);
  return { ...set, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID };
}

type Answer = { questionName: string; value: string };

function caseAnswers(): Answer[] {
  return [
    { questionName: "InsuredName", value: "Synthetic Holdings Ltd" },
    { questionName: "Cladding", value: "" },
    { questionName: "CladdingType", value: "" },
    { questionName: "Paperless", value: "checked" },
    { questionName: "ContactBy", value: "" },
    { questionName: "MP_Listed_Row#0", value: "" },
    { questionName: "MP_Vacant_Row#0", value: "checked" },
  ];
}

function record(caseRecordId: number, status: string, type: string) {
  return {
    lcid: 2057,
    siteId: 1,
    schemeSiteId: 1,
    agentId: 6,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    masterAccountId: 7,
    caseId: CASE_ID,
    caseRecordId,
    questionSetId: QUESTION_SET_ID,
    status,
    type,
    recordStatus: status,
    recordType: type,
    inceptionDate: "2026-10-01T00:00:00",
    expiryDate: "2027-09-30T23:59:59",
    createdDate: "2026-09-20T00:00:00",
    totalPremium: 1200,
    policyFee: 0,
    commissionToAgent: 0,
    tax: 5,
    currency: "GBP",
    referred: false,
    caseRecordRiskGroups: [],
    tags: [],
  };
}

const list = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });

const answersOf = (init: RequestInit) => (JSON.parse(String(init.body)) as { answers: Answer[] }).answers;

// refuse names Paperless as not valid while it is ticked.
function routes(items: Item[], refuse = false) {
  let sent: Answer[] = [];
  const act: FetchHandler = (_url, init) => {
    const body = JSON.parse(String(init.body)) as { task: string; context?: { pages: { pageId: string }[] } };
    const issues: unknown[] = [];
    if (body.task === "extract-facts") {
      const facts = items.map((item, index) => ({ id: `fact-${index + 1}`, topic: "submission", label: item.label, value: item.value, source: "submission", quote: item.quote }));
      return json(200, { facts, dropped: [], model: "synthetic", durationMs: 1000, issues });
    }
    const dispositions = items.map((item, index) => ({ factId: `fact-${index + 1}`, state: "mapped", destination: item.destination, value: item.mapped ?? item.value, ...(item.mapped === undefined ? {} : { conversion: "Synthetic reason" }) }));
    return json(200, { dispositions, dropped: [], pageIds: (body.context?.pages ?? []).map((item) => item.pageId), model: "synthetic", durationMs: 1000, issues });
  };
  const write: FetchHandler = (_url, init) => {
    sent = answersOf(init);
    return json(200, { caseRecord: record(NEW_RECORD_ID, "Quotation", "First Premium") });
  };
  const latest = record(RECORD_ID, "On Cover", "First Premium");
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
    "/apps/assist/api/act": act,
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, { ...list([scheme()]), size: SEARCH_SIZE }),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, questionSet()),
    [`${DEV}/questionsets/${QUESTION_SET_ID}`]: () => json(200, questionSet()),
    [`${DEV}/quote/schemes/${SCHEME_ID}:initialise`]: () =>
      json(200, {
        requestId: REQUEST_ID,
        schemeId: SCHEME_ID,
        questionSetId: QUESTION_SET_ID,
        answers: [
          { questionName: "InsuredName", value: "Synthetic Holdings Ltd" },
          { questionName: "Paperless", value: "checked" },
        ],
        quoteType: "First Premium",
        quoteStage: "Quote",
      }),
    [CHECK_URL]: (_url, init) => {
      const bad = refuse && answersOf(init).some((answer) => answer.questionName === "Paperless" && answer.value !== "");
      const questions = bad ? { Paperless: { isVisible: true, isValid: false, validationError: "Synthetic message" } } : {};
      return json(200, { requestId: REQUEST_ID, schemeId: SCHEME_ID, questionSetId: QUESTION_SET_ID, status: bad ? "Invalid" : "Valid", pages: {}, questions });
    },
    [`${DEV}/clients/`]: () => json(200, list([])),
    [`${DEV}/agents/`]: () => json(200, list([])),
    [`${DEV}/clients/${CLIENT_ID}`]: () => json(200, { clientId: CLIENT_ID, clientRef: "SYN-1", name: "Synthetic Holdings Ltd", badClient: false, title: null, firstname: null, surname: null }),
    [`${DEV}/cases/caserecords/`]: () => json(200, list([latest])),
    [`${DEV}/cases/caserecords/${RECORD_ID}`]: () => json(200, latest),
    [`${DEV}/cases/${CASE_ID}/history`]: () => json(200, list([latest])),
    [`${DEV}/cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
    [`${DEV}/cases/caserecords/${NEW_RECORD_ID}/referrals`]: () => json(200, []),
    [`${DEV}/cases/caserecords/${RECORD_ID}/answers`]: () => json(200, caseAnswers()),
    // The new record holds each sent answer. An unticked box comes back as an empty value.
    [`${DEV}/cases/caserecords/${NEW_RECORD_ID}/answers`]: () => json(200, sent.map((answer) => ({ ...answer, value: answer.value === "" ? null : answer.value }))),
    [`${DEV}/fileuploads/upload`]: () => json(500, {}),
    ...Object.fromEntries(Object.values(WRITE_PATH).map((path) => [`${DEV}${path}`, write])),
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const handler = table[url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

type Api = ReturnType<typeof routes>;

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));

async function drop(purpose: Purpose, items: Item[] = ITEMS, byHand = false): Promise<Api> {
  const api = routes(items, byHand);
  render(<App fetch={api.fetch} page={PAGE} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await panel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  if (purpose !== "New business") {
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.click(screen.getByRole("button", { name: "Case id" }));
    fireEvent.change(screen.getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
    fireEvent.click(screen.getByRole("button", { name: "Open case" }));
    await panel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
  }
  fireEvent.click(screen.getByRole("button", { name: "Add a submission" }));
  await panel().findByRole("heading", { name: "Quote from a submission: no proposal open" });
  if (purpose !== "New business") fireEvent.click(panel().getByRole("button", { name: purpose }));
  if (byHand) fireEvent.click(panel().getByLabelText("Answer the required questions by hand"));
  const file = new File([`${items.map((item) => item.quote).join("\n")}\n`], "synthetic.md", { type: "text/markdown" });
  fireEvent.change(panel().getByLabelText("Submission file"), { target: { files: [file] } });
  return api;
}

async function valid() {
  await within(await panel().findByRole("status", { name: "Validation check" })).findByText("Valid");
}

const valuesOf = (api: Api, url: string) => new Map(answersOf(api.calls.filter((call) => call.url === url).at(-1)!.init).map((answer) => [answer.questionName, answer.value]));

async function confirm(purpose: Purpose) {
  fireEvent.click(panel().getByRole("button", { name: /^Confirm [12] changes? on dev$/ }));
  return within(await panel().findByRole("group", { name: RESULT[purpose] }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const PURPOSES: Purpose[] = ["New business", "Adjustment", "Renewal"];

describe.each(PURPOSES)("a tick box of a submission, %s", (purpose) => {
  it("sends the stored form of Core in the check and in the write, and the read-back shows no difference", async () => {
    const api = await drop(purpose);
    await valid();
    const expected = {
      Cladding: "checked",
      CladdingType: "Synthetic timber",
      Paperless: "",
      "MP_Listed_Row#0": "checked",
      "MP_Vacant_Row#0": "",
      // A tick box with its own options keeps the text of the option.
      ContactBy: "Post",
    };
    expect(Object.fromEntries(valuesOf(api, CHECK_URL))).toMatchObject(expected);
    // The step names a change to no tick. It never shows an empty cell.
    expect(within(panel().getAllByRole("row", { name: /Paperless/ })[0]!).getByText("empty")).toBeTruthy();
    const result = await confirm(purpose);
    await result.findByText("Done");
    expect(Object.fromEntries(valuesOf(api, `${DEV}${WRITE_PATH[purpose]}`))).toMatchObject(expected);
    expect(panel().queryByRole("table", { name: "Read-back differences" })).toBeNull();
  });
});

describe("the review of a tick box", () => {
  it("shows the value of the model with its quote", async () => {
    await drop("New business");
    await valid();
    const quote = panel().getByText("Cladding on the building: Yes");
    const fact = quote.closest("li") as HTMLElement;
    expect(within(fact).getByText("Yes")).toBeTruthy();
    const no = panel().getByText("Paperless documents: No").closest("li") as HTMLElement;
    expect(within(no).getByText("No")).toBeTruthy();
  });

  // A box that the submission does not state clearly waits for the person. Not ticked is an answer too.
  it.each([
    ["Ticked", "checked"],
    ["Not ticked", ""],
  ])("sends the choice %s of the person for an unclear text", async (choice, value) => {
    const unclear: Item = { label: "Paperless", value: "In part", quote: "Paperless documents: In part", destination: { kind: "question", name: "Paperless" } };
    const api = await drop("New business", [unclear]);
    const row = within(await panel().findByRole("group", { name: "D1 Paperless" }));
    expect(api.calls.some((call) => call.url === CHECK_URL && valuesOf(api, CHECK_URL).get("Paperless") === "In part")).toBe(false);
    fireEvent.click(row.getByRole("button", { name: choice }));
    await valid();
    await confirm("New business");
    expect(valuesOf(api, `${DEV}/quote/`).get("Paperless")).toBe(value);
  });

  it("sends a Yes of the model for a text with more words only after the accept of the person", async () => {
    const value = "Yes, except the roof";
    const api = await drop("New business", [{ label: "Cladding", value, quote: `Cladding on the building: ${value}`, destination: { kind: "question", name: "Cladding" }, mapped: "Yes" }]);
    const row = within(await panel().findByRole("group", { name: "D1 Cladding" }));
    expect(row.getByText(`Cladding on the building: ${value}`)).toBeTruthy();
    expect(row.getByRole("button", { name: "Not ticked" })).toBeTruthy();
    expect(row.getByText("Model")).toBeTruthy();
    fireEvent.click(row.getByRole("button", { name: "Ticked" }));
    await valid();
    await confirm("New business");
    expect(valuesOf(api, `${DEV}/quote/`).get("Cladding")).toBe("checked");
  });
});

describe("a tick box in the form by hand", () => {
  it.each(PURPOSES)("takes the tick of the default or of the case off, %s", async (purpose) => {
    const api = await drop(purpose, ITEMS, true);
    const row = within(await panel().findByRole("group", { name: "D1 Paperless" }));
    const box = row.getByRole("checkbox", { name: "Paperless documents" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await valid();
    expect(valuesOf(api, CHECK_URL).get("Paperless")).toBe("");
    await confirm(purpose);
    expect(valuesOf(api, `${DEV}${WRITE_PATH[purpose]}`).get("Paperless")).toBe("");
  });
});
