// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, openReply, reply, say, storedChoice, turnChatOn, type OpenReply } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json, type FakeFetch } from "../../../test/fake-fetch";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";

// Fast and Deep, and the data choice, in the whole app (slice 13 Task 11). All names and values are made up.

const CHAT_URL = "/apps/assist/api/chat";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODE = "ss-assist.chat-mode";
const DATA = "ss-assist.chat-data";
const REASON = "Send is off. First choose how the chat uses personal data.";

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };

type Next = ChatEvent[] | ((init: RequestInit) => Response);

function server(replies: Next[] = []) {
  let n = 0;
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const path = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    if (path === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (path === `${DEV}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
    if (path === `${DEV}/schemes/`) return json(200, page([SCHEME]));
    if (path === `${DEV}/schemes/55`) return json(200, SCHEME);
    if (path === `${DEV}/datalookups/`) return json(200, page([]));
    if (path === `${DEV}/questionsets/scheme/55/saved`) return new Response(validRaw, { status: 200 });
    if (path === CHAT_URL) {
      const next = replies[n];
      n += 1;
      if (next === undefined) return reply(say(`Made-up reply ${n}.`), done());
      return typeof next === "function" ? next(init) : reply(...next);
    }
    return json(404, { error: "not_found" });
  });
}

async function start(api: FakeFetch) {
  const view = render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return view;
}

const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const radio = (name: string) => screen.queryByRole("radio", { name }) as HTMLInputElement | null;
const pick = (name: string) => fireEvent.click(radio(name) as HTMLInputElement);
// The data choice has two buttons, and a pick closes it.
const choose = (name: string) => fireEvent.click(button(name) as HTMLButtonElement);
const pressed = (name: string) => button(name)?.getAttribute("aria-pressed");
const press = (name: string) => fireEvent.click(button(name) as HTMLButtonElement);
const idle = () => waitFor(() => expect(button("Stop")).toBeNull());
const bodies = (api: FakeFetch) => api.calls.filter((call) => call.url === CHAT_URL).map((call) => JSON.parse(String(call.init.body)) as { mode: string });
const modes = (api: FakeFetch) => bodies(api).map((body) => body.mode);
const describedBy = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

function send(text: string) {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.keyDown(composer(), { key: "Enter" });
}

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

describe("the first use", () => {
  it("preselects no data choice, keeps Send off, and gives the reason", async () => {
    const api = server();
    await start(api);
    expect(pressed("Use real data")).toBe("false");
    expect(pressed("Hide personal data")).toBe("false");
    send("Hello");
    expect(button("Send")?.disabled).toBe(true);
    fireEvent.submit(composer().form as HTMLFormElement);
    expect(composer().value).toBe("Hello");
    expect(bodies(api)).toEqual([]);
    expect(screen.getByText(REASON).getAttribute("role")).toBe("status");
    expect(describedBy(composer())).toBe(REASON);
    expect(localStorage.getItem(DATA)).toBeNull();
  });

  it("sends after the person picks real data, and keeps the draft until then", async () => {
    const api = server();
    await start(api);
    send("Hello");
    choose("Use real data");
    expect(screen.queryByText(REASON)).toBeNull();
    expect(composer().value).toBe("Hello");
    press("Send");
    await screen.findByText("Made-up reply 1.");
    expect(modes(api)).toEqual(["fast"]);
  });

  it("sends after the person picks Hide personal data, and keeps the choice", async () => {
    const api = server();
    await start(api);
    choose("Hide personal data");
    expect(localStorage.getItem(DATA)).toBe(storedChoice("hide"));
    send("Hello");
    await screen.findByText("Made-up reply 1.");
    expect(button("Personal data: hidden")).toBeTruthy();
    expect(bodies(api)).toHaveLength(1);
  });

  it("states what the model gets, the limits, and the place of the data", async () => {
    await start(server());
    expect(describedBy(button("Use real data") as HTMLElement)).toBe("The model gets text, answers, and lookup rows as they are. In a case or a submission, code holds back each password, access code, and bank or card number that it recognizes.");
    const text = screen.getByRole("group", { name: "How can the chat use personal data?" }).textContent;
    for (const part of [
      "The chat gets labels, such as [Client name 1], and no lookup rows.",
      "Code knows only the cases that Assist read in this conversation.",
      "It usually misses other people, such as a director or a broker, and it does not find registration or passport numbers.",
      "In each text, it finds an email, a UK postcode, a phone number, and a National Insurance number by the usual form.",
      "It does not do so in the text that you type.",
      "In a case, the chat does not get an answer whose question is not in the Published question set, apart from a yes, a no, or a short number.",
      "Code can miss a name in free text.",
      "With real data, the model can put data of a case or a submission in the address of a SchemeServe request, and SchemeServe keeps the address in its log.",
      "An answer can be less exact.",
      "Assist cannot take back what the model already got.",
      "This choice is for the chat. For a scheme change, the chat sends your words to a second model task.",
      // Slice 13 Task 49: the rows of a lookup follow the choice.
      "A lookup is a table of the account, such as a list of trades.",
      "With real data, the chat gets its rows, and the mapping sends a list of more than 255 options when a value matches none of them.",
      "With hidden data, and before you choose, the chat gets the names of the columns, the number of rows, and made-up rows.",
      "The mapping sends the options of a list of 255 or fewer with each choice, because the model must choose one of them.",
      "Assist stores no case data and no client data on its server.",
      "Cloudflare states that it does not train on the content. It states that it keeps the content only as long as it needs it to give the reply, with limited exceptions, for example for legal duties.",
      "It can keep computed data of a prompt in a cache, and it does not state for how long.",
    ])
      expect(text).toContain(part);
    expect(text).not.toContain("Not available yet");
  });

  it("keeps the important gaps in view in a few words, and the rest in a closed part", async () => {
    await start(server());
    const hide = describedBy(button("Hide personal data") as HTMLElement);
    for (const gap of ["a name in free text", "a director or a broker", "registration or passport numbers"]) expect(hide).toContain(gap);
    expect(hide.split(" ").length).toBeLessThan(45);
    const details = screen.getByText("More on personal data").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("a UK postcode");
    expect(details.textContent).toContain("It can keep computed data of a prompt in a cache");
    const group = screen.getByRole("group", { name: "How can the chat use personal data?" });
    const inView = (group.textContent ?? "").replace(details.textContent ?? "", "");
    expect(inView).toContain("Assist stores no case data and no client data on its server.");
    expect(inView.split(" ").length).toBeLessThan(100);
  });

  it("does not send a draft when the person presses Enter on a setting", async () => {
    await start(server());
    choose("Use real data");
    // fireEvent gives false when the page prevents the default action, which is a submit of the form.
    for (const name of ["Fast", "Deep"]) expect(fireEvent.keyDown(radio(name) as HTMLElement, { key: "Enter" })).toBe(false);
  });
});

describe("the choice after the first use", () => {
  it("closes at the pick, moves the focus to the message box, and leaves one line that opens it again", async () => {
    await start(server());
    choose("Use real data");
    expect(button("Use real data")).toBeNull();
    expect(document.activeElement).toBe(composer());
    const toggle = button("Personal data: real data") as HTMLButtonElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")?.contains(button("Use real data"))).toBe(true);
    expect(pressed("Use real data")).toBe("true");
    choose("Hide personal data");
    expect(button("Personal data: hidden")).toBeTruthy();
    expect(button("Hide personal data")).toBeNull();
  });

  it("closes an open choice when a turn starts", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    await start(server());
    press("Personal data: real data");
    send("Hello");
    await screen.findByText("Made-up reply 1.");
    expect(button("Use real data")).toBeNull();
  });

  it("shows the same settings after a reload, and stores nothing else", async () => {
    const api = server();
    const view = await start(api);
    choose("Use real data");
    pick("Deep");
    send("Private made-up text");
    await screen.findByText("Made-up reply 1.");
    await idle();
    expect(Object.fromEntries(Object.entries(localStorage))).toEqual({ [MODE]: "deep", [DATA]: storedChoice("real") });
    expect(sessionStorage).toHaveLength(0);
    view.unmount();

    await start(api);
    expect(radio("Deep")?.checked).toBe(true);
    expect(button("Personal data: real data")).toBeTruthy();
    send("Again");
    await screen.findByText("Made-up reply 2.");
    expect(modes(api)).toEqual(["deep", "deep"]);
  });

  it("asks again when the stored choice is one that this version does not have", async () => {
    localStorage.setItem(DATA, "other");
    const api = server();
    await start(api);
    expect(pressed("Use real data")).toBe("false");
    expect(pressed("Hide personal data")).toBe("false");
    send("Hello");
    expect(bodies(api)).toEqual([]);
    expect(screen.getByText(REASON)).toBeTruthy();
  });
});

describe("Fast and Deep", () => {
  beforeEach(() => localStorage.setItem(DATA, storedChoice("real")));

  it("starts in Fast, and says what Deep costs", async () => {
    await start(server());
    expect(radio("Fast")?.checked).toBe(true);
    expect(radio("Deep")?.checked).toBe(false);
    const text = describedBy(screen.getByRole("group", { name: "Speed or depth" }));
    expect(text).toContain("It can think for minutes and usually costs more.");
    expect(text).toContain("A change applies from the next message.");
    // The line in view gives the cost only while Deep is on.
    expect(screen.queryByText("Deep can take minutes and usually costs more.")).toBeNull();
    pick("Deep");
    expect(screen.getByText("Deep can take minutes and usually costs more.")).toBeTruthy();
  });

  it("applies a change from the next message, and not to the turn that runs", async () => {
    const open: OpenReply[] = [];
    const api = server([
      (init) => {
        open.push(openReply(init.signal));
        return open[0].response;
      },
    ]);
    await start(api);
    send("First");
    await waitFor(() => expect(open).toHaveLength(1));
    expect(radio("Deep")?.disabled).toBe(false);
    pick("Deep");
    open[0].send(done(callOf("c1", "find_scheme", { text: "Synthetic" })));
    await screen.findByText("Made-up reply 2.");
    expect(modes(api)).toEqual(["fast", "fast"]);
    await idle();
    send("Second");
    await screen.findByText("Made-up reply 3.");
    expect(modes(api)).toEqual(["fast", "fast", "deep"]);
  });

  it("keeps the mode of a paused turn after Continue", async () => {
    const same = (id: string) => [done(callOf(id, "find_scheme", { text: "Synthetic" }))];
    const api = server([same("c1"), same("c2")]);
    await start(api);
    send("First");
    await waitFor(() => expect(button("Continue")).toBeTruthy());
    pick("Deep");
    press("Continue");
    await screen.findByText("Made-up reply 3.");
    expect(modes(api)).toEqual(["fast", "fast", "fast"]);
  });

  it.each<[string, ChatEvent[]]>([
    ["reaches its time limit", [{ type: "error", error: "time-limit", message: "Synthetic." }]],
    ["is cut", [{ type: "end", end: "cut" }]],
    // The stream closes with no last event.
    ["loses its connection", []],
  ])("offers Fast for one reply when a Deep reply %s, and leaves the switch on Deep", async (_name, last) => {
    localStorage.setItem(MODE, "deep");
    const same = (id: string) => [done(callOf(id, "find_scheme", { text: "Synthetic" }))];
    const api = server([[say("A part"), ...last], same("c1"), same("c2")]);
    await start(api);
    send("Hard question");
    await waitFor(() => expect(button("Try in Fast")).toBeTruthy());
    expect(radio("Deep")?.checked).toBe(true);
    press("Try in Fast");
    // The offer covers the whole reply, also after a pause.
    await waitFor(() => expect(button("Continue")).toBeTruthy());
    press("Continue");
    await screen.findByText("Made-up reply 4.");
    await idle();
    expect(radio("Deep")?.checked).toBe(true);
    expect(localStorage.getItem(MODE)).toBe("deep");
    send("Next");
    await screen.findByText("Made-up reply 5.");
    expect(modes(api)).toEqual(["deep", "fast", "fast", "fast", "deep"]);
  });
});

// Another tab writes the storage, and the browser then sends the event to this tab.
describe("a change in another tab", () => {
  const same = (id: string) => [done(callOf(id, "find_scheme", { text: "Synthetic" }))];
  function otherTab(value: string | null) {
    if (value === null) localStorage.removeItem(DATA);
    else localStorage.setItem(DATA, storedChoice(value));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: DATA, newValue: value, storageArea: localStorage })));
  }

  it("takes over the choice of the other tab, and lets the draft go", async () => {
    const api = server();
    await start(api);
    send("Hello");
    otherTab("real");
    expect(screen.queryByText(REASON)).toBeNull();
    press("Send");
    await screen.findByText("Made-up reply 1.");
  });

  it("asks again when the other tab stores a value that this version does not know, and the question closes after the pick", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const api = server();
    await start(api);
    otherTab("other");
    expect(pressed("Use real data")).toBe("false");
    send("Hello");
    expect(bodies(api)).toEqual([]);
    choose("Use real data");
    expect(button("Personal data: real data")).toBeTruthy();
    expect(button("Use real data")).toBeNull();
  });

  it("reads the choice at the moment of a send, also before the event comes", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const api = server();
    await start(api);
    localStorage.setItem(DATA, "other");
    send("Hello");
    expect(await screen.findByText(REASON)).toBeTruthy();
    expect(composer().value).toBe("Hello");
    expect(bodies(api)).toEqual([]);
  });

  it("does not stop a turn that runs", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const open: OpenReply[] = [];
    const api = server([
      (init) => {
        open.push(openReply(init.signal));
        return open[0].response;
      },
    ]);
    await start(api);
    send("First");
    await waitFor(() => expect(open).toHaveLength(1));
    otherTab("other");
    open[0].send(done(callOf("c1", "find_scheme", { text: "Synthetic" })));
    await screen.findByText("Made-up reply 2.");
    expect(modes(api)).toHaveLength(2);
  });

  it("holds Continue of a paused turn until the person picks again", async () => {
    localStorage.setItem(DATA, storedChoice("real"));
    const api = server([same("c1"), same("c2")]);
    await start(api);
    send("First");
    await waitFor(() => expect(button("Continue")).toBeTruthy());
    otherTab("other");
    expect(button("Continue")?.disabled).toBe(true);
    choose("Use real data");
    press("Continue");
    await screen.findByText("Made-up reply 3.");
  });
});

describe("the other senders", () => {
  const settings = () => [radio("Fast"), button("Use real data"), screen.queryByText(REASON)];

  async function openScheme() {
    press("Open or find");
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
    press("Find");
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    await within(screen.getByRole("region", { name: "Proposal" })).findByRole("heading", { name: /Open Synthetic cargo/ });
  }

  it("sends nothing with a scheme open and no data choice", async () => {
    const api = server();
    await start(api);
    await openScheme();
    expect(screen.getByText(REASON)).toBeTruthy();
    send("Make the shop name optional.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.calls.some((call) => call.url === ACT_URL)).toBe(false);
    expect(bodies(api)).toEqual([]);
  });

  it("shows no setting when the page has no chat, and asks for no data choice", async () => {
    off();
    const api = server();
    await start(api);
    expect(settings()).toEqual([null, null, null]);
    expect(composer().hasAttribute("aria-describedby")).toBe(false);
    expect(screen.getByText("Open a scheme or a case first.")).toBeTruthy();
  });
});
