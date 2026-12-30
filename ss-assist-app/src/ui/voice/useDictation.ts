import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { JobContext } from "../../domain/usage/job-context";
import { afterOverlap, insertSpoken, isLittleSpeech, movePlace } from "../../domain/voice/spoken-text";
import { useJobs } from "../../jobs/usage/useJobs";
import { recordingBrowser, startTalk, type AccessProblem, type RecordedPart, type RecordingBrowser, type Talk } from "./recording";
import { sendAudio, type SendProblem } from "./send-audio";

// Speech to text for one box (slice 13 Task 25). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Voice".
// The text goes into the box, and the person reads it, changes it, and sends it. This hook sends no message and confirms
// nothing. The caller keeps its Send or its Confirm off while busy is true.
//
// The audio is in page memory only, and nothing writes it to browser storage. A part goes away when its text comes, or when
// the person throws it away. A new session, a closed page, an unmount, and a change of item stop the microphone and remove all.

const listOf = (parts: readonly number[]) => (parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`);
const partsOf = (parts: readonly number[]) => `${parts.length === 1 ? "part" : "parts"} ${listOf(parts)}`;

export const VOICE_TEXT = {
  asSpoken: 'The microphone sends the audio to the model as spoken. "Hide personal data" does not change it. It applies only to the text of a chat message.',
  status: {
    asking: "The browser asks for the microphone. Allow it to start.",
    on: "Recording. Press Escape to stop. Text comes about every 30 seconds.",
    more: "Text came. The recording goes on.",
    writing: "The microphone is off. Assist writes the text.",
    done: "The text is in the box. Read it before you send it.",
    doneNote: "The text is in the box. Read it before you confirm.",
    nothing: "The microphone is off. No new text came.",
  },
  // The short forms, beside the time of the recording.
  next: "Text about every 30 s",
  more: "More text comes",
  // starts has the first words of each doubtful text, so the person can find it in the box.
  unsure: (starts: readonly string[], next = "send it") => `Assist is not sure of the text ${starts.map((start, at) => `${at === 0 ? "" : at === starts.length - 1 ? " and " : ", "}from "${start}"`).join("")}. Read it before you ${next}.`,
  access: {
    refused: "The browser does not permit the microphone for this page. Allow the microphone in the site settings of the browser, then try again.",
    policy: "This page has no permission to use the microphone. A setting of the site or of its frame blocks it. Tell your administrator.",
    none: "The browser finds no microphone. Connect one, then try again.",
    inUse: "The browser cannot use the microphone. Another program can have it. Close that program, then try again.",
    failed: "The microphone did not start. Try again.",
  } satisfies Record<AccessProblem, string>,
  lost: "The microphone went away, so the recording stopped. Assist keeps the speech until that time.",
  broken: "The browser stopped the recording. Assist keeps the speech until that time. Press the microphone to go on.",
  otherItem: "The recording stopped, because you opened another item. Assist removed the audio that had no text yet.",
  // The voice filter cannot tell a pause from quiet speech, so the line asks the person.
  noText: (parts: readonly number[]) => `${parts.length === 1 ? "Part" : "Parts"} ${listOf(parts)} gave no text. If you spoke then, say it again.`,
  // The whole dictation had no speech.
  empty: "The model found no speech. Speak louder or nearer to the microphone, and say it again.",
  little: (parts: readonly number[]) => `The model used only a small share of the sound of ${partsOf(parts)}. It can miss quiet speech. Compare the text with what you said.`,
  twice: (parts: readonly number[]) => `The start of ${partsOf(parts)} has more speech of the part before it than usual. Some words can be there two times. Read the text.`,
  gap: (parts: readonly number[]) => `The browser stops for a moment between two parts. A word can be missing before ${partsOf(parts)}.`,
  failed: {
    "rate-limited": "The model is busy. Wait a minute, then try again.",
    "too-many-requests": "You sent too many recordings in one minute. Wait a minute, then try again.",
    "time-limit": "The model reached its time limit.",
    unavailable: "The model is not available now.",
    "unreadable-audio": "The model cannot read this recording. Say it again.",
    unsupported_type: "Assist cannot read the type of recording that this browser makes. Use Chrome, Edge, or Safari.",
    too_large: "The recording is too large. Say it again.",
    refused: "The Assist server refused the recording. Your sign-in can be over.",
    unreachable: "Assist could not reach the Assist server.",
    failed: "The model did not write this part.",
  } satisfies Record<SendProblem, string>,
} as const;

// The reason of the composer before the data choice of the chat.
export const MICROPHONE_OFF = "The microphone is off. First choose how the chat uses personal data.";

// The join removes the words of about 2 seconds of speech (OVERLAP_MS). Above this limit, some words can stay two times.
const LONG_OVERLAP_MS = 4000;

// A second try cannot help.
const FINAL: readonly SendProblem[] = ["unreadable-audio", "unsupported_type", "too_large"];

type Part = RecordedPart & { number: number; state: "sending" | "failed" | "ready"; text: string; unsure: boolean; overlapWords: number | null };

// Each kind of note has one line, with all its parts.
const NOTE_KINDS = ["noText", "little", "gap", "twice"] as const;
type NoteKind = (typeof NOTE_KINDS)[number];

// The first words of a text, to find it in the box.
const FIRST_WORDS = 4;
function startOf(text: string): string {
  const words = text.split(/\s+/);
  return words.slice(0, FIRST_WORDS).join(" ") + (words.length > FIRST_WORDS ? "\u2026" : "");
}

export type FailedPart = { number: number; message: string; canRetry: boolean };

type View = {
  phase: "off" | "asking" | "on";
  startedAt: number;
  // True while a text or the last part is still to come.
  writing: boolean;
  failed: readonly FailedPart[];
  // The parts of each kind of note. They stay until the message goes out, also in a second recording of the same text.
  notes: Readonly<Partial<Record<NoteKind, readonly number[]>>>;
  // The first words of each text that the model is not sure of.
  doubts: readonly string[];
  // True when no part had speech.
  empty: boolean;
  error?: string;
  // True when this recording gave a text and still goes on.
  came: boolean;
  // How the last recording ended. Undefined before the first one.
  end?: "done" | "nothing";
};

const OFF: View = { phase: "off", startedAt: 0, writing: false, failed: [], notes: {}, doubts: [], empty: false, came: false };

// The lines on the text that is still in the box.
const linesOf = ({ notes, doubts }: View, text: string) => (text === "" ? {} : { notes, doubts });

type DictationOptions = {
  session: Session;
  fetch: FetchLike;
  // The text of the box, and its setter.
  value: string;
  onValue: (text: string) => void;
  // What the box belongs to, such as one question of one scheme. A change stops the microphone and removes the audio. Leave it
  // out for a box that stays when the page opens something else, as the message box does.
  item?: string | number;
  // The names for the spelling, from the question set only. See namesForSpeech.
  names: () => readonly string[];
  // Why no audio can go out now. Undefined when it can. Each part asks before it goes out.
  blocked?: () => string | undefined;
  // Tests give a double. Null: the browser cannot record.
  browser?: RecordingBrowser | null;
  // True for the box of a note. The person confirms a note and does not send it.
  isNote?: boolean;
};

export type Dictation = Omit<View, "end" | "notes" | "doubts" | "empty"> & {
  // The lines on the text, one of each kind.
  notes: readonly string[];
  supported: boolean;
  // True while the microphone is on, and while a part has no text yet. The box is not complete.
  busy: boolean;
  status: string;
  // Start, or stop and keep the text.
  toggle: () => void;
  // Stop, and remove the audio with no text.
  drop: () => void;
  retry: (part: number) => void;
  discard: (part: number) => void;
  // The id of the line that says how the audio goes. The button points to it.
  lineId: string;
  // The element of the box. MicrophoneButton gives it, also after a new mount.
  attach: (element: HTMLTextAreaElement | null) => () => void;
};

export function useDictation({ session, fetch, value, onValue, item, names, blocked, isNote = false, browser: given }: DictationOptions): Dictation {
  const jobs = useJobs("voice", session, fetch);
  const lineId = useId();
  const [browser] = useState(() => (given === undefined ? recordingBrowser() : given));
  const [view, setView] = useState<View>(OFF);
  const latest = useRef({ onValue, names, blocked });
  latest.current = { onValue, names, blocked };

  const talk = useRef<Talk | undefined>(undefined);
  const job = useRef<JobContext | undefined>(undefined);
  const controller = useRef(new AbortController());
  // The parts with no text in the box yet, in order.
  const parts = useRef<Part[]>([]);
  // The parts since the box was empty, and how many of them had no speech.
  const count = useRef(0);
  const quiet = useRef(0);
  const wrote = useRef(false);
  // The last part that went into the box, for the words of the overlap. Only the part with the next number has that overlap.
  const before = useRef({ number: 0, text: "" });
  const messages = useRef(new Map<number, FailedPart>());

  // The box: its text now, the place of the next text, and its element.
  const text = useRef(value);
  const place = useRef(0);
  const element = useRef<HTMLTextAreaElement | null>(null);
  const isUsed = useRef(false);
  const caret = useRef<[number, number] | undefined>(undefined);

  useLayoutEffect(() => {
    if (value !== text.current) {
      place.current = movePlace(text.current, value, place.current);
      text.current = value;
      // The message went out, or the person cleared the box. The lines of the last recording then say nothing.
      if (value === "") {
        setView((now) => ({ ...now, notes: {}, doubts: [], empty: false, error: undefined, end: undefined }));
        if (!talk.current && parts.current.length === 0) count.current = quiet.current = 0;
      }
    }
    // React moved the caret to the end when it set the new text.
    if (caret.current) element.current?.setSelectionRange(...caret.current);
    caret.current = undefined;
  }, [value]);

  const show = useCallback((change: Partial<View> = {}) => {
    setView((now) => ({
      ...now,
      writing: talk.current !== undefined || parts.current.some(({ state }) => state === "sending"),
      failed: parts.current.flatMap(({ number }) => messages.current.get(number) ?? []),
      ...change,
    }));
  }, []);
  const note = useCallback(
    (kind: NoteKind, part: number) => setView((now) => ({ ...now, notes: { ...now.notes, [kind]: [...(now.notes[kind] ?? []), part].sort((one, other) => one - other) } })),
    [],
  );

  const write = useCallback((spoken: string, broken: string) => {
    if (spoken === "") return;
    const at = place.current;
    const { value: next, start, end } = insertSpoken(text.current, at, spoken, broken);
    const move = (position: number) => (position < at ? Math.min(position, start) : position === at ? end : position + next.length - text.current.length);
    const box = element.current;
    // Two texts can come before the next render, and the caret is then in the first one.
    const [from, to] = caret.current ?? (box && isUsed.current ? [box.selectionStart, box.selectionEnd] : [at, at]);
    caret.current = [move(from), move(to)];
    text.current = next;
    place.current = end;
    wrote.current = true;
    setView((now) => ({ ...now, came: true }));
    latest.current.onValue(next);
  }, []);

  // Put each text in the box that has no earlier part without a text. Then end the job when nothing is left.
  const settle = useCallback(() => {
    while (parts.current[0]?.state === "ready") {
      const [part] = parts.current.splice(0, 1);
      const { number, text: earlier } = before.current;
      const isNext = part.overlaps && part.number === number + 1;
      const { text: spoken, broken } = isNext ? afterOverlap(earlier, part.text, part.overlapWords) : { text: part.text, broken: "" };
      write(spoken, broken);
      if (spoken !== "" && part.unsure) setView((now) => ({ ...now, doubts: [...now.doubts, startOf(spoken)] }));
      before.current = { number: part.number, text: part.text };
    }
    const isDone = talk.current === undefined && parts.current.length === 0;
    if (isDone && job.current) {
      jobs.endIfCalled(job.current, "not-confirmed");
      job.current = undefined;
    }
    show(isDone ? { end: wrote.current ? "done" : "nothing", empty: count.current > 0 && quiet.current === count.current } : {});
  }, [jobs, show, write]);

  const send = useCallback(
    async (part: Part): Promise<void> => {
      const fail = (message: string, canRetry: boolean) => {
        part.state = "failed";
        messages.current.set(part.number, { number: part.number, message, canRetry });
        show();
      };
      const why = latest.current.blocked?.();
      if (why !== undefined) return fail(why, true);
      part.state = "sending";
      messages.current.delete(part.number);
      show();
      const { signal } = controller.current;
      const result = await sendAudio(jobs.send(job.current), part, latest.current.names(), signal);
      // The person threw the part away, or everything stopped, or the session ended.
      if (signal.aborted || !parts.current.includes(part) || session.current() !== session.identity) return;
      if (!result.ok) return fail(VOICE_TEXT.failed[result.problem], !FINAL.includes(result.problem));
      const { answer } = result;
      part.text = answer.text;
      part.unsure = answer.unsure;
      part.overlapWords = answer.overlapWords;
      part.blob = new Blob();
      part.state = "ready";
      if (answer.text === "") {
        if (!answer.speechMs) quiet.current += 1;
        note("noText", part.number);
      } else if (isLittleSpeech(answer.audioMs, answer.speechMs)) note("little", part.number);
      settle();
    },
    [jobs, session, show, note, settle],
  );

  const take = useCallback(
    (recorded: RecordedPart) => {
      count.current += 1;
      const part: Part = { ...recorded, number: count.current, state: "sending", text: "", unsure: false, overlapWords: null };
      parts.current.push(part);
      if (recorded.gapMs !== undefined) note("gap", part.number);
      if (recorded.overlapMs !== undefined && recorded.overlapMs > LONG_OVERLAP_MS) note("twice", part.number);
      if (recorded.blob.size > 0) return void send(part);
      part.state = "ready";
      quiet.current += 1;
      note("noText", part.number);
      settle();
    },
    [send, note, settle],
  );

  // Stop everything. No audio stays, and no text comes later.
  const drop = useCallback(
    (error?: string) => {
      const wasOpen = talk.current !== undefined || parts.current.length > 0;
      talk.current?.drop();
      talk.current = undefined;
      controller.current.abort();
      parts.current = [];
      messages.current.clear();
      if (job.current) jobs.endIfCalled(job.current, "abandoned");
      job.current = undefined;
      if (wasOpen) setView((now) => ({ ...OFF, ...linesOf(now, text.current), error, end: error === undefined ? "nothing" : undefined }));
    },
    [jobs],
  );

  const start = useCallback(() => {
    if (!browser || talk.current || parts.current.length > 0) return;
    const why = latest.current.blocked?.();
    if (why !== undefined) return setView((now) => ({ ...OFF, ...linesOf(now, text.current), error: why }));
    const box = element.current;
    place.current = box && isUsed.current ? box.selectionEnd : text.current.length;
    controller.current = new AbortController();
    if (text.current === "") count.current = quiet.current = 0;
    before.current = { number: 0, text: "" };
    wrote.current = false;
    job.current = jobs.open();
    setView((now) => ({ ...OFF, ...linesOf(now, text.current), phase: "asking" }));
    const over = (error?: string) => {
      talk.current = undefined;
      setView((now) => ({ ...now, phase: "off", error }));
      settle();
    };
    talk.current = startTalk(browser, {
      started: () => setView((now) => ({ ...now, phase: "on", startedAt: Date.now() })),
      part: take,
      ended: (reason) => over(reason && VOICE_TEXT[reason]),
      refused: (problem) => over(VOICE_TEXT.access[problem]),
    });
  }, [browser, jobs, take, settle]);

  const stop = useCallback(() => {
    if (!talk.current) return;
    setView((now) => ({ ...now, phase: "off", writing: true }));
    talk.current.stop();
  }, []);

  const isOn = view.phase !== "off";
  // Escape stops the recording from each place of the page. A control that used the key itself keeps it.
  useEffect(() => {
    if (!isOn) return;
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      stop();
    };
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, [isOn, stop]);

  // "No new text came" goes away with the next action of the person. The listeners come after the press that ended the recording,
  // and after the focus that this press gave to the box, so a screen reader still announces the status.
  const isNothing = !isOn && view.end === "nothing";
  useEffect(() => {
    if (!isNothing) return;
    const clear = () => setView((now) => ({ ...now, end: undefined }));
    const actions = ["pointerdown", "keydown", "focusin"] as const;
    for (const action of actions) document.addEventListener(action, clear);
    return () => {
      for (const action of actions) document.removeEventListener(action, clear);
    };
  }, [isNothing]);

  const itemNow = useRef(item);
  useEffect(() => {
    if (itemNow.current === item) return;
    itemNow.current = item;
    drop(VOICE_TEXT.otherItem);
    count.current = quiet.current = 0;
    setView((now) => ({ ...now, notes: {}, doubts: [], empty: false }));
  }, [item, drop]);

  useEffect(() => {
    const leave = () => drop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      drop();
    };
  }, [drop]);

  const find = (number: number) => parts.current.find((part) => part.number === number && part.state === "failed");
  const attach = useCallback((box: HTMLTextAreaElement | null) => {
    element.current = box;
    // The caret of a box that nobody used is at the start, and the text must then go to the end.
    isUsed.current = box !== null && document.activeElement === box;
    const used = () => void (isUsed.current = true);
    box?.addEventListener("focus", used);
    return () => {
      box?.removeEventListener("focus", used);
      if (element.current === box) element.current = null;
    };
  }, []);

  const { end, notes, doubts, empty, ...shown } = view;
  const isEmpty = empty && view.error === undefined;
  const isWriting = !isOn && view.writing;
  return {
    ...shown,
    notes: [
      ...(isEmpty ? [VOICE_TEXT.empty] : []),
      ...NOTE_KINDS.flatMap((kind) => (notes[kind] && !(kind === "noText" && isEmpty) ? [VOICE_TEXT[kind](notes[kind])] : [])),
      ...(doubts.length > 0 ? [VOICE_TEXT.unsure(doubts, isNote ? "confirm" : undefined)] : []),
    ],
    supported: browser !== null,
    busy: isOn || view.writing || view.failed.length > 0,
    status: isOn ? VOICE_TEXT.status[view.phase === "asking" ? "asking" : view.came ? "more" : "on"] : isWriting ? VOICE_TEXT.status.writing : view.failed.length === 0 && end ? VOICE_TEXT.status[end === "done" && isNote ? "doneNote" : end] : "",
    toggle: isOn ? stop : start,
    drop: () => drop(),
    retry: (number) => {
      const part = find(number);
      if (part) void send(part);
    },
    discard: (number) => {
      const part = find(number);
      if (!part) return;
      messages.current.delete(number);
      parts.current = parts.current.filter((other) => other !== part);
      settle();
    },
    lineId,
    attach,
  };
}
