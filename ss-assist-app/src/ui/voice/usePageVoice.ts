import { useState } from "react";
import { namesForSpeech } from "../../domain/voice/names";
import { audioOffReason, microphoneOffReason, noteMicrophoneOffReason } from "../../jobs/off";
import type { Page, OpenSchemeState } from "../../jobs/workspace/page";
import type { ChatSettingsState } from "../chat/chat-settings";
import { useDictation } from "./useDictation";

type Options = Pick<Page, "session" | "fetch" | "loop"> & {
  scheme: OpenSchemeState;
  // True when the page has the chat.
  chatOn: boolean;
  settings: ChatSettingsState;
  // Why the chat cannot hide the text now.
  whyNot: () => string | undefined;
  // The system id of the question that the open note is about.
  notedQuestion: string | undefined;
};

// The microphones of the page. One microphone records at a time: that of the composer, or that of the note editor.
export function usePageVoice({ session, fetch, loop, scheme, chatOn, settings, whyNot, notedQuestion }: Options) {
  // The microphone of the composer (slice 13 Task 25). When the text goes to the chat, the audio has the rules of the chat: no
  // audio goes out before the data choice, and none with "Hide personal data" while the chat cannot hide the text. The recording
  // goes on when another scheme opens, because the chat can open one, and the draft stays too.
  const dictation = useDictation({
    session,
    fetch,
    value: loop.draft,
    onValue: loop.setDraft,
    names: () => namesForSpeech(scheme.openedSet?.schemeId === scheme.subject?.schemeId ? scheme.openedSet?.set : undefined),
    blocked: () => audioOffReason({ data: settings.dataNow(), chatOn, whyNotHidden: whyNot }),
  });
  // Before the data choice, the line shows only where the microphone can start.
  const asSpoken = settings.data === "hide";
  const [noteRecords, setNoteRecords] = useState(false);
  const voice = { dictation, off: microphoneOffReason({ data: settings.data, noteRecords }), asSpoken };
  // The text of a note goes to SchemeServe and not to the chat, so the data choice does not hold the microphone. The line below
  // the box says that the audio goes to the model as spoken.
  const noteVoice = {
    asSpoken: settings.data !== "real",
    messageRecords: dictation.phase !== "off",
    names: () => namesForSpeech(scheme.openedSet?.set, notedQuestion),
    onRecording: setNoteRecords,
  };
  return chatOn ? { voice, noteVoice } : { voice: undefined, noteVoice: undefined };
}
