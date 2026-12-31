import { useId, useRef, useState, type ReactNode } from "react";
import { Chevron } from "../icons";

// A long list with a search, and a list that folds to one line (slice 19 Task 9). A search only hides the other items, so an
// item keeps its state, such as an open form.

// isProblem: the person must repair the item, so a search never hides it.
export type SearchItem = { key: string; text: string; isProblem?: boolean; node: (isHidden: boolean) => ReactNode };

const NO_SEARCH_MAX = 10;

// reveal: an item that the page goes to. A new one clears the search, so that the item shows.
type SearchListProps = { label: string; name: string; className: string; items: readonly SearchItem[]; reveal?: { key: string } | undefined };

export function SearchList({ label, name, className, items, reveal }: SearchListProps) {
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(reveal);
  if (reveal !== revealed) {
    setRevealed(reveal);
    setText("");
  }
  // A repair does not hide the item under the hands of the person. The next search does.
  const shown = useRef({ text, keys: new Set<string>() });
  if (shown.current.text !== text) shown.current = { text, keys: new Set() };
  for (const { key, isProblem } of items) if (isProblem) shown.current.keys.add(key);
  const noteId = useId();
  const find = text.trim().toLowerCase();
  const matches = (item: SearchItem) => item.text.toLowerCase().includes(find);
  const found = items.filter(matches).length;
  return (
    <>
      {/* The list can become short during a search. The text must then stay in reach, because it still hides items. */}
      {(items.length > NO_SEARCH_MAX || text !== "") && (
        <span className="search-picker">
          <input
            type="search"
            className="input search-picker__find"
            name={`${name}-find`}
            autoComplete="off"
            aria-label={`Search: ${label}`}
            aria-describedby={noteId}
            placeholder={`Search ${items.length}`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <span id={noteId} role="status" className="map-row__hint">
            {find === "" ? "" : found === 0 ? "No item matches." : `${found} of ${items.length} match.`}
          </span>
        </span>
      )}
      <ul className={className} aria-label={label}>
        {items.map((item) => item.node(!matches(item) && !shown.current.keys.has(item.key)))}
      </ul>
    </>
  );
}

// More items than this start folded.
const OPEN_MAX = 5;

type FoldListProps = { title: string; line: string; count: number; children: ReactNode };

// A list that starts as one line when it is long. Only a press folds it or opens it, so it never closes while a person works.
export function FoldList({ title, line, count, children }: FoldListProps) {
  const [open, setOpen] = useState(count <= OPEN_MAX);
  const id = useId();
  return (
    <div className="fold-list">
      <div className="fold-list__head">
        <h4 className="export-card__label">{title}</h4>
        <span className="map-row__note">{line}</span>
        <button type="button" className="export-link fold-list__toggle" aria-expanded={open} aria-controls={id} aria-label={`${open ? "Hide" : "Show"} ${title}`} onClick={() => setOpen(!open)}>
          <Chevron open={open} size={13} />
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div id={id} className="fold-list__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
