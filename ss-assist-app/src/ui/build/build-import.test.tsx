// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openRow } from "../../../test/review-rows";
import { leaveWork } from "../../../test/leave-work";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { referenceBundle, zipOf } from "../../../test/reference-bundle";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { addEntry, emptyImportMap, saveImportMap } from "../../domain/bundle/import-map";
import { mappingKey } from "../../domain/bundle/mapping";
import { acturisResult } from "../../domain/build/acturis-result";
import { App } from "../App";
import { TARGET_CHOICE_TEXT } from "../bundle/TargetChoice";
import { reusedLookupText } from "../../jobs/import/words";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { readSourceBytes } from "../../jobs/build/read-view";

// From the build to the import panel and back (slice 11 Task 15). The import panel takes the bundle in memory. The build
// stays while the import panel shows, so the person does not lose the choices.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const PROPERTY_OWNERS = new Uint8Array(readFileSync(resolve("test/fixtures/acturis/Property Owners.xlsx")));
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(panel().getByRole("button", { name }));
const bundleId = () => panel().getByText("Bundle id").nextElementSibling?.textContent ?? "";
const choice = () => panel().getByRole<HTMLSelectElement>("combobox", { name: "Choice for Short drop-downs" });

async function openImport(): Promise<string> {
  press(STEP_TEXT.import);
  await panel().findByRole("heading", { name: "Bundle of Property Owners" }, { timeout: 10000 });
  return bundleId();
}

const TARGET_LOOKUP = builtLookupName();
function builtLookupName(): string {
  const read = readSourceBytes(PROPERTY_OWNERS);
  if (!read.ok) throw new Error(read.reason);
  return acturisResult({ source: read.source, choices: ON_LOOKUPS }).build.lookups[0].name;
}

async function openBuild() {
  const api = fakeFetch((url) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    // The target has a lookup with the name and the columns of a built lookup.
    const { pathname } = new URL(url, "https://assist.test");
    const page = (items: unknown[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
    if (pathname === "/insurers/") return page([]);
    if (pathname === "/schemes/501") return json(200, { schemeId: 501, name: "Synth Target", insurers: [] });
    if (pathname === "/schemes/") return page([{ schemeId: 501, name: "Synth Target" }]);
    if (pathname === "/datalookups/") return page([{ dataLookupId: 66, displayName: TARGET_LOOKUP }]);
    if (pathname === "/datalookups/66") return json(200, { dataLookupId: 66, columns: [{ position: 1, name: "Answer", dataType: "VarChar" }], rows: [], rowCount: 0 });
    return json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
  await panel().findByRole("heading", { name: BUILD_TEXT.title });
  const calls = api.calls.length;
  fireEvent.change(panel().getByLabelText("Source workbook"), { target: { files: [new File([PROPERTY_OWNERS], "Property Owners.xlsx")] } });
  await panel().findByRole("heading", { name: STEP_TEXT.title }, { timeout: 15000 });
  return { api, calls };
}

it("warns in the build when the stored import map of its bundle holds a scheme that the import made", async () => {
  await openBuild();
  const id = await openImport();
  const scheme = { key: mappingKey("scheme", id), idKind: "scheme", sourceId: id, name: "Property Owners", targetId: 77 } as const;
  saveImportMap(localStorage, addEntry(emptyImportMap(id, "dev"), { ...scheme, how: "created" }));
  press(BUILD_TEXT.back);
  expect(panel().getByText(STEP_TEXT.made("Property Owners", 77, "dev"))).toBeTruthy();
}, 30000);

it("drops the mapping review for the next import, and warns of a reused lookup only when the import map does not hold it", async () => {
  await openBuild();
  fireEvent.change(panel().getByRole("combobox", { name: "Choice for Long lists" }), { target: { value: "lookup" } });
  const id = await openImport();
  const map = async () => {
    press("Map to dev");
    // The read queue paces the reads of the target.
    await panel().findByRole("heading", { name: /^Mapping review/ }, { timeout: 10000 });
  };
  await map();
  openRow(`Lookup ${TARGET_LOOKUP}`, panel());
  expect(panel().getByText(reusedLookupText("dev"))).toBeTruthy();

  const lookup = { key: mappingKey("lookup", 9_000_000_000_001), idKind: "lookup", sourceId: 9_000_000_000_001, name: TARGET_LOOKUP, targetId: 66 } as const;
  press(BUILD_TEXT.back);
  saveImportMap(localStorage, addEntry(emptyImportMap(id, "dev"), { ...lookup, how: "created" }));
  await openImport();
  expect(panel().queryByRole("heading", { name: /^Mapping review/ })).toBeNull();
  await map();
  openRow(`Lookup ${TARGET_LOOKUP}`, panel());
  expect(panel().queryByText(reusedLookupText("dev"))).toBeNull();
}, 30000);

it("does not replace a bundle that the person loaded while Assist made the built bundle", async () => {
  await openBuild();
  const other = await zipOf(await referenceBundle());
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let release = () => {};
  const wait = new Promise<void>((resolve) => (release = resolve));
  const spy = vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(async (...given) => (await wait, digest(...given)));
  press(STEP_TEXT.import);
  await waitFor(() => expect(spy).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: /^Import a bundle/ }));
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: [new File([other as BlobPart], "other.zip")] } });
  await panel().findByRole("heading", { name: "Bundle of Synth Reference" }, { timeout: 10000 });
  press("Map to dev");
  await panel().findByRole("heading", { name: /^Mapping review/ }, { timeout: 10000 });
  release();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(panel().getByRole("heading", { name: "Bundle of Synth Reference" })).toBeTruthy();
  expect(panel().getByRole("heading", { name: /^Mapping review/ })).toBeTruthy();
}, 30000);

