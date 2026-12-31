// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";

// The rows of a lookup in the chat follow the data choice (slice 13 Task 49), in the whole app. Each value is made up.

const CHAT_URL = "/apps/assist/api/chat";
const MARK = "ZQMARK";
const DATA = "ss-assist.chat-data";
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
const SET = setWithPages([{ ...question("Trade", "FileLookup"), fileLookup: "71" }]);
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const LOOKUP = {
  dataLookupId: 71,
  displayName: "Made-up trades",
  rowCount: 2,
  columns: [{ position: 1, name: "Trade", dataType: "NVarChar" }],
  rows: [{ rowNumber: 1, items: [`${MARK} one`] }, { rowNumber: 2, items: [`${MARK} two`] }],
};

function server(replies: ChatEvent[][]) {
  let n = 0;
  return fakeFetch((url) => {
    const path = new URL(url, "https://assist.invalid").pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === "/users/self") return json(200, { firstname: "Test", surname: "Person" });
    if (path === "/schemes/") return json(200, page([SCHEME]));
    if (path === "/schemes/55") return json(200, SCHEME);
    if (path === "/datalookups/") return json(200, page([{ dataLookupId: 71, displayName: "Made-up trades" }]));
    if (path === "/datalookups/71") return json(200, LOOKUP);
    if (path.startsWith("/questionsets/scheme/")) return json(200, SET);
    if (path === CHAT_URL) return reply(...(replies[n++] ?? [say("Done."), done()]));
    return json(404, { error: "not_found" });
  });
}

const chats = (api: FakeFetch) => api.calls.filter(({ url }) => url === CHAT_URL).map(({ init }) => String(init.body));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const idle = () => waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
async function send(text: string) {
  const box = screen.getByLabelText("Message to Assist");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}
async function open(api: FakeFetch) {
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  press("Open or find");
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  press("Find");
  fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
  await within(screen.getByRole("region", { name: "Proposal" })).findByRole("heading", { name: /Open Synthetic cargo/ });
}
const READ = [done(callOf("c1", "read_lookups", { lookupId: 71 }))];

let off = () => {};
beforeEach(() => {
  localStorage.clear();
  off = turnChatOn();
});
afterEach(() => {
  cleanup();
  off();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the rows of a lookup in the chat", () => {
  it("with Hide personal data, no request holds a row, and the model gets made-up rows", async () => {
    localStorage.setItem(DATA, storedChoice("hide"));
    const api = server([READ]);
    await open(api);
    await send("What is in the trade lookup?");
    await waitFor(() => expect(chats(api)).toHaveLength(2));
    await idle();
    expect(chats(api).filter((body) => body.includes(MARK))).toEqual([]);
    expect(chats(api)[1]).toContain("madeUpRows");
  });

  it("with no choice, nothing goes to the chat", async () => {
    const api = server([READ]);
    await open(api);
    await send("What is in the trade lookup?");
    expect(chats(api)).toEqual([]);
    expect((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value).toBe("What is in the trade lookup?");
  });

  it("with Use real data, the rows go out, and they leave the conversation after a change to Hide personal data", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
    const api = server([READ, [say("Read it."), done()]]);
    await open(api);
    await send("What is in the trade lookup?");
    await waitFor(() => expect(chats(api)).toHaveLength(2));
    await idle();
    expect(chats(api)[1]).toContain(`${MARK} one`);
    press(/^Personal data:/);
    press("Hide personal data");
    await send("And now?");
    await waitFor(() => expect(chats(api)).toHaveLength(3));
    await idle();
    expect(chats(api)[2]).not.toContain(MARK);
    // A row goes to the chat route only, and not to storage, a log, or another call.
    expect(api.calls.filter(({ url, init }) => url !== CHAT_URL && String(init.body ?? "").includes(MARK))).toEqual([]);
    expect(JSON.stringify([setItem.mock.calls, logs.map((log) => log.mock.calls)])).not.toContain(MARK);
  });

  it("after a change to Hide personal data, a search of the rows and the arguments from then leave the conversation", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const api = server([
      [done(callOf("c1", "search_scheme", { text: "zq", source: "lookups" }))],
      // The model saw a hit in a row, so its next arguments can hold a cell.
      [done(callOf("c2", "search_scheme", { text: `${MARK} two`, source: "lookups" }))],
      [say("Found it."), done()],
    ]);
    await open(api);
    await send("Search the lookups");
    await waitFor(() => expect(chats(api)).toHaveLength(3));
    await idle();
    expect(chats(api)[2]).toContain(`${MARK} two`);
    expect(chats(api)[2]).toContain("row 2, column Trade");
    press(/^Personal data:/);
    press("Hide personal data");
    await send("And now?");
    await waitFor(() => expect(chats(api)).toHaveLength(4));
    await idle();
    expect(chats(api)[3]).not.toContain(MARK);
    expect(chats(api)[3]).not.toContain("row 2, column Trade");
    expect(chats(api)[3]).not.toContain("Hits: ");
  });
});
