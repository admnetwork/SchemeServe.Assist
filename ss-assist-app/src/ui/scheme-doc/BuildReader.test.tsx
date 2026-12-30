// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewFile } from "../../../test/file-viewer";
import { boundSession } from "../../../test/bound-session";
import { validSet } from "../../../test/chat-reads";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import { noteFor, notesLookup, refer } from "../../../test/scheme-facts";
import { NOTES_COLUMNS } from "../../domain/notes/table";
import { BUILD_TEXT } from "../../domain/scheme-doc/build-layout";
import type { SentItem } from "../../domain/scheme-doc/summary";
import { INSURER_TEXT } from "./InsurerPart";
import { SPEC_TEXT, SpecificationPanel } from "./SpecificationPanel";
import { SUMMARY_TEXT } from "./SummaryPart";

// The version for the build in the panel (slice 13 Task 35), with a fake SchemeServe and a fake act route. All data is made up.

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (...[api, options]: Parameters<typeof actual.pacedReads>) => actual.pacedReads(api, { ...options, pauseMs: 0 }) };
});

const ACT = "/apps/assist/api/act";
const NOTE = "Made-up reason of the author.";
function server(set: unknown = validSet(), status = 200) {
  const { rows } = notesLookup(noteFor("rule", "5001", NOTE)).data.lookup;
  const notes = fakeLookups([{ id: 71, displayName: "Assist notes - scheme 40001", organiseDirectory: "Notes", columns: [...NOTES_COLUMNS], rows: rows.map(({ items }) => [...items]) }]);
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === ACT) {
      const { items } = JSON.parse(String(init.body)) as { items: SentItem[] };
      return json(200, { summary: { sentences: [{ part: "covers", text: "A made-up sentence.", ids: [items.find(({ kind }) => kind === "scheme")!.id] }], groups: [] }, model: "glm", durationMs: 1, issues: [] });
    }
    if (pathname.startsWith("/questionsets/")) return json(status, set);
    if (pathname === "/rules/") return json(200, [refer(5001)]);
    if (pathname.startsWith("/riskgroups/")) return json(200, []);
    if (pathname.startsWith("/datalookups/")) return notes.handler(url, init);
    return json(200, { totalItemCount: 0, items: [] });
  });
}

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
const build = () => screen.getByRole("radio", { name: INSURER_TEXT.readers.build }) as HTMLInputElement;
async function open(api = server()) {
  const onUnsent = vi.fn();
  const view = render(<SpecificationPanel session={boundSession()} fetch={api.fetch} onSessionEnded={vi.fn()} scheme={{ schemeId: 40001, name: "Synthetic shops", version: "saved" }} onUnsent={onUnsent} />);
  press(SPEC_TEXT.read);
  await screen.findByRole("button", { name: SPEC_TEXT.markdown });
  return { ...view, onUnsent };
}

