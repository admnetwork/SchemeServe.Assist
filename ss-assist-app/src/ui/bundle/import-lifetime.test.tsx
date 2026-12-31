// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { viewWords } from "../../../test/file-viewer";
import { openRow, pickTarget } from "../../../test/review-rows";
import { leaveWork } from "../../../test/leave-work";
import { fakeCore } from "../../../test/fake-core";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { MANIFEST, planFiles } from "../../../test/import-plan";
import type { RatingFiles, RatingResults } from "../../jobs/import/rating-files-step";
import { importChoicesStorageKey } from "../../domain/bundle/import-choices";
import { importMapStorageKey } from "../../domain/bundle/import-map";
import { App } from "../App";

// Slice 19 Task 7: how long each part of an import lives. These tests passed before the split and after it.
// Synthetic data only.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

// The rating files that the next run gives. The plan of the fixture has no rating.
const made = vi.hoisted(() => ({ files: undefined as RatingFiles | undefined, results: undefined as RatingResults | undefined }));
vi.mock("../../jobs/import/import-steps", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../jobs/import/import-steps")>();
  return {
    ...actual,
    importRuns: (input: Parameters<typeof actual.importRuns>[0]) => {
      if (made.results) input.onRatingResults?.(made.results);
      if (made.files) input.onRatingFiles?.(made.files);
      return actual.importRuns(input);
    },
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  made.files = undefined;
  made.results = undefined;
  localStorage.clear();
  sessionStorage.clear();
});

const TITLE = "Import a bundle: no proposal open";
const BUNDLE = "Bundle of Synth Home";
const REVIEW = "Mapping review: Synth Home to dev";
const CHOICES = importChoicesStorageKey(MANIFEST.bundleId, "dev");
const MAP = importMapStorageKey(MANIFEST.bundleId, "dev");

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(panel().getByRole("button", { name }));
const heading = (name: string | RegExp) => panel().queryByRole("heading", { name });
const box = (name: string | RegExp) => panel().getByRole<HTMLInputElement>("checkbox", { name });
const radio = (name: string) => panel().getByRole<HTMLInputElement>("radio", { name });
const schemeName = () => panel().getByLabelText<HTMLInputElement>("Name of the new scheme");
const earlier = () => panel().queryAllByText(/from your choice in an earlier session/).length;

// A new page of the same browser, on the same fake SchemeServe.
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
  await panel().findByRole("heading", { name: TITLE });
  return api;
}

async function load(without: readonly string[] = []) {
  const files = [...(await planFiles())].filter(([name]) => !without.includes(name));
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: files.map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" })) } });
  await panel().findByRole("heading", { name: BUNDLE });
}

async function map() {
  press("Map to dev");
  await panel().findByRole("heading", { name: REVIEW });
}

function choose() {
  fireEvent.click(openRow("Insurer Calder Re", panel()).getByRole("radio", { name: "Create from the source record" }));
  fireEvent.click(openRow("Lookup Synth Flood", panel()).getByRole("radio", { name: "Create it empty, with its columns" }));
}

const build = () => press("Build the proposal");
const leaveOutBlocked = () => fireEvent.click(panel().getAllByRole("button", { name: /^Leave out the .+ that needs? it$/ })[0]!);

async function confirm() {
  // A later batch is ready only after Assist reads the insurers of the scheme.
  await panel().findByText(/^Ready\./);
  press(/^Confirm \d+ steps on dev$/);
  await panel().findByRole("list", { name: "Result" }, { timeout: 15000 });
}

