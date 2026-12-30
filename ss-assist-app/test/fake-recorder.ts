import type { RecordingBrowser } from "../src/ui/voice/recording";

// A microphone and a MediaRecorder for the tests (slice 13 Task 25). They behave as Chromium did in a run on 2026-12-24:
// - start() sets the state at once. The start event comes about 50 ms later, and mimeType is set then.
// - stop() sets the state at once. The data event and then the stop event come later.
// - When the last track ends, the recorder gives its data and stops. start() on a stream with no live track throws.
// - start(timeslice) gives a data event after each timeslice. Only the first chunk has the header, so each chunk must be kept.
// The bytes of a recording are the header of webm, and then the time from its start to its end. So a test can find a gap.

const START_MS = 50;
const STOP_MS = 5;

export class FakeTrack extends EventTarget {
  readonly kind = "audio";
  readyState: "live" | "ended" = "live";
  onEnd = new Set<() => void>();

  // The page stops the track. The browser then fires no ended event.
  stop(): void {
    this.readyState = "ended";
    for (const end of this.onEnd) end();
  }

  // The person pulls the microphone out.
  lose(): void {
    this.stop();
    this.dispatchEvent(new Event("ended"));
  }
}

export type Recorded = { from: number; to: number };

export type FakeRecorder = EventTarget & { state: string; mimeType: string; options: MediaRecorderOptions };

export type FakeMicrophone = {
  browser: RecordingBrowser;
  tracks: FakeTrack[];
  recorders: FakeRecorder[];
  // The microphone is on, so the browser shows its light.
  isOn(): boolean;
};

type FakeOptions = {
  // The error of getUserMedia.
  refuse?: string;
  // Holds the answer of the person to the browser.
  wait?: Promise<void>;
  types?: readonly string[];
  // What a second recorder on the same stream does. false: start() throws. "events": it gives an error event and stops, and it
  // never starts.
  together?: boolean | "events";
  // The clock of the browser. It goes on while a test holds the timers of the page.
  later?: (run: () => void, ms: number) => void;
  // The first recorder gives no stop event.
  losesStop?: boolean;
  // false: the recorder gives its data at the end only, also with a timeslice.
  chunks?: boolean;
  policy?: boolean;
  bytes?: number;
};

export function fakeMicrophone({ refuse, wait, types = ["audio/webm;codecs=opus", "audio/mp4"], together = true, later = (run, ms) => void setTimeout(run, ms), losesStop = false, chunks = true, policy = true, bytes = 0 }: FakeOptions = {}): FakeMicrophone {
  const tracks: FakeTrack[] = [];
  const recorders: FakeRecorder[] = [];

  class Recorder extends EventTarget {
    static isTypeSupported = (type: string) => types.includes(type);
    state = "inactive";
    mimeType: string;
    private from = 0;
    private hasHeader = false;
    private readonly track: FakeTrack;

    constructor(stream: MediaStream, readonly options: MediaRecorderOptions = {}) {
      super();
      if (options.mimeType !== undefined && !types.includes(options.mimeType)) throw new DOMException("type", "NotSupportedError");
      this.mimeType = "";
      this.track = (stream as unknown as { track: FakeTrack }).track;
      recorders.push(this);
    }

    start(timeslice?: number): void {
      if (this.state !== "inactive") throw new DOMException("state", "InvalidStateError");
      if (this.track.readyState === "ended") throw new DOMException("ended", "NotSupportedError");
      const isBusy = recorders.some((other) => other.state === "recording");
      if (together === false && isBusy) throw new DOMException("busy", "NotSupportedError");
      this.state = "recording";
      if (together === "events" && isBusy) {
        later(() => {
          this.dispatchEvent(new Event("error"));
          this.end();
        }, STOP_MS);
        return;
      }
      this.track.onEnd.add(this.end);
      later(() => {
        if (this.state !== "recording") return;
        this.from = Date.now();
        this.mimeType = this.options.mimeType ?? types[0];
        this.dispatchEvent(new Event("start"));
        if (chunks && timeslice !== undefined) this.slice(timeslice);
      }, START_MS);
    }

    private header(): Uint8Array<ArrayBuffer>[] {
      if (this.hasHeader) return [];
      this.hasHeader = true;
      return [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])];
    }

    private give(parts: BlobPart[]): void {
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(parts, { type: this.mimeType }) }));
    }

    private slice(ms: number): void {
      later(() => {
        if (this.state !== "recording") return;
        this.give(this.header());
        this.slice(ms);
      }, ms);
    }

    stop(): void {
      this.end();
    }

    private readonly end = () => {
      if (this.state === "inactive") return;
      this.state = "inactive";
      this.track.onEnd.delete(this.end);
      const parts = this.from === 0 ? [] : [...this.header(), JSON.stringify({ from: this.from, to: Date.now() }), new Uint8Array(bytes)];
      later(() => {
        this.give(parts);
        if (!losesStop || recorders[0] !== (this as FakeRecorder)) this.dispatchEvent(new Event("stop"));
      }, STOP_MS);
    };
  }

  return {
    tracks,
    recorders,
    isOn: () => tracks.some((track) => track.readyState === "live"),
    browser: {
      Recorder: Recorder as unknown as typeof MediaRecorder,
      allowedByPolicy: () => policy,
      getStream: async () => {
        await wait;
        if (refuse !== undefined) throw new DOMException("synthetic", refuse);
        const track = new FakeTrack();
        tracks.push(track);
        return { track, getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
      },
    },
  };
}

// The time that a request holds, from the bytes of the fake.
export function recordedIn(audio: string): Recorded {
  const text = atob(audio).slice(4);
  return JSON.parse(text.slice(0, text.indexOf("}") + 1)) as Recorded;
}
