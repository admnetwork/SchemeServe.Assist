import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import { noteIndex, noteOf, noteState, type SchemeItems } from "../../domain/notes/items";
import { itemKey, type Note, type NoteItem } from "../../domain/notes/note";
import { loadNotes, type LoadedNotes } from "./save-note";

// The notes of the open scheme, and the one open editor (slice 13 Task 28). Assist loads the notes one time for each open, in
// the background. They stay in React state only, never in browser storage. A new scheme drops them, and a new session mounts
// the workspace again, so an environment never shows the notes of another one.

// opened is a new object for each open of a scheme, also of the same scheme.
export type NotesScheme = { opened: object; name: string; items: SchemeItems };

// noRows: the lookup is there with no rows, so each save stops.
export type NotesLoad = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; notes: readonly Note[]; warning: string | null; noRows: boolean };

// What the items of the page need. It does not change on a key press in the editor.
export type NotesView = {
  schemeId: number;
  load: NotesLoad;
  index: ReadonlyMap<string, Note>;
  gone: readonly Note[];
  // draft is a text of the chat (slice 13 Task 29). It never replaces a text that the person did not save: the page asks first.
  open: (item: NoteItem, name: string, draft?: string) => NoteOpening;
  reload: () => void;
};

// "asks": the editor has a text that is not saved, and the page asks the person. "waits": the page asks already, about something else.
// "busy": a save runs. "not-ready": the notes are not there.
export type NoteOpening = "opened" | "asks" | "waits" | "busy" | "not-ready";

export type Editing = {
  // A new value mounts the editor again.
  key: string;
  // The scheme and the item.
  place: string;
  item: NoteItem;
  name: string;
  schemeId: number;
  schemeName: string;
  // The note that a save replaces, as noteOf gives it.
  opened: Note | null;
  // The draft of the chat. It goes below the text of opened.
  draft?: string;
  opener: HTMLElement | null;
};

// The state of the editor for a control that closes it. "ask": it has a text that is not saved. "busy": its save runs.
export type EditorHold = { state: () => "free" | "ask" | "busy"; focus: () => void };

export type Notes = {
  api: ApiClient;
  scheme: NotesScheme | undefined;
  load: NotesLoad;
  view: NotesView | null;
  editing: Editing | null;
  // True while the editor asks if the person wants to leave the text.
  asks: boolean;
  // The question is about a draft of the chat, and not about something that the person pressed.
  asksForDraft: boolean;
  hold: MutableRefObject<EditorHold | null>;
  // True while the editor saves. Another write of the notes waits for it.
  isSaving: boolean;
  setSaving: (isSaving: boolean) => void;
  close: () => void;
  leave: () => void;
  // Asks as close does, and then runs go, such as a sign-out.
  leaveTo: (go: () => void) => void;
  stay: () => void;
  // A save starts or ends, so the question of a close has no meaning now.
  unask: () => void;
  // The result is null when another load, a save, or another scheme replaced this load.
  reload: () => Promise<LoadedNotes | null>;
  saved: (schemeId: number, notes: readonly Note[], warning: string | null) => void;
};

const LOADING: NotesLoad = { kind: "loading" };
const NO_NOTES: ReadonlyMap<string, Note> = new Map();

