// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, header, json } from "../../../test/fake-fetch";
import { fakeMicrophone, recordedIn, type FakeMicrophone } from "../../../test/fake-recorder";
import { openCookieSession } from "../../client/cookie-session";
import { JOB_HEADER } from "../../domain/usage/job-context";
import { MAX_AUDIO_BYTES, readTranscribeRequest, type TranscribeRequestBody } from "../../domain/voice/transcribe";
import { MicrophoneButton, MicrophoneLine, MicrophoneOff } from "./Microphone";
import { useDictation, VOICE_TEXT } from "./useDictation";

// The microphone with a fake recorder (slice 13 Task 25). The clock is a fake clock. Every text is made up.

const NOTE = "The usual note of the box.";
const ROUTE = "/apps/assist/api/transcribe";
const heard = (text: string, audioMs: number | null = 60_000, speechMs: number | null = audioMs, unsure = false, overlapWords: number | null = null) => json(200, { text, audioMs, speechMs, unsure, overlapWords });

type Reply = Response | Promise<Response>;
type Setup = { replies?: ((body: TranscribeRequestBody) => Reply)[]; mic?: FakeMicrophone; draft?: string; blocked?: () => string | undefined; off?: string; asSpoken?: boolean; names?: readonly string[] };

function start({ replies = [], mic = fakeMicrophone(), draft = "", ...rest }: Setup = {}) {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const bodies: TranscribeRequestBody[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const api = fakeFetch((url, init) => {
    if (url !== ROUTE) return new Response(null, { status: 204 });
    const body = JSON.parse(String(init.body)) as TranscribeRequestBody;
    expect(readTranscribeRequest(body)).toMatchObject({ ok: true });
    bodies.push(body);
    signals.push(init.signal);
    return replies[bodies.length - 1]?.(body) ?? heard(`Text ${bodies.length}.`);
  });
  const sent = vi.fn();
  function Box({ item }: { item?: number }) {
    const [value, setValue] = useState(draft);
    const input = useRef<HTMLTextAreaElement>(null);
    const dictation = useDictation({ session, fetch: api.fetch, value, onValue: setValue, item, names: () => rest.names ?? [], blocked: rest.blocked, browser: mic.browser });
    return (
      <form onSubmit={sent}>
        <textarea ref={input} aria-label="Box" value={value} onChange={(event) => setValue(event.target.value)} />
        <MicrophoneButton dictation={dictation} input={input} off={rest.off} asSpoken={rest.asSpoken} />
        <MicrophoneOff dictation={dictation} off={rest.off} />
        <MicrophoneLine dictation={dictation} input={input} asSpoken={rest.asSpoken} note={NOTE} />
        <i>{dictation.busy ? "busy" : "free"}</i>
      </form>
    );
  }
  const view = render(<Box item={55} />);
  return { mic, bodies, signals, api, sent, session, view, open: (item: number) => view.rerender(<Box item={item} />) };
}

const box = () => screen.getByLabelText("Box") as HTMLTextAreaElement;
const microphone = () => screen.getByRole("button", { name: /^(Start|Stop) the microphone$/ });
const isStop = () => microphone().getAttribute("aria-label") === "Stop the microphone";
const press = (name: string) => act(() => void fireEvent.click(screen.getByRole("button", { name })));
// Presses the button, and says yes to its question.
function throwAway(name: string): void {
  act(() => void fireEvent.click(screen.getByRole("button", { name })));
  act(() => void fireEvent.click(screen.getByRole("button", { name: "Yes, throw it away" })));
}
const pressMicrophone = () => act(() => void fireEvent.click(microphone()));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const status = () => screen.getByRole("status").textContent;
const alerts = () => screen.queryAllByRole("alert").map((item) => item.textContent).join(" ");
async function talk(ms: number) {
  await pressMicrophone();
  await pass(ms);
  await pressMicrophone();
  await pass(100);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a recording", () => {
  it("puts the text in the box, sends no message, and turns the microphone off", async () => {
    const { mic, bodies, sent, api } = start({ replies: [() => heard("The roof is flat.")], names: ["EML"] });
    expect(isStop()).toBe(false);
    await pressMicrophone();
    await pass(3000);
    expect(isStop()).toBe(true);
    expect(status()).toBe(VOICE_TEXT.status.on);
    expect(screen.getByRole("timer").textContent).toBe("0:03");
    expect(screen.getByText("busy")).toBeTruthy();
    await pressMicrophone();
    expect(mic.isOn()).toBe(false);
    expect(status()).toBe(VOICE_TEXT.status.writing);
    await pass(100);
    expect(box().value).toBe("The roof is flat.");
    expect(status()).toBe(VOICE_TEXT.status.done);
    expect(screen.getByText("free")).toBeTruthy();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(bodies).toMatchObject([{ type: "audio/webm;codecs=opus", language: "en", names: ["EML"] }]);
    expect(header(api.calls[0].init, JOB_HEADER)).toMatch(/^job=/);
    expect(mic.recorders[0].options.audioBitsPerSecond).toBeLessThanOrEqual(64_000);
  });

  it("puts the text at the cursor, and keeps the text of the box", async () => {
    start({ draft: "Before after", replies: [() => heard("spoken")] });
    act(() => {
      box().focus();
      box().setSelectionRange(6, 6);
    });
    await talk(3000);
    expect(box().value).toBe("Before spoken after");
    expect(box().selectionStart).toBe(13);
  });

  it("puts the text at the end when nobody used the box", async () => {
    start({ draft: "Before", replies: [() => heard("spoken")] });
    act(() => box().setSelectionRange(0, 0));
    await talk(3000);
    expect(box().value).toBe("Before spoken");
    expect(box().selectionStart).toBe(13);
  });

  it("follows the changes of the person during the recording", async () => {
    start({ draft: "One two", replies: [() => heard("spoken")] });
    act(() => {
      box().focus();
      box().setSelectionRange(3, 3);
    });
    await pressMicrophone();
    await pass(1000);
    fireEvent.change(box(), { target: { value: "Number One two" } });
    await pressMicrophone();
    await pass(100);
    expect(box().value).toBe("Number One spoken two");
  });

  it("stops with Escape and keeps the text", async () => {
    const { mic } = start({ replies: [() => heard("The roof.")] });
    await pressMicrophone();
    await pass(2000);
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(mic.isOn()).toBe(false);
    await pass(100);
    expect(box().value).toBe("The roof.");
  });

  it("says that the model is not available when the server cannot check the limit", async () => {
    start({ replies: [() => json(503, { error: "limit_unavailable" })] });
    await talk(2000);
    expect(alerts()).toContain("The model is not available now.");
    expect(screen.getByRole("button", { name: "Try again, part 1" })).toBeTruthy();
  });

  it("writes nothing to browser storage", async () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    start({ replies: [() => json(503, { error: "unavailable" })] });
    await talk(2000);
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });
});

