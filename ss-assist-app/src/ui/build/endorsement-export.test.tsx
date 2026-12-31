// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { viewFile } from "../../../test/file-viewer";
import { SEARCH_SIZE } from "../../client/schemes";
import { readEndorsementFile } from "../../domain/build/endorsements/file";
import { App } from "../App";
import { ENDORSEMENT_EXPORT_TEXT } from "./EndorsementExport";

// The reads go through the paced queue (retry.ts). These tests read with no pause. Each GET records the number of the
// queue that sent it, so a test can show that two panels share one queue.
const queued = vi.hoisted(() => ({ made: 0, gets: [] as { queue: number; path: string }[] }));
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return {
    ...actual,
    pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => {
      const queue = actual.pacedReads(api, { pauseMs: 0 });
      const number = ++queued.made;
      return {
        reads: (run: Parameters<typeof queue.reads>[0]) => {
          const client = queue.reads(run);
          return {
            ...client,
            get: ((path: string, options?: unknown) => {
              queued.gets.push({ queue: number, path });
              return client.get(path, options as never);
            }) as typeof client.get,
          };
        },
      };
    },
  };
});

// Slice 11 Task 2: export the endorsements of the open scheme as the endorsement file. The export only reads, so it
// shows on every environment. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic shop";

type Json = Record<string, unknown>;

type Env = { name: "live" | "labs"; base: string; hostname: string };
const LIVE: Env = { name: "live", base: "https://api.schemeserve.com", hostname: "acme.schemeserve.com" };
const LABS: Env = { name: "labs", base: "https://api.labs.schemeserve.com", hostname: "acme.labs.schemeserve.com" };

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", masterAccountId: 7, primaryCategoryId: 4, insurers: [5, 6] };
}

function page(items: unknown[], size = SEARCH_SIZE, total = items.length) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: total, items };
}