it("drops the search for a target scheme when the person leaves the import panel", async () => {
  await openBuild();
  await openImport();
  const existing = () => fireEvent.click(panel().getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  existing();
  fireEvent.change(panel().getByLabelText(TARGET_CHOICE_TEXT.field), { target: { value: "Synth" } });
  press(TARGET_CHOICE_TEXT.find);
  await panel().findByRole("button", { name: TARGET_CHOICE_TEXT.pick("Synth Target", 501) }, { timeout: 10000 });
  press(BUILD_TEXT.back);
  leaveWork();
  await openImport();
  existing();
  expect(panel().getByLabelText(TARGET_CHOICE_TEXT.field)).toBeTruthy();
  expect(panel().queryByRole("button", { name: TARGET_CHOICE_TEXT.pick("Synth Target", 501) })).toBeNull();
}, 30000);

it("stops the read of a target scheme when the person leaves the import panel", async () => {
  const { api } = await openBuild();
  await openImport();
  fireEvent.click(panel().getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  fireEvent.change(panel().getByLabelText(TARGET_CHOICE_TEXT.field), { target: { value: "Synth" } });
  press(TARGET_CHOICE_TEXT.find);
  fireEvent.click(await panel().findByRole("button", { name: TARGET_CHOICE_TEXT.pick("Synth Target", 501) }, { timeout: 10000 }));
  await waitFor(() => expect(api.calls.some(({ url }) => url.endsWith("/schemes/501"))).toBe(true), { timeout: 10000 });
  press(BUILD_TEXT.back);
  leaveWork();
  const calls = api.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(api.calls.slice(calls).map(({ url }) => url)).toEqual([]);
}, 30000);

it("asks before a click drops the changes to a workbook build, and says that they go", async () => {
  await openBuild();
  fireEvent.change(choice(), { target: { value: "drop-down" } });
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(screen.getByRole("alertdialog", { name: "You have a build with 1 change. Leave it?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
  expect(choice().value).toBe("drop-down");
  // The build stays open behind the import, so this click drops nothing.
  await openImport();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  leaveWork();
  expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
}, 30000);

it("closes the hidden build when the person leaves the import panel for another view", async () => {
  await openBuild();
  await openImport();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Import a bundle/ }));
  await panel().findByLabelText(/bundle/i, { selector: "input" });
  expect(panel().queryByRole("button", { name: BUILD_TEXT.back })).toBeNull();
}, 30000);

it("opens the import panel with the built bundle, keeps the build, and sends and stores nothing", async () => {
  const { api, calls } = await openBuild();
  fireEvent.change(choice(), { target: { value: "drop-down" } });

  const first = await openImport();
  expect(panel().getByText("Built from Property Owners.xlsx")).toBeTruthy();
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "Map to dev" }).disabled).toBe(false);
  expect(panel().queryByRole("heading", { name: STEP_TEXT.title })).toBeNull();
  expect(screen.getByText(/^The bundle is whole: .*built from Property Owners\.xlsx/)).toBeTruthy();

  press(BUILD_TEXT.back);
  expect(choice().value).toBe("drop-down");
  expect(document.activeElement).toBe(panel().getByRole("button", { name: STEP_TEXT.import }));
  expect(await openImport()).toBe(first);

  press(BUILD_TEXT.back);
  fireEvent.change(choice(), { target: { value: "text" } });
  expect(await openImport()).not.toBe(first);
  await waitFor(() => expect(api.calls.length).toBe(calls));
  expect(localStorage).toHaveLength(0);
  expect(sessionStorage).toHaveLength(0);
}, 30000);
