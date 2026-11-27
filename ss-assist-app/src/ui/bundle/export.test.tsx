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
// file. Slice 7 Task 3: a cut by risk group, the separate-files shape, summary.md, and the recommended shape.
// Synthetic data only. No value comes from inputs/.

const SESSION_URL = "/apps/assist/api/session";
const LIVE = "https://api.schemeserve.com";
const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.schemeserve.com" };
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic shop";
const ZIP_NAME = `assist-bundle-live-scheme-${SCHEME_ID}-published.zip`;

type Json = Record<string, unknown>;

function validSet(): Json {
  return { ...(JSON.parse(validRaw) as Json), schemeId: SCHEME_ID };
}

// The valid set with a third risk group, Buildings, and a page whose only question is of Buildings.
function setWithBuildings(): Json {
  const set = validSet();
  const pages = set.questionPages as Json[];
  const buildings = JSON.parse(JSON.stringify((pages[0].questions as Json[])[0])) as Json;
  buildings.formName = "BuildingsSum";
  buildings.text = "Buildings sum";
  buildings.riskGroup = "Buildings";
  pages.push({ ...pages[0], questionPageId: "PageBuildings", pageTitle: "Buildings", stubTitle: "Buildings", questions: [buildings], validators: [], questionTriggers: [] });
  (set.riskGroups as Json[]).push({ ...(set.riskGroups as Json[])[1], id: 13, name: "Buildings", position: 2, defaultInsurer: 0 });
  // A page trigger that loses its target in a cut by Contents.
  (set.pageTriggers as Json[]).push({ ...(set.pageTriggers as Json[])[0], pageName: "PageBuildings" });
  return set;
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

// Read the chosen version and wait for the plan.
async function readSet() {
  fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
  await proposalPanel().findByRole("button", { name: "Download" });
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("Export a question set", () => {
  it("reads the set, recommends the zip, and gives one zip with manifest.json, the batch, and summary.md, on live", async () => {
    const api = await start();
    await openExport();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Published" }));
    await readSet();
    expect(proposalPanel().getByRole("radio", { name: "Zip (recommended)" })).toHaveProperty("checked", true);
    expect(proposalPanel().getByRole("checkbox", { name: "Add summary.md" })).toHaveProperty("checked", true);
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(`Assist made ${ZIP_NAME}. It holds the manifest, summary.md, and 1 batch with 4 units.`);

    expect(downloads.map((item) => item.name)).toEqual([ZIP_NAME]);
    const files = unzipSync(await bytesOf(downloads[0].blob));
    expect(Object.keys(files)).toEqual(["manifest.json", "question-set-1.json", "summary.md"]);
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
    expect(new TextDecoder().decode(files["summary.md"])).toContain("staff names");

    // Export only reads.
    expect(api.calls.filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
    expect(api.calls.some((call) => call.url.startsWith(`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`))).toBe(true);
  });

  it("holds only the chosen risk groups' pages, plus every main page, and records the choice in the manifest", async () => {
    await start(routes({ [`${LIVE}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, setWithBuildings()) }));
    await openExport();
    await readSet();
    await proposalPanel().findByText("The cut holds 5 units in 1 batch.");
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Contents" }));
    await proposalPanel().findByText("The cut holds 4 units in 1 batch.");
    proposalPanel().getByText("1 item of the cut did not go in the bundle. The manifest and summary.md list each one with the reason.");
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(/^Assist made /);

    const files = unzipSync(await bytesOf(downloads[0].blob));
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as Manifest;
    expect(manifest.cut.riskGroups).toEqual([{ sourceId: 12, name: "Contents" }]);
    expect(manifest.units.map((unit) => unit.sourceId)).toEqual([SCHEME_ID, "Page1", "PageCalculation", "PageUnderwriting"]);
    expect((await checkBundle(new Map(Object.entries(files)))).problems).toEqual([]);
  });

  it("gives separate JSON files when the person changes the shape, and the files pass the whole-bundle check", async () => {
    await start();
    await openExport();
    await readSet();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Separate JSON files" }));
    proposalPanel().getByText(
      "Save each export in its own folder. The browser renames a second manifest.json, and it can ask you to allow more than one download.",
    );
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Add summary.md" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText("Assist gave 2 files: manifest.json, question-set-1.json.");

    expect(downloads.map((item) => item.name)).toEqual(["manifest.json", "question-set-1.json"]);
    const loaded = new Map<string, Uint8Array>();
    for (const item of downloads) loaded.set(item.name, await bytesOf(item.blob));
    expect((await checkBundle(loaded)).problems).toEqual([]);
  });

  it("gives summary.md as its own file with the separate files", async () => {
    await start();
    await openExport();
    await readSet();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Separate JSON files" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText("Assist gave 3 files: manifest.json, question-set-1.json, summary.md.");
    expect(downloads.map((item) => item.name)).toEqual(["manifest.json", "question-set-1.json", "summary.md"]);
  });

  it("shows the issue and gives no file when a read fails", async () => {
    await start(routes({ [`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(500, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Published" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
    await proposalPanel().findByText("Assist could not read the question set from SchemeServe. SchemeServe returned status 500.");
    expect(proposalPanel().queryByRole("button", { name: "Download" })).toBeNull();
    expect(downloads).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("shows the issue and gives no file when the insurers read fails", async () => {
    // A failed insurer read does not stop the open (useOpenScheme), but it stops the export.
    await start(routes({ [`${LIVE}/insurers/`]: () => json(503, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
    await proposalPanel().findByText("Assist could not read the insurers of the scheme from SchemeServe. SchemeServe returned status 503.");
    expect(downloads).toEqual([]);
  });

  it("offers no Export with no scheme open", async () => {
    render(<App fetch={routes().fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Export" })).toBeNull());
  });
});
