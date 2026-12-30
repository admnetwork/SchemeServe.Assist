import { describe, expect, it } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { NO_VIEWS } from "../../test/chat-reads";
import { writeReach } from "../../test/write-reach";
import { CHAT_TOOLS, runCall } from "../domain/chat/registry";
import type { CaseData, ChatState, ChatViews, SubmissionData, ToolCall } from "../domain/chat/tool";
import { createApiClient } from "./api";
import { publishQuestionSet } from "./question-sets";
import { chatPorts, newReadStore } from "../ui/chat/chat-ports";
import { chatReads, readClientOf } from "./read-client";
import { openSession, type Session } from "./session";
import { bindToken } from "./token-access";

// Every file of src that is not a test, as text, by its path from src.
const texts = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });
const files: Record<string, string> = {};
for (const [key, source] of Object.entries(texts)) {
  const path = key.startsWith("../") ? key.slice(3) : `client/${key.slice(2)}`;
  if (!/\.test\.tsx?$/.test(path)) files[path] = source;
}

const PORT = "client/read-client.ts";
// The rest of the reads: they use the rules load and the plain text of the views.
const UI_PORT = "ui/chat/chat-ports.ts";
// The views of the tools. The page gives it the hooks, so it imports no write itself (slice 13 Task 15).
const VIEWS_PORT = "ui/chat/tool-handlers.ts";
const chatFiles = Object.keys(files).filter((file) => file.startsWith("domain/chat/"));
const TOOL = "domain/chat/tools/made-up.ts";

// The finds for a made-up tool file beside the real files.
function reachOf(source: string, more: Record<string, string> = {}): string[] {
  return writeReach({ ...files, ...more, [TOOL]: source }, [TOOL]);
}

describe("the imports of the chat tools", () => {
  it("finds the tool files", () => {
    expect(chatFiles).toEqual(expect.arrayContaining(["domain/chat/registry.ts", "domain/chat/tools/scheme.ts"]));
  });

  it.each([...chatFiles, PORT, UI_PORT, VIEWS_PORT])("%s reaches no write", (file) => {
    expect(writeReach(files, [file])).toEqual([]);
  });

  it.each([
    ["a create in a file that also reads", 'import { createScheme } from "../../../client/schemes"; export const run = () => createScheme;'],
    ["a save", 'import { saveQuestionSet } from "../../../client/question-sets"; export const run = saveQuestionSet;'],
    ["a status change under another name", 'import { setStatus as read } from "../../../client/quote"; export function run() { return read; }'],
    ["the validation check", 'import { validateAll } from "../../../client/quote"; export const run = validateAll;'],
    ["the edit lock", 'import { takeEditLock } from "../../../client/edit-lock"; export const run = { takeEditLock };'],
    ["an update", 'import { patchRuleTestValues } from "../../../client/rules"; export const run = patchRuleTestValues;'],
    ["a whole module", 'import * as schemes from "../../../client/schemes"; export const run = schemes.getScheme;'],
    ["a dynamic import", 'export const run = () => import("../../../client/schemes");'],
    ["a dynamic import with a name that is not a literal", "export const run = (name: string) => import(name);"],
    ["a re-export", 'export { createScheme as run } from "../../../client/schemes";'],
    ["an export of a whole module", 'export * from "../../../client/schemes";'],
    ["the full client", 'import { createApiClient } from "../../../client/api"; export const run = createApiClient;'],
    ["a direct call", "export const run = (api: any) => api.post('/schemes/', {});"],
    ["a member by its text", "export const run = (api: any) => api['patch']('/rules/1');"],
    ["a member by its name", "export const run = ({ delete: remove }: any) => remove('/rules/1');"],
    ["a member by a computed name", 'export const run = (api: any) => { const { ["post"]: send } = api; return send; };'],
    ["a member in an assignment", "export const run = (api: any) => { let send; ({ post: send } = api); return send; };"],
    ["a member in an assignment, by a computed name", 'export const run = (api: any) => { let send; ({ ["post"]: send } = api); return send; };'],
    ["a member in an assignment, by its short form", "export const run = (api: any) => { let patch; ({ patch } = api); return patch; };"],
    ["a member in an assignment, with a default value", "export const run = (api: any) => { let post; ({ post = null } = api); return post; };"],
    ["a member in an assignment inside an assignment", "export const run = (x: any) => { let send; ({ api: { post: send } } = x); return send; };"],
    ["a member in a loop", "export const run = (list: any[]) => { let send; for ({ post: send } of list) send(); };"],
    ["fetch", 'export const run = () => fetch("https://example.invalid");'],
    ["fetch of the global object", 'export const run = () => globalThis.fetch("https://example.invalid");'],
    ["a file that does not exist", 'import { x } from "./absent"; export const run = x;'],
  ])("the walk finds %s", (_label, source) => {
    expect(reachOf(source).length).toBeGreaterThan(0);
  });

  it("the walk finds a write behind two other files", () => {
    const more = {
      "domain/chat/tools/one.ts": 'export * from "./two";',
      "domain/chat/tools/two.ts": 'import { createScheme } from "../../../client/schemes"; const inner = () => createScheme; export const helper = () => inner();',
    };
    const found = reachOf('import { helper } from "./one"; export const run = helper;', more);
    expect(found.join("\n")).toContain("client/schemes.ts createScheme");
  });

  it.each([
    ["a read in a file that also writes", 'import { getScheme } from "../../../client/schemes"; export const run = getScheme;'],
    ["a type of the full client", 'import type { ApiClient } from "../../../client/api"; export const run = (api: ApiClient) => api.get("/schemes/1");'],
    ["an object with a member that refuses", "export const run = (refuse: any) => { let api; api = { post: refuse, ['patch']: refuse }; return api; };"],
    ["a member with a name that is not a literal", "export const run = (record: any, key: string) => record[key];"],
    ["a word in a text", 'export const run = () => "post and fetch";'],
  ])("the walk accepts %s", (_label, source) => {
    expect(reachOf(source)).toEqual([]);
  });
});

