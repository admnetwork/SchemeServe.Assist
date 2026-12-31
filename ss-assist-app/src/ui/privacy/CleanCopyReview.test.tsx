// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { leaveWork } from "../../../test/leave-work";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { viewFile, viewWords } from "../../../test/file-viewer";
import { App } from "../App";
import { downloadFile } from "../../jobs/download";
import { pressGuard } from "./FindPersonal";

// The review and the clean copy (slice 13 Task 43). Each value is made up. No call goes to a model.

vi.mock("../../jobs/download", () => ({ downloadFile: vi.fn(() => () => undefined) }));

type Items = [string, string][];
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => panel().getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string | RegExp) => fireEvent.click(button(name));
const copyText = () => panel().getAllByTestId("copy-line").map((line) => line.textContent).join("\n");
const signOff = () => panel().getByRole("checkbox", { name: /^I read the whole copy/ }) as HTMLInputElement;
const saved = () => vi.mocked(downloadFile).mock.calls.map(([name, bytes]) => [name, new TextDecoder().decode(bytes as Uint8Array)] as const);

async function search(text: string, items: Items, status = 200) {
  const api = fakeFetch((url) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === "/apps/assist/api/act") return status === 200 ? json(200, { items: items.map(([kind, quote]) => ({ kind, quote })), model: "glm", durationMs: 1, issues: [] }) : json(status, {});
    if (pathname === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    return json(200, { totalItemCount: 0, items: [] });
  });
  render(<App page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} fetch={api.fetch} />);
  await waitFor(() => {
    if (panel().queryByRole("heading", { name: "Sanitise data" }) === null) fireEvent.click(screen.getByRole("button", { name: "Sanitise data" }));
    panel().getByRole("heading", { name: "Sanitise data" });
  });
  fireEvent.change(panel().getByLabelText("Text of the document"), { target: { value: text } });
  press("Use this text");
  press("Send the original text and find");
  await panel().findByRole("heading", { name: "Clean copy" }, { timeout: 10_000 });
  return api;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  pressGuard.ms = 0;
  vi.mocked(downloadFile).mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the review of a clean copy", { timeout: 20_000 }, () => {
  it("shows the original beside the copy, with a mark on each replacement", async () => {
    await search("Jane Penworth called.\nNo change here.", [["Person", "Jane Penworth"]]);
    expect(panel().getAllByTestId("original-line").map((line) => line.textContent)).toEqual(["Jane Penworth called.", "No change here."]);
    expect(copyText()).toMatch(/^(?!Jane)\S+ (?!Penworth)\S+ called\.\nNo change here\.$/);
    expect(panel().getAllByTestId("copy-line")[0]!.querySelectorAll("mark")).toHaveLength(2);
    expect(panel().getAllByTestId("copy-line")[1]!.querySelectorAll("mark")).toHaveLength(0);
  });

  it("lets the person change, refuse, and add a value, and refuse one place", async () => {
    await search("Jane met Tom.\nJane met Zed Quarrel.", [["Person", "Jane"], ["Person", "Tom"]]);
    const field = panel().getByLabelText("New text of Jane");
    fireEvent.change(field, { target: { value: "Mary" } });
    fireEvent.blur(field);
    expect(copyText()).toMatch(/^Mary met (?!Tom)\S+\.\nMary met Zed Quarrel\.$/);
    press("Keep the original of Tom");
    expect(copyText()).toBe("Mary met Tom.\nMary met Zed Quarrel.");
    press("Replace Tom");
    expect(copyText()).not.toContain("Tom");
    press("Show the places of Jane");
    fireEvent.click(panel().getByRole("checkbox", { name: "Replace Jane in line 2" }));
    expect(copyText()).toMatch(/^Mary met \S+\nJane met Zed Quarrel\.$/);
    fireEvent.change(panel().getByLabelText("Text to add"), { target: { value: "Zed Quarrel" } });
    press("Add to the list");
    expect(copyText()).not.toMatch(/Zed|Quarrel/);
    fireEvent.change(panel().getByLabelText("Text to add"), { target: { value: "Nobody Here" } });
    press("Add to the list");
    expect(panel().getByText("The document does not have this text as whole words.")).toBeTruthy();
  });

  it("shows short buttons, and gives the screen reader the whole name", async () => {
    await search("Mrs Jane Penworth called. Jane left.", [["Person", "Jane Penworth"], ["Person", "Jane"]]);
    expect(button("Keep the original of Mrs Jane Penworth").textContent).toBe("Keep the original");
    expect(button("Show the places of Mrs Jane Penworth").textContent).toBe("Show the places");
    press("Keep the original of Mrs Jane Penworth");
    expect(button("Replace Mrs Jane Penworth").textContent).toBe("Replace");
  });

  it("says which places of a value are in a longer value", async () => {
    await search("Mrs Jane Penworth called. Jane left.", [["Person", "Jane Penworth"], ["Person", "Jane"]]);
    const row = within(button("Keep the original of Jane").closest("tr")!);
    expect(row.getAllByRole("cell")[2]!.textContent).toBe("1, and 1 in a longer value");
  });

  it("keeps the text of a longer value, says so at the shorter value, and gives it in both files", async () => {
    await search("Jane Penworth called.\nJane left.", [["Person", "Jane Penworth"], ["Person", "Jane"]]);
    press("Keep the original of Jane Penworth");
    expect(copyText()).toMatch(/^Jane Penworth called\.\n(?!Jane)\S+ left\.$/);
    const row = within(button("Keep the original of Jane").closest("tr")!);
    expect(row.getAllByRole("cell")[2]!.textContent).toBe("1, and 1 in a longer value");
    press("Show the places of Jane");
    const inside = panel().getByRole("checkbox", { name: "Replace Jane in line 1" }) as HTMLInputElement;
    expect([inside.checked, inside.disabled]).toEqual([false, true]);
    expect(inside.closest("li")!.textContent).toMatch(/It stays, because you kept a longer value\./);
    expect((panel().getByRole("checkbox", { name: "Replace Jane in line 2" }) as HTMLInputElement).checked).toBe(true);
    expect(panel().queryByRole("list", { name: "Original text in the copy" })).toBeNull();
    // Slice 19 Task 25: the copy shows in the viewer only after the review, as the download.
    expect([button("View Markdown").disabled, button("View DOCX").disabled]).toEqual([true, true]);
    fireEvent.click(signOff());
    press("Download Markdown");
    press("Download DOCX");
    const [name, text] = saved()[0]!;
    expect(await viewFile("View Markdown")).toEqual({ name, text });
    expect((await viewWords("View DOCX")).name).toBe(vi.mocked(downloadFile).mock.calls[1]![0]);
    expect(saved()[0]![1]).toContain("Jane Penworth called.");
    const docx = strFromU8(unzipSync(vi.mocked(downloadFile).mock.calls[1]![1] as Uint8Array)["word/document.xml"]!);
    expect(docx).toContain("Jane Penworth called.");
    expect(docx).not.toContain("Jane left");
  });

  it("lists the words of a kept value at other places, does not block for them, and says how to replace one", async () => {
    await search(`Penworth Roofing Ltd.\n${"Mr Penworth phoned.\n".repeat(23)}Quillby Joinery Ltd.\nMr Quillby, Mr Quillby.`, [["Company", "Penworth Roofing Ltd"], ["Company", "Quillby Joinery Ltd"]]);
    for (const name of ["Penworth Roofing Ltd", "Quillby Joinery Ltd"]) press(`Keep the original of ${name}`);
    const open = within(panel().getByRole("list", { name: "Look at this before you download" }));
    const group = open.getByText(/25 places have a word of a value that you kept\. .*"Text to add"/).closest("li")!;
    // One item for each name, with each of its lines. No limit can hide a name.
    expect(within(group).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([
      `Penworth: lines ${Array.from({ length: 23 }, (_, n) => n + 2).join(", ")}. You kept Penworth Roofing Ltd.`,
      "Quillby: line 26 (2 places). You kept Quillby Joinery Ltd.",
    ]);
    fireEvent.click(signOff());
    expect(button("Download Markdown").disabled).toBe(false);
    fireEvent.change(panel().getByLabelText("Text to add"), { target: { value: "Mr Penworth" } });
    press("Add to the list");
    expect(copyText()).toMatch(/^Penworth Roofing Ltd\.\nMr (?!Penworth)/);
    expect(open.getByText(/2 places have a word of a value that you kept/)).toBeTruthy();
  });

  it("does not list a kept value at a place where a longer value goes", async () => {
    await search("Jane Penworth called.\nJane left.", [["Person", "Jane Penworth"], ["Person", "Jane"]]);
    press("Keep the original of Jane");
    expect(copyText()).toMatch(/^(?!Jane)\S+ (?!Penworth)\S+ called\.\nJane left\.$/);
    expect(within(panel().getByRole("list", { name: "Look at this before you download" })).getByText("Jane: line 2")).toBeTruthy();
  });

  it("removes an added value again", async () => {
    await search("Jane met Zed.", [["Person", "Jane"]]);
    fireEvent.change(panel().getByLabelText("Text to add"), { target: { value: "Zed" } });
    press("Add to the list");
    expect(copyText()).not.toContain("Zed");
    press("Remove Zed from the list");
    expect(copyText()).toContain("Zed");
  });

  it("does not take two values with the same new text", async () => {
    await search("Jane met Tom.", [["Person", "Jane"], ["Person", "Tom"]]);
    for (const name of ["Jane", "Tom"]) {
      fireEvent.change(panel().getByLabelText(`New text of ${name}`), { target: { value: "Mary" } });
      fireEvent.blur(panel().getByLabelText(`New text of ${name}`));
    }
    expect(panel().getByText(/These values have the same new text: Jane, Tom/)).toBeTruthy();
    fireEvent.click(signOff());
    expect(button("Download Markdown").disabled).toBe(true);
  });
});

