// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewWords } from "../../../test/file-viewer";
import { leaveWork } from "../../../test/leave-work";
import { boundSession } from "../../../test/bound-session";
import { rawRule } from "../../../test/chat-reads";
import { deferred, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { notesLookup } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, threeDocuments, threeEndorsements, threeNotes, threeReads, threeRules, threeSet } from "../../../test/three-insurers";
import { columnBack, sheetsOf } from "../../../test/xlsx-cells";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import * as writer from "../../domain/office/xlsx-write";
import * as check from "../../domain/scheme-doc/other-insurer-check";
import { pageWork } from "../synthetic/page-work";
import { INSURER_TEXT } from "./InsurerPart";
import { SPEC_TEXT } from "./SpecificationPanel";
import { SPEC_ERROR } from "./useSpecification";
import { TABLES_TEXT, TablesPanel, type TablesPanelProps } from "./TablesPanel";

// The panel "Export tables" (slice 13 Task 46), with a fake SchemeServe. Each test reads the finished file. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});
vi.mock("../../domain/scheme-doc/other-insurer-check", { spy: true });
vi.mock("../../domain/office/xlsx-write", { spy: true });

function server(rules: unknown[] = threeRules(), extra: Record<string, FetchHandler> = {}) {
  const { rows } = notesLookup(...threeNotes()).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  const { ratingRecords, ratings } = threeReads();
  const list = (items: unknown[]) => json(200, { totalItemCount: items.length, items });
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (extra[pathname]) return extra[pathname](url, init);
    if (pathname.startsWith("/questionsets/")) return json(200, threeSet());
    if (pathname === "/rules/") return json(200, rules);
    if (pathname === "/insurers/") return list([FABRIKANT, MUTUAL, QUILLON]);
    if (pathname === "/endorsements/") return list(threeEndorsements());
    if (pathname === "/documenttemplates/") return list(threeDocuments());
    if (pathname === "/ratings/") return list([{ schemeId: 40001, recordTypes: { FirstPremium: { main: ratings.ok ? ratings.data : [], riskGroups: {} } } }]);
    const rating = ratingRecords.get(Number(/^\/ratings\/(\d+)$/.exec(pathname)?.[1]));
    if (rating?.ok) return json(200, rating.data);
    if (pathname.startsWith("/riskgroups/")) return json(200, []);
    if (pathname.startsWith("/datalookups/")) return notes.handler(url, init);
    return json(404, {});
  });
}
const withReason = (Reason: string) => [...threeRules(), rawRule(5120, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }])];

const files: { name: string; blob: Blob }[] = [];
let last: Blob | undefined;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  files.length = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => ((last = blob), "blob:assist/1"));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (last) files.push({ name: this.download, blob: last });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
const button = () => screen.getByRole("button", { name: TABLES_TEXT.download }) as HTMLButtonElement;
const tick = () => {
  const looked = screen.queryByRole("checkbox", { name: INSURER_TEXT.looked }) as HTMLInputElement | null;
  if (looked && !looked.checked) fireEvent.click(looked);
};
async function open(api = server(), over: Partial<TablesPanelProps> = {}) {
  const props: TablesPanelProps = { session: boundSession(), fetch: api.fetch, onSessionEnded: vi.fn(), scheme: { schemeId: 40001, name: "Synthetic shops", version: "saved" }, ...over };
  const view = render(<TablesPanel {...props} />);
  press(SPEC_TEXT.read);
  await screen.findByRole("button", { name: TABLES_TEXT.download }, { timeout: 5_000 });
  return { api, again: (next: Partial<TablesPanelProps>) => view.rerender(<TablesPanel {...props} {...next} />) };
}
async function openFor(rules?: unknown[]) {
  await open(server(rules));
  choose(TABLES_TEXT.readers.insurer);
  fireEvent.change(screen.getByLabelText(INSURER_TEXT.insurer), { target: { value: String(MUTUAL.insurerId) } });
}
async function download() {
  const before = files.length;
  fireEvent.click(button());
  await waitFor(() => expect(files).toHaveLength(before + 1));
  const { name, blob } = files.at(-1)!;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { name, type: blob.type, sheets: sheetsOf(bytes), text: check.xlsxTexts(bytes).join("\n") };
}

