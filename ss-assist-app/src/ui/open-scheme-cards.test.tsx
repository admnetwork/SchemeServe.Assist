// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import rulesRaw from "../../test/fixtures/rules/scheme-rules.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { openCookieSession } from "../client/cookie-session";
import { SEARCH_SIZE } from "../client/schemes";
import type { Session } from "../client/session";
import type { Source } from "../domain/proposal";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { App } from "./App";
import { ContextPart } from "./ContextPart";
import { DebugProvider } from "./debug";
import { SchemeSourceRow } from "./parts/SchemeSourceRow";
import { SourceReaderProvider } from "./parts/source-reader";
import { SOURCE_VIEWER_TEXT } from "./parts/viewer-pages";

// Task 20 of slice 7 (Nic, 2026-12-02): the open-scheme row has a card for the insurers, the rules, the endorsements,
// the lookups that the set names, and the document templates. Each card reads nothing until the person presses Show,
// so the open of a scheme sends the same requests as before. All names and values are synthetic.

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const CARDS = ["Insurers", "Rules", "Endorsements", "Lookups"];
const TEMPLATES = "Document templates";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function validSet(): Record<string, unknown> {
  return JSON.parse(validRaw) as Record<string, unknown>;
}

// The fixture set with a lookup question that names lookup 12, and a cascade question that names lookup 13.
function setWithLookups(): QuestionSet {
  const raw = validSet() as { questionPages: { questions: Record<string, unknown>[] }[] };
  const question = raw.questionPages[0]!.questions[0]!;
  question.controlType = "FileLookup";
  question.fileLookup = "12";
  raw.questionPages[0]!.questions.push({ ...question, formName: "SyntheticCascade", controlType: "DataLookupCascade", fileLookup: "13" });
  const parsed = parseQuestionSet(raw);
  if (!parsed.ok) throw new Error("the synthetic set does not parse");
  return parsed.set;
}

function parsedValidSet(): QuestionSet {
  const parsed = parseQuestionSet(validSet());
  if (!parsed.ok) throw new Error("the fixture set does not parse");
  return parsed.set;
}

function devSession(): Session {
  const result = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!result.ok) throw new Error(`no session: ${result.kind}`);
  return result.session;
}

function read(id: string, name: string, path: string): Source {
  return { id, name, environment: "dev", path, readAt: "2026-12-02T10:00:00Z", size: { fields: 3 } };
}

const READS: Source[] = [read("scheme", "Scheme", `/schemes/${SCHEME_ID}`), read("question-set", "Question set, saved", `/questionsets/scheme/${SCHEME_ID}/saved`)];

function pathOf(url: string): string {
  return new URL(url).pathname;
}

function query(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url).searchParams.entries());
}

function pageOf<T>(items: T[], totalItemCount: number, skip = 0) {
  return { skip, size: 50, sortBy: null, sortDirection: "ASC", totalItemCount, items };
}

function noRoute(url: string): Response {
  throw new Error(`no route for ${url}`);
}

type RowOptions = { debug?: boolean; set?: QuestionSet | null; onRules?: () => void; strict?: boolean; reads?: Source[] };

function renderRow(handler: FetchHandler, options: RowOptions = {}) {
  const fake = fakeFetch(handler);
  const storage = { getItem: () => String(options.debug ?? false), setItem: () => {} };
  const set = options.set === null ? undefined : (options.set ?? setWithLookups());
  // A marker stands in for the tree, so a test can check that the cards are below it.
  const tree = <div data-testid="tree-marker" />;
  const page = (
    <DebugProvider available storage={storage}>
      <SourceReaderProvider session={devSession()} fetch={fake.fetch} onSessionEnded={vi.fn()}>
        <ul>
          <SchemeSourceRow name={SCHEME_NAME} schemeId={SCHEME_ID} set={set} tree={tree} reads={options.reads ?? READS} onRules={options.onRules} />
        </ul>
      </SourceReaderProvider>
    </DebugProvider>
  );
  // StrictMode mounts each component twice, as pnpm dev does (src/ui/main.tsx).
  render(options.strict ? <StrictMode>{page}</StrictMode> : page);
  return { calls: fake.calls };
}