describe("the reader Build", () => {
  it("shows what the version is for, what the build cannot take, and the questions", async () => {
    const { container } = await open();
    fireEvent.click(build());
    expect(container.textContent).toContain(`Reader: ${BUILD_TEXT.reader}`);
    for (const text of BUILD_TEXT.purpose) expect(container.textContent).toContain(text);
    expect(screen.getByRole("button", { name: BUILD_TEXT.limits })).toBeTruthy();
    expect(container.textContent).toContain("Validators and default values");
    expect(container.textContent).toContain("Risk groups (");
    press(/^Questions in the file/);
    expect(screen.getByRole("cell", { name: "Shop name" })).toBeTruthy();
  });

  it("has no summary, no author's note, and no choice of the insurer version", async () => {
    const { container } = await open();
    fireEvent.click(build());
    expect(screen.queryByRole("button", { name: SUMMARY_TEXT.start })).toBeNull();
    expect(container.textContent).not.toContain(NOTE);
    expect(screen.queryByLabelText(INSURER_TEXT.insurer)).toBeNull();
    expect(screen.queryByText(INSURER_TEXT.hasValues)).toBeNull();
  });

  it("downloads the two files for the build", async () => {
    const { onUnsent } = await open();
    fireEvent.click(build());
    press(SPEC_TEXT.markdown);
    await waitFor(() => expect(files).toHaveLength(1));
    expect(files[0]!.name).toMatch(/^product-specification-build-dev-40001-saved-\d{4}-\d\d-\d\d\.md$/);
    const text = await files[0]!.blob.text();
    expect(await viewFile("View Markdown")).toEqual({ name: files[0]!.name, text });
    // The line about the download stays.
    expect(screen.getByText(SPEC_TEXT.done(files[0]!.name))).toBeTruthy();
    expect(text).toContain("| Ref | Question | Answer type | Required | Condition | System ID | SchemeServe type |");
    expect(text).not.toContain(NOTE);
    await waitFor(() => expect(onUnsent).toHaveBeenLastCalledWith(false));
    press(SPEC_TEXT.docx);
    await waitFor(() => expect(files).toHaveLength(2));
    expect(files[1]!.name).toMatch(/\.docx$/);
  });

  it("asks before it drops a summary, and the internal version comes back without it", async () => {
    const { container } = await open();
    press(SUMMARY_TEXT.start);
    await waitFor(() => expect(container.textContent).toContain("A made-up sentence."));
    fireEvent.click(build());
    expect(build().checked).toBe(false);
    press(INSURER_TEXT.askChange);
    expect(build().checked).toBe(true);
    expect(container.textContent).not.toContain("A made-up sentence.");
    fireEvent.click(screen.getByRole("radio", { name: INSURER_TEXT.readers.internal }));
    expect(container.textContent).not.toContain("A made-up sentence.");
    expect(screen.getByRole("button", { name: SUMMARY_TEXT.start })).toBeTruthy();
  });

  it("has no download when it has no question", async () => {
    const { container } = await open(server({}, 404));
    fireEvent.click(build());
    expect((screen.getByRole("button", { name: SPEC_TEXT.markdown }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain(BUILD_TEXT.none);
    expect((screen.getByRole("button", { name: "View Markdown" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("copies and downloads the list of what the build cannot take", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as object, { clipboard: { writeText } }));
    const { container, onUnsent } = await open();
    fireEvent.click(build());
    expect(container.textContent).toContain(BUILD_TEXT.listNote);
    press(BUILD_TEXT.copy);
    await waitFor(() => expect(container.textContent).toContain(BUILD_TEXT.copied));
    expect(writeText.mock.calls[0]![0]).toContain("Risk groups");
    press(BUILD_TEXT.download);
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toMatch(/^parts-to-add-after-import-dev-40001-saved-\d{4}-\d\d-\d\d\.md$/);
    expect(await files[0]!.blob.text()).toBe(writeText.mock.calls[0]![0]);
    expect(await viewFile("View this list")).toEqual({ name: files[0]!.name, text: writeText.mock.calls[0]![0] });
    expect(container.textContent).toContain(files[0]!.name);
    // The list is not the specification, so the document still waits for its download.
    expect(onUnsent).toHaveBeenLastCalledWith(true);
    vi.unstubAllGlobals();
  });

  it("says when the browser refuses the copy", async () => {
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as object, { clipboard: undefined }));
    const { container } = await open();
    fireEvent.click(build());
    press(BUILD_TEXT.copy);
    await waitFor(() => expect(container.textContent).toContain(BUILD_TEXT.refused));
    vi.unstubAllGlobals();
  });

  it("has only the sentences that fit this version", async () => {
    const { container } = await open();
    expect(container.textContent).toContain(SPEC_TEXT.print);
    fireEvent.click(build());
    expect(container.textContent).not.toContain(SPEC_TEXT.print);
    expect(container.textContent).not.toContain("new note");
    expect(container.textContent).toContain(BUILD_TEXT.again);
  });
});
