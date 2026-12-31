// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openRow } from "../../../test/review-rows";
import { BUNDLE_ID, BUNDLE_SCHEME, changedJson, syntheticBundle } from "../../../test/bundle";
import { BUILT_FILE, BUILT_SCHEME, builtBundle } from "../../../test/built-bundle";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { addDoneBatch, addEntry, emptyImportMap, importMapFile, importMapStorageKey, type ImportMap } from "../../domain/bundle/import-map";
import type { Manifest } from "../../domain/bundle/types";
import { viewWords } from "../../../test/file-viewer";
import { FILE_VIEWER_TEXT } from "../parts/FileViewer";
import { zipBundle } from "../../domain/bundle/zip";
import type { EnvironmentName } from "../../domain/environments";
import { startOnLive } from "../../../test/live-sessions";
import { App } from "../App";
import { MANIFEST as PLAN_MANIFEST, MAPPINGS, RECORDS as PLAN_RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { existingTargetEntry } from "../../domain/bundle/target-scheme";
import { unitKeyText } from "../../domain/bundle/types";
import { IMPORT_TEXT, ImportPanel } from "./ImportPanel";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";
import type { TargetRead } from "../../jobs/import/useTargetScheme";

// Slice 7 Task 6: load a bundle and check it. The import entry shows with no scheme open, when the session can write.
// A whole bundle shows its summary. A missing file, a changed hash, an unknown version, or a split lookup that is not
// complete shows the problem and blocks the next step. The load sends nothing and stores nothing.
// Synthetic data only. No value comes from inputs/.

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

function routes(environment: EnvironmentName) {
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment, accessGroup: "Administrators", userId: 42 }),
    [`${BASES[environment]}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
  };
  return fakeFetch((url, init) => {
    const handler = table[url];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function start(environment: EnvironmentName) {
  const api = routes(environment);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: HOSTS[environment] }} />);
  await screen.findByText("Test Person");
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

async function openImport() {
  fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
  await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
}

function load(files: File[]) {
  fireEvent.change(proposalPanel().getByLabelText("Bundle files"), { target: { files } });
}

function filesOf(bundle: Map<string, Uint8Array>): File[] {
  return [...bundle].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));
}

describe("The import entry", () => {
  it("does not show in an own session on live, on the workspace or in the subject bar", async () => {
    await startOnLive("own", routes("dev"));
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Import a scheme bundle/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import a bundle" })).toBeNull();
  });

  it.each(["dev", "labs", "beta", "live"] as const)("shows in a cookie session on %s as a starting point and in the subject bar with no scheme open", async (environment) => {
    await start(environment);
    expect(screen.getByRole("button", { name: /^Import a scheme bundle/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
    await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
    expect(proposalPanel().getByText("Drop a bundle here: a zip, or its JSON files")).toBeTruthy();
  });
});

describe("Load a bundle and check it", () => {
  it("shows the summary of a whole zip: the source, the cut, the counts, the batches, and the split lookup", async () => {
    await start("dev");
    await openImport();
    load([new File([zipBundle(await syntheticBundle()).slice()], "assist-bundle.zip", { type: "application/zip" })]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    const panel = proposalPanel();
    expect(panel.getByText("The whole bundle passed every check against its manifest.")).toBeTruthy();
    expect(panel.getByText(BUNDLE_ID)).toBeTruthy();
    expect(panel.getByText(`${BUNDLE_SCHEME}, source id 501`)).toBeTruthy();
    expect(panel.getByText("Saved")).toBeTruthy();
    expect(panel.getByText(/^Kinds: question set, rules, lookups\./)).toBeTruthy();
    expect(panel.getByText(/Risk groups: Buildings\./)).toBeTruthy();
    const counts = within(panel.getByRole("list", { name: "Counts" })).getAllByRole("listitem");
    expect(counts.map((item) => item.textContent)).toEqual(["1 lookup", "1 question-set settings unit", "1 page", "1 rule", "5 units in all"]);
    const table = within(panel.getByRole("table", { name: "Batches" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["lookups-1.json", "1", expect.stringMatching(/bytes$/), "-"],
      ["lookups-2.json", "1", expect.stringMatching(/bytes$/), "lookups-1.json"],
      ["question-set-1.json", "2", expect.stringMatching(/bytes$/), "-"],
      ["rules-1.json", "1", expect.stringMatching(/bytes$/), "lookups-1.json, lookups-2.json, question-set-1.json"],
    ]);
    expect(panel.getByText("Lookup Synth Postcodes (source id 3) is in 2 parts: lookups-1.json, lookups-2.json. They must load in the same import.")).toBeTruthy();
    // Slice 19 Task 26: each file of the bundle opens in the viewer.
    fireEvent.change(panel.getByLabelText(FILE_VIEWER_TEXT.fileToView), { target: { value: "rules-1.json" } });
    expect((await viewWords("View")).name).toBe("rules-1.json");
    const next = panel.getByRole("button", { name: "Map to dev" });
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(await screen.findByText(/^The bundle is whole: 4 batch files, 5 units, from labs\./)).toBeTruthy();
  });

  // Slice 11 Task 9.
  it("shows the file of a built bundle in place of the source environment", async () => {
    await start("dev");
    await openImport();
    const { files } = await builtBundle();
    load([new File([zipBundle(files).slice()], "built.zip", { type: "application/zip" })]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUILT_SCHEME}` });
    const panel = proposalPanel();
    expect(panel.getByText(`Built from ${BUILT_FILE}`)).toBeTruthy();
    expect(panel.getByText("Acturis workbook")).toBeTruthy();
    expect(panel.getByText("b-reference-1")).toBeTruthy();
    for (const term of ["Source environment", "Source scheme", "Question-set version", "Exported"]) expect(panel.queryByText(term)).toBeNull();
    expect(panel.getByRole("button", { name: "Map to dev" }).hasAttribute("disabled")).toBe(false);
    expect(await screen.findByText(`The bundle is whole: 2 batch files, 3 units, built from ${BUILT_FILE}.`, { exact: false })).toBeTruthy();
    expect(screen.getByText(`Bundle b-built-1, built from ${BUILT_FILE}`)).toBeTruthy();
  });

  it("shows the summary of the separate JSON files, with summary.md", async () => {
    await start("labs");
    await openImport();
    load([...filesOf(await syntheticBundle()), new File(["# Bundle"], "summary.md", { type: "text/markdown" })]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    expect(proposalPanel().getByRole("button", { name: "Map to labs" }).hasAttribute("disabled")).toBe(false);
  });

  // Task 12: a subset of the batch files loads. A loaded batch whose earlier batch is neither loaded nor done stops.
  it("shows a missing earlier batch and stops, with no next step", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.delete("question-set-1.json");
    load(filesOf(bundle));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    const problem = within(proposalPanel().getByRole("listitem", { name: "An earlier batch is missing" }));
    expect(problem.getByText("rules-1.json")).toBeTruthy();
    expect(problem.getByText(/needs question-set-1\.json/)).toBeTruthy();
    expect(problem.getByText("Blocks the next step")).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: "Map to dev" })).toBeNull();
    expect(proposalPanel().queryByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` })).toBeNull();
    expect(await screen.findByText(/^I cannot use these files\. 1 problem is listed\./)).toBeTruthy();
  });

  it("shows a changed hash", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.set("rules-1.json", changedJson(bundle.get("rules-1.json"), (value) => (value.extra = true)));
    load(filesOf(bundle));
    const problem = within(await proposalPanel().findByRole("listitem", { name: "A file has changed" }));
    expect(problem.getByText("rules-1.json")).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: "Map to dev" })).toBeNull();
  });

  it("shows an unknown format version with the version that the manifest states", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.set("manifest.json", changedJson(bundle.get("manifest.json"), (value) => (value.format = { name: "schemeserve-assist-bundle", version: 7 })));
    load(filesOf(bundle));
    const problem = within(await proposalPanel().findByRole("listitem", { name: "Unknown format version" }));
    expect(problem.getByText(/^The manifest says format version 7\. This Assist reads version 1\./)).toBeTruthy();
    expect(proposalPanel().queryByRole("button", { name: "Map to dev" })).toBeNull();
  });

  it("shows a split lookup that is not complete", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.delete("lookups-2.json");
    load(filesOf(bundle));
    const problem = within(await proposalPanel().findByRole("listitem", { name: "A split lookup is not complete" }));
    expect(problem.getByText("lookups-2.json")).toBeTruthy();
    expect(
      problem.getByText(
        "Lookup Synth Postcodes (source id 3) is in 2 parts, in lookups-1.json, lookups-2.json. lookups-2.json is not loaded. All parts of a split lookup must load in the same import.",
      ),
    ).toBeTruthy();
  });

  it("names each split lookup that has a part in the missing batch", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle({ secondSplit: true });
    bundle.delete("lookups-2.json");
    load(filesOf(bundle));
    const problem = within(await proposalPanel().findByRole("listitem", { name: "A split lookup is not complete" }));
    expect(
      problem.getByText(
        "Lookup Synth Postcodes (source id 3) is in 2 parts, in lookups-1.json, lookups-2.json. Lookup Synth Towns (source id 5) is in 2 parts, in lookups-1.json, lookups-2.json. lookups-2.json is not loaded. All parts of a split lookup must load in the same import.",
      ),
    ).toBeTruthy();
  });

  it("shows a batch file whose size is not the size in the manifest", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.set(
      "manifest.json",
      changedJson(bundle.get("manifest.json"), (value) => {
        const batches = value.batches as { file: string; bytes: number }[];
        const entry = batches.find((batch) => batch.file === "rules-1.json");
        if (entry) entry.bytes += 1;
      }),
    );
    load(filesOf(bundle));
    const problem = within(await proposalPanel().findByRole("listitem", { name: "A file has a different size" }));
    expect(problem.getByText("rules-1.json")).toBeTruthy();
    expect(proposalPanel().getByText(/Assist did not read or write anything on the target\.$/)).toBeTruthy();
  });

  it("names the source environment of the bundle in Context", async () => {
    await start("dev");
    await openImport();
    load(filesOf(await syntheticBundle()));
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    const context = within(screen.getByRole("list", { name: "Sources" }));
    expect(context.getByText(`Bundle ${BUNDLE_ID} from labs`)).toBeTruthy();
    expect(context.getByText("Assist did not read the target yet. It checks the whole bundle first.")).toBeTruthy();
  });

  it("drops the loaded bundle when the person leaves the import view", async () => {
    await start("dev");
    await openImport();
    load(filesOf(await syntheticBundle()));
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(proposalPanel().queryByRole("heading", { name: "Import a bundle: no proposal open" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
    await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
    expect(proposalPanel().queryByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` })).toBeNull();
    // With no bundle, the view has nothing to read, so it has no Context (slice 19, F9).
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
  });

  it("names the largest zip that it loads", async () => {
    await start("dev");
    await openImport();
    expect(proposalPanel().getByText(/Assist loads a zip whose files have a total size of up to 512 MB\. Load a larger bundle as its JSON files\./)).toBeTruthy();
  });

  it("refuses a file that is not a zip or a JSON file", async () => {
    await start("dev");
    await openImport();
    load([new File(["x"], "bundle.pdf")]);
    expect(await proposalPanel().findByRole("alert")).toHaveProperty("textContent", "Assist reads a zip, or JSON files with an optional summary.md. Load the files of one export.");
  });

  it("sends nothing and writes nothing to browser storage during the load and the check", async () => {
    const api = await start("dev");
    await openImport();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });
    const callsBefore = api.calls.length;
    load([new File([zipBundle(await syntheticBundle()).slice()], "assist-bundle.zip")]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    const bundle = await syntheticBundle();
    bundle.delete("question-set-1.json");
    load(filesOf(bundle));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    await waitFor(() => expect(screen.getByText(/^I cannot use these files/)).toBeTruthy());
    expect(api.calls.length).toBe(callsBefore);
    expect(setItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

// Slice 7 Task 12, Nic's decisions of 2026-12-01: the person starts a later batch with manifest.json and only the batch
// files to run now, as separate files or a zip that holds only those. The import map of the earlier run comes from
// browser storage, or from its downloaded file.
describe("Load a later batch", () => {
  function manifestOf(bundle: Map<string, Uint8Array>): Manifest {
    return JSON.parse(new TextDecoder().decode(bundle.get("manifest.json"))) as Manifest;
  }

  // An import map of the bundle on dev that records the given batches as done, with their hashes from the manifest.
  function doneMap(bundle: Map<string, Uint8Array>, files: readonly string[], bundleId = BUNDLE_ID, environment: EnvironmentName = "dev"): ImportMap {
    let map = emptyImportMap(bundleId, environment);
    for (const batch of manifestOf(bundle).batches) if (files.includes(batch.file)) map = addDoneBatch(map, { file: batch.file, sha256: batch.sha256 });
    return map;
  }

  function onlyRules(bundle: Map<string, Uint8Array>): Map<string, Uint8Array> {
    return new Map([...bundle].filter(([name]) => name === "manifest.json" || name === "rules-1.json"));
  }

  function loadMap(map: ImportMap) {
    const file = importMapFile(map);
    fireEvent.change(proposalPanel().getByLabelText("Import map file"), { target: { files: [new File([file.bytes.slice()], file.name, { type: "application/json" })] } });
  }

  it("accepts a subset whose earlier batches are loaded, does not call it whole, and names each batch file not loaded (review R1)", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.delete("rules-1.json");
    load(filesOf(bundle));
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    const panel = proposalPanel();
    expect(panel.queryByText("The whole bundle passed every check against its manifest.")).toBeNull();
    expect(panel.getByText("The loaded batch files passed every check against the manifest. 1 batch file is not loaded and not done in the import map: rules-1.json.")).toBeTruthy();
    expect(panel.getByRole("checkbox", { name: "Import only these batches" })).toBeTruthy();
    expect(panel.getByRole("button", { name: "Map to dev" }).hasAttribute("disabled")).toBe(false);
    expect(await screen.findByText(/^The loaded batch files passed every check: 3 of 4 batch files, from labs\. rules-1\.json is not loaded and not done in the import map\./)).toBeTruthy();
    expect(screen.queryByText(/^The bundle is whole/)).toBeNull();
  });

  it("accepts a zip that holds only the later batch, when the stored import map records its earlier batches as done", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    localStorage.setItem(importMapStorageKey(BUNDLE_ID, "dev"), JSON.stringify(doneMap(bundle, ["lookups-1.json", "lookups-2.json", "question-set-1.json"])));
    load([new File([zipBundle(onlyRules(bundle)).slice()], "later.zip", { type: "application/zip" })]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    expect(proposalPanel().getByText("The loaded batch files passed every check against the manifest. The import map records every other batch as done.")).toBeTruthy();
    expect(proposalPanel().queryByRole("checkbox", { name: "Import only these batches" })).toBeNull();
  });

  it("names each missing earlier batch, then accepts the batch after the person loads the import map file", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    load(filesOf(onlyRules(bundle)));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    const problem = within(proposalPanel().getByRole("listitem", { name: "An earlier batch is missing" }));
    expect(problem.getByText(/needs lookups-1\.json, lookups-2\.json and question-set-1\.json/)).toBeTruthy();
    loadMap(doneMap(bundle, ["lookups-1.json", "lookups-2.json", "question-set-1.json"]));
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    expect(localStorage.getItem(importMapStorageKey(BUNDLE_ID, "dev"))).not.toBeNull();
  });

  it("refuses the import map file of another bundle or another environment", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    load(filesOf(onlyRules(bundle)));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    loadMap(doneMap(bundle, ["lookups-1.json", "lookups-2.json", "question-set-1.json"], "b-other"));
    expect((await proposalPanel().findByRole("alert")).textContent).toMatch(/another bundle or another environment/);
    loadMap(doneMap(bundle, ["lookups-1.json", "lookups-2.json", "question-set-1.json"], BUNDLE_ID, "labs"));
    await waitFor(() => expect(proposalPanel().getByRole("alert").textContent).toMatch(/another bundle or another environment/));
    expect(proposalPanel().getByRole("heading", { name: "Assist cannot use this bundle" })).toBeTruthy();
    expect(localStorage.getItem(importMapStorageKey(BUNDLE_ID, "dev"))).toBeNull();
  });
});