function devSession(): Session {
  const session: Session = { ...openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 }), signOut: () => {} };
  bindToken(session, () => "t-1");
  return session;
}

function clientWith(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const session = devSession();
  const api = createApiClient(session, { fetch: fake.fetch });
  const ports = chatPorts({ client: api, session, store: newReadStore(), state: () => STATE, views, isCurrent: () => true });
  return { fake, client: readClientOf(api), ports };
}

const SCHEME = { schemeId: 12, name: "Synthetic motor" };
const RATINGS = { schemeId: 13, recordTypes: { firstPremium: { main: [{ ratingId: 901, insurerId: 5 }], riskGroups: {} } } };
const RATING = { ratingId: 901, schemeId: 13, insurerId: 5, riskGroupId: 0, recordType: "FirstPremium", isMainRiskGroup: true, tables: [] };
const ENDORSEMENT = { endorsementLibId: 1, schemeId: 13, insurerId: 0, title: "T", body: "B", type: "Conditions", identifier: "SYN1" };
// The scheme that a call names. Each other route gives an answer in the form of Core.
const schemeReply: FetchHandler = (url) => {
  const { pathname, search } = new URL(url);
  if (pathname.startsWith("/questionsets/")) return new Response(validRaw, { status: 200 });
  if (pathname.startsWith("/rules") || pathname.startsWith("/riskgroups")) return json(200, []);
  if (pathname === "/ratings/901") return json(200, RATING);
  if (pathname === "/ratings/") return json(200, { totalItemCount: 1, items: [RATINGS] });
  if (pathname === "/datalookups/71") return json(200, { dataLookupId: 71, displayName: "Synthetic", columns: [{ position: 0, name: "Area" }], rows: [{ rowNumber: 1, items: ["A"] }], rowCount: 1 });
  if (pathname === "/endorsements/") return json(200, { totalItemCount: 1, items: [ENDORSEMENT] });
  if (pathname === "/schemes/" && search !== "") return json(200, { totalItemCount: 1, items: [SCHEME] });
  return json(200, pathname.startsWith("/schemes/") ? SCHEME : { totalItemCount: 0, items: [] });
};
// The page gives the views, so a view tool sends nothing by itself.
const views: ChatViews = {
  ...NO_VIEWS,
  showRules: async () => ({ ok: true, data: { total: 0, read: 0, shown: 0, choices: { insurers: [], recordTypes: [], statuses: [] }, comparison: { title: "", counts: { sides: [] }, notes: [], rows: [] } } }),
  testRules: async () => ({ ok: true, data: { caseId: 620001, status: null, insurer: null, coverage: "", refused: null, fired: [], notEvaluated: [], notApplied: [], questions: [], notRead: [] } }),
  compareVersions: async () => ({ ok: true, data: { changes: [], earlier: [] } }),
  listCases: async () => ({ ok: true, data: { shown: 0, total: 0, notReadable: 0 } }),
  searchClients: async () => ({ ok: true, data: { shown: 0, total: 0, notReadable: 0 } }),
  openCase: async () => ({ ok: true, data: { schemeId: 13 } }),
  openPanel: async (panel) => ({ ok: true, data: { panel } }),
  proposeScheme: async () => ({ ok: true, data: { proposal: 2, n: 1, changes: [], blocked: false, canConfirm: true } }),
  openReport: async () => ({ ok: true, data: { kept: false } }),
  openFeedback: async () => ({ ok: true, data: {} }),
  proposeStatus: async () => ({ ok: true, data: { proposal: 3, warnings: 0, blocked: false } }),
  mapSubmission: async () => ({ ok: true, data: {} }),
  openNote: async () => ({ ok: true, data: { waits: false, extends: false, canSave: true } }),
  proposeQuote: async () => ({ ok: true, data: { opened: true, form: true, stage: "loading", openDecisions: 0, openFacts: 0, issues: 0, check: "not-checked", held: true, waits: false, confirmed: false } }),
};

