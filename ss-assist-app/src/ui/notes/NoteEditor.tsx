import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { noteOf, noteState, shortItemName, type SchemeItems } from "../../domain/notes/items";
import { NOTE_LIMIT, savedAtText, type Note } from "../../domain/notes/note";
import { noteFit, sameNotes } from "../../domain/notes/table";
import { downloadFile } from "../bundle/download";
import { numberText } from "../case/find-format";
import { ConfirmBox } from "../parts/ConfirmBox";
import { useGrow } from "../useGrow";
import { MicrophoneButton, MicrophoneLine } from "../voice/Microphone";
import type { RecordingBrowser } from "../voice/recording";
import { useDictation } from "../voice/useDictation";
import { NoteBody } from "./NoteMarks";
import { itemText, NOTE_TEXT } from "./note-text";
import { SAVE_NOTE_TEXT, saveNote, type NotesFile } from "./save-note";
import type { Editing, Notes } from "./useNotes";

// The one editor of a note, for each kind of item (slice 13 Task 28). Spec: docs/specs/doing/slice-13-chat-and-generation.md,
// "How a note is saved". Only a click on Confirm writes. No key and no speech confirms. The draft is in this component only,
// so a key press renders no list. The parent gives it a key, so another item mounts it again.

// The count shows from here on.
const NEAR_LIMIT = NOTE_LIMIT - 1000;

export type NoteVoice = {
  asSpoken: boolean;
  // Why the microphone cannot start, such as a recording of the message box.
  off?: string;
  names?: () => readonly string[];
  onRecording: (isOn: boolean) => void;
  // Tests give a double.
  browser?: RecordingBrowser | null;
};

type NoteEditorProps = {
  notes: Notes;
  editing: Editing;
  session: Session;
  fetch: FetchLike;
  // The name of the signed-in user. Undefined until Assist read it.
  author: string | undefined;
  // Absent when the page has no chat, because the Worker then takes no audio.
  voice?: NoteVoice;
  // Why no write can start now. Undefined when it can.
  writing?: string;
};

// A text box gives "\n" for each line break, so a text of SchemeServe with "\r\n" is not a change.
const boxText = (note: Note | null) => (note?.text ?? "").replace(/\r\n?/g, "\n");

type Outcome = { message: string; warning: string | null; file: NotesFile | null };

