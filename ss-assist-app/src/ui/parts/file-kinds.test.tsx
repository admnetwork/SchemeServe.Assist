// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../test/dialog";
import { CSV_COLUMN_CAP, CSV_ROW_CAP } from "../../domain/office/csv-grid";
import { bytesOf, fileDocument, markdownDocument, type FileDocument, type FilePlace } from "../../domain/office/file-document";
import { closeEditsQuestion } from "../../jobs/leave";
import { openPdfPages } from "../../jobs/pdf-pages";
import { FileAccessProvider } from "./file-access";
import { GRID_PAGE_ROWS } from "./file-bodies";
import { FILE_VIEWER_TEXT, ViewButton, type UseEdits } from "./FileViewer";

// The kinds and the edits of the file viewer (slice 19 Task 26). All texts are made up.

vi.mock("../../jobs/pdf-pages", () => ({ openPdfPages: vi.fn() }));
const release = vi.hoisted(() => vi.fn());
const given: { name: string; content: Uint8Array | Blob }[] = [];
vi.mock("../../jobs/download", () => ({ downloadFile: (name: string, content: Uint8Array) => (given.push({ name, content }), release) }));

const fetched = vi.fn();
beforeEach(() => {
  given.length = 0;
  release.mockReset();
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetched.mockReset();
});

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
const lastText = () => new TextDecoder("utf-8", { ignoreBOM: true }).decode(given[given.length - 1]!.content as Uint8Array);

function open(file: FileDocument, { group = "Administrators", edits }: { group?: string; edits?: UseEdits } = {}) {
  render(
    <FileAccessProvider accessGroup={group}>
      <ViewButton label="View" file={() => file} edits={edits} />
    </FileAccessProvider>,
  );
  button("View").focus();
  press("View");
  return screen.getByRole("dialog", { name: file.name });
}
const csv = (content: string, place: FilePlace = "rating-files") => fileDocument({ name: "rates.csv", type: "text/csv", content, place });
const notes = (place: FilePlace = "submission") => markdownDocument("notes.md", "# One", place);
function openSource(...given: Parameters<typeof open>) {
  open(...given);
  fireEvent.click(screen.getByRole("tab", { name: "Source" }));
}

describe("a download", () => {
  it("lets go of its URL when the viewer closes", () => {
    open(notes("clean-copy"));
    press("Download");
    press("Download");
    expect(release).not.toHaveBeenCalled();
    press("Close");
    expect(release).toHaveBeenCalledTimes(2);
  });
});

