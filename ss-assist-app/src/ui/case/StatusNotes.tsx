import { STATUS_NOTES_TEXT, type StatusNote } from "../../jobs/case/status-notes";
import { CheckRow } from "../CheckList";
import { useDebug } from "../debug";

// The notes of a status change between the consequences and Confirm, artboards C04 and C05. Debug shows the source of the check.
export function StatusNotes({ notes }: { notes: readonly StatusNote[] }) {
  const { debug } = useDebug();
  if (notes.length === 0) return null;
  return (
    <section className="status-notes" aria-label={STATUS_NOTES_TEXT.title}>
      <div className="consequences__header">
        <h3 className="consequences__title">{STATUS_NOTES_TEXT.title}</h3>
        <span className="consequence__muted">{STATUS_NOTES_TEXT.neverBlock}</span>
      </div>
      <ul className="check-list" aria-label="Checks to read">
        {notes.map(({ result, from }) => (
          <CheckRow key={result.id} result={{ ...result, source: debug ? `${from}. ${result.source}` : from }} showSource />
        ))}
      </ul>
    </section>
  );
}
