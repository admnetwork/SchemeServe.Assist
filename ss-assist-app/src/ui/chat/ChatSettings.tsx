import { useEffect, useId, useState, type KeyboardEvent } from "react";
import type { ChatMode } from "../../domain/chat/request";
import type { ChatSettingsState, DataChoice } from "./chat-settings";

// The settings of the chat below the message box (slice 13 Task 11): Fast or Deep, and the data choice.
// Each statement on the data comes from docs/specs/doing/slice-13-chat-and-generation.md, "Hide personal data". Do not
// promise more here. The statement on Cloudflare is false if the calls go through AI Gateway with its logs or its cache on.

// The note of the composer until the person makes the data choice.
export const DATA_CHOICE_NOTE = "Send is off. First choose how the chat uses personal data.";

const TEXT = {
  deep: "Deep is for hard questions. It can think for minutes and usually costs more. A change applies from the next message.",
  real: "The model gets the text and the answers as they are.",
  // The important gaps stay in view. The rest is in a closed part.
  hide: [
    "The model gets a label, such as [Client name 1], in place of each value that code finds. The real values come back in the reply.",
    "Code knows only the cases that Assist read in this conversation. It can miss a name in free text. It usually does not find the name of another person, such as a director or a broker. It does not find bank, registration, or National Insurance numbers.",
    "An answer can be less exact. A word of the scheme that is the same as a hidden value gets a label too, for example a town.",
    "Assist cannot take back what the model already got. This choice is for the chat only.",
  ].join(" "),
  moreTitle: "What code finds, and what it misses",
  more: [
    "Code finds the name of the client of the case. In the answers, it finds the names, addresses, emails, phone numbers, and dates of birth that have their own kind of question.",
    "In each text, it finds an email, a UK postcode, and a phone number by the usual form.",
    "It can miss a short form, a wrong spelling, and a name that is a common word in small letters. It can miss a part of a firm name in small letters.",
    "A change to this choice covers the whole conversation from the next message.",
    "A request with \"Change the scheme\", and each other model task, sends its text as it is.",
  ],
  place:
    "Assist stores no case data and no client data on its server. The model runs on Cloudflare. Cloudflare states that it does not train on the content. It states that it keeps the content only as long as it needs it to give the reply, with limited exceptions, for example for legal duties. It can keep computed data of a prompt in a cache, and it does not state for how long.",
} as const;

const MODE_NAMES: Readonly<Record<ChatMode, string>> = { fast: "Fast", deep: "Deep" };
const DATA_NAMES: Readonly<Record<DataChoice, string>> = { real: "real data", hide: "hidden" };

type ChatSettingsProps = {
  settings: ChatSettingsState;
  // True while a chat turn runs.
  busy: boolean;
};

// Enter on a radio button submits the form, and a kept draft then goes out. Only the message box and Send send.
function keepDraft(event: KeyboardEvent) {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
}

export function ChatSettings({ settings: { mode, setMode, data, setData }, busy }: ChatSettingsProps) {
  const id = useId();
  // The question is open until the person picks, and stays open after the pick, so that the focus keeps its place.
  // The start of a turn folds it. It opens again when a change in another tab leaves no choice.
  const [open, setOpen] = useState(data === undefined);
  const shown = open || data === undefined;
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);
  useEffect(() => {
    if (data === undefined) setOpen(true);
  }, [data]);

  return (
    <div className="chat-settings" onKeyDown={keepDraft}>
      <div className="chat-settings__row">
        <fieldset className="composer__choice" aria-describedby={`${id}-deep`}>
          <legend className="visually-hidden">Speed or depth</legend>
          {(["fast", "deep"] as const).map((value) => (
            <label key={value}>
              <input type="radio" name={`${id}-mode`} checked={mode === value} onChange={() => setMode(value)} /> {MODE_NAMES[value]}
            </label>
          ))}
        </fieldset>
        {data !== undefined && (
          <button type="button" className="small-button" aria-expanded={shown} aria-controls={shown ? `${id}-data` : undefined} onClick={() => setOpen(!shown)}>
            Personal data: {DATA_NAMES[data]}
          </button>
        )}
      </div>
      <p id={`${id}-deep`} className="composer__note">
        {TEXT.deep}
      </p>
      {shown && (
        <fieldset id={`${id}-data`} className="chat-settings__data" aria-describedby={`${id}-hide ${id}-place`}>
          <legend>Personal data in the chat</legend>
          <label>
            <input type="radio" name={`${id}-data`} checked={data === "real"} onChange={() => setData("real")} aria-describedby={`${id}-real`} /> Use real data
          </label>
          <p id={`${id}-real`}>{TEXT.real}</p>
          <label>
            <input type="radio" name={`${id}-data`} checked={data === "hide"} onChange={() => setData("hide")} aria-describedby={`${id}-hide`} /> Hide personal data
          </label>
          <p id={`${id}-hide`}>{TEXT.hide}</p>
          <details>
            <summary>{TEXT.moreTitle}</summary>
            <ul>
              {TEXT.more.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
          <p id={`${id}-place`} className="chat-settings__place">
            {TEXT.place}
          </p>
        </fieldset>
      )}
    </div>
  );
}
