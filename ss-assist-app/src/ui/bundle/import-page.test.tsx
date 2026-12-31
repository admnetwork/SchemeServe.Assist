// @vitest-environment jsdom
import { expectSteadyMark } from "../../../test/drag";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLE_ID, BUNDLE_SCHEME, SYNTH_COLUMNS, syntheticBundle } from "../../../test/bundle";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { MANIFEST, MAPPINGS, RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import type { ImportRunState } from "../../jobs/import/useImportRun";
import { importChoicesStorageKey, saveImportChoices } from "../../domain/bundle/import-choices";
import { addEntry, emptyImportMap, importMapStorageKey, type ImportMap } from "../../domain/bundle/import-map";
import { NO_EDITS, type ImportEdits } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { unitKeyText } from "../../domain/bundle/types";
import type { MappingChoice } from "../../domain/bundle/mapping";
import { App } from "../App";
import { existingTargetEntry } from "../../domain/bundle/target-scheme";
import { TARGET_SCHEME_ID } from "../../../test/target-scheme";
import type { TargetRead } from "../../jobs/import/useTargetScheme";
import { ImportPanel } from "./ImportPanel";

// Slice 2a Task 18: the import page. A section list with a link to each part, a fixed place for the import map, and
// "Close this import". Close asks first when the person made choices or edits. It removes the kept choices of the
// bundle from browser storage, keeps the import map of finished batches, and writes nothing to SchemeServe.
// Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function files(): Map<string, Uint8Array> {
  const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of MANIFEST.batches) {
    map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  }
  return map;
}

type RunStatus = ImportRunState;

function runner(map: ImportMap | undefined, state: RunStatus = { status: "idle" }) {
  return {
    state,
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
    forget: () => {},
  };
}

type Options = {
  choices?: [string, MappingChoice][];
  keptEdits?: ImportEdits;
  onClose?: () => void;
  closeOff?: boolean;
  map?: ImportMap;
  running?: boolean;
  runState?: RunStatus;
  empty?: boolean;
  refused?: boolean;
  target?: ReturnType<typeof goneChooser>;
};

// One checked state for every render, so that a rerender is not a new load.
const CHECKED = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-04T10:00:00Z" };

// A target chooser whose read says that the scheme of the import map is not on the target.
function goneChooser() {
  const read: TargetRead = { status: "failed", schemeId: TARGET_SCHEME_ID, reason: "Assist could not read the scheme.", gone: true };
  return { search: { status: "idle" as const }, read, find: async () => {}, readScheme: async () => {} };
}

function panel({ choices = [], keptEdits, onClose = vi.fn(), closeOff = false, map, running = false, runState, empty = false, refused = false, target }: Options = {}) {
  const state = refused
    ? { status: "refused" as const, refusal: "kind" }
    : empty
      ? { status: "empty" as const }
      : CHECKED;
  const bare = empty || refused;
  return (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={bare ? { status: "idle" } : { status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={bare ? undefined : reviewOf([...RESOLVING])}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map(choices)}
      accountId={4471}
      settingsReadable
      runner={runner(map, runState ?? (running ? { status: "running" } : { status: "idle" })) as never}
      {...(keptEdits ? { keptEdits } : {})}
      onEdits={() => {}}
      onClose={onClose}
      closeOff={closeOff}
      {...(target ? { target } : {})}
    />
  );
}

function renderPanel(options: Options = {}) {
  const onClose = options.onClose ?? vi.fn();
  const view = render(panel({ ...options, onClose }));
  return { onClose, rerender: (next: Options) => view.rerender(panel({ ...next, onClose })) };
}

function mapOf(bundleId: string) {
  return addEntry(emptyImportMap(bundleId, "dev"), { key: "k-1", idKind: "insurer", sourceId: 9, name: "Synth Insurer", targetId: 1009, how: "created" });
}

function sectionList() {
  return within(screen.getByRole("navigation", { name: "Sections of this import" }));
}

describe("The section list of the import page (slice 2a Task 18)", () => {
  it("links to each section that shows, and each link names an element of the page", () => {
    renderPanel({ choices: [...RESOLVING] });
    const links = sectionList().getAllByRole("link");
    const names = links.map((link) => link.textContent);
    expect(names).toEqual(["Bundle", "Mapping review", "Load a bundle"]);
    for (const link of links) {
      const href = link.getAttribute("href") ?? "";
      expect(href.startsWith("#")).toBe(true);
      expect(document.getElementById(decodeURIComponent(href.slice(1)))).not.toBeNull();
    }
  });

  it("adds the import proposal after Build the proposal", () => {
    renderPanel({ choices: [...RESOLVING] });
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(sectionList().getByRole("link", { name: "Import proposal" })).toBeTruthy();
  });

  it("moves the focus to the heading of the section", () => {
    renderPanel({ choices: [...RESOLVING], map: mapOf(MANIFEST.bundleId) });
    fireEvent.click(sectionList().getByRole("link", { name: "Mapping review" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: `Mapping review: ${MANIFEST.source.schemeName} to dev` }));
    fireEvent.click(sectionList().getByRole("link", { name: "Import map" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Import map", level: 2 }));
  });

  it("keeps the mark of the drop zone while the person drags over the elements in it", () => {
    renderPanel({ empty: true });
    expectSteadyMark(screen.getByRole("group", { name: "Bundle drop" }));
  });

  it("moves the focus to the drop zone, which has no heading", () => {
    renderPanel({ empty: true });
    fireEvent.click(sectionList().getByRole("link", { name: "Load a bundle" }));
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Bundle drop" }));
  });
});

describe("The place of the import map (slice 2a Task 18)", () => {
  it("does not show before a map exists (slice 19 Task 8, I13)", () => {
    renderPanel({ empty: true });
    expect(screen.queryByRole("region", { name: "Import map" })).toBeNull();
    expect(sectionList().queryByRole("link", { name: "Import map" })).toBeNull();
  });

  it("shows the import map of this bundle with its download, before the proposal is built", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: "k-1", idKind: "insurer", sourceId: 9, name: "Synth Insurer", targetId: 1009, how: "created" });
    renderPanel({ map });
    const section = within(screen.getByRole("region", { name: "Import map" }));
    expect(section.getByText(/^1 item: 1 created, 0 matched\./)).toBeTruthy();
    expect(section.getByRole("button", { name: "Download the import map" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Download the import map" })).toHaveLength(1);
  });

  it("shows the map in its own section only, after Build the proposal", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: "k-1", idKind: "insurer", sourceId: 9, name: "Synth Insurer", targetId: 1009, how: "created" });
    renderPanel({ choices: [...RESOLVING], map });
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getAllByRole("button", { name: "Download the import map" })).toHaveLength(1);
  });
});