async function leaveAndReturn() {
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  leaveWork();
  await waitFor(() => expect(screen.queryByRole("heading", { name: TITLE })).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Import a bundle" }));
  await panel().findByRole("heading", { name: TITLE });
}

it("drops the bundle, the review, and the proposal when the panel closes, and takes the choices and the edits back from browser storage", async () => {
  const core = fakeCore();
  await openPage(core);
  await load();
  await map();
  choose();
  build();
  leaveOutBlocked();
  fireEvent.change(schemeName(), { target: { value: "Synth Kept" } });
  expect(earlier()).toBe(0);

  await leaveAndReturn();
  expect(heading(BUNDLE)).toBeNull();
  await load();
  expect(heading(REVIEW)).toBeNull();
  await map();
  expect(openRow("Insurer Calder Re", panel()).getByRole("button", { name: "Undo" })).toBeTruthy();
  expect(heading(/^Import proposal/)).toBeNull();
  build();
  expect(schemeName().value).toBe("Synth Kept");
  expect(panel().getByRole("list", { name: "Units left out" })).toBeTruthy();
  // The same page: the person left the unit out in this session.
  expect(earlier()).toBe(0);

  // A new page: the unit is now from an earlier session.
  cleanup();
  await openPage(core);
  await load();
  await map();
  build();
  expect(schemeName().value).toBe("Synth Kept");
  expect(earlier()).toBe(2);
  expect(core.posts).toEqual([]);
}, 30000);

it("drops the proposal on a new map, and keeps the edits", async () => {
  await openPage(fakeCore());
  await load();
  await map();
  build();
  fireEvent.change(schemeName(), { target: { value: "Synth Kept" } });
  // The bundle is a finished step, so it is one line now.
  press(`Show ${BUNDLE}`);
  press("Map to dev");
  await waitFor(() => expect(heading(/^Import proposal/)).toBeNull());
  await panel().findByRole("heading", { name: REVIEW });
  expect(heading(/^Import proposal/)).toBeNull();
  build();
  expect(schemeName().value).toBe("Synth Kept");
}, 30000);

it("resets the target and the choice of the loaded batches on each load, and when the panel closes", async () => {
  await openPage(fakeCore());
  const without = ["rules-2.json"];
  const choosePanel = () => {
    fireEvent.click(radio("An existing scheme"));
    fireEvent.click(box("Import only these batches"));
    expect([radio("An existing scheme").checked, box("Import only these batches").checked]).toEqual([true, true]);
  };
  const expectFirst = () => expect([radio("A new scheme").checked, box("Import only these batches").checked]).toEqual([true, false]);
  await load(without);
  choosePanel();
  // The heading of the last bundle goes while Assist checks the files, so the wait of load() is for the new bundle.
  await load(without);
  await waitFor(expectFirst);
  choosePanel();
  await leaveAndReturn();
  await load(without);
  expectFirst();
}, 30000);

it("keeps the result while the panel is open, continues from the import map after it closes, and drops the kept choices at the end", async () => {
  let stop = true;
  const core = fakeCore((method, path) => (stop && method === "POST" && path === "/endorsements/" ? json(500, {}) : undefined));
  await openPage(core);
  await load();
  await map();
  choose();
  // With each unit in the import, the second run completes it.
  pickTarget("Insurer 12", "Insurer on dev for Insurer 12", "1007", panel());
  build();
  await confirm();
  const made = core.posts.map(({ path }) => path);
  expect(made).toContain("/schemes/");
  expect(localStorage.getItem(MAP)).not.toBeNull();
  expect(localStorage.getItem(CHOICES)).not.toBeNull();
  // An edit after the run does not drop the result.
  fireEvent.click(box(/^Publish the saved question set/));
  expect(panel().getByRole("list", { name: "Result" })).toBeTruthy();
  fireEvent.click(box(/^Publish the saved question set/));

  await leaveAndReturn();
  await load();
  expect(within(panel().getByRole("region", { name: "Import map" })).getByRole("button", { name: "Download the import map" })).toBeTruthy();
  expect((await viewWords("View the import map")).name).toMatch(/\.json$/);
  await map();
  build();
  expect(panel().queryByRole("list", { name: "Result" })).toBeNull();
  expect(panel().getByText(/^An import map of an earlier run of this bundle is in this browser/)).toBeTruthy();
  stop = false;
  await confirm();
  await waitFor(() => expect(localStorage.getItem(CHOICES)).toBeNull());
  expect(core.posts.filter(({ path }) => path === "/schemes/")).toHaveLength(1);
  expect(localStorage.getItem(MAP)).not.toBeNull();
  expect(heading(REVIEW)).toBeTruthy();
}, 60000);

const question = () => screen.queryByRole("alertdialog");
const title = () => question() && within(question()!).getByRole("heading").textContent;
const pressBar = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

// The rating files of one run, with synthetic bytes.
function ratingFiles(...names: string[]): RatingFiles {
  const parts = names.map((fileName) => ({
    key: fileName,
    entry: { fileName, schemeId: 1, insurerId: 2, riskGroupId: 0, recordType: "Renewal", effectiveFromDate: null, effectiveToDate: null, insurerName: null, riskGroupName: null },
    bytes: new TextEncoder().encode(fileName),
  }));
  return { name: "rating-files.zip", bytes: new Uint8Array([1]), files: names.length, parts };
}

async function readyToRun(core: ReturnType<typeof fakeCore>) {
  await openPage(core);
  await load();
  await map();
  choose();
  fireEvent.change(panel().getByRole("combobox", { name: "Insurer on dev for Insurer 12" }), { target: { value: "1007" } });
  build();
}

it("asks before a finished import goes with rating files that the person did not download, on each way out", async () => {
  made.files = ratingFiles("a.csv", "b.csv");
  Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => undefined });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  await readyToRun(fakeCore());
  await confirm();
  await waitFor(() => expect(localStorage.getItem(CHOICES)).toBeNull());
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(false));
  for (const name of ["Start", "Usage", "Sanitise data"]) {
    pressBar(name);
    expect(title()).toBe("You have 2 rating files that you did not download. Leave them?");
    expect(question()!.textContent).toMatch(/This page has the only copy of the files\./);
    pressBar("Stay here");
  }
  press("Close this import");
  expect(title()).toMatch(/and 2 rating files that you did not download\. Close this import\?$/);
  pressBar("Stay here");
  press("Download the rating files");
  press("Close this import");
  expect(title()).not.toMatch(/rating files/);
  pressBar("Stay here");
  pressBar("Start");
  expect(question()).toBeNull();
  expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
}, 60000);