// Slice 10 Task 4: the target of the import in the panel, with a fake target chooser and a fake runner. The bundle is
// the synthetic fixture of test/import-plan.ts. The target scheme has one insurer, 1007.
describe("ImportPanel: the target of the import (slice 10 Task 4)", () => {
  function allFiles(): Map<string, Uint8Array> {
    const byUnit = new Map(PLAN_MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
    const files = new Map<string, Uint8Array>();
    for (const batch of PLAN_MANIFEST.batches) {
      const records = PLAN_RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file);
      files.set(batch.file, encodeBatchFile(PLAN_MANIFEST.bundleId, batch.file, records));
    }
    return files;
  }
  const state = { status: "checked" as const, files: allFiles(), check: { problems: [], manifest: PLAN_MANIFEST }, format: undefined, readAt: "2026-12-03T10:00:00Z" };
  const runner = (map: ImportMap | undefined, forget = vi.fn()) => ({
    state: { status: "idle" as const },
    map,
    saved: true,
    missing: [],
    mapFile: undefined,
    later: undefined,
    show: () => {},
    readLater: async () => {},
    start: async () => undefined,
    recreate: async () => undefined,
    download: () => {},
    downloadResult: () => {},
    forget,
  });
  const chooser = (read: TargetRead | undefined, readScheme = vi.fn(async () => {})) => ({ search: { status: "idle" as const }, read, find: vi.fn(async () => {}), readScheme });
  const panel = (target: ReturnType<typeof chooser>, map?: ImportMap, forget?: () => void) => (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewOf([...RESOLVING])}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map()}
      accountId={4471}
      runner={runner(map, forget as never) as never}
      target={target}
    />
  );
  const build = () => screen.getByRole("button", { name: "Build the proposal" }) as HTMLButtonElement;
  const ready: TargetRead = { status: "ready", schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME };
  const existingMap = () => addEntry(emptyImportMap(PLAN_MANIFEST.bundleId, "dev"), existingTargetEntry(PLAN_MANIFEST, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" }));

  it("switches to an existing scheme, keeps Build off until the read is ready, and offers only the scheme insurers", () => {
    const { rerender } = render(panel(chooser(undefined)));
    expect((screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.newScheme }) as HTMLInputElement).checked).toBe(true);
    expect(build().disabled).toBe(false);
    const picker = () => screen.getByRole("combobox", { name: "Insurer on dev for Calder Re" });
    fireEvent.click(openRow("Insurer Calder Re").getByRole("radio", { name: "Pick another insurer" }));
    expect(within(picker()).getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "1007", "1050"]);
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
    expect(build().disabled).toBe(true);
    rerender(panel(chooser(ready)));
    expect(build().disabled).toBe(false);
    expect(within(picker()).getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "1007"]);
    fireEvent.click(build());
    expect(screen.getByText(new RegExp(`adds to the existing scheme Synth Home Dev \\(id ${TARGET_SCHEME_ID}\\)`))).toBeTruthy();
  });

  it("reads the scheme that the import map names, and fixes the choice to it", () => {
    const readScheme = vi.fn(async () => {});
    render(panel(chooser(undefined, readScheme), existingMap()));
    expect(readScheme).toHaveBeenCalledWith(TARGET_SCHEME_ID);
    expect((screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.newScheme }) as HTMLInputElement).disabled).toBe(true);
    expect(build().disabled).toBe(true);
  });

  it("offers Start a new import map when the scheme that the import map names is gone", () => {
    const forget = vi.fn();
    const gone: TargetRead = { status: "failed", schemeId: TARGET_SCHEME_ID, reason: "Assist could not read the scheme.", gone: true };
    render(panel(chooser(gone), existingMap(), forget));
    expect(screen.getByText(IMPORT_TEXT.targetGone(TARGET_SCHEME_ID, "dev"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: IMPORT_TEXT.startNewMap }));
    fireEvent.click(screen.getByRole("button", { name: IMPORT_TEXT.confirmNewMap }));
    expect(forget).toHaveBeenCalledTimes(1);
  });
});
