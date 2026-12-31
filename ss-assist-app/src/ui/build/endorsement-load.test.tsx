// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import type { EnvironmentName } from "../../domain/environments";
import { pickProposal } from "../../../test/history";
import { startOnLive } from "../../../test/live-sessions";
import { App } from "../App";
import { liveNote } from "../parts/ConfirmBox";
import { ENDORSEMENT_LOAD_TEXT } from "./EndorsementLoad";

// Slice 11 Task 3: "Load endorsements" on an open scheme. The action shows when the session can write. It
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
  await openScheme();
  return api;
}

async function openScheme() {
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await screen.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
}

// A library that keeps each endorsement that a POST creates.
function libraryRoute(library: Json[]): FetchHandler {
  return (_url, init) => {
    if ((init.method ?? "GET") !== "POST") return json(200, page(library, 100));
    const record = { endorsementLibId: 880_001, ...(JSON.parse(String(init.body)) as Json) };
    library.push(record);
    return json(200, record);
  };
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
  "Old wording.",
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

  it("asks before a click drops a changed endorsement, and not for a file with no change", async () => {
    await start("dev");
    await loadFile();
    const row = () => proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" });
    await row();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await loadFile();
    fireEvent.click(within(await row()).getByRole("button", { name: /^Edit/ }));
    fireEvent.change(within(await row()).getByLabelText("Title"), { target: { value: "Synthetic title" } });
    fireEvent.click(within(await row()).getByRole("button", { name: "Apply" }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("alertdialog", { name: "You have an endorsement load with 1 changed endorsement. Leave it?" })).toBeTruthy();
  });

  // Slice 19 Task 24: work in the panel that a click drops.
  const question = () => screen.queryByRole("alertdialog");
  const title = () => question() && within(question()!).getByRole("heading").textContent;
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const firstRow = async () => within(await proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" }));
  const chooseFile = () => fireEvent.change(proposalPanel().getByLabelText("Endorsement file"), { target: { files: [new File([FILE_TEXT], "second.md", { type: "text/markdown" })] } });

  it("asks before a new file drops a changed endorsement", async () => {
    await start("dev");
    await loadFile();
    fireEvent.click((await firstRow()).getByRole("button", { name: "Edit" }));
    fireEvent.change((await firstRow()).getByLabelText("Title"), { target: { value: "Synthetic title" } });
    fireEvent.click((await firstRow()).getByRole("button", { name: "Apply" }));
    chooseFile();
    expect(title()).toBe("You have an endorsement load with 1 changed endorsement. Replace it?");
    click("Stay here");
    expect((await firstRow()).getByText("Synthetic title")).toBeTruthy();
    chooseFile();
    click("Yes, replace it");
    await waitFor(async () => expect((await firstRow()).queryByText("Synthetic title")).toBeNull());
    chooseFile();
    expect(question()).toBeNull();
  });

  it.each([
    ["Edit", "Title"],
    ["Leave out", "Reason to leave out"],
  ])("counts the typed text of an open %s form as a change", async (open, field) => {
    await start("dev");
    await loadFile();
    fireEvent.click((await firstRow()).getByRole("button", { name: open }));
    click("Export");
    expect(question()).toBeNull();
    await loadFile();
    fireEvent.click((await firstRow()).getByRole("button", { name: open }));
    fireEvent.change((await firstRow()).getByLabelText(field), { target: { value: "Synthetic words" } });
    click("Export");
    expect(title()).toBe("You have an endorsement load with 1 changed endorsement. Leave it?");
    click("Stay here");
    fireEvent.click((await firstRow()).getByRole("button", { name: "Cancel" }));
    click("Export");
    expect(question()).toBeNull();
  });

  it("asks before the result of a load goes, during the run and after it", async () => {
    const wait = deferred<void>();
    const library = libraryRoute([...LIBRARY]);
    await start("dev", routes("dev", { [`${BASES.dev}/endorsements/`]: async (url, init) => {
      if (init.method === "POST") await wait.promise;
      return library(url, init);
    } }));
    await loadFile();
    await firstRow();
    click("Confirm: create 1 endorsement on dev");
    await waitFor(() => expect(proposalPanel().getByLabelText<HTMLInputElement>("Endorsement file")).toBeTruthy());
    pickProposal(1);
    expect(title()).toBe("You have an endorsement load that runs now. Leave it?");
    click("Stay here");
    wait.resolve();
    await proposalPanel().findByRole("region", { name: "Result of the load" }, { timeout: 5000 });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Export" }).disabled).toBe(false));
    click("Export");
    expect(title()).toBe("You have the result of an endorsement load. Leave it?");
    click("Stay here");
    chooseFile();
    expect(title()).toBe("You have the result of an endorsement load. Replace it?");
    click("Stay here");
    expect(proposalPanel().getByRole("region", { name: "Result of the load" })).toBeTruthy();
  });

  it("does not show the action in an own session on live", async () => {
    await startOnLive("own", routes("dev"));
    await openScheme();
    expect(screen.queryByRole("button", { name: "Load endorsements" })).toBeNull();
  });

  it("shows the live text with the Confirm in a cookie session on live, and writes to live only after the Confirm", async () => {
    const api = routes("dev", { [`${BASES.dev}/endorsements/`]: libraryRoute([...LIBRARY]) });
    // startOnLive refuses each call to a base that is not live.
    const urls = await startOnLive("cookie", api);
    await openScheme();
    await loadFile();
    await proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" });
    const writes = () => api.calls.filter((call) => (call.init.method ?? "GET") !== "GET" && call.url.startsWith(BASES.dev));
    const confirm = proposalPanel().getByRole("button", { name: "Confirm: create 1 endorsement on live" });
    const described = (confirm.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(described).toContain(liveNote("live"));
    expect(writes()).toEqual([]);

    fireEvent.click(confirm);
    await proposalPanel().findByRole("region", { name: "Result of the load" }, { timeout: 5000 });
    expect(writes()).toHaveLength(1);
    expect(urls.filter((url) => new URL(url).pathname === "/endorsements/" && !url.includes("?"))).toEqual([`${BASES.live}/endorsements/`]);
  });

  it("writes only after the Confirm, never on a typed yes, and shows each created id and the read-back", async () => {
    const library: Json[] = [...LIBRARY];
    const api = await start("dev", routes("dev", { [`${BASES.dev}/endorsements/`]: libraryRoute(library) }));
    await loadFile();
    await proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" });

    const step = within(proposalPanel().getByRole("region", { name: "Step 1: Create 1 endorsement" }));
    expect(step.getByText("NEW01")).toBeTruthy();
    expect(step.getByText("New one")).toBeTruthy();

    expect(proposalPanel().getByRole("button", { name: "Confirm: create 1 endorsement on dev" })).toBeTruthy();

    // A typed "yes" never confirms. The request goes to the loop, which has no Worker here, and no write goes.
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls.filter((call) => (call.init.method ?? "GET") === "POST" && call.url.startsWith(BASES.dev))).toEqual([]);
    expect(library).toHaveLength(LIBRARY.length);

    // The loop answered in the conversation and left the load view. The person opens the load again, and presses Confirm.
    expect(proposalPanel().queryByRole("button", { name: "Confirm: create 1 endorsement on dev" })).toBeNull();
    await loadFile();
    await proposalPanel().findByRole("listitem", { name: "Section 1, NEW01" });

    fireEvent.click(proposalPanel().getByRole("button", { name: "Confirm: create 1 endorsement on dev" }));
    const result = within(await proposalPanel().findByRole("region", { name: "Result of the load" }, { timeout: 5000 }));
    expect(result.getByText(ENDORSEMENT_LOAD_TEXT.created("NEW01", 880_001))).toBeTruthy();
    const posted = api.calls.filter((call) => (call.init.method ?? "GET") === "POST" && call.url.startsWith(BASES.dev));
    expect(posted).toHaveLength(1);
    expect(JSON.parse(String(posted[0].init.body))).toEqual({ schemeId: SCHEME_ID, insurerId: INSURER_A, identifier: "NEW01", title: "New one", type: "Conditions", body: "Wording." });
    const readBack = within(result.getByRole("table", { name: "Read-back of NEW01" }));
    for (const field of ["Identifier", "Title", "Type", "Wording", "Insurer"]) {
      expect(within(readBack.getByRole("row", { name: new RegExp(`^${field}`) })).getByText("Same")).toBeTruthy();
    }
    expect(proposalPanel().queryByRole("button", { name: "Confirm: create 1 endorsement on dev" })).toBeNull();
  });

  it("shows a failure and no list when the library read is partial", async () => {
    await start("labs", routes("labs", { [`${BASES.labs}/endorsements/`]: () => json(200, page(LIBRARY, 100, 2)) }));
    await loadFile();
    await proposalPanel().findByText(ENDORSEMENT_LOAD_TEXT.libraryIncomplete);
    expect(proposalPanel().queryByRole("listitem", { name: "Section 1, NEW01" })).toBeNull();
  });
});