describe("a long talk", () => {
  it("records a long talk in complete parts, with no time between two parts", async () => {
    const { mic, bodies } = start({ replies: [() => heard("one two three"), () => heard("two three four five"), () => heard("four five six"), () => heard("five six seven")] });
    await talk(100_000);
    expect(bodies.length).toBe(4);
    const times = bodies.map((body) => recordedIn(body.audio));
    times.forEach(({ from, to }, at) => {
      expect(to - from).toBeLessThanOrEqual(29_000);
      if (at > 0) expect(times[at - 1].to - from).toBeGreaterThanOrEqual(1500);
    });
    expect(box().value).toBe("one two three four five six seven");
    expect(mic.isOn()).toBe(false);
    expect(alerts()).toBe("");
  });

  it("keeps the order when a later part answers first", async () => {
    let answer: (response: Response) => void = () => {};
    start({ replies: [() => new Promise((resolve) => (answer = resolve)), () => heard("Second.")] });
    await talk(33_000);
    expect(box().value).toBe("");
    await act(async () => answer(heard("First.")));
    expect(box().value).toBe("First. Second.");
  });

  it("puts the whole number in the place of the number that the cut broke", async () => {
    start({ draft: "After", replies: [() => heard("The sum insured is 1"), () => heard("sum insured is 100,000 pounds.")] });
    act(() => {
      box().focus();
      box().setSelectionRange(0, 0);
    });
    await talk(33_000);
    expect(box().value).toBe("The sum insured is 100,000 pounds. After");
    expect(box().selectionStart).toBe(34);
  });

  it("does not send a next part that holds only the overlap", async () => {
    const { bodies, mic } = start();
    await talk(27_000);
    expect(mic.recorders).toHaveLength(2);
    expect(bodies).toHaveLength(1);
    expect(alerts()).toBe("");
  });

  it("has one line for the gaps between many parts", async () => {
    start({ mic: fakeMicrophone({ together: false }) });
    await talk(100_000);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alerts()).toBe("The browser stops for a moment between two parts. A word can be missing before parts 2, 3, and 4.");
  });

  it("says how long the gap is when the browser cannot record two parts together", async () => {
    const { bodies } = start({ mic: fakeMicrophone({ together: false }) });
    await talk(33_000);
    const [first, second] = bodies.map((body) => recordedIn(body.audio));
    const gap = second.from - first.to;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(100);
    expect(alerts()).toBe("The browser stops for a moment between two parts. A word can be missing before part 2.");
    expect(box().value).toBe("Text 1. Text 2.");
  });
});