function cardList() {
  return within(screen.getByRole("list", { name: "Scheme configuration" }));
}

function card(name: string): HTMLElement {
  return cardList().getByRole("listitem", { name });
}

describe("the configuration cards of the open scheme", () => {
  it("shows the cards Insurers, Rules, Endorsements, and Lookups below the tree, with no read time, no count, and no request", () => {
    const { calls } = renderRow(noRoute, { set: setWithLookups() });
    const list = screen.getByRole("list", { name: "Scheme configuration" });
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual(CARDS);
    // Below the tree of the row.
    const tree = screen.getByTestId("tree-marker");
    expect(tree.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const name of CARDS) {
      const item = within(card(name));
      expect(item.queryByText(/read \d\d:\d\d:\d\d/)).toBeNull();
      expect(item.queryByText(/\d/)).toBeNull();
      expect(item.getByText(/Show reads/)).toBeTruthy();
      expect(item.getByRole("button", { name: `Show ${name}` }).getAttribute("aria-expanded")).toBe("false");
    }
    expect(calls).toHaveLength(0);
  });

  it("sends no request under StrictMode, which mounts the row twice", () => {
    const { calls } = renderRow(noRoute, { strict: true });
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual(CARDS);
    expect(calls).toHaveLength(0);
  });

  it("reads nothing for a scheme read on another environment, and says why", () => {
    const labs = READS.map((source) => ({ ...source, environment: "labs" as const }));
    const { calls } = renderRow(noRoute, { reads: labs });
    for (const name of ["Insurers", "Lookups"]) {
      const item = card(name);
      fireEvent.click(within(item).getByRole("button", { name: `Show ${name}` }));
      expect(within(item).getByText(SOURCE_VIEWER_TEXT.otherEnvironment("labs", "dev"))).toBeTruthy();
    }
    expect(calls).toHaveLength(0);
  });

  it("shows the Document templates card only in debug", () => {
    renderRow(noRoute, { debug: true });
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual([...CARDS, TEMPLATES]);
    expect(within(card(TEMPLATES)).getByRole("button", { name: `Show ${TEMPLATES}` })).toBeTruthy();
    cleanup();
    renderRow(noRoute, { debug: false });
    expect(cardList().queryByRole("listitem", { name: TEMPLATES })).toBeNull();
  });

  it("reads the insurers of the scheme on Show, and Hide drops them", async () => {
    const { calls } = renderRow(() => json(200, pageOf([{ insurerId: 41, name: "Synthetic Mutual", masterAccountId: 7 }], 1)));
    const item = card("Insurers");
    fireEvent.click(within(item).getByRole("button", { name: "Show Insurers" }));
    const table = await within(item).findByRole("table", { name: "Insurers" });
    expect(within(table).getByText("Synthetic Mutual")).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(pathOf(calls[0]!.url)).toBe("/insurers/");
    expect(query(calls[0]!.url)).toEqual({ schemes: String(SCHEME_ID), Skip: "0", Size: "50", SortBy: "InsurerId", SortDirection: "ASC" });
    fireEvent.click(within(item).getByRole("button", { name: "Hide Insurers" }));
    expect(within(item).queryByText("Synthetic Mutual")).toBeNull();
  });

  it("lists the rules of the scheme on Show, and the row keeps its Rules control", async () => {
    const onRules = vi.fn();
    const { calls } = renderRow(() => json(200, JSON.parse(rulesRaw)), { onRules });
    const item = card("Rules");
    fireEvent.click(within(item).getByRole("button", { name: "Show Rules" }));
    const table = await within(item).findByRole("table", { name: "Rules" });
    expect(within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0]!.textContent)).toEqual(["5001", "5002", "5003"]);
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/rules/?Schemes=${SCHEME_ID}`]);
    const row = screen.getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` });
    fireEvent.click(within(row).getByRole("button", { name: "Rules" }));
    expect(onRules).toHaveBeenCalledTimes(1);
  });

  it("reads the endorsement library of the scheme on Show", async () => {
    const items = [{ endorsementLibId: 7, insurerId: 0, identifier: "SYN1", title: "Synthetic clause" }];
    const { calls } = renderRow(() => json(200, pageOf(items, 1)));
    const item = card("Endorsements");
    fireEvent.click(within(item).getByRole("button", { name: "Show Endorsements" }));
    expect(await within(item).findByText("SYN1")).toBeTruthy();
    expect(pathOf(calls[0]!.url)).toBe("/endorsements/");
    expect(query(calls[0]!.url).Schemes).toBe(String(SCHEME_ID));
  });

  it("reads the document templates of the scheme on Show in debug", async () => {
    const items = [{ documentTemplateId: 31, schemeId: SCHEME_ID, insurerId: 0, name: "Synthetic schedule" }];
    const { calls } = renderRow(() => json(200, pageOf(items, 1)), { debug: true });
    const item = card(TEMPLATES);
    fireEvent.click(within(item).getByRole("button", { name: `Show ${TEMPLATES}` }));
    expect(await within(item).findByText("Synthetic schedule")).toBeTruthy();
    expect(pathOf(calls[0]!.url)).toBe("/documenttemplates/");
    expect(query(calls[0]!.url).Schemes).toBe(String(SCHEME_ID));
  });

  it("lists the lookups that the set names with no request, and each opens its row viewer", async () => {
    const rowsPage = {
      dataLookupId: 12,
      displayName: "Synthetic occupations",
      rowCount: 1,
      columns: [{ position: 1, name: "Code", dataType: "varchar" }],
      rows: [{ rowNumber: 1, items: ["OCC1"] }],
    };
    const { calls } = renderRow((url) => (pathOf(url) === "/datalookups/12" ? json(200, rowsPage) : noRoute(url)));
    const item = card("Lookups");
    fireEvent.click(within(item).getByRole("button", { name: "Show Lookups" }));
    const list = within(item).getByRole("table", { name: "Lookups" });
    // The set holds no lookup names, so each lookup shows its id.
    expect(within(list).getByText("Data lookup 12")).toBeTruthy();
    expect(within(list).getByText("Data lookup 13")).toBeTruthy();
    expect(calls).toHaveLength(0);
    fireEvent.click(within(list).getByRole("button", { name: "Show rows of Data lookup 12" }));
    expect(await within(item).findByText("OCC1")).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual([`${DEV}/datalookups/12?Skip=0&Size=50&SortDirection=ASC`]);
    fireEvent.click(within(item).getByRole("button", { name: "Hide Lookups" }));
    expect(within(item).queryByText("OCC1")).toBeNull();
    expect(within(item).queryByText("Data lookup 12")).toBeNull();
  });

  it("lists a lookup of a page with no page id", () => {
    const set = setWithLookups();
    const pages = set.questionPages.map((page, index) => (index === 0 ? { ...page, questionPageId: null } : page));
    renderRow(noRoute, { set: { ...set, questionPages: pages } });
    const item = card("Lookups");
    fireEvent.click(within(item).getByRole("button", { name: "Show Lookups" }));
    const list = within(item).getByRole("table", { name: "Lookups" });
    expect(within(list).getByText("Data lookup 12")).toBeTruthy();
    expect(within(list).getByText("Data lookup 13")).toBeTruthy();
  });

  it("says so when the set names no lookup, and has no Show on that card", () => {
    renderRow(noRoute, { set: parsedValidSet() });
    const item = within(card("Lookups"));
    expect(item.getByText("The question set names no lookup.")).toBeTruthy();
    expect(item.queryByRole("button", { name: "Show Lookups" })).toBeNull();
  });

  it("says that the set does not parse when the row has no set, and has no Show on the Lookups card", () => {
    const { calls } = renderRow(noRoute, { set: null });
    const item = within(card("Lookups"));
    expect(item.getByText("Assist cannot list the lookups, because the question set does not parse.")).toBeTruthy();
    expect(item.queryByRole("button", { name: "Show Lookups" })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("shows in each loop that shows the open-scheme row, through ContextPart", () => {
    const fake = fakeFetch(noRoute);
    const storage = { getItem: () => "false", setItem: () => {} };
    render(
      <DebugProvider available storage={storage}>
        <SourceReaderProvider session={devSession()} fetch={fake.fetch} onSessionEnded={vi.fn()}>
          <ContextPart context={{ sources: READS, notRead: [] }} scheme={{ name: SCHEME_NAME, schemeId: SCHEME_ID, set: setWithLookups() }} />
        </SourceReaderProvider>
      </DebugProvider>,
    );
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual(CARDS);
  });

  it("writes nothing to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    renderRow(() => json(200, pageOf([{ insurerId: 41, name: "Synthetic Mutual", masterAccountId: 7 }], 1)));
    const item = card("Insurers");
    fireEvent.click(within(item).getByRole("button", { name: "Show Insurers" }));
    await within(item).findByText("Synthetic Mutual");
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("the open of a scheme with the configuration cards", () => {
  const SESSION_URL = "/apps/assist/api/session";
  const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };

  function scheme() {
    return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
  }

  function page(items: unknown[]) {
    return { skip: 0, size: SEARCH_SIZE, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
  }

  function routes() {
    const table: Record<string, FetchHandler> = {
      [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 }),
      [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
      [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
      [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
      [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, validSet()),
      [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, validSet()),
      [`${DEV}/datalookups/`]: () => json(200, { ...page([{ dataLookupId: 41, displayName: "Synthetic list" }]), size: 100 }),
      [`${DEV}/insurers/`]: () => json(200, { ...page([{ insurerId: 41, name: "Synthetic Mutual", masterAccountId: 7 }]), size: 100 }),
    };
    return fakeFetch((url, init) => {
      const parsed = new URL(url, "https://assist.invalid");
      const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
      const handler = table[key];
      return handler ? handler(url, init) : json(404, { error: "not_found" });
    });
  }

  async function openScheme(version: "Saved" | "Published") {
    const api = routes();
    render(<App fetch={api.fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    if (version === "Published") fireEvent.click(screen.getByRole("radio", { name: "Published" }));
    const before = api.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
    await screen.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
    await screen.findByRole("list", { name: "Scheme configuration" });
    return { api, before };
  }

  // The requests of the open, as the path and the query of each, in order. The open of the Saved version also reads
  // the data lookups and the insurers of the scheme and of the account for a scheme edit (src/jobs/scheme/useOpenScheme.ts).
  function openRequests(api: ReturnType<typeof routes>, before: number): string[] {
    return api.calls.slice(before).map((call) => {
      const url = new URL(call.url, "https://assist.invalid");
      return `${call.init.method ?? "GET"} ${url.pathname}${url.search}`;
    });
  }

  // Slice 13 Task 28: each open also looks for the notes of the scheme.
  const NOTES = `GET /datalookups/?search=Assist%20notes%20-%20scheme%20${SCHEME_ID}&Skip=0&Size=100&SortBy=DataLookupId&SortDirection=ASC`;

  it("sends the same requests as before for the Saved version, with the read of the notes, and the cards add none", async () => {
    const { api, before } = await openScheme("Saved");
    // The list as main sent it before Task 20 of slice 7, and the notes.
    await waitFor(() => expect(openRequests(api, before)).toHaveLength(6));
    expect(openRequests(api, before)).toEqual([
      `GET /schemes/${SCHEME_ID}`,
      `GET /questionsets/scheme/${SCHEME_ID}/saved`,
      "GET /datalookups/?Skip=0&Size=100&SortBy=DataLookupId&SortDirection=ASC",
      `GET /insurers/?schemes=${SCHEME_ID}&Skip=0&Size=100&SortBy=InsurerId&SortDirection=ASC`,
      "GET /insurers/?Skip=0&Size=100&SortBy=InsurerId&SortDirection=ASC",
      NOTES,
    ]);
    // No late request follows.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(openRequests(api, before)).toHaveLength(6);
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual(CARDS);
  });

  it("sends the 2 reads of the open for the Published version, with the read of the notes, and the cards add none", async () => {
    const { api, before } = await openScheme("Published");
    expect(openRequests(api, before)).toEqual([`GET /schemes/${SCHEME_ID}`, `GET /questionsets/scheme/${SCHEME_ID}/published`, NOTES]);
    // No late request follows.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(openRequests(api, before)).toHaveLength(3);
    expect(cardList().getAllByRole("listitem").map((item) => item.getAttribute("aria-label"))).toEqual(CARDS);
  });
});
