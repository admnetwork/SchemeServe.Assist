// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";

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
  await panel().findByRole("heading", { name: "Bundle of Property Owners" });
  return bundleId();
}

it("opens the import panel with the built bundle, keeps the build, and sends and stores nothing", async () => {
  const api = fakeFetch((url) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    return json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
  await panel().findByRole("heading", { name: BUILD_TEXT.title });
  const calls = api.calls.length;
  fireEvent.change(panel().getByLabelText("Source workbook"), { target: { files: [new File([PROPERTY_OWNERS], "Property Owners.xlsx")] } });
  await panel().findByRole("heading", { name: STEP_TEXT.title });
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