describe("the file for all insurers", () => {
  it("has each sheet, comes from GET only, and leaves nothing in the browser", async () => {
    const { api } = await open();
    const { name, type, sheets, text } = await download();
    expect(name).toBe(`scheme-tables-internal-dev-40001-saved-${new Date().toISOString().slice(0, 10)}.xlsx`);
    expect(type).toBe(writer.XLSX_MIME);
    expect([...sheets.keys()]).toEqual(["About", "Questions", "Triggers", "Rules", "Rule parts", "Endorsements", "Notes"]);
    expect(columnBack(sheets.get("Rules")!, "Rule id")).toHaveLength(threeRules().length);
    expect(text).toContain("Alpaca");
    expect(text).toContain(AUTHOR);
    expect(api.calls.filter(({ init }) => (init.method ?? "GET") !== "GET")).toEqual([]);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(screen.getByRole("status").textContent).toBe(SPEC_TEXT.done(name));
  });

  it("has only the sheets that the person picked, and needs at least one", async () => {
    await open();
    for (const name of ["Questions", "Triggers", "Rule parts", "Endorsements", "Notes"]) fireEvent.click(box(name));
    expect([...(await download()).sheets.keys()]).toEqual(["About", "Rules"]);
    fireEvent.click(box("Rules"));
    expect(button().disabled).toBe(true);
    expect(screen.getByText(TABLES_TEXT.pickOne)).toBeTruthy();
  });

  it("shows the About sheet and the gaps on the page before the download", async () => {
    await open(server(undefined, { "/rules/": () => json(403, {}) }));
    // The line stands above the button, and in the sheet About.
    expect(screen.getAllByText("1 part was not read in full: Rules.")).toHaveLength(2);
    const about = screen.getByRole("region", { name: TABLES_TEXT.about });
    expect(about.textContent).toContain("Assist could not read the rules.");
    expect((await download()).text).toContain("Assist could not read the rules.");
  });

  it("does not come when the writer cannot write it", async () => {
    await open();
    vi.mocked(writer.writeXlsx).mockImplementationOnce(() => {
      throw new Error("Made-up error.");
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toBe(TABLES_TEXT.failed("Made-up error."));
    expect(files).toEqual([]);
  });
});

describe("a press on the download", () => {
  const pick = (insurerId: number) => fireEvent.change(screen.getByLabelText(INSURER_TEXT.insurer), { target: { value: String(insurerId) } });
  // The writer waits until the test goes on.
  function held() {
    const wait = deferred<void>();
    vi.spyOn(pageWork, "pause").mockImplementationOnce(() => wait.promise);
    return async () => {
      wait.resolve();
      await waitFor(() => expect(screen.queryByText(SPEC_TEXT.making)).toBeNull());
    };
  }

  it("gives one file for two fast clicks", async () => {
    await open();
    fireEvent.click(button());
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("scheme-tables-internal"));
    expect(files).toHaveLength(1);
  });

  it.each([
    ["the sheets", () => fireEvent.click(box("Rules"))],
    ["the insurer", () => (pick(FABRIKANT.insurerId), press(INSURER_TEXT.askInsurer))],
    ["a decision", () => fireEvent.click(within(screen.getByRole("group", { name: INSURER_TEXT.notes })).getAllByRole("checkbox")[3]!)],
  ])("gives no file after a change of %s before the file is there", async (_label, change) => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    const goOn = held();
    fireEvent.click(button());
    expect(screen.getByText(SPEC_TEXT.making)).toBeTruthy();
    change();
    await goOn();
    expect(files).toEqual([]);
    expect(writer.writeXlsx).not.toHaveBeenCalled();
  });

  it("gives no file after the panel closes", async () => {
    await open();
    const wait = deferred<void>();
    vi.spyOn(pageWork, "pause").mockImplementationOnce(() => wait.promise);
    fireEvent.click(button());
    cleanup();
    wait.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(files).toEqual([]);
    expect(writer.writeXlsx).not.toHaveBeenCalled();
  });
});