it("does not ask for Open or find during a run, because the import stays", async () => {
  const wait = deferred<void>();
  let holds = false;
  const core = fakeCore();
  const real = core.fake.fetch;
  core.fake.fetch = async (url, init) => {
    if (holds && init?.method === "POST") await wait.promise;
    return real(url, init);
  };
  await readyToRun(core);
  await panel().findByText(/^Ready\./);
  holds = true;
  press(/^Confirm \d+ steps on dev$/);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true));
  pressBar("Open or find");
  expect(question()).toBeNull();
  expect(screen.getByLabelText("Scheme name or id")).toBeTruthy();
  expect(heading(BUNDLE)).toBeTruthy();
  wait.resolve();
  await panel().findByRole("list", { name: "Result" }, { timeout: 15000 });
}, 60000);

it("keeps the rating files of the first Confirm when a second Confirm gives more, and starts again after a download", async () => {
  const saved: Blob[] = [];
  Object.assign(URL, { createObjectURL: (blob: Blob) => `blob:${saved.push(blob)}`, revokeObjectURL: () => undefined });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  made.files = ratingFiles("a.csv", "b.csv");
  await readyToRun(fakeCore());
  await confirm();
  let runs = 1;
  const again = async () => {
    // A complete run gives Confirm back only after an edit.
    fireEvent.change(schemeName(), { target: { value: `Synth Home ${(runs += 1)}` } });
    press(/^Confirm \d+ steps on dev$/);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(false), { timeout: 15000 });
  };
  made.files = ratingFiles("c.csv");
  await again();
  pressBar("Start");
  expect(title()).toMatch(/ 3 rating files that you did not download\. Leave them\?$/);
  pressBar("Stay here");
  // A run with no rating file keeps them too.
  made.files = undefined;
  await again();
  press("Download the rating files");
  const zip = await new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(saved.at(-1)!);
  });
  expect(Object.keys(unzipSync(new Uint8Array(zip)))).toHaveLength(4);
  // The person has the files, so the next run starts a new zip.
  made.files = ratingFiles("d.csv");
  await again();
  pressBar("Start");
  expect(title()).toMatch(/ 1 rating file that you did not download\./);
  pressBar("Stay here");
}, 60000);

