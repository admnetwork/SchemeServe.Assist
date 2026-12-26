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
  open: (item: NoteItem, name: string) => void;
  reload: () => void;
};

export type Editing = {
  key: string;
  item: NoteItem;
  name: string;
  schemeId: number;
  schemeName: string;
  // The note that a save replaces, as noteOf gives it.
  opened: Note | null;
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
  hold: MutableRefObject<EditorHold | null>;
  close: () => void;
  leave: () => void;
  stay: () => void;
  // The save starts, so the question of a close has no meaning now.
  saving: () => void;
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
  // The editor that opens when the person leaves the text. next is null for a close.
  const [wanted, setWanted] = useState<{ next: Editing | null } | null>(null);
  const hold = useRef<EditorHold | null>(null);
  const latest = useRef(0);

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
    (item: NoteItem, name: string) => {
      const { scheme: current, load: loaded, editing: shown } = now.current;
      if (current === undefined || loaded.kind !== "ready") return;
      const { items } = current;
      const key = `${items.schemeId} ${itemKey(item)}`;
      if (shown?.key === key) {
        hold.current?.focus();
        return;
      }
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      change({ key, item, name, schemeId: items.schemeId, schemeName: current.name, opened: noteOf(loaded.notes, item, items) ?? null, opener });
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
    hold,
    close: useCallback(() => change(null), [change]),
    leave: useCallback(() => {
      // The result of a save that runs needs the editor.
      if (hold.current?.state() !== "busy") show(now.current.wanted?.next ?? null);
    }, [show]),
    stay: useCallback(() => {
      setWanted(null);
      hold.current?.focus();
    }, []),
    saving: useCallback(() => setWanted(null), []),
    reload,
    saved,
  };
}