describe("the check before the download", { timeout: 20_000 }, () => {
  it("blocks the download on an original part, and names its line, until the person replaces it", async () => {
    await search("Jane Penworth called.\nAsk Penworth.", [["Person", "Jane Penworth"]]);
    fireEvent.click(signOff());
    expect(button("Download Markdown").disabled).toBe(true);
    const list = within(panel().getByRole("list", { name: "Original text in the copy" }));
    expect(list.getByText(/Line 2/).textContent).toContain("Penworth");
    expect(list.queryByRole("button", { name: /^Keep/ })).toBeNull();
    fireEvent.click(list.getByRole("button", { name: "Replace Penworth in line 2" }));
    expect(copyText()).not.toContain("Penworth");
    expect(panel().queryByRole("list", { name: "Original text in the copy" })).toBeNull();
    fireEvent.click(signOff());
    expect(button("Download Markdown").disabled).toBe(false);
  });

  it("asks about each place of a normal word, and counts the places that stay", async () => {
    await search("Rose Baker called.\nThe baker is open.\nMay a baker rise?", [["Person", "Rose Baker"]]);
    fireEvent.click(signOff());
    expect(button("Download DOCX").disabled).toBe(true);
    press("Keep baker in line 2");
    expect(button("Download DOCX").disabled).toBe(true);
    press("Keep baker in line 3");
    expect(panel().getByText(/You kept the text at 2 places\./)).toBeTruthy();
    fireEvent.click(signOff());
    expect(button("Download DOCX").disabled).toBe(false);
  });

  it("keeps all small-letter places of one word in one press", async () => {
    await search(`Rose Baker called.\n${"the baker\n".repeat(5)}`, [["Person", "Rose Baker"]]);
    press("Keep all 5 places of baker in small letters");
    expect(panel().queryByRole("list", { name: "Original text in the copy" })).toBeNull();
  });

  it("does not keep a place after a title or beside a name with the others, and lets the person undo", async () => {
    await search("Rose Baker called.\nthe baker\nmrs baker rang\nthe baker\nthe baker", [["Person", "Rose Baker"]]);
    press("Keep all 3 places of baker in small letters");
    const list = within(panel().getByRole("list", { name: "Original text in the copy" }));
    expect(list.getAllByRole("listitem")).toHaveLength(1);
    expect(list.getByText(/Line 3/)).toBeTruthy();
    const kept = () => within(panel().getByRole("list", { name: "Places that you kept" }));
    expect(kept().getAllByRole("listitem").map((item) => item.textContent!.match(/Line \d/)![0])).toEqual(["Line 2", "Line 4", "Line 5"]);
    press("Ask again about baker in line 4");
    expect(kept().getAllByRole("listitem")).toHaveLength(2);
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    press("Ask again about each place");
    expect(panel().queryByRole("list", { name: "Places that you kept" })).toBeNull();
  });

  it("finds a name that marks of bold text break, because the DOCX does not show the marks", async () => {
    await search("Jane Penworth called.\nJ**ane** left.", [["Person", "Jane Penworth"]]);
    fireEvent.click(signOff());
    expect(button("Download DOCX").disabled).toBe(true);
    press(/^Replace J\*\*ane in line 2$/);
    expect(copyText()).not.toMatch(/ane/);
  });

  it("names each refused value and each refused place with its line", async () => {
    const names = ["Asha", "Bertil", "Corin", "Delphi", "Edmund", "Farida", "Gideon"];
    await search(names.map((name) => `${name} and ${name}`).join("\n"), names.map((name) => ["Person", name]));
    for (const name of names.slice(0, 6)) press(`Keep the original of ${name}`);
    press("Show the places of Gideon");
    fireEvent.click(panel().getAllByRole("checkbox", { name: "Replace Gideon in line 7" })[0]!);
    const open = within(panel().getByRole("list", { name: "Look at this before you download" }));
    names.slice(0, 6).forEach((name, index) => expect(open.getByText(`${name}: line ${index + 1} (2 places)`)).toBeTruthy());
    expect(open.getByText("Gideon: line 7")).toBeTruthy();
  });

  it("lets the person keep a word that is also a last name with an initial", async () => {
    await search("Sam Cone called.\nA scone.", [["Person", "Sam Cone"]]);
    expect(within(panel().getByRole("list", { name: "Original text in the copy" })).getByText(/This can be a last name with an initial, or another word\./)).toBeTruthy();
    press("Keep scone in line 2");
    expect(panel().queryByRole("list", { name: "Original text in the copy" })).toBeNull();
  });

  it("gives the reason of each question", async () => {
    await search("Rose Baker, account number 12345678.\nthe baker\nending 5678\nsigned RB", [["Person", "Rose Baker"]]);
    const list = within(panel().getByRole("list", { name: "Original text in the copy" }));
    const [word, number, letters] = list.getAllByRole("listitem").map((item) => item.textContent);
    expect(word).toMatch(/This is also a normal word\./);
    expect(number).toMatch(/This can also be another number\./);
    expect(letters).toMatch(/These letters can also mean something else\./);
  });

  it("says what the check does not look for, and that a new number can be real in a rare case", async () => {
    await search("Jane called.", [["Person", "Jane"]]);
    const limits = panel().getByText(/The check does not look for/).textContent!;
    expect(limits).toMatch(/such as 3\.5 or 3-5/);
    expect(limits).toMatch(/initials in small letters/);
    expect(limits).toMatch(/such as tom\*lee\*/);
    expect(limits).toMatch(/a short last name in small letters with an initial that is not in the list/);
    expect(panel().getByText(/A new number can, in a rare case, belong to a real company or person/)).toBeTruthy();
  });

  it("needs the sign-off again after each change of the copy", async () => {
    await search("Jane met Tom.", [["Person", "Jane"], ["Person", "Tom"]]);
    expect(button("Download Markdown").disabled).toBe(true);
    fireEvent.click(signOff());
    expect(button("Download Markdown").disabled).toBe(false);
    press("Keep the original of Tom");
    expect(signOff().checked).toBe(false);
    expect(button("Download Markdown").disabled).toBe(true);
  });

  it("names what is open: quotes, images, dates, and the values that stay", async () => {
    await search("Jane met Tom on 01/03/2027. ![](x.png)", [["Person", "Jane"], ["Person", "Tom"], ["Person", "Nobody Here"]]);
    press("Keep the original of Tom");
    const open = within(panel().getByRole("list", { name: "Look at this before you download" }));
    expect(open.getByText(/1 quote of the model is not in the text/)).toBeTruthy();
    expect(open.getByText("Nobody Here")).toBeTruthy();
    expect(open.getByText(/did not read 1 image/)).toBeTruthy();
    expect(open.getByText("01/03/2027: line 1")).toBeTruthy();
    expect(open.getByText("Tom: line 1")).toBeTruthy();
  });

  it("names each part that was not checked", async () => {
    await search("Call 07700 900123.", [], 400);
    expect(within(panel().getByRole("list", { name: "Look at this before you download" })).getByText(/The model did not check part 1 \(lines 1 to 1\)/)).toBeTruthy();
  });
});

