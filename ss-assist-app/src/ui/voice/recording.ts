// The recording of one talk, in parts of about 28 seconds (slice 13 Task 25).
//
// Whisper reads 30 seconds at a time. In a longer recording, the text of one window can lead the model wrong in the next one,
// and it then invents text (docs/model-results.md, "The dictation probe"). So each part fits in one window, also when a check
// comes some time late.
//
// Each part is a complete recording with its own recorder. A later chunk of one recorder has no header, and the model
// refuses it. The next recorder starts on the same stream before the last one stops, so the two parts share about 2
// seconds and no speech falls between them. In a run in Chromium on 2026-12-24, two recorders on one stream worked. The
// specification of MediaRecorder does not say that a browser must allow it. When a browser refuses, the last part
// stops first, and the next part has the gap in gapMs.
//
// A browser can run a timer of a hidden tab only once a minute. So each recorder gives a chunk each 250 ms, and each chunk
// starts the check too. The chunks of one recorder together are its complete recording.
//
// The audio is in page memory only. After stop, drop, or a lost microphone, each track stops, and the light of the browser
// goes off.

import { OVERLAP_MS } from "../../domain/voice/spoken-text";

export const PART_MS = 28_000;
// A recorder starts in about 50 ms in Chromium, and gives its stop event in a few ms. After this time, the page does not wait.
const EVENT_LIMIT_MS = 2000;
const CHECK_MS = 250;
// Speech in Opus needs about 32 kbit/s, and AAC needs more. A part of 28 seconds then has about 0.25 MB, and the route takes 4 MiB.
const BITS_PER_SECOND = 64_000;
// The route takes webm, mp4, and ogg (src/domain/voice/transcribe.ts).
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export type RecordingBrowser = {
  Recorder: typeof MediaRecorder;
  getStream: () => Promise<MediaStream>;
  // False when a header of the page or its frame does not permit the microphone. Only some browsers can say so.
  allowedByPolicy: () => boolean;
};

type PolicyDocument = Document & { featurePolicy?: { allowsFeature?: (feature: string) => boolean } };

// Null when the browser cannot record, or when the page has no secure origin.
export function recordingBrowser(): RecordingBrowser | null {
  if (typeof MediaRecorder === "undefined" || typeof navigator.mediaDevices?.getUserMedia !== "function") return null;
  return {
    Recorder: MediaRecorder,
    getStream: () => navigator.mediaDevices.getUserMedia({ audio: true }),
    allowedByPolicy: () => (document as PolicyDocument).featurePolicy?.allowsFeature?.("microphone") ?? true,
  };
}

export type AccessProblem = "refused" | "policy" | "none" | "inUse" | "failed";

function accessProblem(error: unknown, browser: RecordingBrowser): AccessProblem {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return browser.allowedByPolicy() ? "refused" : "policy";
  if (name === "NotFoundError") return "none";
  return name === "NotReadableError" ? "inUse" : "failed";
}

// ms is the length of the recording. overlaps is true when the part starts with the last speech of the part before it.
// overlapMs is the real length of that speech. It is long when the page could not change the recorder on time.
// gapMs is the time between the part before it and this part, when the two parts do not overlap.
export type RecordedPart = { blob: Blob; type: string; ms: number; overlaps: boolean; overlapMs?: number; gapMs?: number };

export type TalkEvents = {
  started: () => void;
  part: (part: RecordedPart) => void;
  // The microphone is off, and each part came. lost: the device went away. broken: the browser stopped the recording.
  ended: (why?: "lost" | "broken") => void;
  refused: (problem: AccessProblem) => void;
};

export type Talk = {
  // Stop the microphone and give the last part.
  stop: () => void;
  // Stop the microphone and forget the audio. No event comes after it.
  drop: () => void;
};

type Take = { recorder: MediaRecorder; data: Blob[]; type: string; begunAt: number; from?: number; haltedAt?: number; overlaps: boolean; overlapMs?: number; gapMs?: number; dropped: boolean; isDone: boolean };

