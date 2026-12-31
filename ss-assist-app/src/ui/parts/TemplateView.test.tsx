// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../../test/dialog";
import { deferred, fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { sessionLog } from "../../client/session-log";
import { UNREAD_TEMPLATE_TEXT } from "../../domain/bundle/templates";
import { FileAccessProvider } from "./file-access";
import { markdownDocument } from "../../domain/office/file-document";
import { FILE_VIEWER_TEXT, ViewButton } from "./FileViewer";
import { SourceReaderProvider } from "./source-reader";
import { TEMPLATE_VIEW_TEXT, templateDocument } from "../../jobs/template-file";
import { TemplateView } from "./TemplateView";

// The View of a document template (slice 19 Task 27). All names and texts are made up.

const SIGNED = "https://schemeservedevuk.blob.core.windows.net/archive/7/documenttemplate_id_31_2.qsd?sv=1&sig=made-up-signature";
const RECORD = { documentTemplateId: 31, schemeId: 12, insurerId: 0, name: "Made-up schedule", type: "QSD", fileExtension: "qsd", fileUrl: SIGNED };
const TEXT = "<p>Made-up words</p>";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const answers = (record: () => Response | Promise<Response>, file: () => Response = () => new Response(TEXT)): FetchHandler => (url) => {
  if (url === SIGNED) return file();
  if (new URL(url).pathname === "/documenttemplates/31") return record();
  throw new Error("no route");
};

function setup(handler: FetchHandler = answers(() => json(200, RECORD)), more?: ReactNode) {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const fake = fakeFetch(handler);
  const onSessionEnded = vi.fn();
  const view = render(
    <StrictMode>
      <FileAccessProvider accessGroup="Administrators">
        <SourceReaderProvider session={opened.session} fetch={fake.fetch} onSessionEnded={onSessionEnded}>
          <TemplateView id={31} name="Made-up schedule" />
          {more}
        </SourceReaderProvider>
      </FileAccessProvider>
    </StrictMode>,
  );
  return { ...view, calls: fake.calls, onSessionEnded, session: opened.session };
}
const button = () => screen.getByRole("button", { name: "View Made-up schedule" });
const press = () => fireEvent.click(button());

describe("View of a document template", () => {
  it("reads the record and its file at the press only, and opens the file", async () => {
    const { calls } = setup();
    expect(calls).toEqual([]);
    press();
    press();
    expect(screen.getByRole("status").textContent).toBe(TEMPLATE_VIEW_TEXT.reading);
    const dialog = await screen.findByRole("dialog", { name: "Made-up schedule.qsd" });
    expect(calls.map(({ url, init }) => [init.method ?? "GET", url])).toEqual([["GET", "https://api.dev.schemeserve.com/documenttemplates/31"], ["GET", SIGNED]]);
    fireEvent.click(within(dialog).getByRole("tab", { name: "Source" }));
    expect(within(dialog).getByRole<HTMLTextAreaElement>("textbox", { name: "Source text" }).value).toBe(TEXT);
    expect(within(dialog).queryByRole("button", { name: FILE_VIEWER_TEXT.use })).toBeNull();
  });

  it("sends no request after an edit, and reads the file again at the next press", async () => {
    const { calls } = setup();
    press();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Source" }));
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "<p>Two</p>" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave them" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls).toHaveLength(2);
    press();
    await screen.findByRole("dialog");
    expect(calls).toHaveLength(4);
  });

  it("keeps the signed link and the file out of the page, the browser storage, and the log", async () => {
    const store = vi.spyOn(Storage.prototype, "setItem");
    const print = (["log", "info", "warn", "error"] as const).map((name) => vi.spyOn(console, name));
    const { calls, session } = setup();
    press();
    await screen.findByRole("dialog");
    await waitFor(() => expect(sessionLog(session).lines.length).toBeGreaterThanOrEqual(2));
    const log = JSON.stringify(sessionLog(session).lines);
    for (const secret of ["made-up-signature", "Made-up words"]) {
      expect(document.documentElement.outerHTML).not.toContain(secret);
      expect(log).not.toContain(secret);
    }
    expect([store, ...print].flatMap((spy) => spy.mock.calls)).toEqual([]);
    // The Worker of Assist gets no call, and storage gets no token and no referrer.
    expect(calls.filter(({ url }) => !/^https:\/\/(api\.dev\.schemeserve\.com|schemeservedevuk\.blob\.core\.windows\.net)\//.test(url))).toEqual([]);
    expect(calls[1]!.init).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    expect(new Headers(calls[1]!.init.headers).has("authorization")).toBe(false);
  });

  it.each([
    ["a template that is not there", answers(() => json(404, {})), UNREAD_TEMPLATE_TEXT["not-found"]],
    ["a refused template", answers(() => json(403, {})), UNREAD_TEMPLATE_TEXT.forbidden],
    ["a template with no file", answers(() => json(200, { ...RECORD, fileUrl: null })), UNREAD_TEMPLATE_TEXT["no-file"]],
    ["a link to another host", answers(() => json(200, { ...RECORD, fileUrl: "https://files.example.invalid/a.qsd?sig=made-up-signature" })), UNREAD_TEMPLATE_TEXT["bad-link"]],
    ["a file that storage refuses", answers(() => json(200, RECORD), () => new Response("", { status: 403 })), UNREAD_TEMPLATE_TEXT["file-unreadable"]],
    ["an error of SchemeServe", answers(() => json(500, { error: "made-up-signature" })), TEMPLATE_VIEW_TEXT.failed],
  ])("says why it cannot show %s", async (_name, handler, reason) => {
    setup(handler);
    press();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(reason);
    expect(alert.textContent).not.toMatch(/signature|https:/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells the page that the session ended", async () => {
    const { onSessionEnded } = setup(answers(() => json(401, {})));
    press();
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalled());
  });

  it("does not fetch the file after the list closes", async () => {
    let give: (response: Response) => void = () => {};
    const { calls, unmount } = setup(answers(() => new Promise((done) => (give = done))));
    press();
    await waitFor(() => expect(calls).toHaveLength(1));
    unmount();
    give(json(200, RECORD));
    await new Promise((done) => setTimeout(done, 20));
    expect(calls).toHaveLength(1);
  });

  it("has no button with no session to read with", () => {
    render(<TemplateView id={31} name="Made-up schedule" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("two presses of View on one page", () => {
  const linkOf = (id: string) => SIGNED.replace("_31_", `_${id}_`);
  // Each file waits until the test gives it. An abort stops the wait, as in a browser.
  function openTwo() {
    const files = { "31": deferred<Response>(), "32": deferred<Response>() };
    const { calls, unmount, session } = setup(
      (url, init) => {
        const id = url.includes("32") ? "32" : "31";
        if (new URL(url).pathname === `/documenttemplates/${id}`) return json(200, { ...RECORD, documentTemplateId: Number(id), fileUrl: linkOf(id) });
        const stopped = new Promise<Response>((_, fail) => init.signal?.addEventListener("abort", () => fail(init.signal!.reason as Error)));
        return Promise.race([files[id].promise, stopped]);
      },
      <>
        <TemplateView id={32} name="Second" />
        <ViewButton label="View summary" file={() => markdownDocument("summary.md", "# One", "export-summary")} />
      </>,
    );
    const fileCall = async (id: string) => {
      await waitFor(() => expect(calls.some(({ url }) => url === linkOf(id))).toBe(true));
      return calls.find(({ url }) => url === linkOf(id))!;
    };
    return { files, fileCall, unmount, session, press: (name: string) => fireEvent.click(screen.getByRole("button", { name })) };
  }
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

  it("opens the file of the last press only, and stops the older read with no error", async () => {
    const page = openTwo();
    page.press("View Made-up schedule");
    const older = await page.fileCall("31");
    page.press("View Second");
    expect(older.init.signal?.aborted).toBe(true);
    const newer = await page.fileCall("32");
    expect(newer.init.signal?.aborted).toBe(false);
    // One button reads, and the older one says nothing.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    page.files["32"].resolve(new Response(TEXT));
    await screen.findByRole("dialog", { name: "Second.qsd" });
    page.files["31"].resolve(new Response(TEXT));
    await settle();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect([screen.queryByRole("alert"), screen.queryByText(TEMPLATE_VIEW_TEXT.reading)]).toEqual([null, null]);
  });

  it("opens nothing over a file of another kind that the person opened later", async () => {
    const page = openTwo();
    page.press("View Made-up schedule");
    const older = await page.fileCall("31");
    page.press("View summary");
    expect(older.init.signal?.aborted).toBe(true);
    await settle();
    expect(screen.getAllByRole("dialog").map((one) => one.querySelector("h2")!.textContent)).toEqual(["summary.md"]);
    expect(screen.queryByText(TEMPLATE_VIEW_TEXT.reading)).toBeNull();
  });

  it("can read the older template again after its read stopped", async () => {
    const page = openTwo();
    page.press("View Made-up schedule");
    await page.fileCall("31");
    page.press("View Second");
    page.press("View Made-up schedule");
    page.files["31"].resolve(new Response(TEXT));
    await screen.findByRole("dialog", { name: "Made-up schedule.qsd" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("stops the read of the file when the list closes", async () => {
    const page = openTwo();
    page.press("View Made-up schedule");
    const call = await page.fileCall("31");
    page.unmount();
    expect(call.init.signal?.aborted).toBe(true);
  });
});

describe("the file of a template", () => {
  const bytes = new TextEncoder().encode("%PDF-1.7");

  it.each([
    ["qsd", "Schedule", "Schedule.qsd", "qsd"],
    ["QSD", "Schedule.qsd", "Schedule.qsd", "qsd"],
    ["html", "Schedule", "Schedule.html", "html"],
    ["pdf", "Schedule 1.2", "Schedule 1.2.pdf", "pdf"],
    ["docx", "Schedule", "Schedule.docx", "other"],
    ["doc", "Schedule", "Schedule.doc", "other"],
    ["qsd", null, "template 31.qsd", "qsd"],
  ])("with the end %s and the name %s is %s", (fileExtension, name, shown, kind) => {
    expect(templateDocument(31, name, { fileExtension, bytes })).toMatchObject({ name: shown, kind, place: "document-template" });
  });
});
