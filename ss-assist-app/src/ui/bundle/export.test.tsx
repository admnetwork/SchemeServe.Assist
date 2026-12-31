// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { viewFile, viewWords } from "../../../test/file-viewer";
import { FILE_VIEWER_TEXT } from "../parts/FileViewer";
import { withoutSummaries } from "../../../test/usage-jobs";
import { SEARCH_SIZE } from "../../client/schemes";
import { checkBundle } from "../../domain/bundle/check";
import { SCHEME_LEFT_OUT_TEXT } from "../../domain/bundle/scheme-record";
import { EXPORT_PANEL_TEXT } from "./ExportPanel";
import { EXPORT_TEXT } from "../../jobs/export/useExport";
import type { Manifest } from "../../domain/bundle/types";
import { App } from "../App";

// The export reads with a pause of 1 second between reads (retry.ts). These tests of the whole page read with no
// pause. src/client/retry.test.ts and useExport.test.tsx test the pause and the retry.
vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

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
  return {
    schemeId: SCHEME_ID,
    name: SCHEME_NAME,
    description: "Test only",
    lcid: 2057,
    currencyCode: "GBP",
    masterAccountId: 7,
    primaryCategoryId: 4,
    insurers: [5],
    colourRef: "",
    schemeSetLiveById: 70808,
    schemeSettings: [
      { key: "DaysQuoteValid", value: "30" },
      { key: "DefaultStatusChangeAllEmailTo", value: "team@example.test" },
    ],
  };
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
    // Slice 12 Task 3: the export reads the ratings by default. The scheme has none.
    [`${LIVE}/ratings/`]: () => json(200, page([], 100)),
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
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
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
    // Task 10a: the token of PAGE names Administrators, so the Read card warns that settings may be missing.
    expect(proposalPanel().getByText(EXPORT_PANEL_TEXT.settingsLimited)).toBeTruthy();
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
      // Task 10a: the base fields and the settings of the scheme, less the user id and the email setting.
      fields: [
        { name: "colourRef", value: "" },
        { name: "description", value: "Test only" },
        { name: "lcid", value: 2057 },
      ],
      settings: [{ key: "DaysQuoteValid", value: "30" }],
      leftOut: [
        { item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] },
        { item: "setting", name: "DefaultStatusChangeAllEmailTo", code: "scheme:email-setting", reason: SCHEME_LEFT_OUT_TEXT["scheme:email-setting"] },
      ],
    });
    expect(new TextDecoder().decode(files["manifest.json"])).not.toContain("example.test");
    expect(new TextDecoder().decode(files["summary.md"])).toContain("- 3 fields and 1 setting of the scheme.");
    expect(manifest.batches.map((batch) => batch.file)).toEqual(["question-set-1.json"]);
    expect((await checkBundle(new Map(Object.entries(files)))).problems).toEqual([]);
    expect(new TextDecoder().decode(files["summary.md"])).toContain("staff names");
    // Slice 19 Task 25: the viewer shows the text of the zip, with no new read and no new download.
    const reads = api.calls.length;
    expect(await viewFile("View summary")).toEqual({ name: "summary.md", text: new TextDecoder().decode(files["summary.md"]) });
    expect([api.calls.length, downloads.length]).toEqual([reads, 1]);
    // Slice 19 Task 26: each JSON file of the bundle opens too.
    for (const name of ["manifest.json", "question-set-1.json"]) {
      fireEvent.change(screen.getByLabelText(FILE_VIEWER_TEXT.fileToView), { target: { value: name } });
      const shown = await viewWords("View");
      expect(shown.name).toBe(name);
      for (const part of Object.keys(JSON.parse(new TextDecoder().decode(files[name])) as object)) expect(shown.words).toContain(part);
    }
    expect([api.calls.length, downloads.length]).toEqual([reads, 1]);

    // Export only reads.
    expect(withoutSummaries(api.calls).filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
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
    expect(screen.queryByRole("button", { name: "View summary" })).toBeNull();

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
    expect((await viewFile("View summary")).text).toBe(await downloads[2]!.blob.text());
  });

  it("shows the issue and gives no file when a read fails", async () => {
    await start(routes({ [`${LIVE}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(403, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("radio", { name: "Published" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
    await proposalPanel().findByText("Assist could not read the question set from SchemeServe. SchemeServe returned status 403.");
    expect(proposalPanel().queryByRole("button", { name: "Download" })).toBeNull();
    expect(downloads).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("shows the issue and gives no file when the insurers read fails", async () => {
    // A failed insurer read does not stop the open (useOpenScheme), but it stops the export.
    // A 403 gets no retry. A 500, 502, 503, or 504 does (retry.ts).
    await start(routes({ [`${LIVE}/insurers/`]: () => json(403, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
    await proposalPanel().findByText("Assist could not read the insurers of the scheme from SchemeServe. SchemeServe returned status 403.");
    expect(downloads).toEqual([]);
  });

  // Slice 12 Task 3 review: the default kinds read the ratings list. A failed list read says how to export without
  // the ratings, and an export with Ratings cleared reads no rating.
  it("says that the person can clear Ratings when the ratings list read fails with the default kinds", async () => {
    await start(routes({ [`${LIVE}/ratings/`]: () => json(403, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Read" }));
    await proposalPanel().findByText(`${EXPORT_TEXT.ratingsUnreadable} SchemeServe returned status 403. ${EXPORT_TEXT.ratingsClear}`);
    expect(downloads).toEqual([]);
  });

  it("exports with Ratings cleared, and reads no rating", async () => {
    const api = await start(routes({ [`${LIVE}/ratings/`]: () => json(403, { error: "synthetic" }) }));
    await openExport();
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Ratings" }));
    await readSet();
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(/^Assist made /);
    expect(downloads.length).toBeGreaterThan(0);
    expect(api.calls.some((call) => call.url.includes("/ratings"))).toBe(false);
  });

  it("offers no Export with no scheme open", async () => {
    render(<App fetch={routes().fetch} page={PAGE} />);
    await screen.findByText("Test Person");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Export" })).toBeNull());
  });
});

// Slice 7 Task 4: rules, endorsements, and lookups in the export, with the insurer filter and per-reference exclusion.
// Synthetic data only. Each kind of id has its own range: rules 4001+, endorsements 2201+, lookups 3301+.
describe("Export rules, endorsements, and lookups", () => {
  const OTHER = { ...INSURER, insurerId: 6, name: "Other Insurer", prefix: "OTH", policyRefPrefix: "OTHP", fullname: "Other Insurer Limited" };

  function rawRule(ruleId: number, insurerId: number, extra: Json = {}): Json {
    return {
      schemeId: SCHEME_ID,
      insurerId,
      enabled: true,
      priority: ruleId,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      ruleId,
      masterAccountId: 7,
      conditions: [
        {
          conditionTypeId: 4,
          operator: "In_File",
          testValue: "3302",
          conditionId: ruleId + 1000,
          conditionTypeName: "Get Answer",
          parameters: [{ name: "QuestionName", value: "ShopType", parameterValueId: ruleId + 2000 }],
        },
        // A deleted condition (R9). It must not reach a batch.
        {
          conditionTypeId: 4,
          operator: "Equal_To",
          testValue: "DELETED-VALUE",
          conditionId: ruleId + 3000,
          conditionTypeName: "Get Answer",
          parameters: [],
          deletedById: 9,
          deletedDate: "2026-02-01T00:00:00",
        },
      ],
      actions: [
        {
          actionTypeId: 3,
          actionId: ruleId + 4000,
          actionTypeName: "Include Endorsement",
          parameters: [{ name: "EndorsementValue", value: insurerId === 6 ? "END6" : "END5", parameterValueId: ruleId + 5000 }],
        },
      ],
      ...extra,
    };
  }

  const RULES = [rawRule(4001, 5), rawRule(4002, 0), rawRule(4003, 6)];

  function endorsement(endorsementLibId: number, insurerId: number, identifier: string): Json {
    return { schemeId: SCHEME_ID, insurerId, title: `Title ${identifier}`, body: "Synthetic body", type: "Conditions", identifier, endorsementLibId, orderByField: 0, masterAccountId: 7 };
  }

  function rulesRoutes(): Record<string, FetchHandler> {
    const table: Record<string, FetchHandler> = {
      [`${LIVE}/schemes/${SCHEME_ID}`]: () => json(200, { ...scheme(), insurers: [5, 6] }),
      [`${LIVE}/insurers/`]: () => json(200, page([INSURER, OTHER], 100)),
      [`${LIVE}/rules/`]: () => json(200, RULES),
      [`${LIVE}/endorsements/`]: () => json(200, page([endorsement(2201, 5, "END5"), endorsement(2202, 6, "END6")], 100)),
      [`${LIVE}/datalookups/`]: () => json(200, page([{ dataLookupId: 3302, displayName: "Postcodes" }], 100)),
      [`${LIVE}/datalookups/3302`]: () =>
        json(200, {
          dataLookupId: 3302,
          displayName: "Postcodes",
          organiseDirectory: null,
          columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
          rows: [{ rowNumber: 1, items: ["ZZ1"] }],
          rowCount: 1,
        }),
      [`${LIVE}/documenttemplates/`]: () => json(200, page([], 100)),
    };
    for (const raw of RULES) table[`${LIVE}/rules/${String(raw.ruleId)}`] = () => json(200, raw);
    return table;
  }

  async function readRules(version: "Saved" | "Published" = "Saved") {
    const api = await start(routes(rulesRoutes()));
    if (version === "Published") {
      fireEvent.click(within(screen.getByRole("group", { name: "Open scheme" })).getByRole("button", { name: "Published" }));
      await screen.findByRole("heading", { name: `Proposal 2: Open ${SCHEME_NAME}` });
    }
    await openExport();
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Rules" }));
    // A choice of Rules also chooses Endorsements and Lookups, so that a rule takes what it uses.
    expect(proposalPanel().getByRole("checkbox", { name: "Endorsements" })).toHaveProperty("checked", true);
    expect(proposalPanel().getByRole("checkbox", { name: "Lookups" })).toHaveProperty("checked", true);
    await readSet();
    return api;
  }

  it("holds the rules of the chosen insurer and the rules under any insurer, and lists each reference in summary.md", async () => {
    await readRules();
    // 4 question-set units, 3 rules, 2 endorsements, and 1 lookup.
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    fireEvent.click(proposalPanel().getByRole("checkbox", { name: "Synth Insurer" }));
    // Rule 4003 of insurer 6 goes out. END6 goes out, because no held rule uses it.
    await proposalPanel().findByText("The cut holds 8 units in 4 batches.");
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(/^Assist made /);

    const files = unzipSync(await bytesOf(downloads[0].blob));
    expect(Object.keys(files)).toEqual(["manifest.json", "lookups-1.json", "endorsements-1.json", "question-set-1.json", "rules-1.json", "summary.md"]);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as Manifest;
    expect(manifest.cut.insurers).toEqual([{ sourceId: 5, name: "Synth Insurer" }]);
    expect(manifest.units.filter((unit) => unit.kind === "rule").map((unit) => unit.sourceId)).toEqual([4001, 4002]);
    expect(new TextDecoder().decode(files["rules-1.json"])).not.toContain("DELETED-VALUE");
    expect((await checkBundle(new Map(Object.entries(files)))).problems).toEqual([]);
    const summary = new TextDecoder().decode(files["summary.md"]);
    expect(summary).toContain("| Lookup | 3302 | Postcodes | Yes |");
    expect(summary).toContain("| Action type | 3 | Include Endorsement | No |");
    expect(summary).toContain("SchemeServe gives no marker for a deleted parameter");
  });

  // Slice 7 Task 19: with a scheme open, the rules card of the export opens the rules view. While the rules view shows,
  // no card has a Rules control.
  it.each(["Saved", "Published"] as const)("opens the rules view from the Rules control of the rules card, and shows no Rules control in the rules view, with %s open", async (version) => {
    await readRules(version);
    const context = within(screen.getByRole("region", { name: "Context" }));
    // X9: the counts of the set, and the line on what no export reads.
    expect(context.getByText(/^\d+ pages?, \d+ questions?, \d+ triggers?$/)).toBeTruthy();
    expect(context.getByText(EXPORT_PANEL_TEXT.notRead)).toBeTruthy();
    const card = context.getByText("Rules, each read by id", { selector: ".source-row__name" }).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Rules" }));
    await proposalPanel().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
    const cards = within(screen.getByRole("list", { name: "Sources" }));
    expect(cards.getByText("Rules", { selector: ".source-row__name" })).toBeTruthy();
    expect(cards.queryByRole("button", { name: "Rules" })).toBeNull();
  });

  it("lists an excluded lookup as not held, and leaves it out of the files", async () => {
    await readRules();
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    const lookup = proposalPanel().getByRole("checkbox", { name: /^Lookup Postcodes, / });
    expect(lookup).toHaveProperty("checked", true);
    fireEvent.click(lookup);
    await proposalPanel().findByText("The cut holds 9 units in 3 batches.");
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(/^Assist made /);
    const files = unzipSync(await bytesOf(downloads[0].blob));
    expect(Object.keys(files)).not.toContain("lookups-1.json");
    expect(new TextDecoder().decode(files["summary.md"])).toContain("| Lookup | 3302 | Postcodes | No |");
    expect(new TextDecoder().decode(files["summary.md"])).toMatch(/- Lookup 3302 is a reference only\. It had \d+ rows at export\./);
  });

  it("reads each rule by id, and each lookup with Skip and Size, with GET only", async () => {
    const api = await readRules();
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    proposalPanel().getByText(/^The cut refers to \d+ items\. The bundle holds \d+ of them\./);
    const urls = api.calls.map((call) => call.url);
    for (const id of [4001, 4002, 4003]) expect(urls).toContain(`${LIVE}/rules/${id}`);
    expect(urls).toContain(`${LIVE}/datalookups/3302?Skip=0&Size=250000&SortDirection=ASC`);
    expect(api.calls.filter((call) => (call.init.method ?? "GET") !== "GET")).toEqual([]);
  });

  // Slice 7 Task 5: batches. The person sets the batch limits, and the panel shows each batch, its size, and the total.
  // Task 5c: the batches are rows of a table. Each row has the full text of its batch as its name.
  function batchList() {
    const table = within(proposalPanel().getByRole("table", { name: "Batches" }));
    return {
      getByText: (name: RegExp) => table.getByRole("row", { name }),
      getAllByText: (name: RegExp) => table.getAllByRole("row", { name }),
    };
  }

  it("shows each batch with its size and dependencies, applies new limits, and gives each batch as its own file", async () => {
    await readRules();
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    expect(proposalPanel().getByRole("spinbutton", { name: "Rules in a batch" })).toHaveProperty("value", "500");
    expect(proposalPanel().getByRole("spinbutton", { name: "Megabytes in a batch" })).toHaveProperty("value", "20");
    batchList().getByText(/^lookups-1\.json: 1 unit, [\d.]+ (bytes|KB)\. It depends on no other batch\.$/);
    batchList().getByText(/^rules-1\.json: 3 units, [\d.]+ (bytes|KB)\. It depends on lookups-1\.json, endorsements-1\.json\.$/);

    fireEvent.change(proposalPanel().getByRole("spinbutton", { name: "Rules in a batch" }), { target: { value: "1" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Apply limits" }));
    await proposalPanel().findByText("The cut holds 10 units in 6 batches.");
    // Rules 4001 and 4002 include END5 of insurer 5. Rule 4003 includes END6 of insurer 6. Each tests lookup 3302.
    batchList().getByText(/^rules-2\.json: 1 unit, .* It depends on lookups-1\.json, endorsements-1\.json\.$/);
    batchList().getByText(/^rules-3\.json: 1 unit, .* It depends on lookups-1\.json, endorsements-1\.json\.$/);

    fireEvent.click(proposalPanel().getByRole("radio", { name: "Separate JSON files" }));
    fireEvent.click(proposalPanel().getByRole("button", { name: "Download" }));
    await proposalPanel().findByText(/^Assist gave 8 files: /);
    expect(downloads.map((item) => item.name)).toEqual([
      "manifest.json",
      "lookups-1.json",
      "endorsements-1.json",
      "question-set-1.json",
      "rules-1.json",
      "rules-2.json",
      "rules-3.json",
      "summary.md",
    ]);
    const loaded = new Map<string, Uint8Array>();
    for (const item of downloads) loaded.set(item.name, await bytesOf(item.blob));
    const checked = await checkBundle(loaded);
    expect(checked.problems).toEqual([]);
    expect(checked.manifest?.limits).toEqual({ maxRules: 1, maxBytes: 20 * 1024 * 1024, maxLookupRows: 250000 });
    expect(new TextDecoder().decode(loaded.get("summary.md"))).toContain("Batch limits: 1 rule and 20971520 bytes in a batch, and 250000 rows in a part of a lookup.");
  });

  it("says when a batch is over the size limit because one unit alone is larger, and when the question set does not split", async () => {
    await readRules();
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    fireEvent.change(proposalPanel().getByRole("spinbutton", { name: "Megabytes in a batch" }), { target: { value: "0.001" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Apply limits" }));
    await waitFor(() =>
      batchList().getByText(/^question-set-1\.json: 4 units, .* It is over the size limit\. The question set does not split, because SchemeServe saves the whole set at once\.$/),
    );
    batchList().getAllByText(/^rules-\d\.json: 1 unit, .* It is over the size limit, because one unit alone is larger than the limit\.$/);
  });

  it("refuses a limit that is not a whole number of rules from 1, and keeps the plan", async () => {
    await readRules();
    await proposalPanel().findByText("The cut holds 10 units in 4 batches.");
    fireEvent.change(proposalPanel().getByRole("spinbutton", { name: "Rules in a batch" }), { target: { value: "0" } });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Apply limits" }));
    proposalPanel().getByText("Enter a whole number of rules from 1, and a size from 0.001 MB.");
    proposalPanel().getByText("The cut holds 10 units in 4 batches.");
  });
});
