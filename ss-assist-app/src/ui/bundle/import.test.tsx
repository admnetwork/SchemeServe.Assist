// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLE_ID, BUNDLE_SCHEME, changedJson, syntheticBundle } from "../../../test/bundle";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { zipBundle } from "../../domain/bundle/zip";
import type { EnvironmentName } from "../../domain/environments";
import { App } from "../App";

// Slice 7 Task 6: load a bundle and check it. The import entry shows on dev, labs, and beta only, with no scheme open.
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
  it("does not show on live, on the workspace or in the subject bar", async () => {
    await start("live");
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Import a scheme bundle/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import a bundle" })).toBeNull();
  });

  it.each(["dev", "labs", "beta"] as const)("shows on %s as a starting point and in the subject bar with no scheme open", async (environment) => {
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
    expect(panel.getByText("1 lookup, 1 question-set settings unit, 1 page, 1 rule. 5 units in all.")).toBeTruthy();
    const table = within(panel.getByRole("table", { name: "Batches" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["lookups-1.json", "1", expect.stringMatching(/bytes$/), "-"],
      ["lookups-2.json", "1", expect.stringMatching(/bytes$/), "lookups-1.json"],
      ["question-set-1.json", "2", expect.stringMatching(/bytes$/), "-"],
      ["rules-1.json", "1", expect.stringMatching(/bytes$/), "lookups-1.json, lookups-2.json, question-set-1.json"],
    ]);
    expect(panel.getByText("Lookup Synth Postcodes (source id 3) is in 2 parts: lookups-1.json, lookups-2.json. They must load in the same import.")).toBeTruthy();
    const next = panel.getByRole("button", { name: "Map to dev" });
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(await screen.findByText(/^The bundle is whole: 4 batch files, 5 units, from labs\./)).toBeTruthy();
  });

  it("shows the summary of the separate JSON files, with summary.md", async () => {
    await start("labs");
    await openImport();
    load([...filesOf(await syntheticBundle()), new File(["# Bundle"], "summary.md", { type: "text/markdown" })]);
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    expect(proposalPanel().getByRole("button", { name: "Map to labs" }).hasAttribute("disabled")).toBe(false);
  });

  it("shows a missing file and stops, with no next step", async () => {
    await start("dev");
    await openImport();
    const bundle = await syntheticBundle();
    bundle.delete("rules-1.json");
    load(filesOf(bundle));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    const problem = within(proposalPanel().getByRole("listitem", { name: "A file is missing" }));
    expect(problem.getByText("rules-1.json")).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    await waitFor(() => expect(proposalPanel().queryByRole("heading", { name: "Import a bundle: no proposal open" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
    await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
    expect(proposalPanel().queryByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` })).toBeNull();
    expect(screen.getByText("No bundle loaded yet.")).toBeTruthy();
  });

  it("says that a zip suits a bundle below 50 MB", async () => {
    await start("dev");
    await openImport();
    expect(proposalPanel().getByText(/A zip suits a bundle below 50 MB\. Load a larger bundle as its JSON files\./)).toBeTruthy();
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
    bundle.delete("rules-1.json");
    load(filesOf(bundle));
    await proposalPanel().findByRole("heading", { name: "Assist cannot use this bundle" });
    await waitFor(() => expect(screen.getByText(/^I cannot use these files/)).toBeTruthy());
    expect(api.calls.length).toBe(callsBefore);
    expect(setItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
