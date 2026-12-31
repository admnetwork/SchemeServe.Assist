// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { openRow, pickTarget } from "../../../test/review-rows";
import { fakeCore } from "../../../test/fake-core";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { planFiles } from "../../../test/import-plan";
import { App } from "../App";

// Slice 19 Task 28: what the person sees for a lookup that is too large to send. The limit is small, so that Synth Towns is
// over it. Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});
vi.mock("../../domain/bundle/large-lookups", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../domain/bundle/large-lookups")>()), LOOKUP_POST_MAX_BYTES: 150 }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(panel().getByRole("button", { name }));

async function openPage(core: ReturnType<typeof fakeCore>) {
  const api = fakeFetch((url, init) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (url.startsWith("/")) return json(404, {});
    return core.fake.fetch(url, init);
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ AccessGroup: "AdmSuperUsers" })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
}

async function loadAndMap() {
  const files = [...(await planFiles())].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));
  fireEvent.change(await panel().findByLabelText("Bundle files"), { target: { files } });
  await panel().findByRole("heading", { name: "Bundle of Synth Home" });
  press("Map to dev");
  await panel().findByRole("heading", { name: "Mapping review: Synth Home to dev" });
}

const bytesOf = (blob: Blob) =>
  new Promise<Uint8Array>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

it("says before Confirm that the lookup is created empty, then names the manual upload, gives the files, and has them again in a later session", async () => {
  const saved: Blob[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  Object.assign(URL, { createObjectURL: (blob: Blob) => `blob:${saved.push(blob)}`, revokeObjectURL: () => undefined });
  const core = fakeCore();
  await openPage(core);
  await loadAndMap();
  expect(openRow("Lookup Synth Towns", panel()).getByText(/^This lookup is too large for Assist to send \(2 rows, 0\.0 MB\)\. Assist creates it empty, with its columns\./)).toBeTruthy();
  fireEvent.click(openRow("Insurer Calder Re", panel()).getByRole("radio", { name: "Create from the source record" }));
  fireEvent.click(openRow("Lookup Synth Flood", panel()).getByRole("radio", { name: "Create it empty, with its columns" }));
  pickTarget("Insurer 12", "Insurer on dev for Insurer 12", "1007", panel());
  press("Build the proposal");
  await panel().findByText(/^Ready\./);
  const warning = panel().getByText(/^1 lookup is too large for Assist to send: Synth Towns/);
  const button = panel().getByRole("button", { name: /^Confirm \d+ steps on dev$/ });
  expect(warning.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(core.posts).toEqual([]);

  fireEvent.click(button);
  const manual = within(await panel().findByRole("region", { name: "This lookup needs a manual upload" }, { timeout: 15000 }));
  const id = [...core.lookups].find(([, { displayName }]) => displayName === "Synth Towns")![0];
  expect(manual.getByText(`Synth Towns (id ${id} on dev)`)).toBeTruthy();
  expect(manual.getByText(/Expected row count: 2\./)).toBeTruthy();
  // The person searches SchemeServe for the exact name (Nic, 2026-12-31).
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("refused"));
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }));
  fireEvent.click(manual.getByRole("button", { name: "Copy the lookup name Synth Towns" }));
  expect(await manual.findByText("Copied Synth Towns.")).toBeTruthy();
  expect(writeText).toHaveBeenLastCalledWith("Synth Towns");
  fireEvent.click(manual.getByRole("button", { name: "Copy the lookup name Synth Towns" }));
  expect(await manual.findByText(/The browser did not copy it\./)).toBeTruthy();
  vi.unstubAllGlobals();
  expect(manual.getByText("Upload one file at a time.")).toBeTruthy();
  expect(manual.getByText(/the SchemeServe page can time out or show an error page, such as 520\. .* Do not upload the file again because of that page\./)).toBeTruthy();
  expect(manual.getByText(/can be wrong, with no error/)).toBeTruthy();
  // The run is complete: Confirm is off and the scheme has its rules.
  expect(core.rules.size).toBeGreaterThan(0);
  expect(panel().queryByRole("button", { name: /^Confirm \d+ steps on dev$/ })).toBeNull();
  fireEvent.click(manual.getByRole("button", { name: "Download the lookup files" }));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(click).toHaveBeenCalledOnce();
  expect(Object.keys(unzipSync(await bytesOf(saved[0])))).toEqual([`lookup-${id}-synth-towns.csv`, "lookup-files.txt"]);

  // A new page, before any run.
  const posts = core.posts.length;
  cleanup();
  await openPage(core);
  await loadAndMap();
  press("Build the proposal");
  expect(await panel().findByRole("region", { name: "This lookup needs a manual upload" })).toBeTruthy();
  // The person uploads the rows, and maps again.
  core.lookups.set(id, { ...core.lookups.get(id), rows: [{ rowNumber: 1, items: ["A"] }, { rowNumber: 2, items: ["B"] }] });
  cleanup();
  await openPage(core);
  await loadAndMap();
  press("Build the proposal");
  await panel().findByRole("region", { name: /^Result/ });
  expect(panel().queryByRole("region", { name: "This lookup needs a manual upload" })).toBeNull();
  expect(core.posts).toHaveLength(posts);
}, 60000);