// One valid call of each tool. A new tool needs a line here.
const CALLS: Record<string, unknown> = {
  find_scheme: { text: "Synthetic" },
  open_scheme: { schemeId: 12 },
  read_question_set: {},
  search_scheme: { text: "Synthetic" },
  read_rules: {},
  read_endorsements: {},
  read_lookups: {},
  read_ratings: {},
  read_open_scheme: {},
  read_checks: {},
  read_notes: {},
  read_case: {},
  read_case_answers: {},
  read_submission: {},
  read_submission_facts: {},
  show_rules: {},
  show_rule: { ruleId: 1 },
  show_warnings: {},
  compare_insurers: { left: 41, right: 42 },
  show_insurer_change: { mode: "run-off", insurer: 41 },
  compare_schemes: { schemeId: 12 },
  list_cases: {},
  search_clients: { text: "Synthetic" },
  open_case: { caseId: 620011 },
  open_panel: { panel: "export" },
  test_rules: {},
  compare_versions: {},
  make_answer_sets: { outcome: "clean" },
  draft_note: { kind: "question", id: "ShopName", text: "Made-up reason." },
  propose_scheme_change: {},
  report_problem: { wanted: "Export", happened: "Nothing", expected: "A file" },
  give_feedback: {},
  open_specification: {},
  open_export_tables: {},
  propose_status_change: { status: "Declined" },
  map_submission: {},
  propose_quote: {},
  read_session_log: {},
  read_help: {},
};
// The page has the open scheme, the submission, and the session log in memory, so these tools read nothing.
const NO_READ: ReadonlySet<string> = new Set(["read_open_scheme", "read_submission", "read_submission_facts", "report_problem", "read_session_log", "read_help"]);
const readsNothing = (name: string) => NO_READ.has(name) || (name !== "compare_schemes" && CHAT_TOOLS.some((tool) => tool.name === name && tool.class !== "read" && tool.class !== "generate"));
// The case and the submission of the page (slice 13 Task 14).
const RECORD = { caseRecordId: 790001, schemeId: 13, riskGroupIds: [], values: { CaseId: 620001 } };
const CASE: CaseData = { openId: "case-1", caseId: 620001, records: 1, record: RECORD, history: null, referrals: null, answers: { ok: true, answers: [] }, client: { kind: "not-read", clientId: null }, notRead: [] };
const SUBMISSION: SubmissionData = {
  submission: { name: "made-up.txt", kind: "text", text: "Made-up", characters: 7 },
  stage: "ready",
  mapping: { facts: [], dispositions: [] },
  decisions: [],
};
// Scheme 13 is open, for the tools that read the open scheme.
// Another scheme than the one of open_scheme, because a call for the scheme that is open sends nothing.
const STATE: ChatState = {
  environment: "dev",
  scheme: { schemeId: 13, name: "Synthetic marine", version: "saved" },
  shares: { scheme: 1, case: 2, submission: 3 },
  openCase: CASE,
  submission: SUBMISSION,
  said: ["Add a page and decline this case"],
};

describe("the read client", () => {
  it("has get only", () => {
    expect(Object.keys(clientWith(schemeReply).client)).toEqual(["get"]);
  });

  it("is not a client that a write function takes", () => {
    const { client } = clientWith(schemeReply);
    // The type check of the build fails when the next line has no type error.
    // @ts-expect-error A ReadClient has no post.
    const write = () => publishQuestionSet(client, 12);
    expect(write).toBeTypeOf("function");
  });

  it("finds schemes and reads one scheme with GET", async () => {
    const { client, fake } = clientWith(schemeReply);
    const reads = chatReads(client);
    expect(await reads.findSchemes("Synthetic")).toMatchObject({ ok: true, data: { items: [SCHEME], full: false } });
    expect(await reads.getScheme(12)).toMatchObject({ ok: true, data: SCHEME });
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([
      ["GET", "https://api.dev.schemeserve.com/schemes/?Search=Synthetic&Size=100"],
      ["GET", "https://api.dev.schemeserve.com/schemes/12"],
    ]);
  });

  it("has a call for each tool in this test", () => {
    expect(Object.keys(CALLS).sort()).toEqual(CHAT_TOOLS.map((tool) => tool.name).sort());
  });

  // The read of one item, for each tool that has one.
  const ITEMS: [string, unknown][] = [["read_endorsements", { endorsementId: 1 }], ["read_lookups", { lookupId: 71 }], ["read_ratings", { ratingId: 901 }]];

  it.each([...Object.entries(CALLS), ...ITEMS])("%s sends GET only, to the environment of the session (%j)", async (name, args) => {
    const { ports, fake } = clientWith(schemeReply);
    const call: ToolCall = { id: "call-1", name, arguments: JSON.stringify(args) };
    const outcome = await runCall(call, STATE, ports);
    expect(outcome.state).toBe("done");
    expect(fake.calls.length > 0).toBe(!readsNothing(name));
    for (const sent of fake.calls) {
      expect(sent.init.method).toBe("GET");
      expect(new URL(sent.url).origin).toBe("https://api.dev.schemeserve.com");
    }
  });
});
