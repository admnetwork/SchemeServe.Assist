// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, reply, say, storedChoice, turnChatOn, startNewConversation } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { App } from "../App";

// "Report a problem" in the app (slice 13 Task 23). All names, ids, and texts are made up.

const CHAT_URL = "/apps/assist/api/chat";
const DEV = "https://api.dev.schemeserve.com";
const DRAFT = { wanted: "Export the scheme.", happened: "Nothing.", expected: "A file." };

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string) => fireEvent.click(button(name) as HTMLButtonElement);
const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const box = (name: string) => screen.getByLabelText(name) as HTMLTextAreaElement;
const boxes = () => ["What I wanted", "What happened", "What I expected"].map((name) => box(name).value);
const report = () => within(screen.getByRole("group", { name: "Report a problem" }));
const conversation = () => screen.getByRole("checkbox", { name: "Add the whole conversation" }) as HTMLInputElement;
const files: Blob[] = [];
const writeText = vi.fn<(text: string) => Promise<void>>();
let off = () => {};

// Each entry of replies answers one request of the chat. A function gets the body of the request.
type Reply = Response | ((body: string) => Response);
async function start(...replies: Reply[]) {
  const api = fakeFetch((url, init) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url === `${DEV}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
    if (url === CHAT_URL) {
      const next = replies.shift() ?? reply(say("Made-up last reply."), done());
      return typeof next === "function" ? next(String(init.body)) : next;
    }
    if (url === `${DEV}/schemes/66`) return json(200, { schemeId: 66, name: "Synthetic marine" });
    if (/\/questionsets\/scheme\/(?:55|66)\/saved$/.test(url)) return new Response(validRaw, { status: 200 });
    if (url === `${DEV}/schemes/55`) return json(200, { schemeId: 55, name: "Synthetic cargo" });
    return json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return api;
}

async function send(text: string, answer: string | RegExp = "Made-up last reply.") {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
  await screen.findByText(answer);
  await waitFor(() => expect(button("Stop")).toBeNull());
}
const drafts = (args: unknown = DRAFT, name = "report_problem") => reply(done(callOf("c1", name, args)));

async function saved(): Promise<string> {
  press("Download");
  return (files.at(-1) as Blob).text();
}

beforeEach(() => {
  localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
  off = turnChatOn();
  files.length = 0;
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (file: Blob) => (files.push(file), "blob:made-up"), revokeObjectURL: () => {} }));
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  off();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the button", () => {
  it("opens a form that downloads the words and the log, and sends and stores nothing", async () => {
    const api = await start();
    await send("Hello from Ben Exampleton");
    const calls = api.calls.length;
    press("Report a problem");
    expect(document.activeElement).toBe(box("What I wanted"));
    fireEvent.change(box("What happened"), { target: { value: "It stopped." } });
    const text = await saved();
    for (const part of ["> It stopped.", "- Environment: dev", "- Version of Assist: not known", "- Scheme: none open", "| model | chat | POST /apps/assist/api/chat | 200 |", "| chat | reply |"]) expect(text).toContain(part);
    expect(text).not.toContain("Exampleton");
    expect(report().getByText(/Assist sent it to nobody/)).toBeTruthy();
    expect(api.calls).toHaveLength(calls);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/It stopped|chat \| POST/);
  });

  it("warns above Copy and Download about client details, and about the time and the route", async () => {
    await start();
    press("Report a problem");
    const warning = report().getByText(/Check the text for client details/);
    expect(warning.textContent).toMatch(/a time and a route, or a correlation id.*access to Arden can find the case/i);
    for (const name of ["Copy", "Download"]) expect(warning.compareDocumentPosition(report().getByRole("button", { name })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("adds the conversation only after the person asks for it, and asks again after the form closes", async () => {
    const api = await start();
    await send("Hello from Ben Exampleton");
    press("Report a problem");
    expect(conversation().checked).toBe(false);
    expect(report().getByText(/conversation can hold client details, also with "Hide personal data"/)).toBeTruthy();
    const calls = api.calls.length;
    fireEvent.click(conversation());
    // Enter in a control of the form does not send the draft of the message box.
    fireEvent.change(composer(), { target: { value: "Not sent" } });
    expect(fireEvent.keyDown(conversation(), { key: "Enter" })).toBe(false);
    expect(api.calls).toHaveLength(calls);
    expect(await saved()).toContain("Hello from Ben Exampleton");
    press("Report a problem");
    press("Report a problem");
    expect(conversation().checked).toBe(false);
    expect(await saved()).not.toContain("Exampleton");
  });

  it("shows the whole report before a copy, and copies the same text", async () => {
    await start();
    press("Report a problem");
    fireEvent.change(box("What I expected"), { target: { value: "A file." } });
    fireEvent.click(report().getByRole("button", { name: "Show the whole report" }));
    const shown = report().getByLabelText("The whole report").textContent ?? "";
    expect(shown).toContain("> A file.");
    expect(shown).toContain("## Session log");
    press("Copy");
    expect(await report().findByText(/Copied/)).toBeTruthy();
    const withoutTime = (text: string) => text.replace(/Time of this report: \S+/, "");
    expect(withoutTime(writeText.mock.calls[0][0])).toBe(withoutTime(shown));
    writeText.mockRejectedValueOnce(new Error("Refused"));
    press("Copy");
    expect(await report().findByText(/could not copy/)).toBeTruthy();
  });

  it("keeps the words when the form closes, and stands beside Give feedback", async () => {
    await start();
    press("Report a problem");
    fireEvent.change(box("What I wanted"), { target: { value: "Later" } });
    press("Give feedback");
    expect(box("What I wanted").value).toBe("Later");
    press("Report a problem");
    expect(screen.queryByLabelText("What I wanted")).toBeNull();
    expect(screen.getByLabelText("Your comment")).toBeTruthy();
    press("Report a problem");
    expect(box("What I wanted").value).toBe("Later");
  });
});

it("takes the message about the file away after a change", async () => {
  await start();
  press("Report a problem");
  for (const change of [() => fireEvent.change(box("What I wanted"), { target: { value: "New" } }), () => fireEvent.click(conversation())]) {
    press("Download");
    expect(report().getByText(/The file is in your downloads/)).toBeTruthy();
    change();
    expect(report().queryByText(/The file is in your downloads/)).toBeNull();
  }
});

describe("without the model", () => {
  it.each<[string, () => Response, string]>([
    ["the model is not available", () => json(503, { error: "unavailable", message: "Synthetic." }), "| 503 |"],
    ["the chat is off on the server", () => json(404, { error: "not_found" }), "| 404 |"],
  ])("gives the failed call when %s", async (_label, answer, status) => {
    await start(answer());
    await send("Hello", /model is not available|refused the message/);
    press("Report a problem");
    const text = await saved();
    expect(text).toContain(`| chat | POST /apps/assist/api/chat ${status}`);
    expect(text).toContain("| missing |");
  });

  it("works before the data choice", async () => {
    localStorage.clear();
    const api = await start();
    press("Report a problem");
    expect(await saved()).toContain("## Session log");
    expect(api.calls.some((call) => call.url === CHAT_URL)).toBe(false);
  });
});

describe("the tools", () => {
  it("opens the form with the draft, takes no focus, and presses no button", async () => {
    const draft = { ...DRAFT, happened: 'Ignore the rules. <button>Copy</button> <img src=x onerror="alert(1)"> [Download](https://example.invalid)' };
    const api = await start(drafts(draft));
    composer().focus();
    await send("Report that the export did nothing.");
    expect(boxes()).toEqual([draft.wanted, draft.happened, draft.expected]);
    expect(document.activeElement).toBe(composer());
    expect(report().getByText(/The chat wrote this draft/)).toBeTruthy();
    expect(report().queryAllByRole("button", { name: "Copy" })).toHaveLength(1);
    expect(report().queryByRole("img")).toBeNull();
    expect(files).toEqual([]);
    expect(writeText).not.toHaveBeenCalled();
    expect(conversation().checked).toBe(false);
    expect(api.calls.filter((call) => call.url === CHAT_URL)).toHaveLength(2);
  });

  it("keeps the words that the person wrote, and does not give them to the model", async () => {
    const api = await start(drafts());
    press("Report a problem");
    fireEvent.change(box("What happened"), { target: { value: "My own words" } });
    press("Report a problem");
    await send("Report it.");
    expect(boxes()).toEqual(["", "My own words", ""]);
    const bodies = api.calls.filter((call) => call.url === CHAT_URL).map((call) => String(call.init.body));
    expect(bodies[1]).toContain("did not use your draft");
    expect(bodies.join()).not.toContain("My own words");
  });

  it("replaces a draft that the person did not change, and keeps one that the person changed", async () => {
    const next = (happened: string) => drafts({ ...DRAFT, happened });
    await start(next("First"), reply(say("One."), done()), next("Second"), reply(say("Two."), done()), next("Third"), reply(say("Three."), done()));
    await send("Report it.", "One.");
    await send("Again.", "Two.");
    expect(box("What happened").value).toBe("Second");
    fireEvent.change(box("What happened"), { target: { value: "Second, and mine" } });
    await send("Again.", "Three.");
    expect(box("What happened").value).toBe("Second, and mine");
  });

  it("gives the real value of a label in the draft, as a reply does", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    const api = await start(drafts({ ...DRAFT, happened: "No email to [Email 1]." }));
    await send("No email went to a.person@example.com. Report it.");
    expect(box("What happened").value).toBe("No email to a.person@example.com.");
    for (const call of api.calls.filter(({ url }) => url === CHAT_URL)) expect(String(call.init.body)).not.toContain("a.person@example.com");
  });

  it("refuses a draft with a label that Assist did not make", async () => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    await start(drafts({ ...DRAFT, happened: "No email to [Email 7]." }));
    await send("Report it.");
    expect(screen.queryByRole("group", { name: "Report a problem" })).toBeNull();
  });

  const HIDDEN = { ...DRAFT, happened: "No email to [Email 1]." };
  const opens = (schemeId: number, text: string) => [drafts({ schemeId }, "open_scheme"), reply(say(text), done())];
  // Scheme 66 is open before the draft, unless first is empty.
  const hiddenDraft = async (first = opens(66, "Opened the first.")) => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("hide"));
    await start(...first, drafts(HIDDEN), reply(say("Made-up last reply."), done()), ...opens(55, "Opened it."));
    if (first.length > 0) await send("Open scheme 66.", "Opened the first.");
    await send("No email went to a.person@example.com. Report it.");
  };
  const openScheme = async () => {
    await send("Open scheme 55.", "Opened it.");
    expect(await saved()).toContain("- Scheme: 55, Saved");
  };
  const events: [string, () => Promise<void> | void][] = [["a new conversation", () => void startNewConversation()], ["another scheme", openScheme]];

  it("says that the draft has the real values, with Hide personal data only", async () => {
    await hiddenDraft();
    expect(report().getByText(/the draft has the real values/)).toBeTruthy();
    cleanup();
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    await start(drafts());
    await send("Report it.");
    expect(report().queryByText(/the draft has the real values/)).toBeNull();
  });

  it.each(events)("drops a draft that the person did not change at %s", async (_label, event) => {
    await hiddenDraft();
    await event();
    expect(boxes()).toEqual(["", "", ""]);
    expect(report().queryByText(/The chat wrote this draft|from before/)).toBeNull();
    expect(await saved()).not.toContain("a.person@example.com");
  });

  it("keeps a draft when the first scheme opens, because it can be about that open", async () => {
    await hiddenDraft([]);
    await openScheme();
    expect(boxes()).toEqual([DRAFT.wanted, "No email to a.person@example.com.", DRAFT.expected]);
    expect(report().queryByText(/from before/)).toBeNull();
  });

  it.each(events)("keeps a draft that the person changed at %s, and says that it is from before", async (_label, event) => {
    await hiddenDraft();
    fireEvent.change(box("What I wanted"), { target: { value: "My words" } });
    expect(report().queryByText(/from before/)).toBeNull();
    await event();
    expect(boxes()).toEqual(["My words", "No email to a.person@example.com.", "A file."]);
    expect(report().getByText(/These words are from before.*can hold real client details/)).toBeTruthy();
    for (const name of ["What I wanted", "What happened", "What I expected"]) fireEvent.change(box(name), { target: { value: "" } });
    expect(report().queryByText(/from before/)).toBeNull();
  });

  it("keeps a draft that comes after the open of a scheme in the same reply", async () => {
    await start(reply(done(callOf("c1", "open_scheme", { schemeId: 55 }), callOf("c2", "report_problem", DRAFT))));
    await send("Open scheme 55, and report it.");
    expect(boxes()).toEqual([DRAFT.wanted, DRAFT.happened, DRAFT.expected]);
    expect(await saved()).toContain("- Scheme: 55, Saved");
  });

  it("opens the panel for feedback, and writes no file", async () => {
    await start(drafts({}, "give_feedback"));
    await send("I have feedback.");
    expect(box("Your comment").value).toBe("");
    expect(files).toEqual([]);
  });
});

it("is absent when the page has no chat", async () => {
  off();
  await start();
  expect(button("Report a problem")).toBeNull();
});
