import { useEffect, useId, useLayoutEffect, useState, type RefObject } from "react";
import { MicrophoneIcon } from "../icons";
import { VOICE_TEXT, type Dictation } from "./useDictation";

// The microphone button of a box, and the lines below it (slice 13 Task 25). The composer and the note editor use it.
// useDictation holds the state above the box, so a recording goes on when the page mounts the box again.

const LABEL = "Microphone";

type MicrophoneProps = {
  dictation: Dictation;
  input: RefObject<HTMLTextAreaElement>;
  // Why the microphone cannot start. The button is then off, and the line shows.
  off?: string;
  // True with "Hide personal data": the line says that the audio goes as spoken.
  asSpoken?: boolean;
};

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  // A timer is not a live region, so a screen reader does not read each second.
  return (
    <span role="timer" aria-label="Time of the recording">
      {clock(Math.max(0, now - since))}
    </span>
  );
}

export function Microphone({ dictation, input, off, asSpoken = false }: MicrophoneProps) {
  const { supported, phase, startedAt, writing, busy, failed, notes, error, status, toggle, drop, retry, discard, attach } = dictation;
  const id = useId();
  useLayoutEffect(() => attach(input.current), [attach, input]);
  if (!supported) return null;

  const isOn = phase !== "off";
  // The buttons below go away after a press, so the focus goes to the box.
  const then = (run: () => void) => () => {
    run();
    input.current?.focus();
  };
  const line = off ?? (asSpoken ? VOICE_TEXT.asSpoken : undefined);
  return (
    <div className={phase === "on" ? "microphone microphone--on" : "microphone"}>
      <div className="microphone__row">
        <button
          type="button"
          className="small-button microphone__button"
          aria-pressed={isOn}
          aria-describedby={line === undefined ? undefined : `${id}-line`}
          // A new recording waits until each part has its text or is thrown away. disabled would take the focus away then.
          aria-disabled={!isOn && busy}
          disabled={!isOn && off !== undefined}
          onClick={toggle}
        >
          <MicrophoneIcon />
          {LABEL}
        </button>
        {phase === "on" && (
          <span className="microphone__sign">
            <span className="microphone__dot" aria-hidden="true" />
            Recording <Elapsed since={startedAt} />
          </span>
        )}
        {(isOn || writing) && (
          <button type="button" className="small-button" aria-label="Throw away the recording" onClick={then(drop)}>
            Throw away
          </button>
        )}
      </div>
      <p className="composer__note" role="status">
        {status}
      </p>
      {line !== undefined && (
        <p id={`${id}-line`} className="composer__note">
          {line}
        </p>
      )}
      {error !== undefined && (
        <p className="microphone__problem" role="alert">
          {error}
        </p>
      )}
      {notes.map((text) => (
        <p key={text} className="microphone__problem" role="alert">
          {text}
        </p>
      ))}
      {failed.map(({ number, message, canRetry }) => (
        <div key={number} className="microphone__problem">
          <p role="alert">
            Part {number} has no text yet. {message}
          </p>
          {canRetry && (
            <button type="button" className="small-button" aria-label={`Try again, part ${number}`} onClick={then(() => retry(number))}>
              Try again
            </button>
          )}
          <button type="button" className="small-button" aria-label={`Throw away part ${number}`} onClick={then(() => discard(number))}>
            Throw away
          </button>
        </div>
      ))}
    </div>
  );
}