export function startTalk(browser: RecordingBrowser, events: TalkEvents): Talk {
  let stream: MediaStream | undefined;
  // current gives the next part. next runs beside it during the overlap.
  let current: Take | undefined;
  let next: Take | undefined;
  let over = false;
  let ended = false;
  let why: "lost" | "broken" | undefined;
  let clock: ReturnType<typeof setInterval> | undefined;

  const halt = (take: Take | undefined) => {
    if (!take || take.recorder.state === "inactive") return;
    take.haltedAt = Date.now();
    take.recorder.stop();
  };
  const forget = (take: Take | undefined) => {
    if (!take) return;
    take.dropped = true;
    take.data = [];
    halt(take);
  };
  const lightOff = () => stream?.getTracks().forEach((track) => track.stop());
  const isLive = () => stream?.getAudioTracks().some((track) => track.readyState !== "ended") === true;

  const finish = () => {
    if (ended) return;
    ended = true;
    over = true;
    clearInterval(clock);
    lightOff();
    events.ended(why);
  };

  // It throws when the browser refuses the recorder. stoppedAt is the end of the last part when no recorder runs beside it.
  const begin = (from: MediaStream, stoppedAt?: number): Take => {
    const mimeType = TYPES.find((type) => browser.Recorder.isTypeSupported(type));
    const recorder = new browser.Recorder(from, { ...(mimeType === undefined ? {} : { mimeType }), audioBitsPerSecond: BITS_PER_SECOND });
    const take: Take = { recorder, data: [], type: "", begunAt: Date.now(), overlaps: false, dropped: false, isDone: false };
    recorder.addEventListener("start", () => {
      if (take.dropped || over) return;
      take.from = Date.now();
      // The browser sets the real type at the start.
      take.type = recorder.mimeType;
      if (stoppedAt !== undefined) take.gapMs = take.from - stoppedAt;
      take.overlaps = take === next;
    });
    recorder.addEventListener("dataavailable", ({ data }) => {
      if (take.dropped) return;
      take.data.push(data);
      check();
    });
    recorder.addEventListener("stop", () => {
      if (!take.dropped && !take.isDone) takeEnded(take);
    });
    recorder.start(CHECK_MS);
    return take;
  };

  // The browser does not record two parts together. takeEnded starts the next part.
  const alone = () => {
    forget(next);
    next = undefined;
    halt(current);
  };

  // The timer and each chunk start this check. It reads the clock and the two recorders, and does only the step that is due. So
  // two checks together do a step one time, and a timer that comes late, for example after a sleep, or a browser that refuses
  // a recorder, cannot stop the change to the next part.
  const check = () => {
    const now = Date.now();
    if (!current || !stream) return;
    if (current.haltedAt !== undefined) {
      if (now - current.haltedAt > EVENT_LIMIT_MS) takeEnded(current);
      return;
    }
    if (over) return;
    if (next) {
      if (next.from !== undefined && now - next.from >= OVERLAP_MS) halt(current);
      else if (now - next.begunAt > OVERLAP_MS + EVENT_LIMIT_MS || (next.from === undefined && now - next.begunAt > EVENT_LIMIT_MS)) alone();
      return;
    }
    if (current.from === undefined) {
      // The recorder never started.
      if (now - current.begunAt > EVENT_LIMIT_MS) halt(current);
      return;
    }
    if (now - current.from < PART_MS - OVERLAP_MS) return;
    try {
      next = begin(stream);
    } catch {
      alone();
    }
  };

  const takeEnded = (take: Take) => {
    take.isDone = true;
    if (take === next) {
      // The current part still has all the speech of this one. Or the current part ended too, and it comes first.
      if (current?.recorder.state === "recording") alone();
      return;
    }
    // The stop event comes some time after the last sound of the recording.
    const end = take.haltedAt ?? Date.now();
    const type = take.type || take.recorder.mimeType;
    const blob = new Blob(take.data, { type });
    take.data = [];
    const { from, overlaps, overlapMs, gapMs } = take;
    events.part({ blob, type, ms: from === undefined ? 0 : end - from, overlaps, overlapMs, gapMs });
    if (ended) return;
    current = next;
    next = undefined;
    if (current) {
      if (current.overlaps && current.from !== undefined) current.overlapMs = end - current.from;
      if (current.isDone) takeEnded(current);
      return;
    }
    if (over) return finish();
    // A recorder that ends at once would start again without an end.
    if (!stream || !isLive() || blob.size === 0) {
      why = isLive() ? "broken" : "lost";
      return finish();
    }
    try {
      current = begin(stream, end);
    } catch {
      why = "broken";
      finish();
    }
  };

  const stop = () => {
    if (over) return;
    over = true;
    // During the overlap, the current part has all the speech of the next one.
    if (current?.recorder.state === "recording") {
      forget(next);
      next = undefined;
    }
    halt(current);
    halt(next);
    lightOff();
    if (!current) finish();
  };

  browser.getStream().then(
    (given) => {
      stream = given;
      if (over) return lightOff();
      for (const track of given.getAudioTracks()) {
        track.addEventListener("ended", () => {
          if (over) return;
          why = "lost";
          stop();
        });
      }
      try {
        current = begin(given);
        clock = setInterval(check, CHECK_MS);
        events.started();
      } catch {
        why = "broken";
        finish();
      }
    },
    (error: unknown) => {
      if (over) return;
      over = true;
      ended = true;
      events.refused(accessProblem(error, browser));
    },
  );

  return {
    stop,
    drop: () => {
      over = true;
      ended = true;
      clearInterval(clock);
      forget(current);
      forget(next);
      lightOff();
    },
  };
}
