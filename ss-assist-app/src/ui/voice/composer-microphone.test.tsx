// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findCase } from "../../../test/find";
import { storedChoice, turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { fakeMicrophone, type FakeMicrophone } from "../../../test/fake-recorder";
import { question, setWithPages } from "../../../test/question-set-builder";
import { App } from "../App";
import { OFF_TEXT } from "../../jobs/off";
import { VOICE_TEXT } from "./useDictation";

// The microphone in the composer of the whole app (slice 13 Task 25). Everything is made up.

const DATA = "ss-assist.chat-data";
const undo: (() => void)[] = [];
// SchemeServe answers 401 from now on.
let sessionOver = false;
// False: SchemeServe refuses the client record, so Assist does not read the case in full.
let clientRead = true;
// The answer of SchemeServe for a question set.
let setAnswer: () => Response | Promise<Response> = () => json(200, SET);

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
const CASE = { caseRecordId: 620002, caseId: 620001, schemeId: 55, clientId: 5, status: "Quotation", type: "First Premium", masterAccountId: 7, referred: false, totalPremium: 120, inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", createdDate: "2025-12-01T00:00:00", caseRecordRiskGroups: [], tags: [] };
const SET = setWithPages([{ ...question("Loss"), text: "What is the EML of the cargo?" }]);

async function start(text = "The roof is flat.") {
  const api = fakeFetch((url) => {
    if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    if (sessionOver && !url.startsWith("/")) return json(401, {});
    if (url.includes("/schemes/?")) return json(200, page([SCHEME]));
    if (url.includes("/schemes/55")) return json(200, SCHEME);
    if (url.includes("/questionsets/scheme/")) return setAnswer();
    if (url.includes("/datalookups/")) return json(200, page([]));
    if (url.includes("/cases/caserecords/?")) return json(200, page([CASE]));
    if (url.endsWith("/history")) return json(200, page([CASE]));
    if (url.endsWith("/answers")) return json(200, [{ questionName: "Loss", value: "1200" }]);
    if (url.includes("/cases/caserecords/")) return json(200, { ...CASE, lcid: 2057, questionSetId: 9, agentId: 6, schemeSiteId: 1 });
    if (url.endsWith("/clients/5")) return clientRead ? json(200, { clientId: 5, name: "Mrs Priya Exampleton", title: "Mrs", firstname: "Priya", surname: "Exampleton" }) : json(403, {});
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
  clientRead = true;
  setAnswer = () => json(200, SET);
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

  it("stands with the controls at the left, before Send, and its line stands left in the line below the box", async () => {
    giveMicrophone();
    localStorage.setItem(DATA, storedChoice("real"));
    await start();
    const actions = [...(screen.getByRole("button", { name: "Send" }).parentElement as HTMLElement).children];
    expect(actions.map((item) => item === microphone() || item.className)).toEqual(["segmented", true, "spacer", "primary-button primary-button--small"]);
    const foot = screen.getByRole("button", { name: "Personal data: real data" }).parentElement as HTMLElement;
    const usual = foot.textContent;
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(foot.firstElementChild?.contains(screen.getByRole("timer"))).toBe(true);
    // This class keeps the line in view in a dock that scrolls.
    expect(foot.closest("form")?.className).toBe("composer composer--recording");
    // The line then says that no text came.
    fireEvent.click(screen.getByRole("button", { name: "Throw away the recording" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, throw it away" }));
    expect(foot.textContent).not.toBe(usual);
    expect(document.activeElement).toBe(box());
  });

  it("is off until the person makes the data choice, and sends no audio", async () => {
    const mic = giveMicrophone();
    const { routes } = await start();
    expect(microphone()?.disabled).toBe(true);
    // Slice 19 Task 21: one line in view gives the reason for Send and for the microphone.
    const reason = document.getElementById(microphone()?.getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe(OFF_TEXT.microphoneData);
    expect(reason?.className).toBe("visually-hidden");
    expect(screen.getAllByText(OFF_TEXT.microphoneData)).toHaveLength(1);
    expect(screen.getByText(OFF_TEXT.chatAndMicrophoneData).className).toBe("composer__note composer__note--strong");
    expect(document.getElementById(box().getAttribute("aria-describedby") ?? "")?.textContent).toBe(OFF_TEXT.chatAndMicrophoneData);
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(mic.tracks).toHaveLength(0);
    expect(routes()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    expect(microphone()?.disabled).toBe(false);
    expect(screen.queryByText(OFF_TEXT.microphoneData)).toBeNull();
    expect(screen.queryByText(VOICE_TEXT.asSpoken)).toBeNull();
  });

  it("says with Hide personal data that the audio goes as spoken", async () => {
    giveMicrophone();
    localStorage.setItem(DATA, storedChoice("hide"));
    await start();
    // It is directly below the line of the recording, before the buttons.
    expect(screen.getByText(VOICE_TEXT.asSpoken).previousElementSibling?.className).toBe("microphone");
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
    fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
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

  async function openCase() {
    await findCase(620001);
    await screen.findByRole("heading", { name: "Case 620001: no proposal open" });
  }
  const NOT_READ = /It could not read all of case 620001, so it cannot hide the personal data of that case\./;

  it("does not start with Hide personal data and a case that is not read in full, and sends no audio", async () => {
    const mic = giveMicrophone();
    localStorage.setItem(DATA, storedChoice("hide"));
    clientRead = false;
    const { routes } = await start();
    await openCase();
    fireEvent.click(microphone() as HTMLButtonElement);
    expect(await screen.findByText(NOT_READ)).toBeTruthy();
    await wait(100);
    expect(mic.tracks).toHaveLength(0);
    expect(microphone()?.getAttribute("aria-label")).toBe("Start the microphone");
    expect(routes()).toEqual([]);
    // Real data needs no labels.
    fireEvent.click(screen.getByRole("button", { name: "Personal data: hidden" }));
    fireEvent.click(screen.getByRole("button", { name: "Use real data" }));
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(mic.isOn()).toBe(true);
  });

  it("does not start with Hide personal data while the question set of the case opens, and when it could not be read", async () => {
    const mic = giveMicrophone();
    localStorage.setItem(DATA, storedChoice("hide"));
    let give = (_response: Response) => {};
    setAnswer = () => new Promise<Response>((resolve) => void (give = resolve));
    const { routes } = await start();
    await openCase();
    fireEvent.click(microphone() as HTMLButtonElement);
    expect(await screen.findByText(/because it still reads case 620001\./)).toBeTruthy();
    await act(async () => give(json(500, {})));
    fireEvent.click(microphone() as HTMLButtonElement);
    expect(await screen.findByText(NOT_READ)).toBeTruthy();
    await wait(100);
    expect(mic.tracks).toHaveLength(0);
    expect(routes()).toEqual([]);
  });

  it("holds a part of a recording that ends after such a case opened, and Try again sends it when Assist read the case", async () => {
    const mic = giveMicrophone();
    localStorage.setItem(DATA, storedChoice("hide"));
    clientRead = false;
    const { routes } = await start();
    fireEvent.click(microphone() as HTMLButtonElement);
    await wait(100);
    expect(mic.isOn()).toBe(true);
    await openCase();
    fireEvent.click(microphone() as HTMLButtonElement);
    expect(await screen.findByText(NOT_READ)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again, part 1" }));
    await wait(50);
    expect(routes()).toEqual([]);
    expect(screen.getByRole("button", { name: "Try again, part 1" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    clientRead = true;
    await openCase();
    fireEvent.click(screen.getByRole("button", { name: "Try again, part 1" }));
    await waitFor(() => expect(box().value).toBe("The roof is flat."));
    expect(routes()).toEqual(["/apps/assist/api/transcribe"]);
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
