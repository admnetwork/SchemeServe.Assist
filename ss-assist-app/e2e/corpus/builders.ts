import { presentationPdf } from "../../test/pdf-fixture";
import { page, q, setOf, yesNo } from "../../test/property-owners-set";
import type { MockFile } from "../helpers/mocks";

// The builders of the synthetic corpus (slice 5 Task 26). Each builder gives the generated files of one entry, by their
// path in the entry folder. `pnpm e2e:corpus` writes them, and e2e/corpus/corpus.test.ts checks that the committed files
// are equal to them. Every value is made up. No value comes from inputs/.
// Vitest runs this module, because the set builders of test/ import a fixture with Vite's ?raw suffix.

export type EntryFiles = Record<string, string | Uint8Array>;

// entry.json. The live tier (Task 29) reads liveRuns. The quote type is the one that :initialise gets.
export type Entry = {
  id: string;
  name: string;
  layouts: string[];
  schemeId: number;
  schemeName: string;
  quoteType: "FirstPremium";
  startMode: "model";
  liveRuns: number;
  // The fixed time of the browser in each test of the entry, as an ISO time in UTC. See SYNTHETIC_CLOCK.
  clock: string;
  // The faults of the product that the approved baseline holds. Nic approves such a baseline only when the entry names them.
  knownProblems?: string[];
};

// The browser time of the synthetic entries. A date default, such as Start_Date "Today", becomes the date of the run, so
// with the real date each baseline fails the next day (second live run, 2026-12-02). The e2e projects run the browser
// in UTC (playwright.config.ts), so the local date is the date of this time. The date is made up.
export const SYNTHETIC_CLOCK = "2026-01-15T09:00:00Z";

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function mockFile(file: MockFile): string {
  return json(file);
}

// The presentation of test/pdf-fixture.ts: a shop with stock, on a small synthetic set.
const PRESENTATION = {
  schemeId: 910055,
  schemeName: "Synthetic shop and stock",
  questionSetId: 920009,
  requestId: "3f6c1e2a-8b4d-4c7e-9a1f-0d2e4b6c8a10",
  masterAccountId: 7,
} as const;

// A small set that fits the facts of the presentation. It has no data lookup, so the ingestion start reads no lookup.
function presentationSet() {
  const set = setOf([
    page("Page1", [
      q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "Start date" }),
      q("CompanyName", "Client.CompanyName", { required: true, text: "Company name" }),
      q("YearEstablished", "Number", { required: true, text: "Year business established" }),
      q("Turnover", "Currency", { required: true, text: "Turnover for the next twelve months" }),
      q("Employees", "Number", { required: true, text: "Number of employees" }),
    ]),
    page("Page2", [
      q("StockSumInsured", "Currency", { required: true, text: "Stock sum insured" }),
      q("SmokeAlarms", "Radio", { required: true, text: "Smoke alarms fitted", options: yesNo() }),
      q("BurglarAlarm", "Radio", { required: true, text: "Burglar alarm fitted", options: yesNo() }),
      q("ClaimsLastFiveYears", "Radio", { required: true, text: "Any claims in the last five years", options: yesNo() }),
    ]),
  ]);
  return { ...set, schemeId: PRESENTATION.schemeId, questionSetId: PRESENTATION.questionSetId, masterAccountId: PRESENTATION.masterAccountId };
}

// The scheme record, in the shape that src/client/schemes.ts reads.
function presentationScheme() {
  return {
    schemeId: PRESENTATION.schemeId,
    name: PRESENTATION.schemeName,
    description: "Synthetic e2e scheme",
    lcid: 2057,
    currencyCode: "GBP",
    masterAccountId: PRESENTATION.masterAccountId,
    insurers: [],
    viaAgent: true,
  };
}

// The defaults of :initialise, in the shape that src/client/quote.ts reads.
function presentationInitialise() {
  return {
    requestId: PRESENTATION.requestId,
    schemeId: PRESENTATION.schemeId,
    questionSetId: PRESENTATION.questionSetId,
    answers: [
      { questionName: "Start_Date", value: "Today" },
      { questionName: "CompanyName", value: "" },
      { questionName: "YearEstablished", value: "" },
      { questionName: "Turnover", value: "" },
      { questionName: "Employees", value: "" },
      { questionName: "StockSumInsured", value: "" },
      { questionName: "SmokeAlarms", value: "" },
      { questionName: "BurglarAlarm", value: "" },
      { questionName: "ClaimsLastFiveYears", value: "" },
    ],
    quoteType: "First Premium",
    quoteStage: "Quote",
  };
}

