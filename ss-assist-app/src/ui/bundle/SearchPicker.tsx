import { useId, useMemo, useState } from "react";

// A list of target items to pick from, with a search when the list is long (slice 19 Task 8, P4). The list always has
// the picked item. A very long list shows its first items, because an account can have thousands of lookups.

export type PickItem = { value: string; label: string };

type SearchPickerProps = {
  label: string;
  name: string;
  items: readonly PickItem[];
  // Items that also show at the top, under their own heading.
  suggested?: { title: string; allTitle: string; items: readonly PickItem[] };
  value: string;
  // The text of the empty choice.
  placeholder: string;
  // The value of the empty choice is "".
  onPick: (value: string) => void;
};

const NO_SEARCH_MAX = 10;
const SHOWN_MAX = 100;

const option = ({ value, label }: PickItem) => (
  <option key={value} value={value}>
    {label}
  </option>
);

export function SearchPicker({ label, name, items, suggested, value, placeholder, onPick }: SearchPickerProps) {
  const [text, setText] = useState("");
  const noteId = useId();
  const lower = useMemo(() => items.map((item) => item.label.toLowerCase()), [items]);
  const find = text.trim().toLowerCase();
  const found = find === "" ? items : items.filter((_, index) => lower[index].includes(find));
  const isCut = found.length > SHOWN_MAX;
  const shown = isCut ? found.slice(0, SHOWN_MAX) : found;
  const picked = value === "" || shown.some((item) => item.value === value) ? undefined : items.find((item) => item.value === value);
  const options = [...(picked ? [picked] : []), ...shown].map(option);
  const hasSearch = items.length > NO_SEARCH_MAX;
  const note = found.length === 0 ? "No item matches." : isCut ? `The list shows ${SHOWN_MAX} of ${found.length}. Type more of the name.` : find !== "" ? `${found.length} of ${items.length} match.` : "";
  return (
    <span className="search-picker">
      {hasSearch && (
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
      )}
      <select className="mapping-row__picker" name={name} aria-label={label} value={value} onChange={(event) => onPick(event.target.value)}>
        <option value="">{placeholder}</option>
        {suggested && suggested.items.length > 0 ? (
          <>
            <optgroup label={suggested.title}>{suggested.items.map((item) => option({ ...item }))}</optgroup>
            <optgroup label={suggested.allTitle}>{options}</optgroup>
          </>
        ) : (
          options
        )}
      </select>
      {hasSearch && (
        <span id={noteId} role="status" className="map-row__hint">
          {note}
        </span>
      )}
    </span>
  );
}