describe("the download", { timeout: 20_000 }, () => {
  it("gives no file while a part has no answer, also after the tick, and says why", async () => {
    await search("Zebedee Penworth called.", [], 403);
    fireEvent.click(signOff());
    press("Download Markdown");
    press("Download DOCX");
    expect(saved()).toEqual([]);
    expect([signOff().checked, signOff().disabled]).toEqual([false, true]);
    expect(panel().getByText(/^Assist did not check part 1 \(lines 1 to 1\), so you cannot use this copy yet.*"Send the parts that were not checked again"/)).toBeTruthy();
    expect(button("Send the parts that were not checked again")).toBeTruthy();
    expect(button("Remove the document")).toBeTruthy();
  });

  it("gives a new text and a new DOCX with no original value, and puts nothing in storage, the log, or a request", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const api = await search("Zebedee Penworth called. ![Zebedee](zebedee.png)<!-- Zebedee -->", [["Person", "Zebedee Penworth"]]);
    const calls = api.calls.length;
    fireEvent.click(signOff());
    press("Download Markdown");
    press("Download DOCX");
    const [markdown, docx] = saved();
    expect(markdown![0]).toMatch(/^clean-copy-\d{4}-\d\d-\d\d\.md$/);
    expect(docx![0]).toMatch(/^clean-copy-\d{4}-\d\d-\d\d\.docx$/);
    expect(markdown![1]).toBe(copyText());
    expect(markdown![1]).not.toMatch(/zebedee|penworth/i);
    expect(api.calls.slice(calls).filter(({ url }) => !url.includes("/usage"))).toEqual([]);
    expect(JSON.stringify([setItem.mock.calls, api.calls.slice(calls)])).not.toMatch(/zebedee|penworth/i);
    expect(document.body.textContent).not.toMatch(/anonym/i);
    expect(panel().getByText(/A person must read this copy before it goes to anyone/)).toBeTruthy();
  });

  it("releases the files of the download when the person removes the document", async () => {
    const release = vi.fn();
    vi.mocked(downloadFile).mockReturnValue(release);
    await search("Jane met Tom.", [["Person", "Jane"], ["Person", "Tom"]]);
    fireEvent.click(signOff());
    press("Download Markdown");
    press("Download DOCX");
    expect(release).not.toHaveBeenCalled();
    press("Remove the document");
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("goes when the person removes the document", async () => {
    await search("Jane met Tom.", [["Person", "Jane"]]);
    press("Keep the original of Jane");
    press("Remove the document");
    leaveWork();
    expect(panel().queryByRole("heading", { name: "Clean copy" })).toBeNull();
    expect(document.body.textContent).not.toContain("Jane met");
  });
});
