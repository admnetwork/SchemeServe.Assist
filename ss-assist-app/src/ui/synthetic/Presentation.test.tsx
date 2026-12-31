// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAct, type OpenAct } from "../../../test/act-stream";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { viewFile, viewWords } from "../../../test/file-viewer";
import { smallSet } from "../../../test/outcome-scheme";
import { page, q, setOf } from "../../../test/property-owners-set";
import { actPhaseLine } from "../../domain/act-stream";
import { App } from "../App";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { downloadFile } from "../../jobs/download";
import { pageWork } from "./page-work";

// The presentation of an answer set in the page (slice 13 Task 38). All names, values, and ids are made up.

vi.mock("../../jobs/download", () => ({ downloadFile: vi.fn() }));

const SCHEME = { schemeId: 40001, name: "Synthetic homes", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7, insurers: [], viaAgent: false };
type Item = { id: string; label: string; values: string[]; row: { table: string; number: number } | null };
type Body = { task: string; items: Item[] };
// One list for each row, and one for the other answers. The words are those of the question.
function blocksOf({ items }: Body, leave: (item: Item) => boolean = () => false) {
  const key = ({ row }: Item) => (row === null ? "" : `${row.table} ${row.number}`);
  return [...new Set(items.map(key))].map((title) => ({ kind: "list", title: title || null, statements: items.filter((item) => key(item) === title && !leave(item)).map(({ id, label, values }) => ({ text: `${label}: ${values.join(" ")}`, ids: [id] })) })).filter(({ statements }) => statements.length > 0);
}

function server(answer: (body: Body) => Response | Promise<Response>, set: object = smallSet()) {
  return fakeFetch((url, init) => {
    const { pathname, search } = new URL(url, "http://localhost");
    if (pathname === "/apps/assist/api/act") return answer(JSON.parse(String(init.body)) as Body);
    if (pathname === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (pathname === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (pathname.startsWith("/questionsets/scheme/")) return json(200, { ...set, schemeId: 40001 });
    if (pathname.startsWith("/rules")) return json(200, []);
    if (pathname === "/schemes/" && search !== "") return json(200, { skip: 0, size: 20, sortBy: null, sortDirection: "ASC", totalItemCount: 1, items: [SCHEME] });
    if (pathname.startsWith("/schemes/")) return json(200, SCHEME);
    return json(200, { totalItemCount: 0, items: [] });
  });
}
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const good = (body: Body) => json(200, { blocks: blocksOf(body), model: "glm", durationMs: 5, issues: [] });

async function makeSet(...given: Parameters<typeof server>) {
  const api = server(...given);
  render(<App page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} fetch={api.fetch} />);
  fireEvent.click(await screen.findByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic homes, id 40001" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Make answer sets" })).toHaveProperty("disabled", false));
  press("Make answer sets");
  await panel().findByLabelText("Outcome");
  press("Make");
  await panel().findByRole("button", { name: "Write the presentation of answer set 1" }, { timeout: 8_000 });
  return api;
}
const write = () => press("Write the presentation of answer set 1");

beforeEach(() => {
  localStorage.clear();
  vi.mocked(downloadFile).mockClear();
});
afterEach(cleanup);