describe("a slow timer in a hidden tab", () => {
  beforeEach(() => {
    const every = globalThis.setInterval;
    vi.stubGlobal("setInterval", (run: () => void, ms: number) => every(run, Math.max(ms, 60_000)));
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("says nothing when the chunks of the recorder keep the parts right", async () => {
    const { bodies } = start();
    await talk(60_000);
    expect(bodies).toHaveLength(3);
    expect(alerts()).toBe("");
  });

  it("says that words can be there two times after a long overlap", async () => {
    const { bodies } = start({ mic: fakeMicrophone({ chunks: false }) });
    await talk(130_000);
    expect(bodies.length).toBeGreaterThan(1);
    expect(alerts()).toContain(VOICE_TEXT.twice([2]));
  });
});

describe("a part with no text or a failure", () => {
  it("has one line with each part that gave no text, and it stays until the message goes out", async () => {
    // The voice filter cannot tell a pause from quiet speech. Part 4 had sound that gave no word.
    start({ replies: [() => heard("First."), () => heard("", 28_000, 0), () => heard("Third."), () => heard("", 28_000, 20_000), () => heard("Fifth."), () => heard("Again.")] });
    await pressMicrophone();
    await pass(56_000);
    expect(alerts()).toBe("Part 2 gave no text. If you spoke then, say it again.");
    await pass(54_000);
    await pressMicrophone();
    await pass(100);
    expect(box().value).toBe("First. Third. Fifth.");
    expect(alerts()).toBe("Parts 2 and 4 gave no text. If you spoke then, say it again.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await talk(2000);
    expect(box().value).toBe("First. Third. Fifth. Again.");
    expect(alerts()).toContain("Parts 2 and 4 gave no text.");
    fireEvent.change(box(), { target: { value: "" } });
    expect(alerts()).toBe("");
  });

  it("goes on with the number of the parts in a second recording of the same text", async () => {
    start({ replies: [() => heard("First."), () => heard("", 5000, 0)] });
    await talk(2000);
    await talk(2000);
    expect(alerts()).toBe("Part 2 gave no text. If you spoke then, say it again.");
  });

  it("says to speak louder only when no other line gives the reason", async () => {
    start({ replies: [() => Promise.reject(new TypeError("offline")), () => heard("", 5000, 4000)] });
    await talk(2000);
    throwAway("Throw away part 1");
    expect(alerts()).toBe("");
    await talk(2000);
    expect(alerts()).toBe("Part 1 gave no text. If you spoke then, say it again.");
  });

  it("removes no words of the next part after a pause at the cut", async () => {
    start({ replies: [() => heard("The contents cover is fifty thousand pounds."), () => heard("Cover is fifty thousand pounds for the stock.", 28_000, 28_000, false, 0)] });
    await talk(33_000);
    expect(box().value).toBe("The contents cover is fifty thousand pounds. Cover is fifty thousand pounds for the stock.");
  });

  it("says that a part gave nothing", async () => {
    start({ replies: [() => heard("", 5000, 0)] });
    await talk(5000);
    expect(alerts()).toBe(VOICE_TEXT.empty);
    expect(status()).toBe(VOICE_TEXT.status.nothing);
  });

  it("says in one line which texts the model is not sure of, with their first words in the box", async () => {
    start({ replies: [() => heard("The limit is", 28_000, 28_000, true), () => heard("limit is five million for each claim.", 28_000, 28_000, true, 2), () => heard("Good.")] });
    await pressMicrophone();
    await pass(29_000);
    expect(alerts()).toBe('Assist is not sure of the text from "The limit is". Read it before you send it.');
    await pass(31_000);
    await pressMicrophone();
    await pass(100);
    expect(box().value).toBe("The limit is five million for each claim. Good.");
    expect(alerts()).toBe('Assist is not sure of the text from "The limit is" and from "five million for each…". Read it before you send it.');
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    fireEvent.change(box(), { target: { value: "" } });
    expect(alerts()).toBe("");
  });

  it("warns about little speech, and still gives the text", async () => {
    start({ replies: [() => heard("Roof.", 60_000, 9000)] });
    await talk(25_000);
    expect(box().value).toBe("Roof.");
    expect(alerts()).toContain(VOICE_TEXT.little([1]));
  });

  it("removes the warnings after the message went out", async () => {
    start({ replies: [() => heard("Roof.", 60_000, 9000)] });
    await talk(25_000);
    fireEvent.change(box(), { target: { value: "Roof, flat." } });
    expect(alerts()).not.toBe("");
    fireEvent.change(box(), { target: { value: "" } });
    expect(alerts()).toBe("");
    expect(status()).toBe("");
  });

  it("says that the person sent too many recordings, and keeps the part for a second try", async () => {
    start({ replies: [() => json(429, { error: "too-many-requests" }), () => heard("First.")] });
    await talk(5_000);
    expect(alerts()).toContain("You sent too many recordings in one minute. Wait a minute, then try again.");
    await press("Try again, part 1");
    await pass(100);
    expect(box().value).toBe("First.");
  });

  it("keeps a failed part, and puts its text before the later part after Try again", async () => {
    const { bodies } = start({ replies: [() => json(429, { error: "rate-limited" }), () => heard("Second."), () => heard("First.")] });
    await talk(33_000);
    expect(box().value).toBe("");
    expect(alerts()).toContain(VOICE_TEXT.failed["rate-limited"]);
    expect(screen.getByText("busy")).toBeTruthy();
    await press("Try again, part 1");
    await pass(100);
    expect(bodies[2].audio).toBe(bodies[0].audio);
    expect(box().value).toBe("First. Second.");
    expect(alerts()).toBe("");
    expect(document.activeElement).toBe(box());
  });

  it("goes on with the later parts after Throw away", async () => {
    start({ replies: [() => Promise.reject(new TypeError("offline")), () => heard("Second.")] });
    await talk(33_000);
    expect(alerts()).toContain(VOICE_TEXT.failed.unreachable);
    throwAway("Throw away part 1");
    expect(box().value).toBe("Second.");
    expect(screen.getByText("free")).toBeTruthy();
  });

  it("joins only two parts that follow each other", async () => {
    const no = () => json(503, { error: "unavailable" });
    start({ replies: [no, no, () => heard("the limit is five."), () => heard("Check the limit")] });
    await talk(60_000);
    throwAway("Throw away part 2");
    await press("Try again, part 1");
    await pass(100);
    expect(box().value).toBe("Check the limit the limit is five.");
  });

  it.each([
    [422, "unreadable-audio"],
    [415, "unsupported_type"],
    [413, "too_large"],
  ] as const)("offers no second try for %i", async (code, error) => {
    start({ replies: [() => json(code, { error })] });
    await talk(2000);
    expect(alerts()).toContain(VOICE_TEXT.failed[error]);
    expect(screen.queryByRole("button", { name: "Try again, part 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Throw away part 1" })).toBeTruthy();
  });

  it("does not send a part above the limit of the route", async () => {
    const { bodies } = start({ mic: fakeMicrophone({ bytes: MAX_AUDIO_BYTES }) });
    await talk(2000);
    expect(bodies).toHaveLength(0);
    expect(alerts()).toContain(VOICE_TEXT.failed.too_large);
  });

  it("treats an answer of another shape as a failure", async () => {
    start({ replies: [() => json(200, { text: 5 })] });
    await talk(2000);
    expect(alerts()).toContain(VOICE_TEXT.failed.failed);
    expect(box().value).toBe("");
  });
});

describe("the microphone goes off", () => {
  it.each([
    ["another item", (page: ReturnType<typeof start>) => page.open(66)],
    ["the end of the page", (page: ReturnType<typeof start>) => page.view.unmount()],
    ["a page that the browser hides", () => act(() => void window.dispatchEvent(new Event("pagehide")))],
    ["Throw away", () => throwAway("Throw away the recording")],
  ])("with %s, and no audio stays", async (_, end) => {
    const page = start({ replies: [() => new Promise(() => {})] });
    await pressMicrophone();
    await pass(33_000);
    expect(page.bodies).toHaveLength(1);
    end(page);
    expect(page.mic.isOn()).toBe(false);
    expect(page.signals[0]?.aborted).toBe(true);
    await pass(5000);
    expect(page.bodies).toHaveLength(1);
    expect(page.mic.recorders.every((recorder) => recorder.state === "inactive")).toBe(true);
  });

  it("says why after another item, and the next recording works", async () => {
    const { open, mic } = start({ replies: [() => heard("New.")] });
    await pressMicrophone();
    await pass(1000);
    open(66);
    expect(alerts()).toContain(VOICE_TEXT.otherItem);
    await talk(2000);
    expect(box().value).toBe("New.");
    expect(mic.isOn()).toBe(false);
    expect(alerts()).toBe("");
  });

  it("drops the text of a request that ends after the session", async () => {
    let answer: (response: Response) => void = () => {};
    const { session } = start({ replies: [() => new Promise((resolve) => (answer = resolve))] });
    await talk(2000);
    session.signOut();
    await act(async () => answer(heard("Late.")));
    expect(box().value).toBe("");
  });

  it("does not turn on when the permission comes after Escape", async () => {
    let allow: () => void = () => {};
    const { mic } = start({ mic: fakeMicrophone({ wait: new Promise<void>((resolve) => (allow = resolve)) }) });
    await pressMicrophone();
    expect(status()).toBe(VOICE_TEXT.status.asking);
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    await act(async () => allow());
    await pass(100);
    expect(mic.tracks).toHaveLength(1);
    expect(mic.isOn()).toBe(false);
    expect(mic.recorders).toHaveLength(0);
    expect(screen.getByText("free")).toBeTruthy();
  });

  it("keeps the text until the microphone was lost, and says so", async () => {
    const { mic } = start({ replies: [() => heard("The roof.")] });
    await pressMicrophone();
    await pass(2000);
    act(() => mic.tracks[0].lose());
    await pass(100);
    expect(alerts()).toContain(VOICE_TEXT.lost);
    expect(box().value).toBe("The roof.");
    expect(isStop()).toBe(false);
  });
});

describe("the permission and the rules of the chat", () => {
  it.each([
    ["NotAllowedError", VOICE_TEXT.access.refused],
    ["NotFoundError", VOICE_TEXT.access.none],
    ["NotReadableError", VOICE_TEXT.access.inUse],
    ["AbortError", VOICE_TEXT.access.failed],
  ])("gives a clear text for %s", async (refuse, text) => {
    const { bodies } = start({ mic: fakeMicrophone({ refuse }) });
    await pressMicrophone();
    await pass(100);
    expect(alerts()).toBe(text);
    expect(isStop()).toBe(false);
    expect(bodies).toHaveLength(0);
  });

  it("says when the page itself has no permission", async () => {
    start({ mic: fakeMicrophone({ refuse: "NotAllowedError", policy: false }) });
    await pressMicrophone();
    await pass(100);
    expect(alerts()).toBe(VOICE_TEXT.access.policy);
  });

  it("does not turn on while the chat sends nothing", async () => {
    const { mic } = start({ blocked: () => "Not now." });
    await pressMicrophone();
    await pass(100);
    expect(mic.tracks).toHaveLength(0);
    expect(alerts()).toBe("Not now.");
  });

  it("keeps a part when the chat stops during the recording, and sends it later", async () => {
    let why: string | undefined;
    const { bodies } = start({ blocked: () => why });
    await pressMicrophone();
    await pass(2000);
    why = "Not now.";
    await pressMicrophone();
    await pass(100);
    expect(bodies).toHaveLength(0);
    expect(alerts()).toContain("Not now.");
    why = undefined;
    await press("Try again, part 1");
    await pass(100);
    expect(box().value).toBe("Text 1.");
  });

  it("says that the audio goes as spoken before the first recording", () => {
    start({ asSpoken: true });
    const note = screen.getByText(VOICE_TEXT.asSpoken);
    expect(microphone().getAttribute("aria-describedby")).toBe(note.id);
  });

  it("is off with the reason of the page", () => {
    start({ off: "Choose first." });
    expect((microphone() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Choose first.")).toBeTruthy();
  });
});

describe("the line below the box", () => {
  // The usual note keeps its place while the microphone uses the line, so the box does not move. It is then not in view.
  const usual = () => !screen.getByText(NOTE).className.includes("microphone__usual--off");

  it("has the usual note until there is something to say, and again after the message went out", async () => {
    start({ replies: [() => heard("The roof is flat.")] });
    expect(usual()).toBe(true);
    const live = screen.getByRole("status");
    await pressMicrophone();
    await pass(2000);
    expect(usual()).toBe(false);
    // The sign with the time is in view, so the longer text is for a screen reader only.
    expect(screen.getByText("Recording").contains(screen.getByRole("timer"))).toBe(true);
    expect(live.className).toBe("visually-hidden");
    await pressMicrophone();
    expect(live.className).toBe("composer__note");
    await pass(100);
    expect(usual()).toBe(false);
    fireEvent.change(box(), { target: { value: "" } });
    expect(usual()).toBe(true);
    // One element, so a screen reader announces each change.
    expect(screen.getByRole("status")).toBe(live);
  });

  it("says when text comes, and that the recording goes on after the first text", async () => {
    start({ replies: [() => heard("First.")] });
    await pressMicrophone();
    await pass(2000);
    expect(status()).toBe(VOICE_TEXT.status.on);
    expect(screen.getByText(VOICE_TEXT.next)).toBeTruthy();
    await pass(30_000);
    expect(box().value).toBe("First.");
    expect(status()).toBe(VOICE_TEXT.status.more);
    expect(screen.queryByText(VOICE_TEXT.next)).toBeNull();
    expect(screen.getByText(VOICE_TEXT.more)).toBeTruthy();
    expect(screen.getByText("Recording").contains(screen.getByRole("timer"))).toBe(true);
    await pressMicrophone();
    await pass(100);
    expect(status()).toBe(VOICE_TEXT.status.done);
    await pressMicrophone();
    await pass(2000);
    expect(screen.getByText(VOICE_TEXT.next)).toBeTruthy();
  });

  it("changes the mark of the button, and not only its colour", async () => {
    start();
    const mark = () => microphone().querySelector("path")?.getAttribute("d");
    const before = mark();
    await pressMicrophone();
    await pass(100);
    expect(mark()).not.toBe(before);
  });

  it("keeps an error in view while the person types, and removes it when the message goes out", async () => {
    start({ mic: fakeMicrophone({ refuse: "NotFoundError" }) });
    await pressMicrophone();
    await pass(60_000);
    fireEvent.change(box(), { target: { value: "Typed" } });
    expect(alerts()).toBe(VOICE_TEXT.access.none);
    expect(usual()).toBe(false);
    fireEvent.change(box(), { target: { value: "" } });
    expect(alerts()).toBe("");
    expect(usual()).toBe(true);
  });

  it("has only the usual note in a browser that cannot record", () => {
    start({ mic: { ...fakeMicrophone(), browser: null } as unknown as FakeMicrophone, asSpoken: true });
    expect(usual()).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(VOICE_TEXT.asSpoken)).toBeNull();
  });

  it.each([
    ["the next press", () => void fireEvent.pointerDown(document.body)],
    ["the next key", () => void fireEvent.keyDown(box(), { key: "a" })],
    ["the focus in the box", () => (box().blur(), box().focus())],
  ])("says that no text came until %s, after Throw away", async (_, leave) => {
    start();
    await pressMicrophone();
    await pass(1000);
    act(() => screen.getByRole("button", { name: "Throw away the recording" }).focus());
    throwAway("Throw away the recording");
    expect(document.activeElement).toBe(box());
    expect(status()).toBe(VOICE_TEXT.status.nothing);
    act(() => leave());
    expect(status()).toBe("");
    expect(usual()).toBe(true);
  });

  it("keeps an error after the next press", async () => {
    start({ mic: fakeMicrophone({ refuse: "NotFoundError" }) });
    await pressMicrophone();
    await pass(100);
    fireEvent.pointerDown(document.body);
    act(() => box().focus());
    expect(alerts()).toBe(VOICE_TEXT.access.none);
  });
});

// Slice 19 Task 21.
describe("the question of Throw away", () => {
  const question = () => screen.queryByRole("alertdialog");

  it("keeps the recording with Escape and with the first button, and the focus goes back", async () => {
    const { mic } = start({ replies: [() => heard("The roof is flat.")] });
    await pressMicrophone();
    await pass(2000);
    const button = screen.getByRole("button", { name: "Throw away the recording" });
    act(() => button.focus());
    await press("Throw away the recording");
    expect(document.activeElement?.textContent).toBe("Stay here");
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(question()).toBeNull();
    // Escape also stops a recording, but not from the question.
    expect(mic.isOn()).toBe(true);
    expect(document.activeElement).toBe(button);
    await press("Throw away the recording");
    await press("Stay here");
    expect(mic.isOn()).toBe(true);
    await pressMicrophone();
    await pass(100);
    expect(box().value).toBe("The roof is flat.");
  });

  it("does not come while the browser asks for the microphone, because there is no speech yet", async () => {
    const mic = fakeMicrophone();
    mic.browser.getStream = () => new Promise(() => {});
    start({ mic });
    await pressMicrophone();
    await press("Throw away the recording");
    expect(question()).toBeNull();
    expect(isStop()).toBe(false);
    expect(document.activeElement).toBe(box());
  });

  it("goes away when the text comes, because nothing is lost then", async () => {
    let give = (_reply: Response) => {};
    start({ replies: [() => new Promise<Response>((resolve) => void (give = resolve))] });
    await talk(2000);
    act(() => screen.getByRole("button", { name: "Throw away the recording" }).focus());
    await press("Throw away the recording");
    expect(question()).toBeTruthy();
    give(heard("The roof is flat."));
    await pass(100);
    expect(question()).toBeNull();
    expect(box().value).toBe("The roof is flat.");
    // Enter in the box would send a text that the person did not read.
    expect(document.activeElement).not.toBe(box());
    expect(document.activeElement?.getAttribute("role")).toBe("status");
  });

  it("comes for a part that can go again, and not for one that cannot", async () => {
    start({ replies: [() => json(503, {}), () => json(413, { error: "too_large" })] });
    await talk(2000);
    await press("Throw away part 1");
    expect(question()?.textContent).toContain("part 1");
    await press("Stay here");
    expect(screen.getByRole("button", { name: "Try again, part 1" })).toBeTruthy();
    await press("Try again, part 1");
    await pass(100);
    expect(alerts()).toContain(VOICE_TEXT.failed.too_large);
    await press("Throw away part 1");
    expect(question()).toBeNull();
    expect(alerts()).toBe("");
  });
});