export function useNotes({ session, fetch, scheme }: { session: Session; fetch: FetchLike; scheme: NotesScheme | undefined }): Notes {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [store, setStore] = useState<{ schemeId: number; load: NotesLoad } | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  // What happens when the person leaves the text: the next editor, null for a close, or go. inSave: the question came during
  // a save.
  const [wanted, setWanted] = useState<{ next: Editing | null; go?: () => void; inSave?: boolean } | null>(null);
  const hold = useRef<EditorHold | null>(null);
  const [isSaving, setSaving] = useState(false);
  const latest = useRef(0);
  const drafts = useRef(0);

  const schemeId = scheme?.items.schemeId;
  const load = store !== null && store.schemeId === schemeId ? store.load : LOADING;
  const now = useRef({ scheme, load, editing, wanted });
  now.current = { scheme, load, editing, wanted };

  const reload = useCallback(async (): Promise<LoadedNotes | null> => {
    const id = now.current.scheme?.items.schemeId;
    if (id === undefined) return null;
    const request = ++latest.current;
    // The notes on the page stay while the same scheme loads again.
    setStore((current) => (current?.schemeId === id && current.load.kind === "ready" ? current : { schemeId: id, load: LOADING }));
    const result = await loadNotes(api, id);
    if (request !== latest.current) return null;
    setStore({
      schemeId: id,
      load: result.ok
        ? { kind: "ready", notes: result.notes, warning: result.warning, noRows: result.lookupId !== null && result.notes.length === 0 }
        : { kind: "failed", message: result.message },
    });
    return result;
  }, [api]);

  const opened = scheme?.opened;
  useEffect(() => {
    if (opened !== undefined) void reload();
    // A reply that comes after this has no effect.
    return () => void (latest.current += 1);
  }, [opened, reload]);

  const saved = useCallback((id: number, notes: readonly Note[], warning: string | null) => {
    if (now.current.scheme?.items.schemeId !== id) return;
    // A load that started before the end of the save can hold the old notes.
    latest.current += 1;
    setStore({ schemeId: id, load: { kind: "ready", notes, warning, noRows: false } });
  }, []);

  const show = useCallback((next: Editing | null) => {
    const { opener } = now.current.editing ?? {};
    setWanted(null);
    setEditing(next);
    if (next === null && opener?.isConnected) opener.focus();
  }, []);

  const change = useCallback(
    (next: Editing | null) => {
      const state = hold.current?.state() ?? "free";
      if (state === "ask") setWanted({ next });
      else if (state === "free") show(next);
    },
    [show],
  );

  const open = useCallback(
    (item: NoteItem, name: string, draft?: string): NoteOpening => {
      const { scheme: current, load: loaded, editing: shown, wanted: asked } = now.current;
      if (current === undefined || loaded.kind !== "ready") return "not-ready";
      const { items } = current;
      const place = `${items.schemeId} ${itemKey(item)}`;
      if (draft === undefined && shown?.place === place) {
        hold.current?.focus();
        return "opened";
      }
      // The answer to the open question belongs to what the person did, such as a sign-out.
      if (draft !== undefined && asked !== null) return "waits";
      const state = hold.current?.state() ?? "free";
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const key = draft === undefined ? place : `${place} draft ${++drafts.current}`;
      change({ key, place, item, name, schemeId: items.schemeId, schemeName: current.name, opened: noteOf(loaded.notes, item, items) ?? null, ...(draft === undefined ? {} : { draft }), opener });
      return state === "free" ? "opened" : state === "ask" ? "asks" : "busy";
    },
    [change],
  );

  // Another scheme closes an editor with no new text. An editor with a new text stays, and its Confirm is off.
  useEffect(() => {
    if (schemeId === undefined) return;
    const shown = now.current.editing;
    if (shown === null || shown.schemeId === schemeId) return;
    setWanted(null);
    if ((hold.current?.state() ?? "free") === "free") setEditing(null);
  }, [schemeId]);

  const items = scheme?.items;
  const view = useMemo<NotesView | null>(() => {
    if (items === undefined) return null;
    const notes = load.kind === "ready" ? load.notes : [];
    return {
      schemeId: items.schemeId,
      load,
      index: notes.length === 0 ? NO_NOTES : noteIndex(notes, items),
      gone: notes.filter((note) => noteState(note, items) === "gone"),
      open,
      reload: () => void reload(),
    };
  }, [items, load, open, reload]);

  return {
    api,
    scheme,
    load,
    view,
    editing,
    asks: wanted !== null,
    asksForDraft: wanted?.next?.draft !== undefined,
    hold,
    isSaving,
    setSaving,
    close: useCallback(() => change(null), [change]),
    leave: useCallback(() => {
      const { next = null, go, inSave = false } = now.current.wanted ?? {};
      // The result of a save that runs needs the editor.
      if (hold.current?.state() === "busy" && !inSave) return;
      if (go === undefined) return show(next);
      setWanted(null);
      go();
    }, [show]),
    leaveTo: useCallback((go) => {
      const state = hold.current?.state() ?? "free";
      if (state === "free") go();
      else setWanted({ next: null, go, inSave: state === "busy" });
    }, []),
    stay: useCallback(() => {
      setWanted(null);
      hold.current?.focus();
    }, []),
    unask: useCallback(() => setWanted(null), []),
    reload,
    saved,
  };
}
