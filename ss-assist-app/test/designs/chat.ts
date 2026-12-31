import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { validSet } from "../chat-reads";
import { callOf, done, openReply, say } from "../chat-page";
import { json } from "../fake-fetch";
import type { BoardState } from "./board";
import { chatOf, inLooks, openShops, settle, shopsAnswers } from "./shops";
import { press, type } from "./steps";

// The chat and its panels below the message box (slice 19 Task 21), and the microphone. Synthetic data only.

const CHAT = "POST /apps/assist/api/chat";
const ANSWER = `The scheme refers a retail shop, and it declines a wholesale shop. The rules are:

| Rule | Condition | What it does |
| --- | --- | --- |
| 5101 | The trade is Retail | Refer, authority level 2 |
| 5102 | The trade is Wholesale | Decline, for Synthetic Mutual Limited only |

## What to check

1. Rule 5106 names the endorsement \`NOPE1\`, and the scheme has **no** such endorsement.
2. Rule 5112 tests the question \`HiddenCode\`, which has no text.

> A rule for each insurer can still hold the name of one insurer.`;

const reads = [say("I read the rules first."), done(callOf("c1", "read_rules"), callOf("c2", "read_lookups", { lookupId: 999 }))];
const shops = shopsAnswers({ set: validSet() as object });
const answers = { ...shops, [CHAT]: chatOf(reads, [say(ANSWER), done()]) };
const thinks = {
  ...shops,
  [CHAT]: chatOf([say("I read the rules first."), done(callOf("c1", "read_rules"))], () => {
    const open = openReply();
    open.send({ type: "thinking" });
    return open.response;
  }),
};
const busy = { ...shops, [CHAT]: chatOf([say("The scheme refers a retail shop, and it"), { type: "error", error: "rate-limited", message: "busy" }]) };
const deepEnds = { ...shops, [CHAT]: chatOf([say("The scheme refers a retail shop, and it"), { type: "end", end: "cut" }]) };
const drafts = { ...shops, [CHAT]: chatOf([done(callOf("c1", "report_problem", { wanted: "See why rule 5106 does nothing.", happened: "The endorsement NOPE1 is not in the library.", expected: "A warning at the rule." }))], [say("The draft of the report is open below the message box."), done()]) };

const question = async () => {
  await screen.findByRole("group", { name: "How can the chat use personal data?" });
};
const more = async () => {
  for (const part of document.querySelectorAll<HTMLDetailsElement>(".data-choice__more")) part.open = true;
};
const real = async () => {
  await press("Use real data");
  await openShops();
};
const hide = async () => {
  await press("Hide personal data");
  await openShops();
};
const send = (text: string, end: () => Promise<unknown>) => async () => {
  await type("Message to Assist", text);
  await press("Send");
  await end();
  await settle();
};
const ended = () => waitFor(() => {
  if (screen.queryByRole("button", { name: "Stop" })) throw new Error("The reply is not complete.");
});
const ask = send("Which trades does this scheme refer?", async () => {
  await screen.findByRole("button", { name: "New conversation" });
  await ended();
  await waitFor(() => {
    if (!document.body.textContent?.includes("The scheme refers a retail shop")) throw new Error("The reply is not here.");
  });
});
const askAndWait = send("Which trades does this scheme refer?", () => screen.findByText(/^Assist is thinking/));
const askAndFail = send("Which trades does this scheme refer?", () => screen.findByText(/^The model is busy/));
const askDeep = send("Which trades does this scheme refer?", () => screen.findByRole("button", { name: "Try in Fast" }));
const askForReport = send("Report that rule 5106 does nothing.", () => screen.findByRole("group", { name: "Report a problem" }));