describe("the file for one insurer", () => {
  it("has no data of another insurer, no id, no author, and no note that the person did not pick", async () => {
    await openFor();
    expect(button().disabled).toBe(true);
    choose(INSURER_TEXT.values.yes);
    tick();
    const { name, sheets, text } = await download();
    expect(name).toMatch(/^scheme-tables-for-synthetic-mutual-limited-\d{4}-\d\d-\d\d\.xlsx$/);
    expect([...sheets.keys()]).toEqual(["About", "Questions", "Triggers", "Rules", "Rule parts", "Endorsements"]);
    expect(OTHERS.filter((other) => text.includes(other))).toEqual([]);
    expect([...INTERNAL_IDS, AUTHOR, "Made-up note"].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))).toEqual([]);
  });

  it("has a note only after the person picks it", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    fireEvent.click(within(screen.getByRole("group", { name: INSURER_TEXT.notes })).getAllByRole("checkbox")[3]!);
    tick();
    const { sheets, text } = await download();
    expect(columnBack(sheets.get("Notes")!, "Note")).toEqual(["Made-up note on the rule"]);
    expect(text).not.toContain(AUTHOR);
  });

  it("waits for each decision of the check, also for a sheet that the person did not pick", async () => {
    await openFor(withReason("Ask Quillon first"));
    choose(INSURER_TEXT.values.no);
    fireEvent.click(box("Rule parts"));
    tick();
    expect(button().disabled).toBe(true);
    press(INSURER_TEXT.waitsMatches(1));
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Leave/ }));
    choose(/^Leave/);
    tick();
    expect(button().disabled).toBe(false);
    fireEvent.click(box("Rule parts"));
    expect((await download()).text).not.toContain("Quillon");
    choose(/^Keep/);
    tick();
    expect((await download()).text).toContain("Ask Quillon first");
  });

  it("says in the reason that the check reads a sheet that the person did not pick", async () => {
    await openFor(withReason("Ask Quillon first"));
    expect(screen.queryByText(TABLES_TEXT.eachSheet)).toBeNull();
    fireEvent.click(box("Rule parts"));
    const reason = document.getElementById(button().getAttribute("aria-describedby")!)!;
    expect(reason.textContent).toContain(INSURER_TEXT.waitsMatches(1));
    expect(reason.textContent).toContain(TABLES_TEXT.eachSheet);
  });

  it("goes to another insurer only after a question, when the person made a decision", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    const select = screen.getByLabelText(INSURER_TEXT.insurer) as HTMLSelectElement;
    const pick = () => fireEvent.change(select, { target: { value: String(FABRIKANT.insurerId) } });
    pick();
    expect(screen.getByRole("alert").textContent).toContain(INSURER_TEXT.askDecisions);
    expect(select.parentElement!.contains(screen.getByRole("alert"))).toBe(true);
    press(INSURER_TEXT.askInsurerKeep);
    expect(document.activeElement).toBe(select);
    expect(select.value).toBe(String(MUTUAL.insurerId));
    pick();
    press(INSURER_TEXT.askInsurer);
    expect(select.value).toBe(String(FABRIKANT.insurerId));
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.no }) as HTMLInputElement).checked).toBe(false);
  });

  it("does not come when the finished file has a name that no list showed", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    vi.mocked(check.notShown).mockReturnValueOnce(["insurer “Quillon”"]);
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toContain("insurer “Quillon”");
    expect(files).toEqual([]);
  });

  // Another reader of the product specification would give the file for all insurers here.
  it("has two choices of the reader, and no other reader of the product specification", async () => {
    await open();
    const choices = within(screen.getByRole("region", { name: TABLES_TEXT.who })).getAllByRole("radio");
    expect(choices.map((radio) => radio.closest("label")!.textContent!.trim())).toEqual(["All insurers", "One insurer"]);
  });

  it("asks nothing about a summary, and names the file and not a document of the scheme", async () => {
    await openFor();
    expect(screen.queryByText(INSURER_TEXT.drops)).toBeNull();
    expect(screen.queryByText(INSURER_TEXT.who)).toBeNull();
    expect(screen.getByText(TABLES_TEXT.values)).toBeTruthy();
  });
});

