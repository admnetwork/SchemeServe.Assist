import { useEffect, useId, useLayoutEffect, useState, type RefObject } from "react";
import { MicrophoneIcon } from "../icons";
import { VOICE_TEXT, type Dictation } from "./useDictation";

// The microphone of a box (slice 13 Task 25): the button for the row of Send, and the line below the box. The composer and the
// note editor use them. useDictation holds the state above the box, so a recording goes on when the page mounts the box again.

type PartProps = {
  dictation: Dictation;
  input: RefObject<HTMLTextAreaElement>;
  // True when the page must say that the audio goes as spoken: with "Hide personal data", and where no data choice was made.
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

// The name says what a press does, and the mark changes with it. off says why the microphone cannot start. The page shows
// what the person must do, so that reason is for a screen reader only.
export function MicrophoneButton({ dictation, input, off, asSpoken = false }: PartProps & { off?: string }) {
  const { supported, phase, busy, toggle, attach, lineId } = dictation;
  const id = useId();
  useLayoutEffect(() => attach(input.current), [attach, input]);
  if (!supported) return null;

  const isOn = phase !== "off";
  const label = isOn ? "Stop the microphone" : "Start the microphone";
  return (
    <>
      {off !== undefined && (
        <span id={id} className="visually-hidden">
          {off}
        </span>
      )}
      <button
        type="button"
        className={isOn ? "small-button microphone__button microphone__button--on" : "small-button microphone__button"}
        aria-label={label}
        title={label}
        aria-describedby={off !== undefined ? id : asSpoken ? lineId : undefined}
        // A new recording waits until each part has its text or is thrown away. disabled would take the focus away then.
        aria-disabled={!isOn && busy}
        disabled={!isOn && off !== undefined}
        onClick={toggle}
      >
        <MicrophoneIcon name={isOn ? "stop" : "start"} />
      </button>
    </>
  );
}

// The left part of the line below the box. The usual note of the box shows while there is nothing to say on the microphone.
export function MicrophoneLine({ dictation, input, asSpoken = false, note }: PartProps & { note: string }) {
  const { supported, phase, startedAt, writing, failed, notes, error, came, status, drop, retry, discard, lineId } = dictation;
  if (!supported) return <p className="composer__note">{note}</p>;

  // The buttons below go away after a press, so the focus goes to the box.
  const then = (run: () => void) => () => {
    run();
    input.current?.focus();
  };
  const isQuiet = status === "" && error === undefined && notes.length === 0 && failed.length === 0;
  return (
    <>
      <div className="microphone">
        {/* The note keeps its place while the words are over it, so the box does not move when a recording starts. */}
        <p className={isQuiet ? "composer__note" : "composer__note microphone__usual--off"}>{note}</p>
        <div className="microphone__words">
          {phase === "on" && (
            <span className="microphone__sign">
              <span className="microphone__dot" aria-hidden="true" />
              Recording <Elapsed since={startedAt} />
            </span>
          )}
          {/* A text that comes during the recording must not look like the end. The status says the same to a screen reader. */}
          {phase === "on" && (
            <span className="composer__note" aria-hidden="true">
              {came ? VOICE_TEXT.more : VOICE_TEXT.next}
            </span>
          )}
          {/* The status element stays in the page, so a screen reader announces each change. */}
          <p className={phase === "on" || status === "" ? "visually-hidden" : "composer__note"} role="status">
            {status}
          </p>
          {(phase !== "off" || writing) && (
            <button type="button" className="composer__foot-button" aria-label="Throw away the recording" onClick={then(drop)}>
              Throw away
            </button>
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
      </div>
      {asSpoken && (
        <p id={lineId} className="composer__note microphone__spoken">
          {VOICE_TEXT.asSpoken}
        </p>
      )}
    </>
  );
}