it("asks before a new bundle closes the result of an import and its rating files", async () => {
  made.files = ratingFiles("a.csv");
  await readyToRun(fakeCore());
  await confirm();
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(false));
  const files = [...(await planFiles())].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));
  const loadAgain = () => fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files } });
  // The section folds when a bundle is loaded.
  fireEvent.click(panel().getByRole("button", { name: "Show Load another bundle, or an import map" }));
  const chooser = panel().getByRole("button", { name: "Choose a file" });
  chooser.focus();
  loadAgain();
  expect(title()).toMatch(/ and 1 rating file that you did not download\. Load a bundle\?$/);
  pressBar("Stay here");
  expect(document.activeElement).toBe(chooser);
  expect(panel().getByRole("list", { name: "Result" })).toBeTruthy();
  loadAgain();
  leaveWork();
  await waitFor(() => expect(panel().queryByRole("list", { name: "Result" })).toBeNull());
  await panel().findByRole("heading", { name: BUNDLE });
  // The question comes one time. The result does not show now, and the files of the same bundle stay until the next run.
  loadAgain();
  expect(question()).toBeNull();
  await panel().findByRole("heading", { name: BUNDLE });
  pressBar("Start");
  expect(title()).toBe("You have 1 rating file that you did not download. Leave it?");
}, 60000);

const idle = () => waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(false), { timeout: 15000 });
const canDownload = () => {
  Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => undefined });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
};
const bundleFiles = async () => [...(await planFiles())].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));

it("does not ask before a new bundle after the person downloaded the result and the rating files", async () => {
  canDownload();
  made.files = ratingFiles("a.csv");
  await readyToRun(fakeCore());
  await confirm();
  await idle();
  press("Download the result");
  press("Download the rating files");
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  expect(question()).toBeNull();
  await waitFor(() => expect(panel().queryByRole("list", { name: "Result" })).toBeNull());
}, 60000);

it("drops the rating file of a rating that a later Confirm posts, also when that run gives no file", async () => {
  made.files = ratingFiles("a.csv", "b.csv");
  await readyToRun(fakeCore());
  await confirm();
  await idle();
  made.files = undefined;
  made.results = { accepted: new Set(["a.csv"]), unsure: new Set() };
  fireEvent.change(schemeName(), { target: { value: "Synth Other" } });
  press(/^Confirm \d+ steps on dev$/);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true));
  await idle();
  pressBar("Start");
  expect(title()).toMatch(/ 1 rating file that you did not download\./);
}, 60000);

it("shows and counts the rating files after a refused run, and names them before a new import map", async () => {
  made.files = ratingFiles("a.csv", "b.csv");
  await readyToRun(fakeCore());
  await confirm();
  await idle();
  made.files = undefined;
  localStorage.setItem(`assist.import-run.dev.${MANIFEST.bundleId}`, JSON.stringify({ at: Date.now(), id: "other" }));
  fireEvent.change(schemeName(), { target: { value: "Synth Other" } });
  press(/^Confirm \d+ steps on dev$/);
  await panel().findByText(/^Another tab of this browser runs this import/);
  await idle();
  expect(panel().getByRole("button", { name: "Download the rating files" })).toBeTruthy();
  pressBar("Start");
  expect(title()).toMatch(/2 rating files that you did not download\. Leave them\?$/);
  pressBar("Stay here");
  press("Start a new import map");
  expect(panel().getByText(/A new import map also drops the 2 rating files that you did not download\./)).toBeTruthy();
}, 60000);