describe("the presentation of an answer set", () => {
  it("writes and proves the text, shows each section, and downloads both files", { timeout: 20_000 }, async () => {
    const api = await makeSet(good);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const clock = vi.spyOn(pageWork, "date").mockReturnValue(new Date(2031, 4, 6));
    write();
    expect(await panel().findByText("Assist found each answer in the text.")).toBeTruthy();
    expect(within(panel().getByRole("list", { name: "Sections of answer set 1" })).getAllByText("Passed").length).toBeGreaterThan(0);
    press("Download Markdown");
    press("Download DOCX");
    const [name, bytes] = vi.mocked(downloadFile).mock.calls[0]!;
    expect(await viewFile("View Markdown")).toEqual({ name, text: new TextDecoder().decode(bytes as Uint8Array) });
    expect((await viewWords("View DOCX")).name).toBe(vi.mocked(downloadFile).mock.calls[1]![0]);
    const names = vi.mocked(downloadFile).mock.calls.map(([name]) => name);
    expect(names).toEqual([expect.stringMatching(/^synthetic-submission-40001-set-1-2031-05-06\.md$/), expect.stringMatching(/\.docx$/)]);
    expect(new TextDecoder().decode(vi.mocked(downloadFile).mock.calls[0]![1] as Uint8Array)).toMatch(/Synthetic[^]*Created: 6 May 2031/);
    expect(JSON.stringify(setItem.mock.calls)).not.toContain("BuildingSum");
    expect(api.calls.every(({ url, init }) => (init.method ?? "GET") === "GET" || url.startsWith("/apps/assist/"))).toBe(true);
    clock.mockRestore();
    setItem.mockRestore();
  });

  it("names each answer that failed the proof, and still gives the download", { timeout: 20_000 }, async () => {
    await makeSet((body) => json(200, { blocks: blocksOf(body, ({ label }) => /ClaimsYN|Claims YN/.test(label)), model: "glm", durationMs: 5, issues: [] }));
    write();
    expect(await panel().findByText(/^This document failed the check of Assist\./)).toBeTruthy();
    expect(within(panel().getByRole("list", { name: "Answers that failed the check" })).getByText(/Claims ?YN/)).toBeTruthy();
    press("Download Markdown");
    expect(vi.mocked(downloadFile).mock.calls[0]![0]).toMatch(/-failed-check\.md$/);
  });

  // Slice 11 Task 38: from the lines of the act route to the text on the page.
  it("counts the sections at work, and says what the model does in them", { timeout: 20_000 }, async () => {
    const open: { act: OpenAct; body: Body }[] = [];
    // The presentation has one section for each page.
    const pageOf = (n: number) => page(`Page${n}`, [q(`Rooms${n}`, "Number", { required: true })]);
    await makeSet((body) => {
      const act = openAct(actPhaseLine(open.length === 0 ? "writing" : "thinking"));
      open.push({ act, body });
      return act.response;
    }, setOf([pageOf(1), pageOf(2), pageOf(3)]));
    write();
    const line = (text: RegExp) => waitFor(() => expect(panel().getByText(text).closest(".working-line")).not.toBeNull());
    await line(new RegExp(`^Assist has 0 of 3 sections, 3 at work\\. ${PHASE_TEXT.working}$`));
    const { act, body } = open[0]!;
    act.end(await good(body).json());
    await line(/^Assist has 1 of 3 sections, 2 at work\./);
  });

  it("stops the work, and keeps the document when the person shows another view", { timeout: 20_000 }, async () => {
    let calls = 0;
    await makeSet(() => {
      calls += 1;
      return new Promise<Response>(() => undefined);
    });
    write();
    press("Stop the presentation of answer set 1");
    expect(await panel().findByText(/^You stopped the work/)).toBeTruthy();
    const before = calls;
    press("Open or find");
    press("Make answer sets");
    expect(await panel().findByText(/^You stopped the work/)).toBeTruthy();
    expect(calls).toBe(before);
  });

  it("does not do the opposite action after a second press, and keeps the focus in the panel", { timeout: 20_000 }, async () => {
    const calls: (AbortSignal | null | undefined)[] = [];
    const api = await makeSet(() => new Promise<Response>(() => undefined));
    const sent = () => {
      calls.splice(0, calls.length, ...api.calls.filter(({ url }) => url.endsWith("/api/act")).map(({ init }) => init.signal));
      return calls.length;
    };
    const writeButton = screen.getByRole("button", { name: "Write the presentation of answer set 1" });
    fireEvent.click(writeButton);
    fireEvent.click(writeButton);
    await waitFor(() => expect(sent()).toBeGreaterThan(0));
    expect(panel().queryByText(/^You stopped the work/)).toBeNull();
    expect(calls.some((signal) => signal?.aborted)).toBe(false);
    const before = calls.length;
    const stop = screen.getByRole("button", { name: "Stop the presentation of answer set 1" });
    stop.focus();
    fireEvent.click(stop);
    fireEvent.click(stop);
    expect(await panel().findByText(/^You stopped the work/)).toBeTruthy();
    await new Promise((done) => setTimeout(done, 100));
    expect(sent()).toBe(before);
    expect(panel().getByText(/^You stopped the work/)).toBeTruthy();
    expect(document.activeElement).toBe(panel().getByRole("heading", { name: "Presentation of answer set 1" }));
  });

  it("shows an error and no download when the check itself fails", { timeout: 20_000 }, async () => {
    await makeSet(good);
    const pause = vi.spyOn(pageWork, "pause").mockRejectedValue(new Error("broken"));
    write();
    expect(await panel().findByText(/^Assist could not check the text/)).toBeTruthy();
    expect(panel().queryByText(/Assist is checking the text/)).toBeNull();
    expect(panel().queryByRole("button", { name: /^Download/ })).toBeNull();
    pause.mockRestore();
  });

  it("offers the tidy and the untidy style", { timeout: 20_000 }, async () => {
    const styles: string[] = [];
    await makeSet((body) => {
      styles.push((body as unknown as { style: string }).style);
      return good(body);
    });
    fireEvent.change(panel().getByLabelText("Style of answer set 1"), { target: { value: "untidy" } });
    write();
    await panel().findByText("Assist found each answer in the text.");
    expect(new Set(styles)).toEqual(new Set(["untidy"]));
  });
});