const openTool = async () => {
  for (const line of document.querySelectorAll<HTMLButtonElement>(".chat-tool__line")) line.click();
  await settle();
};
const deep = async () => {
  fireEvent.click(await screen.findByRole("radio", { name: "Deep" }));
};
const seen = () => press(/^Can see/);
const nothingShared = async () => {
  await seen();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Open scheme" }));
};
const changeData = () => press(/^Personal data:/);
const startAgain = async () => {
  await press("New conversation");
  await screen.findByRole("alertdialog");
};
const feedback = async () => {
  await press("Give feedback");
  await type("Your comment", "I wanted the rules of one trade. The reply gave all the rules.");
  await press("Copy");
  await settle();
};
const report = async () => {
  await press("Report a problem");
  await type("What I wanted", "See why rule 5106 does nothing.");
  await type("What happened", "The endorsement is not in the library.");
  await press("Show the whole report");
};

// The microphone has a tone in place of a person. The real recorder of the browser makes the parts.
const microphone = async () => {
  navigator.mediaDevices.getUserMedia = async () => {
    const sound = new AudioContext();
    const tone = sound.createOscillator();
    const out = sound.createMediaStreamDestination();
    tone.connect(out);
    tone.start();
    return out.stream;
  };
};
const noMicrophone = async () => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Made up", "NotAllowedError"));
};
const record = async () => {
  await press("Start the microphone");
  await screen.findByRole("timer");
  await settle(1500);
};
const refused = async () => {
  await press("Start the microphone");
  await screen.findByRole("alert");
};
const stopRecording = async () => {
  await press("Stop the microphone");
  await screen.findByRole("button", { name: /^Throw away part 1/ });
};
const dropRecording = async () => {
  await press("Throw away the recording");
  await screen.findByRole("alertdialog");
};
const written = async () => {
  await press("Stop the microphone");
  await waitFor(() => {
    if ((screen.getByLabelText("Message to Assist") as HTMLTextAreaElement).value === "") throw new Error("No text came.");
  });
  await settle();
};
const spoken = { ...shops, "POST /apps/assist/api/transcribe": () => json(200, { text: "The roof is flat, and the shop sells flowers.", audioMs: 1500, speechMs: 1500, unsure: true }) };
const speechFails = { ...shops, "POST /apps/assist/api/transcribe": () => json(429, { error: "rate-limited" }) };

export const CHAT_BOARDS: Record<string, BoardState> = {
  ...inLooks("ChatFirst", { answers: shops, steps: [question] }, { dark: true, narrow: true }),
  ...inLooks("ChatFirstMore", { answers: shops, steps: [question, more] }),
  ...inLooks("ChatReply", { answers, steps: [real, ask] }, { dark: true, narrow: true }),
  ...inLooks("ChatNewAsk", { answers, steps: [real, ask, startAgain] }, { dark: true }),
  ...inLooks("ChatTools", { answers, steps: [real, ask, openTool] }),
  ...inLooks("ChatWorking", { answers: thinks, steps: [real, askAndWait] }),
  ...inLooks("ChatFailed", { answers: busy, steps: [real, askAndFail] }, { dark: true, narrow: true }),
  ...inLooks("ChatDeepEnds", { answers: deepEnds, steps: [real, deep, askDeep] }, { dark: true }),
  ...inLooks("ChatSources", { answers, steps: [real, ask, nothingShared] }, { dark: true }),
  ...inLooks("ChatData", { answers, steps: [real, ask, changeData] }),
  ...inLooks("ChatFeedback", { answers, steps: [real, ask, feedback] }, { dark: true, narrow: true }),
  ...inLooks("ChatReport", { answers, steps: [real, ask, report] }, { dark: true, narrow: true }),
  ...inLooks("ChatReportDraft", { answers: drafts, steps: [real, askForReport] }),
  // jsdom has no recorder.
  ...inLooks("VoiceOn", { answers: shops, isLargeRun: true, steps: [hide, microphone, record] }, { dark: true, narrow: true }),
  ...inLooks("VoiceRefused", { answers: shops, isLargeRun: true, steps: [real, noMicrophone, refused] }),
  ...inLooks("VoiceUnsure", { answers: spoken, isLargeRun: true, steps: [real, microphone, record, written] }),
  ...inLooks("VoiceDropAsk", { answers: shops, isLargeRun: true, steps: [real, microphone, record, dropRecording] }, { dark: true }),
  ...inLooks("VoiceFailed", { answers: speechFails, isLargeRun: true, steps: [real, microphone, record, stopRecording] }),
};
