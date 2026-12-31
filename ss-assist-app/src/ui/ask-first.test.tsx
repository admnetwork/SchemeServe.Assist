// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../test/dialog";
import { openRow } from "../../test/review-rows";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeCore } from "../../test/fake-core";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { foundRecord } from "../../test/find-answers";
import { planFiles } from "../../test/import-plan";
import { App } from "./App";

// Slice 19 Task 24: a click that drops work in progress asks first, through the whole page. Synthetic data only.

vi.mock("../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const IMPORT_TITLE = "Import a bundle: no proposal open";
const FIRST_PAGE = "What must happen?";
const STAY = "Stay here";
const SCHEMES = [
  { schemeId: 55, masterAccountId: 7, name: "Synthetic shop" },
  { schemeId: 56, masterAccountId: 7, name: "Synthetic cafe" },
];
const page = (items: unknown[]) => ({ skip: 0, size: 100, totalItemCount: items.length, items });

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const heading = (name: string | RegExp) => screen.queryByRole("heading", { name });
const question = () => screen.queryByRole("alertdialog");
const title = () => question() && within(question()!).getByRole("heading").textContent;

// A person who presses a button also gives it the focus.
function press(name: string | RegExp) {
  const control = button(name);
  control.focus();
  fireEvent.click(control);
  return control;
}

async function start() {
  const core = fakeCore();
  const set = { ...(JSON.parse(validRaw) as Record<string, unknown>) };
  const api = fakeFetch((url, init) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 });
    if (url.startsWith("/")) return json(404, {});
    const { pathname } = new URL(url);
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname === "/schemes/") return json(200, page(SCHEMES));
    const scheme = SCHEMES.find(({ schemeId }) => pathname === `/schemes/${schemeId}`);
    if (scheme) return json(200, scheme);
    if (pathname === "/cases/caserecords/") return json(200, page([foundRecord(9001, 501, { schemeId: 55 }), foundRecord(9002, 502, { schemeId: 56 })].filter(({ caseId }) => url.includes(`Cases=${caseId}&`))));
    const read = /^\/questionsets\/scheme\/(\d+)\//.exec(pathname);
    if (read) return json(200, { ...set, schemeId: Number(read[1]) });
    return core.fake.fetch(url, init);
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ AccessGroup: "AdmSuperUsers" })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function openImport() {
  press("Import a bundle");
  await panel().findByRole("heading", { name: IMPORT_TITLE });
  const files = [...(await planFiles())].map(([name, bytes]) => new File([bytes.slice()], name, { type: "application/json" }));
  fireEvent.change(panel().getByLabelText("Bundle files"), { target: { files } });
  await panel().findByRole("heading", { name: "Bundle of Synth Home" });
  press("Map to dev");
  await panel().findByRole("heading", { name: "Mapping review: Synth Home to dev" });
}

function chooseTwo() {
  fireEvent.click(openRow("Insurer Calder Re", panel()).getByRole("radio", { name: "Create from the source record" }));
  fireEvent.click(openRow("Lookup Synth Flood", panel()).getByRole("radio", { name: "Create it empty, with its columns" }));
}

