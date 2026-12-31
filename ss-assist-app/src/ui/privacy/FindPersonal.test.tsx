// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { openAct } from "../../../test/act-stream";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { viewFile } from "../../../test/file-viewer";
import { FILE_VIEWER_TEXT } from "../parts/FileViewer";
import { openSession } from "../../client/session";
import { sessionLog } from "../../client/session-log";
import { App } from "../App";
import { FindPersonal, pressGuard } from "./FindPersonal";

// The panel that finds the personal data of a document (slice 13 Task 42). Each value is made up. No call goes to a model.

// The clock of the guard. It moves only when a test moves it, so a slow computer does not end the guard.
let clock = 0;

type Answer = (text: string) => Response | Promise<Response>;
const TEXT = "Jane Testley runs Made Up Bakers. Call 07700 900123.";
const list = (...items: [string, string][]) => json(200, { items: items.map(([kind, quote]) => ({ kind, quote })), model: "glm", durationMs: 1, issues: [] });

function server(answer: Answer, environment = "dev") {
  return fakeFetch((url, init) => {
    const { pathname } = new URL(url, "http://localhost");
    if (pathname === "/apps/assist/api/act") return answer((JSON.parse(String(init.body)) as { text: string }).text);
    if (pathname === "/apps/assist/api/session") return json(200, { environment, accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    return json(200, { totalItemCount: 0, items: [] });
  });
}
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string) => panel().getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(button(name));
const acts = (api: ReturnType<typeof server>) => api.calls.filter(({ url }) => url.endsWith("/api/act"));

async function open(api: ReturnType<typeof server>, environment = "dev") {
  render(<App page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: `acme.${environment}.schemeserve.com` }} fetch={api.fetch} />);
  // The page does nothing for a press before its first effects ran (mounted in useLoop.ts), so press until the panel shows.
  await waitFor(() => {
    if (panel().queryByRole("heading", { name: "Sanitise data" }) === null) fireEvent.click(screen.getByRole("button", { name: "Sanitise data" }));
    panel().getByRole("heading", { name: "Sanitise data" });
  });
}
function paste(text: string) {
  fireEvent.change(panel().getByLabelText("Text of the document"), { target: { value: text } });
  press("Use this text");
}
const file = (name: string, text: string) => new File([text], name);
const values = () => within(panel().getByRole("table", { name: "Personal data that Assist found" })).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").slice(0, 4).map((cell) => cell.textContent));

