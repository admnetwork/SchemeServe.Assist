// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import type { EnvironmentName } from "../../domain/environments";
import { App } from "../App";
import { ENDORSEMENT_LOAD_TEXT } from "./EndorsementLoad";

// Slice 11 Task 3: "Load endorsements" on an open scheme. The action shows on dev, labs, and beta, never on live. It
// reads the file, the endorsement library, and the insurers of the scheme, and shows the review. It sends no write.
// Synthetic data only. No value comes from inputs/.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

const SESSION_URL = "/apps/assist/api/session";
const BASES: Record<EnvironmentName, string> = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
  live: "https://api.schemeserve.com",
};
const HOSTS: Record<EnvironmentName, string> = {
  dev: "acme.dev.schemeserve.com",
  labs: "acme.labs.schemeserve.com",
  beta: "acme.beta.schemeserve.com",
  live: "acme.schemeserve.com",
};
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic shop";
const INSURER_A = 731_551;

type Json = Record<string, unknown>;

function page(items: unknown[], size = SEARCH_SIZE, total = items.length) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: total, items };
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [INSURER_A] };
}

const INSURER = { insurerId: INSURER_A, name: "Synth Mutual", prefix: "SYN", masterAccountId: 7 };
const LIBRARY = [{ endorsementLibId: 9001, schemeId: SCHEME_ID, insurerId: 0, identifier: "OLD01", title: "Old one", type: "Conditions", body: "Old." }];

function routes(environment: EnvironmentName, extra: Record<string, FetchHandler> = {}) {
  const base = BASES[environment];
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }),
    [`${base}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID, questionSetId: 2001 }),
    [`${base}/datalookups/`]: () => json(200, page([], 100)),
    [`${base}/insurers/`]: () => json(200, page([INSURER], 100)),
    [`${base}/endorsements/`]: () => json(200, page(LIBRARY, 100)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

async function start(environment: EnvironmentName, api = routes(environment)) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await screen.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

const FILE_TEXT = [
  "# Endorsements",
  "",
  "- Format: SchemeServe Assist endorsements",
  "- Version: 1",
  "",
  "## NEW01: New one",
  "",
  "- Type: Conditions",
  "- Insurer: Synth Mutual",
  "",
  "Wording.",
  "",
  "## OLD01: Old one",
  "",
  "- Type: Conditions",
  "- Insurer: Any insurer",
  "",
].join("\n");

async function loadFile(text = FILE_TEXT) {
  fireEvent.click(screen.getByRole("button", { name: "Load endorsements" }));
  await proposalPanel().findByRole("heading", { name: `Load endorsements into ${SCHEME_NAME}` });
  const file = new File([text], "endorsements-labs-12.md", { type: "text/markdown" });
  fireEvent.change(proposalPanel().getByLabelText("Endorsement file"), { target: { files: [file] } });
}

describe("Load endorsements", () => {
  it("reads the file, the library, and the insurers of the scheme on dev, and shows the review with no write", async () => {
    const api = await start("dev");
    await loadFile();
    const first = within(await proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" }));
    expect(first.getByText(ENDORSEMENT_LOAD_TEXT.marks.new)).toBeTruthy();
    expect(first.getByText("Synth Mutual")).toBeTruthy();
    expect(within(proposalPanel().getByRole("listitem", { name: "Section 2, OLD01" })).getByText(ENDORSEMENT_LOAD_TEXT.marks.exists)).toBeTruthy();
    expect(proposalPanel().getByRole("status", { name: "Coverage" }).textContent).toBe("2 sections: 1 to create, 1 not built, 0 failed.");

    expect(api.calls.filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
    expect(api.calls.some((call) => call.url.startsWith(`${BASES.dev}/endorsements/?Schemes=${SCHEME_ID}&`))).toBe(true);
    expect(api.calls.some((call) => call.url.startsWith(`${BASES.dev}/insurers/?schemes=${SCHEME_ID}&`) || call.url.startsWith(`${BASES.dev}/insurers?schemes=${SCHEME_ID}&`))).toBe(true);
  });

  it("does not show the action on live", async () => {
    await start("live");
    expect(screen.queryByRole("button", { name: "Load endorsements" })).toBeNull();
  });

  it("shows a failure and no list when the library read is partial", async () => {
    await start("labs", routes("labs", { [`${BASES.labs}/endorsements/`]: () => json(200, page(LIBRARY, 100, 2)) }));
    await loadFile();
    await proposalPanel().findByText(ENDORSEMENT_LOAD_TEXT.libraryIncomplete);
    expect(proposalPanel().queryByRole("listitem", { name: "Section 1, NEW01" })).toBeNull();
  });
});
