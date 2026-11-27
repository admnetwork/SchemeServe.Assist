// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { SEARCH_SIZE } from "../../client/schemes";
import { checkBundle } from "../../domain/bundle/check";
import type { Manifest } from "../../domain/bundle/types";
import { App } from "../App";

// Slice 7 Task 2: export a whole question set as a zip. With a scheme open, even on live, Export reads the chosen
// version and gives one zip with manifest.json and one question-set batch. A read failure shows the issue and gives no
// file. Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic shop";
const ZIP_NAME = `assist-bundle-live-scheme-${SCHEME_ID}-published.zip`;

function validSet(): Record<string, unknown> {
  return { ...(JSON.parse(validRaw) as Record<string, unknown>), schemeId: SCHEME_ID };
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, primaryCategoryId: 4, insurers: [5] };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

// An insurer list item has the fields of InsurerBase (SchemeServe.InsurersApi/Models/InsurerListItem.cs:6,
// Models/Insurer.cs:36-50). Synthetic values.
const INSURER = {
  insurerId: 5,
  name: "Synth Insurer",
  prefix: "SYN",
  policyRefPrefix: "SYNP",
  fullname: "Synth Insurer Limited",
  regulator: null,
  tradeDeclaration: null,
  masterAccountId: 7,
  logoPath: null,
};

function routes(extra: Record<string, FetchHandler> = {}) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "live", accessGroup: "Administrators", userId: 42 }),
    [`${LIVE}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${LIVE}/schemes/`]: () => json(200, page([scheme()])),
    [`${LIVE}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${LIVE}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, validSet()),
    [`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, { ...validSet(), questionSetId: 2001 }),
    [`${LIVE}/datalookups/`]: () => json(200, page([], 100)),
    [`${LIVE}/insurers/`]: () => json(200, page([INSURER], 100)),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

// The files that the page gave for download, by name.
let downloads: { name: string; blob: Blob }[] = [];
let lastBlob: Blob | undefined;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  downloads = [];
  lastBlob = undefined;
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

async function start(api = routes()) {
  render(<App fetch={api.fetch} page={PAGE} />);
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

async function openExport() {
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  await proposalPanel().findByRole("heading", { name: `Export ${SCHEME_NAME}` });
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("Export a question set", () => {
  it("gives one zip with manifest.json and one question-set batch, on live", async () => {
    const api = await start();
    await openExport();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Published" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download zip" }));
    await proposalPanel().findByText(`Assist made ${ZIP_NAME}. It holds the manifest and 1 batch with 4 units.`);

    expect(downloads.map((item) => item.name)).toEqual([ZIP_NAME]);
    const files = unzipSync(await bytesOf(downloads[0].blob));
    expect(Object.keys(files)).toEqual(["manifest.json", "question-set-1.json"]);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as Manifest;
    expect(manifest.source).toMatchObject({ environment: "live", schemeId: SCHEME_ID, schemeName: SCHEME_NAME, questionSetVersion: "published" });
    expect(manifest.scheme).toEqual({
      primaryCategory: { sourceId: 4, name: "" },
      insurers: [
        { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
      ],
    });
    expect(manifest.batches.map((batch) => batch.file)).toEqual(["question-set-1.json"]);
    expect((await checkBundle(new Map(Object.entries(files)))).problems).toEqual([]);

    // Export only reads.
    expect(api.calls.filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
    expect(api.calls.some((call) => call.url.startsWith(`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`))).toBe(true);
  });

  it("shows the issue and gives no file when a read fails", async () => {
    await start(routes({ [`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(500, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Published" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download zip" }));
    await proposalPanel().findByText("Assist could not read the question set from SchemeServe. SchemeServe returned status 500.");
    expect(downloads).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("shows the issue and gives no file when the insurers read fails", async () => {
    // A failed insurer read does not stop the open (useOpenScheme), but it stops the export.
    await start(routes({ [`${LIVE}/insurers/`]: () => json(503, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download zip" }));
    await proposalPanel().findByText("Assist could not read the insurers of the scheme from SchemeServe. SchemeServe returned status 503.");
    expect(downloads).toEqual([]);
  });

  it("offers no Export with no scheme open", async () => {
    render(<App fetch={routes().fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Export" })).toBeNull());
  });
});