// Slice 19 Task 26.
describe("the view of the Excel file", () => {
  it("names the file, and is no download", async () => {
    await open();
    const { name, words } = await viewWords(TABLES_TEXT.view);
    expect(name).toMatch(/\.xlsx$/);
    expect(words).toContain(name);
    expect(files).toEqual([]);
    expect(button().disabled).toBe(false);
  });

  it("does not open a file that names another insurer", async () => {
    vi.mocked(check.notShown).mockReturnValueOnce(["Synthetic Mutual"]);
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    press(TABLES_TEXT.view);
    expect(await screen.findByText(SPEC_ERROR.notShown("Synthetic Mutual"))).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the read", () => {
  it("starts again with all insurers and no decision, and the panel says so", async () => {
    await openFor();
    choose(INSURER_TEXT.values.no);
    tick();
    expect(screen.getByText(TABLES_TEXT.againNote).textContent).toContain("All insurers");
    // Slice 19: the decisions are work of the person, so the read asks first.
    const again = screen.getByRole("button", { name: SPEC_TEXT.again });
    again.focus();
    press(SPEC_TEXT.again);
    expect(screen.getByRole("alertdialog").textContent).toContain("You have decisions for one insurer. Read the scheme again?");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(again);
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.no }) as HTMLInputElement).checked).toBe(true);
    press(SPEC_TEXT.again);
    leaveWork();
    await screen.findByRole("button", { name: TABLES_TEXT.download }, { timeout: 5_000 });
    expect((screen.getByRole("radio", { name: TABLES_TEXT.readers.internal }) as HTMLInputElement).checked).toBe(true);
    choose(TABLES_TEXT.readers.insurer);
    expect((screen.getByLabelText(INSURER_TEXT.insurer) as HTMLSelectElement).value).toBe("");
  });

  it("does not start when other work started before the answer Yes", async () => {
    const api = server();
    const { again } = await open(api);
    choose(TABLES_TEXT.readers.insurer);
    fireEvent.change(screen.getByLabelText(INSURER_TEXT.insurer), { target: { value: String(MUTUAL.insurerId) } });
    choose(INSURER_TEXT.values.no);
    press(SPEC_TEXT.again);
    const before = api.calls.length;
    again({ off: "export" });
    leaveWork();
    expect(api.calls).toHaveLength(before);
    expect((screen.getByRole("radio", { name: INSURER_TEXT.values.no }) as HTMLInputElement).checked).toBe(true);
  });

  it("asks nothing when the person made no decision", async () => {
    await openFor();
    press(SPEC_TEXT.again);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await screen.findByRole("button", { name: TABLES_TEXT.download }, { timeout: 5_000 });
  });

  it("leaves the line on the three panels in view, and marks the file for all insurers beside the button", async () => {
    await open();
    expect(screen.getByText(TABLES_TEXT.which).textContent).toContain("“Product specification” for a document to read or for the build of a new scheme");
    expect(button().closest(".spec__send")!.textContent).toContain(TABLES_TEXT.internal);
    choose(TABLES_TEXT.readers.insurer);
    fireEvent.change(screen.getByLabelText(INSURER_TEXT.insurer), { target: { value: String(MUTUAL.insurerId) } });
    expect(screen.queryByText(TABLES_TEXT.internal)).toBeNull();
    expect(screen.getByText(/apart from those of “Product specification”/)).toBeTruthy();
  });

  it("keeps the panel from the chat until the download", async () => {
    const onUnsent = vi.fn();
    await open(server(), { onUnsent });
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    await download();
    expect(onUnsent).toHaveBeenLastCalledWith(false);
    press(SPEC_TEXT.again);
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    await screen.findByRole("button", { name: TABLES_TEXT.download });
  });

  it("makes no file after a cancel", async () => {
    const held = deferred<Response>();
    render(<TablesPanel session={boundSession()} fetch={server(undefined, { "/rules/": () => held.promise }).fetch} onSessionEnded={vi.fn()} scheme={{ schemeId: 40001, name: "Synthetic shops", version: "saved" }} />);
    press(SPEC_TEXT.read);
    press(SPEC_TEXT.cancel);
    expect(screen.getByText(TABLES_TEXT.cancelled)).toBeTruthy();
    expect(screen.queryByRole("button", { name: TABLES_TEXT.download })).toBeNull();
  });
});