export function presentationEntry(): EntryFiles {
  const set = JSON.parse(JSON.stringify(presentationSet())) as unknown;
  const entry: Entry = {
    id: "presentation",
    name: "Synthetic broker presentation of a shop with stock",
    layouts: ["labels and values", "wrapped label", "tick lists", "claims table", "page with no text", "unknown box glyph", "Yes and No columns", "inline boxes"],
    schemeId: PRESENTATION.schemeId,
    schemeName: PRESENTATION.schemeName,
    quoteType: "FirstPremium",
    startMode: "model",
    liveRuns: 3,
    clock: SYNTHETIC_CLOCK,
    knownProblems: [
      "The quote check of the Worker drops three true facts of claim 2 in the claims table: settled (No), the reserve (1,250.00), and the total (1,250.00). The headers of these columns wrap over lines. Nic approved the baseline with this problem on 2026-12-30.",
    ],
  };
  return {
    "entry.json": json(entry),
    "submission.pdf": presentationPdf(),
    "mocks/schemes-search.json": mockFile({
      openapi: { api: "SchemesApi", method: "GET", route: "/schemes/", tag: "Schemes" },
      data: { skip: 0, size: 25, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [presentationScheme()] },
    }),
    "mocks/scheme.json": mockFile({ openapi: { api: "SchemesApi", method: "GET", route: "/schemes/{id}", tag: "Schemes" }, data: presentationScheme() }),
    "mocks/questionset-scheme-saved.json": mockFile({
      openapi: { api: "QuestionSetsApi", method: "GET", route: "/questionsets/scheme/{id}/saved", tag: "QuestionSets" },
      data: set,
    }),
    "mocks/questionset.json": mockFile({ openapi: { api: "QuestionSetsApi", method: "GET", route: "/questionsets/{id}", tag: "QuestionSets" }, data: set }),
    // The scheme open lists the data lookups of the account. The set names none, so the list is empty.
    "mocks/datalookups-list.json": mockFile({
      openapi: { api: "DataLookupsApi", method: "GET", route: "/datalookups/", tag: "DataLookups" },
      data: { skip: 0, size: 100, sortBy: "DataLookupId", sortDirection: "ASC", totalItemCount: 0, items: [] },
    }),
    // The scheme open lists the insurers of the account, and the insurers of the scheme. Both lists are empty. The mock
    // with the query of the scheme is more specific, so it wins for the scheme list.
    "mocks/insurers-of-account.json": mockFile({
      openapi: { api: "InsurersApi", method: "GET", route: "/insurers/", tag: "Insurers" },
      data: { skip: 0, size: 100, sortBy: "InsurerId", sortDirection: "ASC", totalItemCount: 0, items: [] },
    }),
    "mocks/insurers-of-scheme.json": mockFile({
      openapi: { api: "InsurersApi", method: "GET", route: "/insurers/", tag: "Insurers" },
      query: { schemes: String(PRESENTATION.schemeId) },
      data: { skip: 0, size: 100, sortBy: "InsurerId", sortDirection: "ASC", totalItemCount: 0, items: [] },
    }),
    "mocks/quote-initialise.json": mockFile({
      openapi: { api: "QuoteApi", method: "GET", route: "/quote/schemes/{id}:initialise", tag: "Validation" },
      query: { quoteStage: "Quote", quoteType: "FirstPremium" },
      data: presentationInitialise(),
    }),
    // The check by itself runs once the review is ready (src/jobs/submission/useIngest.ts), so the live tier needs it (slice 5
    // Task 29). The reply is a QuoteResponse (QA/Models/Validation/QuoteResponse.cs:20-38) with no question and no page
    // invalid: a fixed Valid, so the check adds no message, and a run depends on the model only.
    // The proposal sends one client search with the client name that the model extracted (src/jobs/submission/useQuoteWrite.ts,
    // "Search first"), GET /clients/?search=<name>&Size=100&Skip=0 (src/client/clients.ts). The name is model output, so
    // the mock has no query and answers any name. The reply is a PagedList<ClientListItem>
    // (ClientsApi/Controllers/ClientsController.cs:34-62, Core.Data/DataStructures/PagedList.cs:13-20) with no client: the
    // proposal keeps the new client, and no read of client records follows, because that read needs a pick.
    "mocks/clients-search.json": mockFile({
      openapi: { api: "ClientsApi", method: "GET", route: "/clients/", tag: "Clients" },
      data: { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 0, items: [] },
    }),
    // "Open or find" searches schemes, clients, and agents at once (slice 19 Task 30), so the search for the scheme name also sends
    // GET /agents/?search=<name>&Size=100&Skip=0 (src/client/agents.ts). The reply has no agent, so no read of cases follows.
    "mocks/agents-search.json": mockFile({
      openapi: { api: "AgentsApi", method: "GET", route: "/agents/", tag: "Agents" },
      data: { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 0, items: [] },
    }),
    "mocks/quote-validate-all.json": mockFile({
      openapi: { api: "QuoteApi", method: "POST", route: "/quote/{requestId}:validate-all", tag: "Validation" },
      data: { status: "Valid", questions: {}, pages: {} },
    }),
  };
}

export const CORPUS_BUILDERS: Readonly<Record<string, () => EntryFiles>> = {
  presentation: presentationEntry,
};