describe("Close this import (slice 2a Task 18)", () => {
  it("closes at once when the person made no choice and no edit", () => {
    const confirm = vi.spyOn(window, "confirm");
    const { onClose } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks first when the person made choices, and Stay here keeps everything", () => {
    const confirm = vi.spyOn(window, "confirm");
    const { onClose } = renderPanel({ choices: [...RESOLVING] });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    const ask = within(screen.getByRole("alertdialog"));
    expect(ask.getByText(/Assist removes your mapping choices and edits from this browser\./)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "Stay here" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("heading", { name: `Mapping review: ${MANIFEST.source.schemeName} to dev` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, close this import" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks first when only kept edits came back", () => {
    const { onClose } = renderPanel({ keptEdits: { ...NO_EDITS, schemeName: "Synth Kept" } });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("is off while a run is going", () => {
    const first = renderPanel({ closeOff: true });
    const close = screen.getByRole("button", { name: "Close this import" });
    expect(close.hasAttribute("disabled")).toBe(true);
    fireEvent.click(close);
    expect(first.onClose).not.toHaveBeenCalled();
    cleanup();
    const second = renderPanel({ running: true });
    expect(screen.getByRole("button", { name: "Close this import" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(second.onClose).not.toHaveBeenCalled();
  });

  it("does not show with no bundle loaded", () => {
    renderPanel({ empty: true });
    expect(screen.queryByRole("button", { name: "Close this import" })).toBeNull();
  });
});

// The whole workspace: Close calls the forget of the mapping. The kept choices go, and the import map stays.
describe("Close this import in the workspace (slice 2a Task 18)", () => {
  const SESSION_URL = "/apps/assist/api/session";
  const BASE = "https://api.dev.schemeserve.com";

  function page(items: unknown[]) {
    return { skip: 0, size: 100, totalItemCount: items.length, items };
  }

  function routes() {
    return fakeFetch((url) => {
      if (url === SESSION_URL) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
      if (url === `${BASE}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
      const { pathname } = new URL(url, "https://assist.test");
      if (url.startsWith(BASE) && pathname === "/insurers/") return json(200, page([{ insurerId: 1007, name: "Synth Insurer" }]));
      if (url.startsWith(BASE) && pathname === "/datalookups/") return json(200, page([{ dataLookupId: 1003, displayName: "Synth Postcodes" }]));
      if (url.startsWith(BASE) && pathname === "/datalookups/1003") return json(200, { dataLookupId: 1003, columns: SYNTH_COLUMNS, rows: [], rowCount: 0 });
      return json(404, { error: "not_found" });
    });
  }

  function proposalPanel() {
    return within(screen.getByRole("region", { name: "Proposal" }));
  }

  it("removes the kept choices, keeps the import map, and writes nothing", async () => {
    const storedMap = addEntry(emptyImportMap(BUNDLE_ID, "dev"), { key: "k-1", idKind: "insurer", sourceId: 7, name: "Synth Insurer", targetId: 1007, how: "matched" });
    localStorage.setItem(importMapStorageKey(BUNDLE_ID, "dev"), JSON.stringify(storedMap));
    saveImportChoices(localStorage, BUNDLE_ID, "dev", { choices: new Map(), edits: { ...NO_EDITS, schemeName: "Synth Kept" } });
    expect(localStorage.getItem(importChoicesStorageKey(BUNDLE_ID, "dev"))).not.toBeNull();

    const api = routes();
    render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
    await screen.findByText("Test Person");
    fireEvent.click(screen.getByRole("button", { name: /^Import a scheme bundle/ }));
    await proposalPanel().findByRole("heading", { name: "Import a bundle: no proposal open" });
    const bundle = await syntheticBundle();
    fireEvent.change(proposalPanel().getByLabelText("Bundle files"), {
      target: { files: [...bundle].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" })) },
    });
    await proposalPanel().findByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` });
    fireEvent.click(proposalPanel().getByRole("button", { name: "Map to dev" }));
    await proposalPanel().findByRole("heading", { name: `Mapping review: ${BUNDLE_SCHEME} to dev` });

    // The kept edits came back, so Close asks first.
    fireEvent.click(proposalPanel().getByRole("button", { name: "Close this import" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, close this import" }));

    expect(proposalPanel().queryByRole("heading", { name: `Bundle of ${BUNDLE_SCHEME}` })).toBeNull();
    expect(proposalPanel().queryByRole("heading", { name: `Mapping review: ${BUNDLE_SCHEME} to dev` })).toBeNull();
    expect(proposalPanel().getByRole("group", { name: "Bundle drop" })).toBeTruthy();
    expect(localStorage.getItem(importChoicesStorageKey(BUNDLE_ID, "dev"))).toBeNull();
    const map = localStorage.getItem(importMapStorageKey(BUNDLE_ID, "dev"));
    expect(map).not.toBeNull();
    expect(map).toContain('"targetId":1007');
    expect(api.calls.every((call) => (call.init.method ?? "GET").toUpperCase() === "GET")).toBe(true);
  });
});

// Review of Task 18.
describe("The import page, review fixes (slice 2a Task 18)", () => {
  it("R1: does not show the import map of another bundle under a refused bundle", () => {
    renderPanel({ refused: true, map: mapOf(MANIFEST.bundleId) });
    expect(screen.queryByRole("region", { name: "Import map" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download the import map" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start a new import map" })).toBeNull();
  });

  it("R1: does not show the import map of another bundle under a whole bundle", () => {
    renderPanel({ map: mapOf("another-bundle") });
    expect(screen.queryByRole("region", { name: "Import map" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download the import map" })).toBeNull();
  });

  it("R2: Stay here gives the focus back to the Close button", () => {
    renderPanel({ choices: [...RESOLVING] });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close this import" }));
  });

  it("O1: asks first after a run, and says that the run summary and the result download go", () => {
    const { onClose } = renderPanel({ runState: { status: "finished", run: { result: { steps: [{ n: 1, state: "failed" }], readBack: [], sideEffects: [] }, loadAgain: false } } });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(onClose).not.toHaveBeenCalled();
    const ask = within(screen.getByRole("alertdialog"));
    expect(ask.getByText(/The run summary and the result download go\./)).toBeTruthy();
  });

  it("names no result after a run that Assist refused", () => {
    renderPanel({ runState: { status: "refused", reason: "Synth refusal." } });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(screen.getByRole("alertdialog").textContent).not.toMatch(/result download/);
  });

  it("goes from the open problems of the proposal to the mapping review, also when the review is folded", () => {
    renderPanel({});
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const hide = screen.queryByRole("button", { name: /^Hide Mapping review/ });
    if (hide) fireEvent.click(hide);
    fireEvent.click(screen.getByRole("button", { name: "Open the mapping review" }));
    expect(document.activeElement?.textContent).toMatch(/^Mapping review/);
    expect(screen.getByRole("button", { name: /^Hide Mapping review/ })).toBeTruthy();
  });

  it("O2: closes the question when a run starts, and it stays closed after the run", () => {
    const view = renderPanel({ choices: [...RESOLVING] });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    view.rerender({ choices: [...RESOLVING], closeOff: true });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Close this import" }).hasAttribute("disabled")).toBe(true);
    view.rerender({ choices: [...RESOLVING], closeOff: false });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("O4: offers Start a new import map one time when the scheme of the map is not on the target", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), existingTargetEntry(MANIFEST, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" }));
    renderPanel({ map, target: goneChooser() });
    const section = within(screen.getByRole("region", { name: "Import map" }));
    expect(section.getByRole("button", { name: "Download the import map" })).toBeTruthy();
    expect(section.queryByRole("button", { name: "Start a new import map" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Start a new import map" })).toHaveLength(1);
  });

  it("N1: the question names its lead as its description", () => {
    renderPanel({ choices: [...RESOLVING] });
    fireEvent.click(screen.getByRole("button", { name: "Close this import" }));
    const group = screen.getByRole("alertdialog");
    const lead = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(lead?.textContent).toMatch(/^Assist removes your mapping choices and edits from this browser\./);
  });

  it("N2: each section heading takes the focus from its markup", () => {
    renderPanel({ choices: [...RESOLVING] });
    expect(screen.getByRole("heading", { name: `Bundle of ${MANIFEST.source.schemeName}` }).getAttribute("tabindex")).toBe("-1");
    expect(screen.getByRole("heading", { name: `Mapping review: ${MANIFEST.source.schemeName} to dev` }).getAttribute("tabindex")).toBe("-1");
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByRole("heading", { name: /^Import proposal:/ }).getAttribute("tabindex")).toBe("-1");
  });
});