describe("an edit of a Markdown file", () => {
  it("shows in Formatted and goes to the download. The file that opened does not change", () => {
    const file = notes();
    openSource(file);
    expect(screen.queryByText(FILE_VIEWER_TEXT.edited)).toBeNull();
    type("Source text", "# Two");
    expect(screen.getByText(FILE_VIEWER_TEXT.edited)).toBeTruthy();
    press("Download");
    expect(lastText()).toBe("# Two");
    fireEvent.click(screen.getByRole("tab", { name: "Formatted" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Two");
    expect(file.content).toBe("# One");
  });

  it("makes no request and stores nothing", () => {
    const store = vi.spyOn(Storage.prototype, "setItem");
    openSource(notes());
    type("Source text", '<img src="https://example.invalid/x.png">');
    fireEvent.click(screen.getByRole("tab", { name: "Formatted" }));
    expect(document.querySelectorAll("dialog img, dialog script, dialog a")).toHaveLength(0);
    expect([store, fetched].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });
});

describe("who can edit", () => {
  it.each([
    ["Administrators", "submission", 1],
    ["AdmSuperUsers", "submission", 1],
    ["Underwriters", "submission", 0],
    ["AdmSuperUsers", "clean-copy", 0],
  ] as const)("%s in the place %s: %i text box", (group, place, count) => {
    openSource(notes(place), { group, edits: { use: () => undefined } });
    expect(screen.queryAllByRole("textbox")).toHaveLength(count);
    expect(screen.queryAllByText(FILE_VIEWER_TEXT.readOnly)).toHaveLength(1 - count);
    expect(screen.queryAllByRole("button", { name: "Use edits" })).toHaveLength(count);
  });

  it("says why a clean copy is read only", () => {
    open(notes("clean-copy"));
    expect(screen.getByText(FILE_VIEWER_TEXT.clean)).toBeTruthy();
  });
});

describe("a close with edits", () => {
  const question = closeEditsQuestion(false).title;
  const closes: [string, () => void][] = [
    ["Close", () => press("Close")],
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["the close request of the browser", () => fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }))],
    [
      "a close that the browser makes",
      () => {
        const dialog = screen.getByRole<HTMLDialogElement>("dialog");
        dialog.close();
        fireEvent(dialog, new Event("close"));
      },
    ],
  ];

  it.each(closes)("asks first with %s, inside the dialog. Stay keeps the edit", (_name, close) => {
    openSource(notes());
    type("Source text", "# Two");
    close();
    expect(within(screen.getByRole("dialog", { hidden: true })).getByRole("alertdialog", { name: question })).toBeTruthy();
    expect(document.activeElement).toBe(button("Stay here"));
    press("Stay here");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(box("Source text").value).toBe("# Two");
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  });

  it("closes after the person leaves the edits, and drops them", () => {
    openSource(notes());
    type("Source text", "# Two");
    press("Close");
    press("Yes, leave them");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button("View"));
    press("View");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("One");
  });

  it("takes Escape in the question as Stay here", () => {
    openSource(notes());
    type("Source text", "# Two");
    press("Close");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("asks before the page closes, only with an edit", () => {
    const leavePage = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    openSource(notes());
    expect(leavePage()).toBe(false);
    type("Source text", "# Two");
    expect(leavePage()).toBe(true);
    type("Source text", "# One");
    expect(leavePage()).toBe(false);
    press("Close");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Use edits", () => {
  it("is off with no edit, gives the edited file, and closes the viewer", async () => {
    const use = vi.fn(() => undefined);
    openSource(notes(), { edits: { use } });
    expect(button("Use edits").disabled).toBe(true);
    type("Source text", "# Two");
    press("Use edits");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(use).toHaveBeenCalledWith({ ...notes(), content: "# Two" });
  });

  it.each([
    ["a refusal", async () => "The text is too long.", "The text is too long."],
    ["an error", () => Promise.reject(new Error("made up")), FILE_VIEWER_TEXT.failed],
  ])("keeps the viewer and the edits after %s", async (_name, use, text) => {
    openSource(notes(), { edits: { use } });
    type("Source text", "# Two");
    press("Use edits");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(text));
    expect(box("Source text").value).toBe("# Two");
  });

  it("asks first when the edits replace work", async () => {
    const use = vi.fn(() => undefined);
    openSource(notes(), { edits: { use, question: () => ({ title: "Replace it?", lines: [], stay: "Stay here", leave: "Yes" }) } });
    type("Source text", "# Two");
    press("Use edits");
    expect(use).not.toHaveBeenCalled();
    press("Yes");
    await waitFor(() => expect(use).toHaveBeenCalledTimes(1));
  });
});

describe("a CSV file", () => {
  it("edits cells, rows, columns, and header names, and downloads the grid", () => {
    open(csv("a,b\n1,2\n3,4\n"));
    type("Row 1, column 2", "x,y");
    type("Header 1", "rate");
    press("Add row");
    type("Row 3, column 1", "5");
    press("Add column");
    press("Remove row 2");
    press("Remove column 2");
    press("Download");
    expect(lastText()).toBe("rate,Column 3\n1,\n5,\n");
  });

  it("downloads the exact file with no edit", () => {
    open(csv("\ufeffa,b\n1,2"));
    press("Download");
    expect(lastText()).toBe("\ufeffa,b\n1,2");
  });

  it("marks and names each uneven row, until it is even", () => {
    open(csv("a,b\n1\n2,3\n"));
    const marked = () => document.querySelectorAll("tr[data-uneven]").length;
    expect(marked()).toBe(1);
    expect(screen.getByText(FILE_VIEWER_TEXT.uneven([0]))).toBeTruthy();
    type("Row 1, column 2", "x");
    expect(marked()).toBe(0);
  });

  it("shows the rows in pages, with their numbers", () => {
    open(csv(`a\n${Array.from({ length: GRID_PAGE_ROWS + 1 }, (_, row) => `v${row + 1}`).join("\n")}`));
    expect(screen.getByText("Rows 1 to 200 of 201")).toBeTruthy();
    press("Next");
    expect(box("Row 201, column 1").value).toBe("v201");
    press("Remove row 201");
    expect(screen.getByText("Rows 1 to 200 of 200")).toBeTruthy();
    press("Add row");
    expect(screen.getByText("Rows 201 to 201 of 201")).toBeTruthy();
  });

  it("shows at most 100 columns, says so, and is then read only", () => {
    const wide = Array.from({ length: CSV_COLUMN_CAP + 1 }, (_, col) => `c${col + 1}`).join(",");
    const viewer = open(csv(`a,b\n${wide}`));
    expect(within(viewer).getAllByRole("columnheader")).toHaveLength(CSV_COLUMN_CAP + 1);
    expect(within(viewer).queryByText("c101")).toBeNull();
    expect(screen.getByText(/101 columns.*first 100 columns.*read only/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    press("Download");
    expect(lastText()).toBe(`a,b\n${wide}`);
  });

  it("adds no column above the limit", () => {
    open(csv(`${Array.from({ length: CSV_COLUMN_CAP }, () => "c").join(",")}\n`));
    expect(button("Add column").disabled).toBe(true);
  });

  it("is read only above 5,000 rows, and says so", () => {
    const text = `a\n${"1\n".repeat(CSV_ROW_CAP + 1)}`;
    open(csv(text));
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getByText(/5,001 rows.*read only/)).toBeTruthy();
    press("Download");
    expect(lastText()).toBe(text);
  });

  it("shows a cell as text", () => {
    open(csv("a\n<img src=x onerror=alert(1)>\n"), { group: "Underwriters" });
    expect(screen.getByRole("cell").textContent).toBe("<img src=x onerror=alert(1)>");
    expect(document.querySelector("dialog img")).toBeNull();
  });
});

describe("a JSON file", () => {
  const json = (content: string) => fileDocument({ name: "map.json", type: "application/json", content, place: "import-map" });

  it("shows each part, with no edit", () => {
    open(json('{"a":1,"b":{"c":[1]}}'));
    expect([...document.querySelectorAll("dialog summary")].map((one) => one.textContent)).toEqual(["a", "b"]);
    expect(document.querySelectorAll("dialog pre")[1]?.textContent).toBe('{\n  "c": [\n    1\n  ]\n}');
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("starts with closed parts when there are many, and makes the text of a part only when it opens", () => {
    open(json(JSON.stringify(Array.from({ length: 21 }, (_, index) => index))));
    expect(document.querySelectorAll("dialog details")).toHaveLength(21);
    expect(document.querySelectorAll("dialog pre")).toHaveLength(0);
  });

  it("shows a text that is not JSON as text", () => {
    open(json("{nope"));
    expect(screen.getByText(FILE_VIEWER_TEXT.notJson)).toBeTruthy();
    expect(document.querySelector("dialog pre")?.textContent).toBe("{nope");
  });
});

describe("a PDF file", () => {
  const pdf = (text: string) => fileDocument({ name: "file.pdf", type: "application/pdf", content: new TextEncoder().encode(text), place: "submission-original" });
  const pages = (draws = true) => ({ count: 2, draw: vi.fn(async () => draws), close: vi.fn() });

  it("draws one page at a time, and frees the file on close", async () => {
    const opened = pages();
    vi.mocked(openPdfPages).mockResolvedValue(opened);
    open(pdf("%PDF-1.7"));
    await waitFor(() => expect(screen.getByRole("img", { name: "Page 1 of 2" })).toBeTruthy());
    press("Next");
    expect(screen.getByRole("img", { name: "Page 2 of 2" })).toBeTruthy();
    expect(opened.draw).toHaveBeenLastCalledWith(2, expect.any(HTMLCanvasElement));
    expect(button("Next").disabled).toBe(true);
    press("Close");
    expect(opened.close).toHaveBeenCalledTimes(1);
  });

  it("says that it cannot draw a page", async () => {
    vi.mocked(openPdfPages).mockResolvedValue(pages(false));
    open(pdf("%PDF-1.7"));
    await waitFor(() => expect(screen.getByText(FILE_VIEWER_TEXT.noPage)).toBeTruthy());
  });

  it("gives the name and the size when pdf.js cannot open it", async () => {
    vi.mocked(openPdfPages).mockResolvedValue(null);
    open(pdf("%PDF-1.7"));
    await waitFor(() => expect(screen.getByText(FILE_VIEWER_TEXT.noPages)).toBeTruthy());
    expect(document.querySelectorAll("dialog dd")).toHaveLength(3);
  });

  it("does not open bytes that are not a PDF", () => {
    vi.mocked(openPdfPages).mockClear();
    const file = pdf("<html><script>alert(1)</script>");
    open(file);
    expect(screen.getByText(FILE_VIEWER_TEXT.notPdf)).toBeTruthy();
    expect(openPdfPages).not.toHaveBeenCalled();
    press("Download");
    expect(given[0]!.content).toEqual(bytesOf(file));
  });
});

// The page itself is in a closed shadow root. scripts/template-page.test.mjs opens it in Chromium.
describe("a document template", () => {
  const TEXT = '<p onclick="alert(1)">Made-up [[Client.Name]]</p><img src="https://example.invalid/a.png">';
  const template = (content = TEXT, name = "schedule.qsd") => fileDocument({ name, type: "text/plain", content, place: "document-template" });
  const tab = (name: string) => screen.getByRole("tab", { name });
  // The words of the frame that is on the page now.
  function frames() {
    const create = vi.spyOn(document, "createElement");
    return () => create.mock.results.map(({ value }) => value as Element).filter((element): element is HTMLIFrameElement => element.localName === "iframe");
  }

  it("shows as a page in a closed frame, and says in one line that an image does not show", () => {
    const made = frames();
    const dialog = open(template());
    expect(document.activeElement).toBe(tab("Page"));
    expect(made()).toHaveLength(1);
    expect(made()[0]!.getAttribute("sandbox")).toBe("");
    expect(made()[0]!.srcdoc).toContain("<p>Made-up [[Client.Name]]</p>[Image]");
    expect(dialog.querySelectorAll(".file-viewer__note")).toHaveLength(1);
    expect(screen.getByText(FILE_VIEWER_TEXT.leavesOut)).toBeTruthy();
    // Clarity reads the page, and it does not mask each attribute.
    expect(document.documentElement.outerHTML).not.toContain("Made-up");
  });

  it("has no line about images when the file has none", () => {
    open(template("<p>a</p>"));
    expect(screen.queryByText(FILE_VIEWER_TEXT.leavesOut)).toBeNull();
  });

  it("takes an edit of the source of a QSD file, for the page and the download only", () => {
    const store = vi.spyOn(Storage.prototype, "setItem");
    const made = frames();
    const file = template();
    openSource(file);
    expect(box("Source text").value).toBe(TEXT);
    expect(screen.getByText(FILE_VIEWER_TEXT.keepsEdit)).toBeTruthy();
    expect(screen.queryByRole("button", { name: FILE_VIEWER_TEXT.use })).toBeNull();
    type("Source text", "<p>Two</p>");
    fireEvent.click(tab("Page"));
    expect(made().at(-1)!.srcdoc).toContain("<body><p>Two</p></body>");
    press("Download");
    expect([given[0]!.name, lastText()]).toEqual(["schedule.qsd", "<p>Two</p>"]);
    expect(file.content).toBe(TEXT);
    expect([store, fetched].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });

  it("asks before a close drops an edit", () => {
    openSource(template());
    type("Source text", "<p>Two</p>");
    press("Close");
    expect(screen.getByText(closeEditsQuestion(false).title)).toBeTruthy();
  });

  it.each([
    ["an HTML file", template(TEXT, "schedule.html"), "Administrators"],
    ["a QSD file for a person of another group", template(), "Underwriters"],
  ])("shows the source of %s with no edit", (_name, file, group) => {
    openSource(file, { group });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector("dialog pre")?.textContent).toBe(TEXT);
    expect(screen.queryByText(FILE_VIEWER_TEXT.keepsEdit)).toBeNull();
  });
});