it("asks before a new bundle when browser storage refused the choices", async () => {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.includes("import")) throw new Error("full");
    real.call(this, key, value);
  });
  await readyToRun(fakeCore());
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  expect(title()).toMatch(/^You have an import with \d+ choices\. Load a bundle\?$/);
  pressBar("Stay here");
}, 60000);

it("names the rating files before a new import map also when the scheme of the map is gone", async () => {
  made.files = ratingFiles("a.csv");
  const core = fakeCore();
  const real = core.fake.fetch;
  let isGone = false;
  core.fake.fetch = async (url, init) => (isGone && /\/schemes\/\d+$/.test(new URL(url).pathname) ? json(404, {}) : real(url, init));
  await readyToRun(core);
  await confirm();
  await idle();
  isGone = true;
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  leaveWork();
  await panel().findByRole("heading", { name: BUNDLE });
  await map();
  build();
  // The alert of the gone scheme has the one button for a new import map.
  await waitFor(() => expect(within(panel().getByRole("alert").closest("div")!).getByRole("button", { name: "Start a new import map" })).toBeTruthy());
  press("Start a new import map");
  expect(panel().getByText(/A new import map also drops the 1 rating file that you did not download\./)).toBeTruthy();
}, 60000);

it("asks one time before a new bundle drops rating files that a second map took out of view", async () => {
  made.files = ratingFiles("a.csv");
  await readyToRun(fakeCore());
  await confirm();
  await idle();
  press(`Show ${BUNDLE}`);
  await map();
  expect(panel().queryByRole("list", { name: "Result" })).toBeNull();
  const loadAgain = async () => fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  await loadAgain();
  expect(title()).toBe("You have 1 rating file that you did not download. Load a bundle?");
  leaveWork();
  await panel().findByRole("heading", { name: BUNDLE });
  await loadAgain();
  expect(question()).toBeNull();
}, 60000);

it("shows the state and the count of each step while the import runs, from the results of the steps", async () => {
  const wait = deferred<Response>();
  let rules = 0;
  const core = fakeCore((method, path) => (method === "POST" && path === "/rules/" && (rules += 1) === 2 ? (wait.promise as unknown as Response) : undefined));
  await readyToRun(core);
  await panel().findByText(/^Ready\./);
  press(/^Confirm \d+ steps on dev$/);
  await waitFor(() => expect(rules).toBe(2), { timeout: 15000 });
  const rows = () => within(panel().getByRole("list", { name: "Progress of the steps" })).getAllByRole("listitem").map(({ textContent }) => textContent ?? "");
  await waitFor(() => expect(rows().find((text) => /Running$/.test(text))).toMatch(/1 of \d+Running$/));
  expect(rows()[0]).toMatch(/Done$/);
  const percent = Number(panel().getByRole("progressbar").getAttribute("aria-valuenow"));
  expect(percent).toBeGreaterThan(0);
  expect(percent).toBeLessThan(100);
  wait.resolve(json(500, {}));
  const last = await panel().findByRole("listitem", { name: /^Result of step 10$/ }, { timeout: 15000 });
  expect(within(last).queryByText("Done")).toBeNull();
}, 60000);

// Slice 19 Task 9, review.
const confirmButton = () => panel().queryByRole<HTMLButtonElement>("button", { name: /^Confirm \d+ steps? on dev$/ });

// The files of the bundle under another bundle id.
async function otherBundle(id: string): Promise<File[]> {
  const { createHash } = await import("node:crypto");
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const files = [...(await planFiles())].map(([name, bytes]) => [name, bytes, new TextEncoder().encode(new TextDecoder().decode(bytes).replaceAll(MANIFEST.bundleId, id))] as const);
  return files.map(([name, , changed]) => {
    const text = files.reduce((all, [, before, after]) => all.replaceAll(hash(before), hash(after)), new TextDecoder().decode(changed));
    return new File([name === "manifest.json" ? text : changed.slice()], name, { type: "application/json" });
  });
}

