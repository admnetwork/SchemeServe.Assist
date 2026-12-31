// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../test/dialog";
import { bundleSummary, escapeMarkdown } from "../../domain/bundle/summary";
import { writeEndorsementFile } from "../../domain/build/endorsements/file";
import { markdownLayout } from "../../domain/office/markdown";
import { fileDocument, markdownDocument, TEXT_LIMIT, type FileDocument } from "../../domain/office/file-document";
import { buildSyntheticManifest } from "../../../test/view-summary";
import { MAX_COLUMNS } from "../chat/markdown-blocks";
import { FILE_VIEWER_TEXT, ViewButton } from "./FileViewer";

// The shared viewer of a file (slice 19 Task 25). All texts are made up.

const fetched = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetched.mockReset();
});

const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });
const panel = () => screen.getByRole("tabpanel");

function open(file: FileDocument) {
  render(<ViewButton label="View the file" file={() => file} />);
  button("View the file").focus();
  fireEvent.click(button("View the file"));
  return screen.getByRole("dialog", { name: file.name });
}
const openText = (text: string) => open(markdownDocument("notes.md", text, "export-summary"));

describe("the file viewer", () => {
  it("shows the headings with their levels, and the exact text in Source", () => {
    const text = "\n# One\r\n\n## Two\n\nA **bold** word.  \n";
    openText(text);
    expect(within(panel()).getByRole("heading", { level: 1 }).textContent).toBe("One");
    expect(within(panel()).getByRole("heading", { level: 2 }).textContent).toBe("Two");
    expect(panel().querySelector("strong")?.textContent).toBe("bold");
    fireEvent.click(tab("Source"));
    expect(panel().querySelector("pre")?.textContent).toBe(text);
    expect(panel().querySelector("h1")).toBeNull();
  });

  it("has a name, the Clarity mask, and tabs that the arrow keys move", () => {
    const dialog = openText("# One");
    expect(dialog.getAttribute("data-clarity-mask")).toBe("true");
    expect(document.activeElement).toBe(tab("Formatted"));
    const chosen = () => screen.getAllByRole("tab").map((one) => [one.getAttribute("aria-selected"), one.tabIndex]);
    expect(chosen()).toEqual([["true", 0], ["false", -1]]);
    expect(panel().getAttribute("aria-labelledby")).toBe(tab("Formatted").id);
    fireEvent.keyDown(tab("Formatted"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("Source"));
    expect(chosen()).toEqual([["false", -1], ["true", 0]]);
    expect(tab("Source").getAttribute("aria-controls")).toBe(panel().id);
    fireEvent.keyDown(tab("Source"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("Formatted"));
    fireEvent.keyDown(tab("Formatted"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab("Source"));
    fireEvent.keyDown(tab("Source"), { key: "Home" });
    expect(document.activeElement).toBe(tab("Formatted"));
    fireEvent.keyDown(tab("Formatted"), { key: "End" });
    expect(document.activeElement).toBe(tab("Source"));
  });

  it.each([
    ["Escape on a tab", () => fireEvent.keyDown(tab("Formatted"), { key: "Escape" })],
    ["Escape with no focus in the viewer", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["Close", () => fireEvent.click(button("Close"))],
    [
      "a close that the browser makes",
      () => {
        const dialog = screen.getByRole<HTMLDialogElement>("dialog");
        dialog.close();
        fireEvent(dialog, new Event("close"));
      },
    ],
    ["the close request of the browser", () => fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }))],
  ])("closes with %s, and gives the focus back to its button", (_name, close) => {
    openText("# One");
    close();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button("View the file"));
  });

  it("gives Escape and the other keys to nothing under it", () => {
    const under = vi.fn();
    document.addEventListener("keydown", under);
    render(
      <div onKeyDown={under}>
        <ViewButton label="View the file" file={() => markdownDocument("notes.md", "a", "submission")} />
      </div>,
    );
    fireEvent.click(button("View the file"));
    fireEvent.keyDown(tab("Formatted"), { key: "ArrowRight" });
    fireEvent.keyDown(tab("Source"), { key: "Escape" });
    document.removeEventListener("keydown", under);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(under).not.toHaveBeenCalled();
    // The next Escape is for the page again.
    document.addEventListener("keydown", under);
    fireEvent.keyDown(button("View the file"), { key: "Escape" });
    document.removeEventListener("keydown", under);
    expect(under).toHaveBeenCalled();
  });

  it.each([
    ["raw HTML", '<img src="https://example.invalid/x.png" onerror="alert(1)"><b>x</b>'],
    ["a script", "<script>alert(1)</script>"],
    ["an image", "![roof](https://example.invalid/x.png)"],
    ["a link", "[press here](https://example.invalid/)"],
    ["a script link", "[press here](javascript:alert(1))"],
    ["an address", "<https://example.invalid/>"],
    ["the signs of a tag", "&lt;img src=x&gt;"],
  ])("shows %s as plain text, and makes no request", (_name, text) => {
    openText([text, `# ${text}`, `- **${text}**`, `> ${text}`, `| a |\n|---|\n| ${text} |`].join("\n\n"));
    const shown = text.replace("&lt;", "<").replace("&gt;", ">");
    expect(panel().textContent?.split(shown)).toHaveLength(6);
    expect(panel().querySelectorAll("a, img, script, b, iframe, [src], [href], [style]")).toHaveLength(0);
    fireEvent.click(tab("Source"));
    expect(panel().querySelectorAll("a, img, script, b, iframe, [src], [href], [style]")).toHaveLength(0);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("stays open when a close event comes late, after the viewer opened again", () => {
    openText("# One");
    fireEvent(screen.getByRole("dialog"), new Event("close"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("goes with its panel, and gives Escape back to the page", () => {
    const { unmount } = render(<ViewButton label="View the file" file={() => markdownDocument("notes.md", "a", "submission")} />);
    fireEvent.click(button("View the file"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    unmount();
    expect(document.querySelector("dialog")).toBeNull();
    const under = vi.fn();
    document.addEventListener("keydown", under);
    fireEvent.keyDown(document.body, { key: "Escape" });
    document.removeEventListener("keydown", under);
    expect(under).toHaveBeenCalledTimes(1);
  });

  it("stores nothing", () => {
    const store = vi.spyOn(Storage.prototype, "setItem");
    openText("# One");
    fireEvent.click(tab("Source"));
    expect(store).not.toHaveBeenCalled();
  });

  it.each([
    ["made", "export-summary", /^This text is long\. The viewer shows the first [\d,]+ of 400,000 characters\. The download has all of it\.$/],
    ["loaded", "submission", /^This text is long\. The viewer shows the first [\d,]+ of 400,000 characters\. Your file has all of it\.$/],
  ] as const)("shows the first part of a long text that is %s, and says so", (_name, place, note) => {
    open(markdownDocument("long.md", "0123456 8\n".repeat(40_000), place));
    expect(screen.getByText(note)).toBeTruthy();
    fireEvent.click(tab("Source"));
    expect(screen.getByText(note)).toBeTruthy();
    expect(panel().querySelector("pre")?.textContent?.length).toBeLessThanOrEqual(TEXT_LIMIT);
  });

  it("gives no note for a text that shows whole", () => {
    openText("short");
    expect(screen.queryByText(/This text is long/)).toBeNull();
  });

  it("shows the name, the size, and the type of another file, with Download", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const blobs: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => (blobs.push(blob), "blob:made-up"), revokeObjectURL: () => {} }));
    const dialog = open(fileDocument({ name: "set.bin", type: "application/octet-stream", content: new Uint8Array(2048), place: "submission" }));
    expect(within(dialog).queryByRole("tab")).toBeNull();
    expect([...dialog.querySelectorAll("dd")].map((one) => one.textContent)).toEqual(["set.bin", "2.0 KB", "application/octet-stream"]);
    expect(document.activeElement).toBe(button("Download"));
    fireEvent.click(button("Download"));
    expect(click).toHaveBeenCalledTimes(1);
    expect([blobs[0]?.size, blobs[0]?.type]).toEqual([2048, "application/octet-stream"]);
  });
});

describe("the button of the viewer", () => {
  it("opens nothing when there is no file", async () => {
    render(<ViewButton label="View" file={async () => undefined} />);
    fireEvent.click(button("View"));
    await Promise.resolve();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("waits for a file that takes time", async () => {
    render(<ViewButton label="View" file={async () => markdownDocument("late.md", "# Late", "specification")} />);
    fireEvent.click(button("View"));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "late.md" })).toBeTruthy());
  });

  it("does not ask for a file when it is off", () => {
    const file = vi.fn();
    render(<ViewButton label="View" file={file} disabled />);
    fireEvent.click(button("View"));
    expect(file).not.toHaveBeenCalled();
  });
});

describe("the files that Assist makes", () => {
  it("shows summary.md with no mark of an escape", () => {
    const name = "Shop_A [new] | *50%* #1 <b>";
    const text = bundleSummary(buildSyntheticManifest(name));
    expect(text).toContain(escapeMarkdown(name));
    openText(text);
    expect(within(panel()).getByRole("heading", { level: 1 }).textContent).toBe(`Bundle of ${name}`);
    expect(within(panel()).getAllByRole("table")).toHaveLength(1);
    expect([...panel().querySelectorAll("td")].map((cell) => cell.textContent)).toContain(name);
    expect(panel().textContent).not.toContain("\\");
  });

  it("shows the notes, the lists, and the page breaks of a specification", () => {
    openText(
      markdownLayout([
        { kind: "heading", level: 3, text: "Notes" },
        { kind: "quote", head: "Why_A", text: "First line\nSecond line\n\nNext part" },
        { kind: "list", ordered: false, items: ["1. a", "- b & c"] },
        { kind: "pageBreak" },
      ]),
    );
    const quote = panel().querySelector("blockquote");
    expect([...(quote?.querySelectorAll("p") ?? [])].map((one) => one.textContent)).toEqual(["Why_A", "First line\nSecond line", "Next part"]);
    expect([...panel().querySelectorAll("li")].map((one) => one.textContent)).toEqual(["1. a", "- b & c"]);
    expect(panel().querySelector("hr")).not.toBeNull();
  });

  it("shows the wording of an endorsement", () => {
    const body = "<p>The <strong>insured</strong> must <em>lock</em> it.<br>Terms &amp; <b>limits</b></p><ol><li>One<ul><li>Inner</li></ul></li><li>Two</li></ol>";
    openText(writeEndorsementFile([{ identifier: "SYN:1", title: "Locks", type: "Conditions", insurerId: 0, body }], new Map(), { schemeName: "Shop" }).text);
    expect(within(panel()).getByRole("heading", { level: 2 }).textContent).toBe("SYN:1: Locks");
    expect(panel().querySelector("em")?.textContent).toBe("lock");
    expect([...panel().querySelectorAll("strong")].map((one) => one.textContent)).toEqual(["insured", "limits"]);
    expect(panel().textContent).toContain("Terms & limits");
    expect(panel().querySelector("ol ul li")?.textContent).toBe("Inner");
  });

  it("breaks the line in a cell of the specification for the build", () => {
    openText("| Answer |\n|---|\n| Radio: A<br>B<br\\>C |\n\nNot<br>here");
    expect(panel().querySelector("td")?.textContent).toBe("Radio: A\nB<br>C");
    expect(panel().querySelector("p")?.textContent).toBe("Not<br>here");
  });

  it("keeps a break inside code in a cell, and breaks the line in a head cell", () => {
    openText("| One<br/>two |\n|---|\n| `a<br>b` c<br>d |");
    expect(panel().querySelector("th")?.textContent).toBe("One\ntwo");
    expect(panel().querySelector("td code")?.textContent).toBe("a<br>b");
    expect(panel().querySelector("td")?.textContent).toBe("a<br>b c\nd");
  });

  it.each([
    ["a row with more cells than the head", "", `| a | b |\n|---|---|\n${"|x".repeat(20_000)}|`, 2, 2],
    ["a head with very many cells", "", `${"|x".repeat(20_000)}|\n${"|-".repeat(20_000)}|\n${"|y".repeat(20_000)}|`, MAX_COLUMNS, MAX_COLUMNS],
    ["a table in a quote", "> ", `| a |\n|---|\n| b | c |`, 1, 1],
  ])("leaves out the cells of %s, and says so. Source keeps them", (_name, mark, table, heads, cells) => {
    const text = table.replace(/^/gm, mark);
    openText(text);
    expect([panel().querySelectorAll("th").length, panel().querySelectorAll("td").length]).toEqual([heads, cells]);
    expect(screen.getByText(FILE_VIEWER_TEXT.cells)).toBeTruthy();
    fireEvent.click(tab("Source"));
    expect(panel().querySelector("pre")?.textContent).toBe(text);
    expect(screen.queryByText(FILE_VIEWER_TEXT.cells)).toBeNull();
  });

  it("does not say that it leaves cells out when it shows them all", () => {
    openText("| a | b |\n|---|---|\n| c | d |\n| e |");
    expect(panel().querySelectorAll("td")).toHaveLength(3);
    expect(screen.queryByText(FILE_VIEWER_TEXT.cells)).toBeNull();
  });

  it("stops at a quote with very many levels", () => {
    openText(`${">".repeat(50_000)} deep`);
    expect(panel().querySelectorAll("blockquote").length).toBeLessThan(10);
    expect(panel().textContent).toContain("deep");
  });
});
