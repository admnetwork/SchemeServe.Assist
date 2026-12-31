import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { noteOf, noteState, shortItemName, type SchemeItems } from "../../domain/notes/items";
import { foldKey, itemKey, itemText, NOTE_LIMIT, savedAtText, type Note, type NoteItem } from "../../domain/notes/note";
import { noteFit, sameNotes } from "../../domain/notes/table";
import { fileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { closeNoteQuestion } from "../../jobs/leave";
import { noteMicrophoneOffReason } from "../../jobs/off";
import { numberText } from "../../jobs/case/find-format";
import { Banner, type BannerKind } from "../parts/Banner";
import { ConfirmBox } from "../parts/ConfirmBox";
import { ViewButton } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { useGrow } from "../useGrow";
import { MicrophoneButton, MicrophoneLine, MicrophoneOff } from "../voice/Microphone";
import type { RecordingBrowser } from "../voice/recording";
import { useDictation } from "../voice/useDictation";
import { NoteBody } from "./NoteMarks";
import { NOTE_TEXT } from "./note-text";
import { SAVE_NOTE_TEXT, saveNote, type NotesFile, type SaveNoteResult } from "../../jobs/notes/save-note";
import type { Editing, Notes } from "./useNotes";
import { useUnloadAsk } from "./useUnloadAsk";

// The one editor of a note, for each kind of item (slice 13 Task 28). Spec: docs/specs/doing/slice-13-chat-and-generation.md,
// "How a note is saved". Only a click on Confirm writes. No key and no speech confirms. The draft is in this component only,
// so a key press renders no list. The parent gives it a key, so another item mounts it again.

// The count shows from here on.
const NEAR_LIMIT = NOTE_LIMIT - 1000;

export type NoteVoice = {
  asSpoken: boolean;
  // The message box records, so the microphone cannot start.
  messageRecords?: boolean;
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

// A draft of the chat goes below the note that is there, so the person can see both and lose neither.
function startText({ opened, draft }: Editing): string {
  const old = boxText(opened);
  if (draft === undefined) return old;
  const text = draft.replace(/\r\n?/g, "\n");
  return old.trim() === "" ? text : `${old}\n\n${text}`;
}

const isTextField = (element: Element | null) => element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;

const othersOf = (notes: readonly Note[], item: NoteItem) => notes.filter((note) => foldKey(itemKey(note.item)) !== foldKey(itemKey(item)));

// The colour of the result (slice 19 Task 21). Green is only for a save that the read-back proves.
const SAVE_KIND: Readonly<Record<SaveNoteResult["state"], BannerKind>> = { saved: "all-done", "not-saved": "stop", conflict: "warning", differs: "warning", unknown: "unknown-outcome" };

// offersLoad: the save sent nothing or SchemeServe refused it. The message can ask for a load.
type Outcome = { kind: BannerKind; message: string; warning: string | null; offersLoad?: boolean };

// A table that Assist tried to save. isLost: it can have the only copy of the note of another person, so it stays until the
// person closes the editor.
type SavedFile = { file: NotesFile; isLost: boolean; isDownloaded: boolean };

export function NoteEditor({ notes, editing, session, fetch, author, voice, writing }: NoteEditorProps) {
  const { item, name, schemeId } = editing;
  const { environment, readOnly } = session.identity;
  // The note that the next Confirm replaces.
  const [base, setBase] = useState(editing.opened);
  const [draft, setDraft] = useState(() => startText(editing));
  // The draft of the chat is not saved yet.
  const [isFromChat, setIsFromChat] = useState(editing.draft !== undefined);
  const [work, setWork] = useState<"save" | "load" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The note in SchemeServe after a conflict, until the person picks a text.
  const [conflict, setConflict] = useState<{ current: Note | null } | null>(null);
  const [mustLoad, setMustLoad] = useState(false);
  const [files, setFiles] = useState<readonly SavedFile[]>([]);
  // The last save: its text, all the notes that Assist sent, and if the read-back differed.
  const sent = useRef<{ text: string; notes: readonly Note[] | null; differed: boolean }>({ text: "", notes: null, differed: false });
  const input = useRef<HTMLTextAreaElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const hasResult = useRef(false);
  const [titleId, warnId, countId] = [useId(), useId(), useId()];
  const hasDraft = useRef(editing.draft !== undefined);
  useGrow(input, draft);

  const dictation = useDictation({ session, fetch, value: draft, onValue: setDraft, names: voice?.names ?? (() => []), browser: voice ? voice.browser : null, isNote: true });
  const isRecording = dictation.phase !== "off";
  const onRecording = voice?.onRecording;
  useEffect(() => {
    if (!isRecording || !onRecording) return;
    onRecording(true);
    return () => onRecording(false);
  }, [isRecording, onRecording]);

  const isChanged = draft !== boxText(base);
  const { hold, asks, asksForDraft } = notes;
  // A click handler reads the state of the last render.
  const hasText = isChanged || dictation.busy || conflict !== null;
  const hasFile = files.some(({ isLost, isDownloaded }) => isLost && !isDownloaded);
  const canLose = hasText || hasFile;
  const state = work === "save" ? "busy" : canLose ? "ask" : "free";
  const stateNow = useRef<"free" | "ask" | "busy">(state);
  stateNow.current = state;
  const heldNow = useRef({ hasText, hasFile });
  heldNow.current = { hasText, hasFile };
  useLayoutEffect(() => {
    const box = input.current;
    // The title and Close stay in view. jsdom has no scrollIntoView.
    const show = () => top.current?.scrollIntoView?.({ block: "start" });
    const focus = () => {
      box?.focus({ preventScroll: true });
      show();
    };
    hold.current = { state: () => stateNow.current, hasText: () => heldNow.current.hasText, hasFile: () => heldNow.current.hasFile, focus };
    // The chat opens a draft while the person can write the next message, so the focus stays in a text box.
    if (hasDraft.current && isTextField(document.activeElement)) show();
    else focus();
    // The caret goes to the end, so a new line and speech extend the note.
    box?.setSelectionRange(box.value.length, box.value.length);
    return () => void (hold.current = null);
  }, [hold]);
  useEffect(() => {
    if (asksForDraft) top.current?.scrollIntoView?.({ block: "start" });
  }, [asks, asksForDraft]);

  // The button of the save or of the load is off or gone then, so the browser puts the focus on the page.
  useEffect(() => {
    if (work !== null || !hasResult.current) return;
    hasResult.current = false;
    const active = document.activeElement;
    // The question of Close keeps the focus.
    if (active !== null && active === keep.current) return;
    if (active === null || active === document.body || top.current?.contains(active)) result.current?.focus();
  }, [work]);
  useUnloadAsk(canLose);
  // A load can prove the save while the question is open. Nothing is lost then, so the question goes.
  const { stay } = notes;
  useEffect(() => {
    if (asks && !canLose) stay();
  }, [asks, canLose, stay]);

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
    notes.unask();
    setWork("save");
    notes.setSaving(true);
    setOutcome(null);
    setFiles((before) => before.filter(({ isLost }) => isLost));
    sent.current = { text: draft, notes: null, differed: false };
    const note: Note = { item, name: shortItemName(name), text: draft, author, savedAt: savedAtText(new Date()) };
    try {
      const result = await saveNote({ api: notes.api, items, opened: base, note });
      setOutcome({ kind: SAVE_KIND[result.state], message: result.message, warning: result.warning, offersLoad: result.state === "not-saved" });
      const differed = result.state === "differs";
      const file = "file" in result ? result.file : null;
      if (file) setFiles((before) => [...before, { file, isLost: differed, isDownloaded: false }]);
      if ("sent" in result) sent.current = { text: draft, notes: result.sent, differed };
      if (result.state === "saved") {
        notes.saved(schemeId, result.notes, result.warning);
        setBase(noteOf(result.notes, item, items) ?? note);
        setIsFromChat(false);
      } else if (result.state === "conflict") setConflict({ current: result.current });
      else if (result.state !== "not-saved") setMustLoad(true);
    } catch {
      setOutcome({ kind: "unknown-outcome", message: SAVE_NOTE_TEXT.readBackFailed, warning: null });
      setMustLoad(true);
    } finally {
      hasResult.current = true;
      setWork(null);
      notes.setSaving(false);
    }
  }

  async function loadAgain() {
    setWork("load");
    const result = await notes.reload();
    hasResult.current = true;
    setWork(null);
    // Another load replaced this one, or the load failed. The person can load again.
    if (result === null || items === undefined) return;
    if (!result.ok) return setOutcome({ kind: "stop", message: result.message, warning: null });
    const current = noteOf(result.notes, item, items) ?? null;
    const hadSave = mustLoad;
    setMustLoad(false);
    const { text, notes: wanted, differed } = sent.current;
    const hasMine = hadSave && current !== null && boxText(current) === text;
    const isAsSent = hadSave && wanted !== null && sameNotes(result.notes, wanted);
    const isOtherLost = hadSave && wanted !== null && !sameNotes(othersOf(result.notes, item), othersOf(wanted, item));
    const say = (message: string, kind: BannerKind = "warning") => setOutcome({ kind, message: isOtherLost ? `${message}\n${NOTE_TEXT.lost}` : message, warning: result.warning });
    // The last file is the table of this save.
    if (isAsSent) setFiles((before) => before.slice(0, -1));
    else if (hadSave && wanted !== null && (differed || hasMine || isOtherLost)) {
      setFiles((before) => before.map((entry, index) => (index === before.length - 1 ? { ...entry, isLost: true } : entry)));
    }
    if (hasMine) {
      setBase(current);
      setIsFromChat(false);
      if (isAsSent) say(NOTE_TEXT.wasSaved, "all-done");
      else say(NOTE_TEXT.mine);
    } else if (sameNotes(current === null ? [] : [current], base === null ? [] : [base])) {
      if (hadSave) say(NOTE_TEXT.notSaved);
      else if (outcome !== null) say(NOTE_TEXT.loaded);
    } else {
      setConflict({ current });
      say(NOTE_TEXT.changed);
    }
  }

  function pick(isMine: boolean) {
    if (conflict === null) return;
    setBase(conflict.current);
    if (!isMine) {
      setDraft(boxText(conflict.current));
      setIsFromChat(false);
    }
    setConflict(null);
    setOutcome(null);
    input.current?.focus();
  }

  const shown = conflict === null ? base : conflict.current;
  const showsLoad = needsLoad || (items !== undefined && outcome?.offersLoad === true);
  const download = (chosen: SavedFile) => {
    void downloadFile(chosen.file.name, chosen.file.bytes, chosen.file.type);
    setFiles((before) => before.map((entry) => (entry === chosen ? { ...entry, isDownloaded: true } : entry)));
  };
  const isSaving = work === "save";
  const question = asks ? closeNoteQuestion({ hasText, hasFile }) : undefined;
  const isNear = draft.length > NEAR_LIMIT;
  const messageRecords = voice?.messageRecords === true;
  const off = noteMicrophoneOffReason({ messageRecords, noteWorks: work === null ? undefined : isSaving ? "save" : "load" });
  return (
    <section ref={top} className="note-editor" aria-label={`Note on ${itemText(item)}`} data-clarity-mask="true">
      <div className="note-editor__head">
        <h2 id={titleId} className="note-editor__title">
          Note on {itemText(item)}
        </h2>
        <button type="button" className="small-button" aria-label="Close the note" disabled={isSaving} onClick={notes.close}>
          Close
        </button>
      </div>
      <p className="note-text__meta">{name}</p>
      <p className="note-text__meta">{NOTE_TEXT.why}</p>
      {/* The person pressed Close or another note. The shared box asks (slice 19 Task 21). */}
      <LeaveBox leaving={{ question: asksForDraft ? undefined : question, stay: notes.stay, leave: notes.leave, close: notes.stay }} />
      {/* The chat asked, and the person can be in the message box. Enter or Space there must not press a button, so this question
          takes no focus and stays in the page. */}
      {asksForDraft && question && (
        <div role="group" aria-label={question.title} className="import-close">
          <h3 className="export-card__label">{question.title}</h3>
          {question.lines.map((line) => (
            <p key={line} className="compare__note">
              {line}
            </p>
          ))}
          <div className="export-row">
            <button ref={keep} type="button" className="primary-button primary-button--small" onClick={notes.stay}>
              {question.stay}
            </button>
            <button type="button" className="small-button" onClick={notes.leave}>
              {question.leave}
            </button>
          </div>
        </div>
      )}
      <h3 className="note-editor__label">{needsLoad ? NOTE_TEXT.before : NOTE_TEXT.now}</h3>
      {shown ? <NoteBody note={shown} /> : <p className="note-text__meta">{conflict === null ? NOTE_TEXT.none : NOTE_TEXT.gone}</p>}
      <h3 className="note-editor__label">Your text</h3>
      <p id={warnId} className="note-editor__warning">
        {NOTE_TEXT.clientData}
      </p>
      {isFromChat && <p className="note-editor__warning">{NOTE_TEXT.fromChat}</p>}
      {readOnly && <p className="note-editor__warning">{NOTE_TEXT.readOnly}</p>}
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
      {/* While the note saves, the box of Confirm shows the same words. */}
      {voice && <MicrophoneOff dictation={dictation} off={off} isHidden={!messageRecords} />}
      {voice && <MicrophoneLine dictation={dictation} input={input} asSpoken={voice.asSpoken} note="" />}
      {/* The status element stays in the page, so a screen reader announces each result. */}
      <div ref={result} role="status" tabIndex={-1} className="note-editor__result">
        {outcome && <Banner kind={outcome.kind} message={outcome.message} isLive={false} />}
        {outcome?.warning && <Banner kind="warning" message={outcome.warning} isLive={false} />}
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
      {(showsLoad || files.length > 0) && (
        <div className="export-row">
          {showsLoad && (
            <button type="button" className="small-button" disabled={work !== null} onClick={() => void loadAgain()}>
              {NOTE_TEXT.load}
            </button>
          )}
          {files.map((entry, index) => {
            const which = files.length === 1 ? "" : `, save ${index + 1} of ${files.length}`;
            const { name, type, bytes } = entry.file;
            return (
              <Fragment key={index}>
                <button type="button" className="small-button" onClick={() => download(entry)}>
                  {`${NOTE_TEXT.download}${which}`}
                </button>
                <ViewButton label={`${NOTE_TEXT.view}${which}`} file={() => fileDocument({ name, type, content: bytes, place: "notes-file" })} />
              </Fragment>
            );
          })}
          {files.length > 0 && <p className="note-editor__file">{NOTE_TEXT.fileUse}</p>}
        </div>
      )}
      {!readOnly && (
        <ConfirmBox count={1} environment={environment} text={NOTE_TEXT.what} state={reason === undefined ? { kind: "enabled", onConfirm: () => void save() } : { kind: "blocked", reason }} />
      )}
    </section>
  );
}
