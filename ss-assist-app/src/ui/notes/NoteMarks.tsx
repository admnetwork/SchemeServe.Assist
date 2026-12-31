import { createContext, useContext, type ReactNode } from "react";
import { itemKey, itemText, type Note, type NoteItem } from "../../domain/notes/note";
import { NoteIcon } from "../icons";
import { NOTE_TEXT, noteTime } from "./note-text";
import type { NotesView } from "./useNotes";

// The notes at the items of the open scheme (slice 13 Task 28). Each part reads the notes from the context, so a list gets no
// new props, and a row does not render again when the notes change. A page with no provider shows no notes.

const NotesContext = createContext<NotesView | null>(null);
// The scheme that a list shows. A card or an old proposal can show another scheme than the open one.
const ScopeContext = createContext<number | null>(null);

export function NotesProvider({ value, children }: { value: NotesView | null; children: ReactNode }) {
  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function NotesScope({ schemeId, children }: { schemeId: number | null; children: ReactNode }) {
  return <ScopeContext.Provider value={schemeId}>{children}</ScopeContext.Provider>;
}

// The notes of the scheme of this list, or null when the list shows another scheme.
function useScopedNotes(): NotesView | null {
  const view = useContext(NotesContext);
  const scope = useContext(ScopeContext);
  return view !== null && view.schemeId === scope ? view : null;
}

// True when the notes of the scheme are there, for a list that adds a column.
export function useNotesReady(schemeId: number): boolean {
  const view = useContext(NotesContext);
  return view !== null && view.schemeId === schemeId && view.load.kind === "ready";
}

// name can be a function, so a long list does not build the words of each rule.
type ItemProps = { item: NoteItem; name: string | (() => string) };

const openNote = (view: NotesView, { item, name }: ItemProps) => view.open(item, typeof name === "string" ? name : name());

function Mark({ item, name, view, note }: ItemProps & { view: NotesView; note: Note | undefined }) {
  const label = note === undefined ? `Add a note to ${itemText(item)}` : `Open the note on ${itemText(item)}`;
  return (
    <button type="button" className={note === undefined ? "note-mark" : "note-mark note-mark--on"} aria-label={label} title={label} onClick={() => openNote(view, { item, name })}>
      <NoteIcon full={note !== undefined} />
    </button>
  );
}

// The mark of an item with a note, or a quiet "Add a note".
export function NoteButton({ item, name }: ItemProps) {
  const view = useScopedNotes();
  if (view?.load.kind !== "ready") return null;
  return <Mark item={item} name={name} view={view} note={view.index.get(itemKey(item))} />;
}

// The mark alone, for a long list whose open row has "Add a note".
export function NoteMark({ item, name }: ItemProps) {
  const view = useScopedNotes();
  const note = view?.index.get(itemKey(item));
  return view && note ? <Mark item={item} name={name} view={view} note={note} /> : null;
}

// The text of a note, as plain text with its line breaks.
export function NoteBody({ note }: { note: Note }) {
  return (
    <div className="note-text" data-clarity-mask="true">
      <p className="note-text__body">{note.text}</p>
      <p className="note-text__meta">
        {note.author}, <time dateTime={note.savedAt}>{noteTime(note.savedAt)}</time>
      </p>
    </div>
  );
}

// The note of an open item, with its text.
export function NoteText({ item, name }: ItemProps) {
  const view = useScopedNotes();
  if (view?.load.kind !== "ready") return null;
  const note = view.index.get(itemKey(item));
  return (
    <div className="note-item">
      <h3 className="rule-detail__heading">Note</h3>
      {note && <NoteBody note={note} />}
      <button type="button" className="small-button" onClick={() => openNote(view, { item, name })}>
        {note ? "Edit the note" : "Add a note"}
      </button>
    </div>
  );
}

// The notes at the scheme row: the note of the scheme, a failed load, the warning, and each note whose item is gone.
export function SchemeNotes({ name }: { name: string }) {
  const view = useScopedNotes();
  if (view === null || view.load.kind === "loading") return null;
  const { load, gone } = view;
  if (load.kind === "failed") {
    return (
      <div className="scheme-notes">
        <p className="note-message">{load.message}</p>
        <button type="button" className="small-button" aria-label="Try again, load the notes" onClick={view.reload}>
          Try again
        </button>
      </div>
    );
  }
  const item: NoteItem = { kind: "scheme", id: String(view.schemeId) };
  const note = view.index.get(itemKey(item));
  return (
    <div className="scheme-notes">
      {load.warning !== null && <p className="note-message">{load.warning}</p>}
      {load.noRows && (
        <button type="button" className="small-button" onClick={view.reload}>
          {NOTE_TEXT.load}
        </button>
      )}
      {note && <h3 className="rule-detail__heading">Note</h3>}
      {note && <NoteBody note={note} />}
      <button type="button" className="small-button" aria-label={note ? "Open the note on the scheme" : "Add a note to the scheme"} onClick={() => view.open(item, name)}>
        {note ? "Edit the note" : "Add a note"}
      </button>
      {gone.length > 0 && (
        <details className="scheme-notes__gone">
          <summary>{`Item not found: ${gone.length} ${gone.length === 1 ? "note" : "notes"}`}</summary>
          <ul className="scheme-notes__list">
            {gone.map((old) => (
              <li key={itemKey(old.item)} data-clarity-mask="true">
                <p className="note-text__meta">
                  {old.name} (<code>{itemKey(old.item)}</code>)
                </p>
                <NoteBody note={old} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