async function pickScheme(name: string, id: number) {
  if (button("Open or find").getAttribute("aria-expanded") !== "true") press("Open or find");
  fireEvent.change(await screen.findByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  // The export panel below has such a control too.
  fireEvent.click(within(screen.getByRole("dialog", { name: "Open or find" })).getByRole("radio", { name: "Saved" }));
  press("Find");
  await screen.findByRole("button", { name: `Open ${name}, id ${id}` });
  press(`Open ${name}, id ${id}`);
}

async function openScheme() {
  await pickScheme("Synthetic shop", 55);
  await screen.findByRole("heading", { name: "Proposal 1: Open Synthetic shop" });
  await waitFor(() => expect(button("Export").disabled).toBe(false));
}

// A text that the person typed and did not use.
async function typeSubmission() {
  press("Add a submission");
  press("Paste text");
  fireEvent.change(panel().getByRole("textbox"), { target: { value: "Synthetic words" } });
}
const typed = () => screen.queryByDisplayValue("Synthetic words");

async function changeExport() {
  press("Export");
  await panel().findByRole("heading", { name: "Export Synthetic shop" });
  fireEvent.click(panel().getByRole("checkbox", { name: "Rules" }));
}

describe("an import with choices", () => {
  it.each([
    ["Start", () => press("Start"), () => screen.findByRole("heading", { name: FIRST_PAGE })],
    ["the product name", () => press("SchemeServe Assist"), () => screen.findByRole("heading", { name: FIRST_PAGE })],
    ["Sanitise data", () => press("Sanitise data"), () => panel().findByRole("heading", { name: "Sanitise data" })],
    ["Usage", () => press("Usage"), () => panel().findByRole("heading", { level: 1, name: "Usage" })],
  ])("%s asks, stays with each choice, and leaves only on the second button", async (_name, use, shown) => {
    await start();
    await openImport();
    chooseTwo();
    const control = use();
    expect(title()).toBe("You have an import with 2 choices. Leave it?");
    expect(within(question()!).getByText(/This browser keeps your mapping choices/)).toBeTruthy();
    expect(document.activeElement).toBe(button(STAY));
    press(STAY);
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(control);
    expect(openRow("Insurer Calder Re", panel()).getByRole("button", { name: "Undo" })).toBeTruthy();
    use();
    press("Yes, leave it");
    expect(await shown()).toBeTruthy();
    expect(question()).toBeNull();
    expect(heading(IMPORT_TITLE)).toBeNull();
  }, 30000);

  it("keeps the choices in this browser, as the question says", async () => {
    await start();
    await openImport();
    chooseTwo();
    press("Start");
    press("Yes, leave it");
    await screen.findByRole("heading", { name: FIRST_PAGE });
    await openImport();
    expect(openRow("Insurer Calder Re", panel()).getByRole("button", { name: "Undo" })).toBeTruthy();
  }, 30000);

  it("asks about an open build only when the click closes it, and not for the panel that shows", async () => {
    await start();
    await openImport();
    chooseTwo();
    press("Import a bundle");
    expect(question()).toBeNull();
    expect(heading(IMPORT_TITLE)).toBeTruthy();
  }, 30000);

  it("does not ask when the person made no choice", async () => {
    await start();
    await openImport();
    press("Start");
    expect(question()).toBeNull();
    expect(await screen.findByRole("heading", { name: FIRST_PAGE })).toBeTruthy();
  }, 30000);

  it("asks one time for Close, and gives the focus back", async () => {
    await start();
    await openImport();
    chooseTwo();
    const close = press("Close this import");
    expect(title()).toBe("You have an import with 2 choices. Close this import?");
    press(STAY);
    expect(document.activeElement).toBe(close);
    press("Close this import");
    press("Yes, close this import");
    expect(question()).toBeNull();
    expect(heading("Bundle of Synth Home")).toBeNull();
    expect(document.activeElement).toBe(heading(IMPORT_TITLE));
  }, 30000);
});

describe("the question", () => {
  it("is modal: Escape stays, Tab stays in the box, and the page behind is inert", async () => {
    await start();
    await openImport();
    chooseTwo();
    const control = press("Start");
    const box = question()!;
    expect(box.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(box.getAttribute("aria-labelledby")!)!.textContent).toBe(title());
    expect(document.getElementById(box.getAttribute("aria-describedby")!)!.textContent).toMatch(/The bundle closes/);
    expect(control.closest("[inert]")).not.toBeNull();
    const focused = () => document.activeElement?.textContent;
    const seen = [focused()];
    for (const shiftKey of [false, false, true]) {
      fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });
      seen.push(focused());
    }
    expect(seen).toEqual([STAY, "Yes, leave it", STAY, "Yes, leave it"]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(question()).toBeNull();
    expect(control.closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(control);
    expect(heading(IMPORT_TITLE)).toBeTruthy();
  }, 30000);
});

describe("an open scheme", () => {
  it.each(["Compare versions", "Export", "Make answer sets", "Product specification", "Export tables", "Load endorsements", "Start", "Published", "Sanitise data"])("%s asks before it drops a typed text", async (name) => {
    await start();
    await openScheme();
    await typeSubmission();
    const control = press(name);
    expect(title()).toBe("You have a text that you did not submit. Leave it?");
    press(STAY);
    expect(document.activeElement).toBe(control);
    expect(typed()).toBeTruthy();
    press(name);
    press("Yes, leave it");
    await waitFor(() => expect(typed()).toBeNull());
  });

  it("asks for a pick in History, and gives the focus back to History", async () => {
    await start();
    await openScheme();
    await typeSubmission();
    press("History, 1 proposal");
    press(/^Proposal 1/);
    expect(title()).toBe("You have a text that you did not submit. Leave it?");
    press(STAY);
    expect(document.activeElement).toBe(button("History, 1 proposal"));
    press("History, 1 proposal");
    press(/^Proposal 1/);
    press("Yes, leave it");
    expect(await screen.findByRole("heading", { name: "Proposal 1: Open Synthetic shop" })).toBeTruthy();
  });

  // Nic, 2026-12-30: no question for work that a few seconds make again.
  // Slice 19 Task 26.
  it("asks before it drops an edited rating file of an export", async () => {
    await start();
    await openScheme();
    await changeExport();
    fireEvent.change(panel().getByLabelText("Rating CSV files (optional)"), { target: { files: [new File(["A,B\n1,2"], "synth.csv", { type: "text/csv" })] } });
    fireEvent.click(await panel().findByRole("button", { name: "View" }));
    const viewer = within(await screen.findByRole("dialog", { name: "synth.csv" }));
    fireEvent.change(viewer.getByDisplayValue("2"), { target: { value: "3" } });
    fireEvent.click(viewer.getByRole("button", { name: "Use edits" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press("Start");
    expect(title()).toBe("You have 1 rating file that you edited. Leave it?");
  });

  it("does not ask for changed choices of an export, or for the panel that shows", async () => {
    await start();
    await openScheme();
    await changeExport();
    press("Export");
    expect(question()).toBeNull();
    press("Add a submission");
    expect(question()).toBeNull();
    await waitFor(() => expect(heading("Export Synthetic shop")).toBeNull());
  });

  it("does not ask for a file in Sanitise data before a search", async () => {
    await start();
    await openScheme();
    press("Sanitise data");
    fireEvent.change(await panel().findByLabelText("Document file"), { target: { files: [new File(["Synthetic words"], "words.txt", { type: "text/plain" })] } });
    await panel().findByRole("button", { name: "Remove the document" });
    press("Export");
    expect(question()).toBeNull();
    await panel().findByRole("heading", { name: "Export Synthetic shop" });
  });

  it("does not ask for Sanitise data while its panel shows, and asks when another panel closes it", async () => {
    await start();
    await openScheme();
    press("Sanitise data");
    fireEvent.change(await panel().findByLabelText("Text of the document"), { target: { value: "Synthetic words" } });
    press("Sanitise data");
    expect(question()).toBeNull();
    press("Export");
    expect(title()).toBe("You have a document in Sanitise data. Leave it?");
  });

  it("asks about a pasted text when the panel closes", async () => {
    await start();
    await openScheme();
    press("Add a submission");
    press("Paste text");
    fireEvent.change(panel().getByRole("textbox"), { target: { value: "Synthetic words" } });
    press("Export");
    expect(title()).toBe("You have a text that you did not submit. Leave it?");
    press(STAY);
    expect(panel().getByRole<HTMLTextAreaElement>("textbox").value).toBe("Synthetic words");
  });

  // The submission stays in the page while another panel shows, so only another scheme drops it.
  it("asks about a submission only when another scheme opens", async () => {
    await start();
    await openScheme();
    press("Add a submission");
    press("Paste text");
    fireEvent.change(panel().getByRole("textbox"), { target: { value: "Synthetic words" } });
    press("Use this text");
    await panel().findByRole("button", { name: "Remove the submission" });
    press("Export");
    expect(question()).toBeNull();
    await pickScheme("Synthetic cafe", 56);
    expect(title()).toBe("You have a submission. Leave it?");
    press(STAY);
    expect(screen.getByRole("group", { name: "Open scheme" }).textContent).toContain("Synthetic shop");
    await pickScheme("Synthetic cafe", 56);
    press("Yes, leave it");
    expect(await screen.findByRole("heading", { name: /Open Synthetic cafe/ })).toBeTruthy();
    press("Add a submission");
    expect(panel().queryByRole("button", { name: "Remove the submission" })).toBeNull();
  });

  it("does not ask twice for one click when two kinds of work go", async () => {
    await start();
    await openScheme();
    await typeSubmission();
    press("Use this text");
    await panel().findByRole("button", { name: "Remove the submission" });
    press("Sanitise data");
    fireEvent.change(await panel().findByLabelText("Text of the document"), { target: { value: "Synthetic words" } });
    await waitFor(() => expect(button("Start").disabled).toBe(false));
    press("Start");
    expect(title()).toBe("You have a document in Sanitise data and a submission. Leave them?");
    press("Yes, leave them");
    expect(question()).toBeNull();
    expect(await act(() => screen.findByRole("heading", { name: FIRST_PAGE }))).toBeTruthy();
  });
});

// Slice 19 Task 30: the search covers the page. So the open and the close of it lose nothing, and only a pick asks.
describe("the search over the page", () => {
  const search = () => screen.queryByRole("dialog", { name: "Open or find" });
  const inertPart = () => document.querySelector("[inert]");

  async function findCaseRow(caseId: number) {
    fireEvent.change(screen.getByLabelText("Case id"), { target: { value: String(caseId) } });
    press("Find");
    await screen.findByRole("button", { name: new RegExp(`\\bcase ${caseId}\\b`) });
  }

  it("keeps the panel and the conversation below as they were, and gives the focus back", async () => {
    await start();
    await openScheme();
    await typeSubmission();
    const control = press("Open or find");
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Client name"));
    expect(inertPart()?.contains(typed())).toBe(true);
    expect(inertPart()?.contains(screen.getByRole("log", { name: "Messages" }))).toBe(true);
    expect(inertPart()?.contains(search())).toBe(false);
    fireEvent.keyDown(screen.getByLabelText("Client name"), { key: "Escape" });
    expect(search()).toBeNull();
    expect(inertPart()).toBeNull();
    expect(typed()).toBeTruthy();
    expect(document.activeElement).toBe(control);
  });

  it.each([
    ["a scheme", async () => pickScheme("Synthetic cafe", 56), /^Open Synthetic cafe/],
    ["a case", async () => findCaseRow(501).then(() => press(/\bcase 501\b/)), /\bcase 501\b/],
    ["a case of another scheme", async () => findCaseRow(502).then(() => press(/\bcase 502\b/)), /\bcase 502\b/],
    ["the case list", async () => press("List the cases of this scheme"), "List the cases of this scheme"],
  ])("asks one time before %s drops a typed text, and goes back to the result", async (_name, pick, control) => {
    await start();
    await openScheme();
    await typeSubmission();
    press("Open or find");
    await pick();
    expect(title()).toBe("You have a text that you did not submit. Leave it?");
    press(STAY);
    expect(search()).toBeTruthy();
    expect(document.activeElement).toBe(button(control));
    expect(typed()).toBeTruthy();
    press(control);
    press("Yes, leave it");
    await waitFor(() => expect(typed()).toBeNull());
    expect(search()).toBeNull();
    expect(question()).toBeNull();
  });

  it("closes when a button of the subject bar shows another panel", async () => {
    await start();
    await openScheme();
    press("Open or find");
    press("Compare versions");
    expect(search()).toBeNull();
    expect(inertPart()).toBeNull();
  });

  it("shows the results again after a close", async () => {
    await start();
    press("Open or find");
    await findCaseRow(501);
    press("Close");
    press("Open or find");
    expect(button(/\bcase 501\b/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Case id").value).toBe("501");
  });
});
