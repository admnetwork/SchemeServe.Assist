// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeMicrophone, type FakeMicrophone } from "../../../test/fake-recorder";
import { question, setWithPages } from "../../../test/question-set-builder";
import { App } from "../App";
import { MICROPHONE_OFF, VOICE_TEXT } from "./useDictation";

// The microphone in the composer of the whole app (slice 13 Task 25). Everything is made up.

const DATA = "ss-assist.chat-data";
const undo: (() => void)[] = [];
// SchemeServe answers 401 from now on.
let sessionOver = false;

function giveMicrophone(): FakeMicrophone {
  const mic = fakeMicrophone();
  vi.stubGlobal("MediaRecorder", mic.browser.Recorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: mic.browser.getStream } });
  undo.push(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });
  return mic;
}

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: 0, totalItemCount: items.length, items });
const SCHEME = { schemeId: 55, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
const SET = setWithPages([{ ...question("Loss"), text: "What is the EML of the cargo?" }]);

async function start(text = "The roof is flat.") {
  const api = fakeFetch((url) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (sessionOver && !url.startsWith("/")) return json(401, {});
    if (url.includes("/schemes/?")) return json(200, page([SCHEME]));
    if (url.includes("/schemes/55")) return json(200, SCHEME);
    if (url.includes("/questionsets/scheme/")) return json(200, SET);
    if (url.includes("/datalookups/")) return json(200, page([]));
    if (url === "/apps/assist/api/transcribe") return json(200, { text, audioMs: 1000, speechMs: 1000 });
    return json(404, {});
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return { api, routes: () => api.calls.map((call) => call.url).filter((url) => url.startsWith("/apps/assist/api/") && !url.endsWith("/session") && !url.endsWith("/usage")) };
}

const microphone = () => screen.queryByRole("button", { name: /^(Start|Stop) the microphone$/ }) as HTMLButtonElement | null;
const box = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  localStorage.clear();
  sessionOver = false;
  undo.push(turnChatOn());
});
afterEach(() => {
  cleanup();
  for (const back of undo.splice(0)) back();
});

describe("the microphone of the composer", () => {
  it("does not show in a browser that cannot record", async () => {
    await start();
    expect(microphone()).toBeNull();
  });

  it("stands left of Send, and its line stands left in the line below the box", async () => {
    giveMicrophone();
    localStorage.setItem(DATA, storedChoice("real"));
    await start();
    expect(screen.getByRole("button", { name: "Send" }).previousElementSibling).toBe(microphone());
    const foot = screen.getByRole("button", { name: "Personal data: real data" }).parentElement as HTMLElement;
    const usual = foot.textContent;
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(foot.firstElementChild?.contains(screen.getByRole("timer"))).toBe(true);
    // This class keeps the line in view in a dock that scrolls.
    expect(foot.closest("form")?.className).toBe("composer composer--recording");
    // The line then says that no text came.
    fireEvent.click(screen.getByRole("button", { name: "Throw away the recording" }));
    expect(foot.textContent).not.toBe(usual);
    expect(document.activeElement).toBe(box());
  });

  it("is off until the person makes the data choice, and sends no audio", async () => {
    const mic = giveMicrophone();
    const { routes } = await start();
    expect(microphone()?.disabled).toBe(true);
    expect(document.getElementById(microphone()?.getAttribute("aria-describedby") ?? "")?.textContent).toBe(MICROPHONE_OFF);
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(mic.tracks).toHaveLength(0);
    expect(routes()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    expect(microphone()?.disabled).toBe(false);
    expect(screen.queryByText(VOICE_TEXT.asSpoken)).toBeNull();
  });

  it("says with Hide personal data that the audio goes as spoken", async () => {
    giveMicrophone();
    localStorage.setItem(DATA, storedChoice("hide"));
    await start();
    expect(screen.getByText(VOICE_TEXT.asSpoken)).toBeTruthy();
  });

  it("puts a spoken yes in the box, and sends nothing. Send and Enter wait for the text", async () => {
    const mic = giveMicrophone();
    const { routes } = await start("Yes, confirm it.");
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.change(box(), { target: { value: "Draft." } });
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(150);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(microphone() as HTMLButtonElement);
    await waitFor(() => expect(box().value).toBe("Draft. Yes, confirm it."));
    expect(mic.isOn()).toBe(false);
    expect(routes()).toEqual(["/apps/assist/api/transcribe"]);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false);
  });

  async function find() {
    fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
    fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
  }

  it("goes on when a scheme opens, and uses the names of that scheme", async () => {
    const mic = giveMicrophone();
    const { api } = await start();
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    await find();
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    await screen.findByRole("heading", { name: /Open Synthetic cargo/ });
    expect(mic.isOn()).toBe(true);
    expect(screen.getByText("Recording")).toBeTruthy();
    fireEvent.click(microphone() as HTMLButtonElement);
    await waitFor(() => expect(box().value).toBe("The roof is flat."));
    const sent = api.calls.filter((call) => call.url.endsWith("/transcribe")).map((call) => JSON.parse(String(call.init.body)) as { names: string[] });
    expect(sent.map(({ names }) => names)).toEqual([["EML"]]);
  });

  it("says that the audio goes as spoken when the message does not go to the chat, also with no data choice", async () => {
    giveMicrophone();
    await start();
    expect(screen.queryByText(VOICE_TEXT.asSpoken)).toBeNull();
    await find();
    fireEvent.click(await screen.findByRole("button", { name: "Open Synthetic cargo, id 55" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Change the scheme" }));
    expect(microphone()?.disabled).toBe(false);
    expect(document.getElementById(microphone()?.getAttribute("aria-describedby") ?? "")?.textContent).toBe(VOICE_TEXT.asSpoken);
  });

  it("stops when the session ends, and sends no audio", async () => {
    const mic = giveMicrophone();
    const { routes } = await start();
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(mic.isOn()).toBe(true);
    sessionOver = true;
    await find();
    await waitFor(() => expect(microphone()).toBeNull());
    expect(mic.tracks.map((track) => track.readyState)).toEqual(["ended"]);
    await wait(50);
    expect(mic.recorders.every((recorder) => recorder.state === "inactive")).toBe(true);
    expect(routes()).toEqual([]);
  });
});