const INSURERS = [
  { insurerId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
  { insurerId: 6, name: "Other Insurer", prefix: "OTH", policyRefPrefix: "OTHP", fullname: "Other Insurer Limited", regulator: null, tradeDeclaration: null },
];

function endorsement(endorsementLibId: number, insurerId: number, identifier: string, title: string): Json {
  return { endorsementLibId, schemeId: SCHEME_ID, insurerId, identifier, title, type: "Conditions", body: `<p>Wording of ${identifier}.</p>`, masterAccountId: 7 };
}

const LIBRARY = [
  endorsement(2201, 0, "ANY001", "Any insurer wording"),
  endorsement(2202, 5, "SYN001", "Synth wording"),
  endorsement(2203, 6, "OTH001", "Other wording"),
];

function routes(env: Env, extra: Record<string, FetchHandler> = {}) {
  const base = env.base;
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: env.name, accessGroup: "Administrators", userId: 42 }),
    [`${base}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${base}/schemes/`]: () => json(200, page([scheme()])),
    [`${base}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${base}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }),
    [`${base}/insurers/`]: () => json(200, page(INSURERS, 100)),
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

let downloads: { name: string; blob: Blob }[] = [];
let lastBlob: Blob | undefined;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  downloads = [];
  lastBlob = undefined;
  queued.gets = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    lastBlob = blob;
    return "blob:assist/1";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (lastBlob) downloads.push({ name: this.download, blob: lastBlob });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function start(env: Env, api = routes(env)) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: env.hostname }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await screen.findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  return api;
}

function panel() {
  return within(screen.getByRole("region", { name: "Export endorsements to a Markdown file" }));
}

// Open the export view of the open scheme and read the endorsements.
async function readEndorsements() {
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  fireEvent.click(await panel().findByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.read }));
}

async function textOf(blob: Blob): Promise<string> {
  return new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
}

describe("Export endorsements", () => {
  // Slice 19, X10: the note of the bundle export is in the same view, so it does not come again here.
  it("shows below the bundle export, with one note that the export only reads", async () => {
    await start(LIVE);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await panel().findByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.read });
    expect(screen.getAllByText("Export only reads. It writes nothing to SchemeServe.")).toHaveLength(1);
  });

  // Nic asked on 2026-12-31 why the endorsements are separate from the bundle. The bundle holds them only with their kind.
  it("says that the bundle can hold the endorsements, and what this file is for", async () => {
    await start(LIVE);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await panel().findByText('A bundle with the Endorsements kind already holds them. This is a separate Markdown file to read, edit, and load with "Load endorsements".');
    expect(screen.getByRole("checkbox", { name: "Endorsements" })).toHaveProperty("checked", false);
  });

  it("gives the file of every endorsement of the scheme on live, with reads only", async () => {
    const api = await start(LIVE);
    await readEndorsements();
    const insurer = await panel().findByRole("combobox", { name: ENDORSEMENT_EXPORT_TEXT.insurer });
    expect(within(insurer).getAllByRole("option").map((option) => option.textContent)).toEqual(["All insurers", "Synth Insurer", "Other Insurer"]);
    expect((insurer as HTMLSelectElement).value).toBe("all");
    fireEvent.click(panel().getByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download }));
    await panel().findByText(`Assist gave endorsements-live-${SCHEME_ID}.md with 3 endorsements.`);

    expect(downloads.map((item) => item.name)).toEqual([`endorsements-live-${SCHEME_ID}.md`]);
    const text = await textOf(downloads[0].blob);
    expect(await viewFile("View endorsements")).toEqual({ name: downloads[0].name, text });
    expect(text).toContain("- Insurer: Any insurer");
    expect(text).not.toMatch(/endorsementLibId|insurerId|schemeId/);
    const file = readEndorsementFile(text);
    expect(file.header).toMatchObject({ schemeName: SCHEME_NAME, environment: "live" });
    expect(file.sections.map((section) => (section.ok ? [section.identifier, section.insurerName] : section.reason))).toEqual([
      // The read gives null for "Any insurer" (insurer 0).
      ["ANY001", null],
      ["SYN001", "Synth Insurer"],
      ["OTH001", "Other Insurer"],
    ]);
    expect(api.calls.filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
    expect(api.calls.some((call) => call.url.startsWith(`${LIVE.base}/endorsements/?Schemes=${SCHEME_ID}&`))).toBe(true);
  });

  it("gives the endorsements of one insurer and of any insurer, on labs", async () => {
    await start(LABS);
    await readEndorsements();
    const insurer = await panel().findByRole("combobox", { name: ENDORSEMENT_EXPORT_TEXT.insurer });
    fireEvent.change(insurer, { target: { value: "5" } });
    fireEvent.click(panel().getByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download }));
    await panel().findByText(`Assist gave endorsements-labs-${SCHEME_ID}.md with 2 endorsements.`);

    const file = readEndorsementFile(await textOf(downloads[0].blob));
    expect(file.sections.map((section) => section.ok && section.identifier)).toEqual(["ANY001", "SYN001"]);
  });

  it("names each endorsement whose insurer is not an insurer of the scheme before the download", async () => {
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/endorsements/`]: () => json(200, page([...LIBRARY, endorsement(2204, 9, "GONE01", "Old wording")], 100)) }));
    await readEndorsements();
    await panel().findByText(ENDORSEMENT_EXPORT_TEXT.unnamed(["GONE01"]));
    expect(downloads).toEqual([]);
    fireEvent.click(panel().getByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download }));
    await panel().findByText(`Assist gave endorsements-live-${SCHEME_ID}.md with 4 endorsements.`);
  });

  it("shows the reason and gives no file when the library read fails", async () => {
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/endorsements/`]: () => json(403, { error: "synthetic" }) }));
    await readEndorsements();
    await panel().findByText(`${ENDORSEMENT_EXPORT_TEXT.libraryUnreadable} SchemeServe returned status 403.`);
    expect(panel().queryByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download })).toBeNull();
    expect(downloads).toEqual([]);
  });

  it("shows the reason and gives no file when the insurer read fails", async () => {
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/insurers/`]: () => json(403, { error: "synthetic" }) }));
    await readEndorsements();
    await panel().findByText(`${ENDORSEMENT_EXPORT_TEXT.insurersUnreadable} SchemeServe returned status 403.`);
    expect(panel().queryByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download })).toBeNull();
    expect(downloads).toEqual([]);
  });

  it("reads through the queue of the bundle export, and Read is off while a bundle read runs", async () => {
    const held = deferred<Response>();
    // The open reads the saved set. The bundle read below reads the published set, which waits until the test sends it.
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/questionsets/scheme/${SCHEME_ID}/published`]: () => held.promise }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const read = await panel().findByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.read });
    fireEvent.click(screen.getByRole("radio", { name: "Published" }));
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(read).toHaveProperty("disabled", true));
    held.resolve(json(200, { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID }));
    await waitFor(() => expect(read).toHaveProperty("disabled", false));
    fireEvent.click(read);
    await panel().findByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download });

    const bundleQueue = queued.gets.find((get) => get.path.startsWith(`/questionsets/scheme/${SCHEME_ID}/`))?.queue;
    const endorsementQueues = new Set(queued.gets.filter((get) => get.path.startsWith("/endorsements")).map((get) => get.queue));
    expect(bundleQueue).toBeDefined();
    expect([...endorsementQueues]).toEqual([bundleQueue]);
  });

  it("shows the reason and gives no file when the insurers come in parts that do not agree", async () => {
    // SchemeServe reports 3 insurers and sends 2.
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/insurers/`]: () => json(200, page(INSURERS, 100, 3)) }));
    await readEndorsements();
    await panel().findByText(ENDORSEMENT_EXPORT_TEXT.insurersIncomplete);
    expect(panel().queryByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download })).toBeNull();
    expect(downloads).toEqual([]);
  });

  it("treats a partial page read as a failure, not a short file", async () => {
    // SchemeServe reports 3 endorsements and sends 2.
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/endorsements/`]: () => json(200, page(LIBRARY.slice(0, 2), 100, 3)) }));
    await readEndorsements();
    await panel().findByText(ENDORSEMENT_EXPORT_TEXT.libraryIncomplete);
    expect(panel().queryByRole("button", { name: ENDORSEMENT_EXPORT_TEXT.download })).toBeNull();
    expect(downloads).toEqual([]);
  });

  it("treats an endorsement in an unexpected form as a failure", async () => {
    const broken = { ...endorsement(2204, 5, "BAD001", "Bad"), body: null };
    await start(LIVE, routes(LIVE, { [`${LIVE.base}/endorsements/`]: () => json(200, page([...LIBRARY, broken], 100)) }));
    await readEndorsements();
    await panel().findByText(ENDORSEMENT_EXPORT_TEXT.libraryShape);
    expect(downloads).toEqual([]);
  });
});