it("shows Confirmed in place of the button after a complete run, and gives the button back beside a later batch", async () => {
  await openPage(fakeCore());
  await load(["rules-2.json"]);
  await map();
  choose();
  fireEvent.click(box("Import only these batches"));
  build();
  while (panel().queryAllByRole("button", { name: /^Leave out the .+ that needs? it$/ }).length > 0) leaveOutBlocked();
  await confirm();
  await idle();
  expect(panel().getByText(/^Confirmed on dev\. \d+ of \d+ steps were included\.$/)).toBeTruthy();
  expect(confirmButton()).toBeNull();
  const result = panel().getByRole("list", { name: "Result" }).textContent;

  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  if (question()) leaveWork();
  await waitFor(() => expect(panel().queryByRole("list", { name: "Result" })).toBeNull());
  await panel().findByRole("heading", { name: BUNDLE });
  await map();
  build();
  while (panel().queryAllByRole("button", { name: /^Leave out the .+ that needs? it$/ }).length > 0) leaveOutBlocked();
  await panel().findByText(/^Ready/);
  expect(confirmButton()?.disabled).toBe(false);
  expect(panel().getByRole("list", { name: "Result" }).textContent).toBe(result);
  expect(panel().getByText("This is the result of the last run. The proposal above changed after it.")).toBeTruthy();
  expect(panel().getByText("the exact thing to sign off")).toBeTruthy();
}, 60000);

it("names the bundle of an old result and of its rating files under the proposal of another bundle", async () => {
  made.files = ratingFiles("a.csv");
  await readyToRun(fakeCore());
  await confirm();
  await idle();
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await otherBundle("b-plan-2") } });
  leaveWork();
  await waitFor(() => expect(panel().queryByRole("list", { name: "Result" })).toBeNull());
  await panel().findByRole("heading", { name: BUNDLE });
  await map();
  build();
  expect(panel().getByText(/^This is the result of the last run, for the bundle of Synth Home \(b-plan-1\)\. The proposal above is for another bundle\.$/)).toBeTruthy();
  expect(panel().getByText("These files are of the bundle of Synth Home (b-plan-1), not of the proposal above.")).toBeTruthy();
  expect(panel().queryByText(/changed after it/)).toBeNull();
}, 60000);

it("still asks about rating files after a load during a run, which had no question", async () => {
  made.files = ratingFiles("a.csv");
  const wait = deferred<void>();
  let holds = false;
  const core = fakeCore();
  const real = core.fake.fetch;
  core.fake.fetch = async (url, init) => {
    if (holds) await wait.promise;
    return real(url, init);
  };
  await readyToRun(core);
  await confirm();
  await idle();
  made.files = undefined;
  fireEvent.change(schemeName(), { target: { value: "Synth Other" } });
  holds = true;
  press(/^Confirm \d+ steps on dev$/);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true));
  const loadAgain = async () => fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files: await bundleFiles() } });
  await loadAgain();
  expect(question()).toBeNull();
  wait.resolve();
  await idle();
  await panel().findByRole("heading", { name: BUNDLE });
  await map();
  await loadAgain();
  expect(title()).toMatch(/1 rating file that you did not download/);
}, 60000);

it("moves the focus to the ready line after the last open item is resolved", async () => {
  await openPage(fakeCore());
  await load();
  await map();
  choose();
  build();
  const items = () => panel().queryAllByRole("button", { name: /^Leave out the .+ that needs? it$/ });
  expect(items().length).toBeGreaterThan(0);
  while (items().length > 0) {
    const [button] = items();
    button!.focus();
    fireEvent.click(button!);
    expect(document.activeElement).not.toBe(document.body);
  }
  expect(document.activeElement?.textContent).toMatch(/^Ready/);
}, 60000);