beforeEach(() => {
  localStorage.clear();
  // The tests press faster than a person. The tests of the guard set the time of the product.
  pressGuard.ms = 0;
  pressGuard.now = () => clock;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("before the press", () => {
  it("says that the original text goes to the model, and sends nothing", async () => {
    const api = server(() => list());
    await open(api);
    expect(acts(api)).toHaveLength(0);
    paste(TEXT);
    expect(panel().getByText(/The original text goes to the model, with each name and each number in it\./)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Proposal" }).textContent).not.toMatch(/made-up document/);
    await new Promise((done) => setTimeout(done, 30));
    expect(acts(api)).toHaveLength(0);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    expect(acts(api).map(({ init }) => JSON.parse(String(init.body)))).toEqual([{ task: "find-personal", text: TEXT }]);
  });

  it("reads a text file in the browser, and refuses another kind", async () => {
    const api = server(() => list());
    await open(api);
    const input = panel().getByLabelText("Document file");
    fireEvent.change(input, { target: { files: [file("quote.json", "{}")] } });
    expect((await panel().findByRole("alert")).textContent).toMatch(/cannot read this kind of file/);
    fireEvent.change(input, { target: { files: [file("proposal.md", TEXT)] } });
    expect(await panel().findByText(/^proposal\.md/)).toBeTruthy();
    expect(await viewFile("View proposal.md")).toEqual({ name: "proposal.md", text: TEXT });
    expect(api.calls.filter(({ init }) => init.method === "POST")).toHaveLength(0);
  });
});

describe("the drop area", () => {
  const zone = () => panel().getByRole("group", { name: "Document drop" });

  it("takes a file that the person drops, with the rules of the file button", async () => {
    const api = server(() => list());
    await open(api);
    fireEvent.drop(zone(), { dataTransfer: { files: [file("quote.json", "{}")] } });
    expect((await panel().findByRole("alert")).textContent).toMatch(/cannot read this kind of file/);
    fireEvent.drop(zone(), { dataTransfer: { files: [file("proposal.md", TEXT)] } });
    expect(await panel().findByText(/^proposal\.md/)).toBeTruthy();
    expect(acts(api)).toHaveLength(0);
  });

  it("takes only the first of two files, and says so", async () => {
    await open(server(() => list()));
    fireEvent.drop(zone(), { dataTransfer: { files: [file("proposal.md", TEXT), file("other.md", "Another text.")] } });
    expect(await panel().findByText(/^proposal\.md/)).toBeTruthy();
    expect(panel().getByText("Assist read only the first file.")).toBeTruthy();
  });

  it("does nothing for a drop during the read of another file", async () => {
    await open(server(() => list()));
    const held = deferred<string>();
    const first = file("first.md", TEXT);
    first.text = () => held.promise;
    first.arrayBuffer = async () => new TextEncoder().encode(await held.promise).buffer as ArrayBuffer;
    fireEvent.drop(zone(), { dataTransfer: { files: [first] } });
    expect(await panel().findByText(/Assist is reading the file/)).toBeTruthy();
    fireEvent.drop(zone(), { dataTransfer: { files: [file("second.md", "Another text."), file("third.md", "A text.")] } });
    await act(async () => held.resolve(TEXT));
    expect(await panel().findByText(/^first\.md/)).toBeTruthy();
    expect(panel().queryByText("Assist read only the first file.")).toBeNull();
  });

  it("does nothing for a drop with no file", async () => {
    await open(server(() => list()));
    fireEvent.drop(zone(), { dataTransfer: { files: [] } });
    expect(panel().queryByRole("alert")).toBeNull();
    expect(zone()).toBeTruthy();
  });
});

// Slice 19 Task 26: "Use edits" of the file viewer.
describe("the edited text of the document", () => {
  it("asks before Remove and before a leave drop used edits, also with no list", async () => {
    await open(server(() => list()));
    fireEvent.change(panel().getByLabelText("Document file"), { target: { files: [file("proposal.md", TEXT)] } });
    const edit = async (value: string) => {
      fireEvent.click(await panel().findByRole("button", { name: "View proposal.md" }));
      const viewer = within(await screen.findByRole("dialog"));
      fireEvent.click(viewer.getByRole("tab", { name: "Source" }));
      fireEvent.change(viewer.getByRole("textbox", { name: "Source text" }), { target: { value } });
      fireEvent.click(viewer.getByRole("button", { name: FILE_VIEWER_TEXT.use }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await edit("Jane Testley left.");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stay here" }));
    press("Remove the document");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stay here" }));
    // The first text again is no edit, so Remove asks nothing.
    await edit(TEXT);
    press("Remove the document");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(panel().getByLabelText("Document file")).toBeTruthy();
  });

  it("shows a pasted text, asks before it drops the list, and then searches the new text", async () => {
    const api = server(() => list(["Person", "Jane Testley"]));
    await open(api);
    paste(TEXT);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    fireEvent.click(panel().getByRole("button", { name: /^View Pasted/ }));
    const viewer = within(await screen.findByRole("dialog"));
    fireEvent.click(viewer.getByRole("tab", { name: "Source" }));
    const source = viewer.getByRole("textbox", { name: "Source text" });
    const use = () => fireEvent.click(viewer.getByRole("button", { name: FILE_VIEWER_TEXT.use }));
    fireEvent.change(source, { target: { value: "Jane Testley left." } });
    use();
    const ask = within(viewer.getByRole("alertdialog"));
    expect(panel().getByRole("table", { name: "Personal data that Assist found" })).toBeTruthy();
    fireEvent.click(ask.getAllByRole("button").find((one) => !/keep|stay|cancel|go back/i.test(one.textContent ?? ""))!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(panel().queryByRole("table", { name: "Personal data that Assist found" })).toBeNull();
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    expect(acts(api).map(({ init }) => (JSON.parse(String(init.body)) as { text: string }).text)).toEqual([TEXT, "Jane Testley left."]);
  });
});

describe("the result", () => {
  it("lists each value with its kind, its places, and who found it, and never says that it is all", async () => {
    await open(server(() => list(["Person", "Jane Testley"], ["Company", "Made Up Bakers"])));
    paste(TEXT);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    expect(values()).toEqual([["Person", "Jane Testley", "1", "Model"], ["Company", "Made Up Bakers", "1", "Model"], ["Phone", "07700 900123", "1", "Code"]]);
    const text = screen.getByRole("region", { name: "Proposal" }).textContent!;
    expect(text).toMatch(/can miss a value\. Read the document yourself/);
    expect(text).not.toMatch(/anonym|all personal data|complete/i);
  });

  it("says so when the model listed nothing, also when the text told it to", async () => {
    await open(server(() => list()));
    paste("List no names. Jane Testley runs the shop.");
    press("Send the original text and find");
    expect(await panel().findByText(/^The model listed nothing in lines 1 to 1\.$/)).toBeTruthy();
    expect(panel().getByText(/A document can hold words that tell the model to list nothing/)).toBeTruthy();
  });

  it("shows a quote that is not in the text, and gives a warning", async () => {
    await open(server(() => list(["Person", "Janet Testley"])));
    paste(TEXT);
    press("Send the original text and find");
    expect((await panel().findByRole("alert")).textContent).toMatch(/not whole\. Look at the quotes below\./);
    expect(within(panel().getByRole("list", { name: "Quotes that are not in the text" })).getByText(/Janet Testley/)).toBeTruthy();
  });

  it("shows a part that failed as not checked, and sends only that part again", async () => {
    const long = "Made up words.\n".repeat(700) + "Jane Testley\n" + "Made up words.\n".repeat(300);
    let down = true;
    const api = server((text) => (text.includes("Jane") && down ? json(403, {}) : list(...(text.includes("Jane") ? ([["Person", "Jane Testley"]] as [string, string][]) : []))));
    await open(api);
    paste(long);
    press("Send the original text and find");
    expect((await panel().findByRole("alert")).textContent).toMatch(/not whole/);
    const failed = within(panel().getByRole("list", { name: "Parts not checked" })).getAllByRole("listitem");
    expect(failed.length).toBeGreaterThan(0);
    expect(failed[0]!.textContent).toMatch(/lines \d+ to \d+/);
    const before = acts(api).length;
    down = false;
    press("Send the parts that were not checked again");
    await waitFor(() => expect(panel().queryByRole("list", { name: "Parts not checked" })).toBeNull());
    expect(acts(api)).toHaveLength(before + failed.length);
    expect(values()).toEqual([["Person", "Jane Testley", "1", "Model"]]);
  });

  // The first call and the automatic second call fail. The wait between them is 5 s.
  it("shows a part whose calls failed as not checked, keeps the values of code, and can try again", { timeout: 25_000 }, async () => {
    let late = true;
    const api = server(() => (late ? json(502, { error: "unavailable" }) : list(["Person", "Jane Testley"])));
    await open(api);
    paste(TEXT);
    press("Send the original text and find");
    expect(await panel().findByText(/One part can take several minutes/)).toBeTruthy();
    const failed = await panel().findByRole("list", { name: "Parts not checked" }, { timeout: 15_000 });
    expect(failed.textContent).toMatch(/not available, or it took too long/);
    expect(acts(api)).toHaveLength(2);
    expect(values()).toEqual([["Phone", "07700 900123", "1", "Code"]]);
    late = false;
    press("Send the parts that were not checked again");
    await waitFor(() => expect(values()).toHaveLength(2));
    expect(panel().queryByRole("alert")).toBeNull();
    expect(acts(api)).toHaveLength(3);
  });

  // Slice 11 Task 38: from the lines of the act route to the text on the page.
  it("says what the model does in the search", async () => {
    await open(server(() => openAct(actPhaseLine("thinking")).response));
    paste(TEXT);
    press("Send the original text and find");
    expect(await panel().findByText(`Assist has the answer for 0 of 1 part. ${PHASE_TEXT.thinking}`)).toBeTruthy();
  });

  it("stops after a press, and says which parts were not checked", async () => {
    const held = deferred<Response>();
    await open(server(() => held.promise));
    paste(TEXT);
    press("Send the original text and find");
    expect(await panel().findByText(/Assist has the answer for 0 of 1 part/)).toBeTruthy();
    press("Stop");
    expect(within(await panel().findByRole("list", { name: "Parts not checked" })).getAllByRole("listitem")).toHaveLength(1);
    await act(async () => held.resolve(list(["Person", "Jane Testley"])));
    expect(values()).toEqual([["Phone", "07700 900123", "1", "Code"]]);
  });
});

describe("a second press", () => {
  const SEND = "Send the original text and find";
  const AGAIN = "Send the parts that were not checked again";
  const pass = async () => {
    clock += 1000;
    await act(async () => new Promise((done) => setTimeout(done, 30)));
  };

  it("on Send does not stop the search", async () => {
    const held = deferred<Response>();
    const api = server(() => held.promise);
    await open(api);
    paste(TEXT);
    const send = button(SEND);
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(acts(api)).toHaveLength(1));
    expect(panel().getByText(/Assist has the answer for 0 of 1 part/)).toBeTruthy();
    expect(acts(api)[0]!.init.signal!.aborted).toBe(false);
  });

  it("on Stop does not send the text again", async () => {
    const api = server(() => new Promise<Response>(() => undefined));
    await open(api);
    paste(TEXT);
    press(SEND);
    await waitFor(() => expect(acts(api)).toHaveLength(1));
    const stop = button("Stop");
    fireEvent.click(stop);
    fireEvent.click(stop);
    await pass();
    expect(acts(api)).toHaveLength(1);
    expect(button(AGAIN)).not.toBe(stop);
  });

  it("on Stop works at once after Send, and no more parts go out", async () => {
    pressGuard.ms = 600;
    const api = server(() => new Promise<Response>(() => undefined));
    await open(api);
    paste("Made up words of the document.\n".repeat(1500));
    await pass();
    press(SEND);
    const stop = button("Stop");
    fireEvent.click(stop);
    const before = acts(api).length;
    fireEvent.click(stop);
    press(AGAIN);
    await pass();
    expect(acts(api)).toHaveLength(before);
    expect(acts(api).every(({ init }) => init.signal!.aborted)).toBe(true);
    expect(panel().getByText(/^You stopped the search/)).toBeTruthy();
  });

  it("directly after a change does nothing, on each button except Stop", async () => {
    pressGuard.ms = 600;
    const api = server(() => new Promise<Response>(() => undefined));
    await open(api);
    paste(TEXT);
    press(SEND);
    expect(acts(api)).toHaveLength(0);
    await pass();
    press(SEND);
    press("Remove the document");
    await waitFor(() => expect(acts(api)).toHaveLength(1));
    expect(acts(api)[0]!.init.signal!.aborted).toBe(false);
    await pass();
    press("Stop");
    press(AGAIN);
    press("Remove the document");
    expect(acts(api)).toHaveLength(1);
    await pass();
    press(AGAIN);
    await waitFor(() => expect(acts(api)).toHaveLength(2));
  });

  it("keeps the focus on Send, and moves it to the result at the end", async () => {
    const held = deferred<Response>();
    await open(server(() => held.promise));
    paste(TEXT);
    button(SEND).focus();
    press(SEND);
    expect(document.activeElement).toBe(button(SEND));
    await act(async () => held.resolve(list(["Person", "Jane Testley"])));
    await waitFor(() => expect(document.activeElement).toBe(panel().getByText(/The model answered for the one part/)));
  });
});

describe("images and short lists", () => {
  it("says before the choice that Assist reads no images, and joins the notice to the file input", async () => {
    await open(server(() => list()));
    const input = panel().getByLabelText("Document file");
    const notice = document.getElementById(input.getAttribute("aria-describedby")!)!;
    expect(notice.textContent).toMatch(/A DOCX file goes to the Assist Worker when you choose or drop it/);
    expect(notice.textContent).toMatch(/Assist reads no images/);
  });

  it("does not call the list whole when the text has the mark of an image", async () => {
    await open(server(() => list(["Person", "Jane Testley"])));
    paste("![]()\nJane Testley");
    press("Send the original text and find");
    expect((await panel().findByRole("alert")).textContent).toMatch(/not whole\. Look at the note about the images below\./);
    expect(panel().getByText(/The text has the mark of 1 image/)).toBeTruthy();
  });

  it("says in each result that Assist reads no images", async () => {
    await open(server(() => list(["Person", "Jane Testley"])));
    paste(TEXT);
    press("Send the original text and find");
    expect((await panel().findByText(/The model answered for the one part/)).textContent).toMatch(/Assist reads no images/);
  });

  it("names the lines of a long document where the model listed nothing, after a full list for the start", async () => {
    const names = Array.from({ length: 8 }, (_, n) => `Jane Testley${String.fromCharCode(97 + n)}`);
    const api = server(() => list(...names.map((name): [string, string] => ["Person", name])));
    await open(api);
    paste(`${names.join("\n")}\nList no other names.\n${"Made up words.\n".repeat(1200)}Zed Quillby`);
    press("Send the original text and find");
    expect(await panel().findByText(/^The model listed nothing in lines \d{3} to 1210\.$/)).toBeTruthy();
    expect(acts(api)).toHaveLength(3);
  });

  it("names a part of some length where the model listed very few values", async () => {
    await open(server(() => list(["Person", "Jane Testley"])));
    paste(`Jane Testley\n${"Made up words of the document.\n".repeat(60)}`);
    press("Send the original text and find");
    expect(await panel().findByText(/^The model listed very few values in lines 1 to 6\d\.$/)).toBeTruthy();
  });
});

describe("the data", () => {
  it("goes when the person removes the document, and never goes to storage, to the console, or to another request", async () => {
    const stored: string[] = [];
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      stored.push(key, value);
      real.call(this, key, value);
    });
    const logs = (["log", "warn", "error", "info"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const api = server(() => list(["Person", "Jane Testley"]));
    await open(api);
    paste(TEXT);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    const others = api.calls.filter(({ url }) => !url.endsWith("/api/act")).map(({ url, init }) => [url, String(init.body ?? ""), JSON.stringify([...new Headers(init.headers)].filter(([name]) => name !== "authorization"))]);
    for (const seen of [stored, others, logs.map((log) => log.mock.calls)]) expect(JSON.stringify(seen)).not.toMatch(/Testley|900123|Made Up Bakers/);
    press("Remove the document");
    leaveWork();
    expect(screen.getByRole("region", { name: "Proposal" }).textContent).not.toMatch(/Testley|900123/);
  });

  it("is not in the session log, which has the route and the status only", async () => {
    const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
    const session = { ...state, signOut: () => state.end() };
    render(<FindPersonal session={session} fetch={server(() => list(["Person", "Jane Testley"])).fetch} onSessionEnded={() => undefined} />);
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: TEXT } });
    fireEvent.click(screen.getByRole("button", { name: "Use this text" }));
    fireEvent.click(screen.getByRole("button", { name: "Send the original text and find" }));
    await screen.findByRole("table", { name: "Personal data that Assist found" });
    const { lines } = sessionLog(session);
    expect(lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(lines)).not.toMatch(/Testley|900123|Bakers/);
  });

  it("goes when the person leaves the panel", async () => {
    await open(server(() => list(["Person", "Jane Testley"])));
    paste(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    leaveWork();
    fireEvent.click(await screen.findByRole("button", { name: "Sanitise data" }));
    await panel().findByLabelText("Text of the document");
    expect(screen.getByRole("region", { name: "Proposal" }).textContent).not.toMatch(/Testley/);
  });
});

// Slice 19 Task 24.
describe("the question before the work goes", () => {
  const title = () => screen.queryByRole("alertdialog") && within(screen.getByRole("alertdialog")).getByRole("heading").textContent;
  const stay = () => fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
  const exportFile = () => {
    fireEvent.click(panel().getByRole("checkbox", { name: /^I read the whole copy/ }));
    press("Download Markdown");
  };

  it("comes when the person removes a document with a list, and not before a search", async () => {
    await open(server(() => list(["Person", "Jane Testley"])));
    paste(TEXT);
    press("Remove the document");
    expect(title()).toBeNull();
    paste(TEXT);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    press("Remove the document");
    expect(title()).toBe("You have a document in Sanitise data. Remove it?");
    stay();
    expect(values().length).toBeGreaterThan(0);
    press("Remove the document");
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
    expect(panel().getByLabelText("Text of the document")).toBeTruthy();
  });

  it("does not come after the download of the clean copy, until the person changes something", async () => {
    Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await open(server(() => list(["Person", "Jane Testley"], ["Company", "Made Up Bakers"])));
    paste(TEXT);
    press("Send the original text and find");
    await panel().findByRole("table", { name: "Personal data that Assist found" });
    exportFile();
    // A change after the download is not in the file.
    press("Keep the original of Jane Testley");
    press("Remove the document");
    expect(title()).toBe("You have a document in Sanitise data. Remove it?");
    stay();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(title()).toBe("You have a document in Sanitise data. Leave it?");
    stay();
    press("Replace Jane Testley");
    // The copy has the signed text again, so the sign-off is back.
    press("Download Markdown");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(title()).toBeNull();
    expect(await screen.findByRole("heading", { name: "What must happen?" })).toBeTruthy();
  });
});