export function NoteEditor({ notes, editing, session, fetch, author, voice, writing }: NoteEditorProps) {
  const { item, name, schemeId } = editing;
  const { environment, readOnly } = session.identity;
  // The note that the next Confirm replaces.
  const [base, setBase] = useState(editing.opened);
  const [draft, setDraft] = useState(() => boxText(editing.opened));
  const [work, setWork] = useState<"save" | "load" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The note in SchemeServe after a conflict, until the person picks a text.
  const [conflict, setConflict] = useState<{ current: Note | null } | null>(null);
  const [mustLoad, setMustLoad] = useState(false);
  // The text of the last save.
  const sent = useRef("");
  const input = useRef<HTMLTextAreaElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [titleId, warnId, countId] = [useId(), useId(), useId()];
  useGrow(input, draft);

  const dictation = useDictation({ session, fetch, value: draft, onValue: setDraft, names: voice?.names ?? (() => []), browser: voice ? voice.browser : null });
  const isRecording = dictation.phase !== "off";
  const onRecording = voice?.onRecording;
  useEffect(() => {
    if (!isRecording || !onRecording) return;
    onRecording(true);
    return () => onRecording(false);
  }, [isRecording, onRecording]);

  const isChanged = draft !== boxText(base);
  const { hold, asks } = notes;
  // A click handler reads the state of the last render.
  const state = work === "save" ? "busy" : isChanged || dictation.busy || conflict !== null ? "ask" : "free";
  const stateNow = useRef<"free" | "ask" | "busy">(state);
  stateNow.current = state;
  useLayoutEffect(() => {
    hold.current = { state: () => stateNow.current, focus: () => input.current?.focus() };
    // The caret goes to the end, so a new line and speech extend the note.
    const box = input.current;
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
    return () => void (hold.current = null);
  }, [hold]);
  useEffect(() => {
    if (asks) keep.current?.focus();
  }, [asks]);

  const items: SchemeItems | undefined = notes.scheme?.items.schemeId === schemeId ? notes.scheme.items : undefined;
  const { load } = notes;
  const needsLoad = items !== undefined && (mustLoad || load.kind === "failed");

  function blocked(): string | undefined {
    if (work !== null) return work === "save" ? NOTE_TEXT.saving : NOTE_TEXT.loading;
    if (items === undefined) return NOTE_TEXT.otherScheme(editing.schemeName, schemeId);
    if (conflict !== null) return NOTE_TEXT.pick;
    if (needsLoad) return mustLoad ? NOTE_TEXT.loadFirst : NOTE_TEXT.loadFailed;
    if (load.kind === "loading") return NOTE_TEXT.loading;
    if (load.kind === "ready" && load.noRows) return NOTE_TEXT.noRows;
    // The person opened a rule or an endorsement from its list, and that list can be newer than the one of the scheme.
    if ((item.kind === "page" || item.kind === "question") && noteState({ item, name, text: "", author: "", savedAt: "" }, items) === "gone") return NOTE_TEXT.itemGone;
    if (author === undefined) return NOTE_TEXT.noAuthor;
    if (dictation.busy) return NOTE_TEXT.recording;
    if (draft.trim() === "") return NOTE_TEXT.empty;
    const fit = noteFit(draft);
    if (!fit.ok) return fit.kind === "broken-character" ? NOTE_TEXT.broken : NOTE_TEXT.tooLong(fit.kind === "too-long" ? fit.length - NOTE_LIMIT : fit.over);
    if (!isChanged) return NOTE_TEXT.noChange;
    return writing;
  }
  const reason = blocked();

  async function save() {
    if (stateNow.current === "busy" || reason !== undefined || items === undefined || author === undefined) return;
    // A second click before the next render must not send a second save.
    stateNow.current = "busy";
    setWork("save");
    setOutcome(null);
    sent.current = draft;
    const note: Note = { item, name: shortItemName(name), text: draft, author, savedAt: savedAtText(new Date()) };
    try {
      const result = await saveNote({ api: notes.api, items, opened: base, note });
      setOutcome({ message: result.message, warning: result.warning, file: "file" in result ? result.file : null });
      if (result.state === "saved") {
        notes.saved(schemeId, result.notes, result.warning);
        setBase(noteOf(result.notes, item, items) ?? note);
      } else if (result.state === "conflict") setConflict({ current: result.current });
      else if (result.state !== "not-saved") setMustLoad(true);
    } catch {
      setOutcome({ message: SAVE_NOTE_TEXT.readBackFailed, warning: null, file: null });
      setMustLoad(true);
    } finally {
      setWork(null);
    }
  }

  async function loadAgain() {
    setWork("load");
    const result = await notes.reload();
    setWork(null);
    // Another load replaced this one, or the load failed. The person can load again.
    if (result === null || items === undefined) return;
    const say = (message: string) => setOutcome((before) => ({ message, warning: result.ok ? result.warning : null, file: before?.file ?? null }));
    if (!result.ok) return say(result.message);
    const current = noteOf(result.notes, item, items) ?? null;
    const hadSave = mustLoad;
    setMustLoad(false);
    if (hadSave && current !== null && boxText(current) === sent.current) {
      setBase(current);
      setOutcome({ message: NOTE_TEXT.wasSaved, warning: result.warning, file: null });
    } else if (sameNotes(current === null ? [] : [current], base === null ? [] : [base])) {
      if (hadSave) say(NOTE_TEXT.notSaved);
    } else {
      setConflict({ current });
      say(NOTE_TEXT.changed);
    }
  }

  function pick(isMine: boolean) {
    if (conflict === null) return;
    setBase(conflict.current);
    if (!isMine) setDraft(boxText(conflict.current));
    setConflict(null);
    setOutcome(null);
    input.current?.focus();
  }

  const shown = conflict === null ? base : conflict.current;
  const { file } = outcome ?? { file: null };
  const isNear = draft.length > NEAR_LIMIT;
  const off = voice?.off ?? (work === null ? undefined : NOTE_TEXT.saving);
  return (
    <section className="note-editor" aria-label={`Note on ${itemText(item)}`} data-clarity-mask="true">
      <div className="note-editor__head">
        <h2 id={titleId} className="note-editor__title">
          Note on {itemText(item)}
        </h2>
        <button type="button" className="small-button" aria-label="Close the note" disabled={work === "save"} onClick={notes.close}>
          Close
        </button>
      </div>
      <p className="note-text__meta">
        {name}. {NOTE_TEXT.why}
      </p>
      {asks && (
        <div role="group" aria-label={NOTE_TEXT.ask} className="import-close">
          <h3 className="export-card__label">{NOTE_TEXT.ask}</h3>
          <p className="compare__note">{NOTE_TEXT.lead}</p>
          <div className="export-row">
            <button type="button" className="small-button" onClick={notes.leave}>
              {NOTE_TEXT.leave}
            </button>
            <button ref={keep} type="button" className="small-button" onClick={notes.stay}>
              {NOTE_TEXT.keep}
            </button>
          </div>
        </div>
      )}
      <h3 className="note-editor__label">In SchemeServe now</h3>
      {shown ? <NoteBody note={shown} /> : <p className="note-text__meta">{conflict === null ? NOTE_TEXT.none : NOTE_TEXT.gone}</p>}
      <h3 className="note-editor__label">Your text</h3>
      <p id={warnId} className="note-editor__warning">
        {NOTE_TEXT.clientData}
      </p>
      <div className="composer__box">
        <textarea
          ref={input}
          className="composer__input"
          aria-label={`Text of the note on ${itemText(item)}`}
          aria-describedby={isNear ? `${warnId} ${countId}` : warnId}
          rows={4}
          value={draft}
          readOnly={work !== null}
          onChange={(event) => setDraft(event.target.value)}
        />
        {voice && (
          <div className="composer__actions">
            <span className="spacer" />
            <MicrophoneButton dictation={dictation} input={input} off={off} asSpoken={voice.asSpoken} />
          </div>
        )}
      </div>
      {isNear && (
        <p id={countId} className={draft.length > NOTE_LIMIT ? "note-editor__warning" : "note-text__meta"}>
          {`${numberText(draft.length)} of ${numberText(NOTE_LIMIT)} characters`}
        </p>
      )}
      {voice && <MicrophoneLine dictation={dictation} input={input} asSpoken={voice.asSpoken} note="" />}
      {/* The status element stays in the page, so a screen reader announces each result. */}
      <div role="status">
        {outcome && <p className="note-message">{outcome.message}</p>}
        {outcome?.warning && <p className="note-message">{outcome.warning}</p>}
      </div>
      {conflict !== null && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => pick(true)}>
            {NOTE_TEXT.keepMine}
          </button>
          <button type="button" className="small-button" onClick={() => pick(false)}>
            {NOTE_TEXT.useTheirs}
          </button>
        </div>
      )}
      {(needsLoad || file) && (
        <div className="export-row">
          {needsLoad && (
            <button type="button" className="small-button" disabled={work !== null} onClick={() => void loadAgain()}>
              {NOTE_TEXT.load}
            </button>
          )}
          {file && (
            <button type="button" className="small-button" onClick={() => void downloadFile(file.name, file.bytes, file.type)}>
              Download the table
            </button>
          )}
        </div>
      )}
      {readOnly ? (
        <p className="confirm-box__reason">{NOTE_TEXT.readOnly}</p>
      ) : (
        <ConfirmBox count={1} environment={environment} text={NOTE_TEXT.what} state={reason === undefined ? { kind: "enabled", onConfirm: () => void save() } : { kind: "blocked", reason }} />
      )}
    </section>
  );
}
