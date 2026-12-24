// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeMicrophone, type FakeMicrophone } from "../../../test/fake-recorder";
import { App } from "../App";
import { VOICE_TEXT } from "./useDictation";

// The microphone in the composer of the whole app (slice 13 Task 25). Everything is made up.

const DATA = "ss-assist.chat-data";
const undo: (() => void)[] = [];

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

async function start(text = "The roof is flat.") {
  const api = fakeFetch((url) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (url === "/apps/assist/api/transcribe") return json(200, { text, audioMs: 1000, speechMs: 1000 });
    return json(404, {});
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  return { api, routes: () => api.calls.map((call) => call.url).filter((url) => url.startsWith("/apps/assist/api/") && !url.endsWith("/session") && !url.endsWith("/usage")) };
}

const microphone = () => screen.queryByRole("button", { name: "Microphone" }) as HTMLButtonElement | null;
const box = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  localStorage.clear();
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

  it("is off until the person makes the data choice", async () => {
    giveMicrophone();
    await start();
    expect(microphone()?.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Use real data" }));
    expect(microphone()?.disabled).toBe(false);
    expect(screen.queryByText(VOICE_TEXT.asSpoken)).toBeNull();
  });

  it("says with Hide personal data that the audio goes as spoken", async () => {
    giveMicrophone();
    localStorage.setItem(DATA, "hide");
    await start();
    if (microphone()?.disabled) fireEvent.click(screen.getByRole("radio", { name: "Hide personal data" }));
    expect(screen.getByText(VOICE_TEXT.asSpoken)).toBeTruthy();
  });

  it("puts a spoken yes in the box, and sends nothing. Send and Enter wait for the text", async () => {
    const mic = giveMicrophone();
    const { routes } = await start("Yes, confirm it.");
    fireEvent.click(screen.getByRole("radio", { name: "Use real data" }));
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
});
