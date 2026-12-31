import { useId, type ReactNode, type RefObject } from "react";
import { Chevron, StageIcon } from "../icons";

// A card of the export and the import. It can fold to one line: `line` is what the closed card says, and `problem` is an
// open item or a problem in it, in red. `warning` is a point that does not block, in amber. The body stays on the page when the card is closed, so it keeps its state. The
// button is the same element in both states, so it keeps the focus.
export type CardFold = { open: boolean; line: string; problem?: string | undefined; warning?: string | undefined; toggle: () => void };

type CardProps = { title: string; subtitle?: string; fold?: CardFold | undefined; bodyRef?: RefObject<HTMLDivElement>; children: ReactNode };

export function Card({ title, subtitle, fold, bodyRef, children }: CardProps) {
  const id = useId();
  const open = fold?.open ?? true;
  return (
    <section className="export-card" aria-labelledby={`${id}-title`}>
      <div className="export-card__head">
        <h2 id={`${id}-title`} className="export-card__title" tabIndex={-1}>
          {title}
          {subtitle !== undefined && open && (
            <>
              {" "}
              <span className="export-card__subtitle">{subtitle}</span>
            </>
          )}
        </h2>
        {fold && !open && fold.line !== "" && <p className="export-card__line">{fold.line}</p>}
        {fold && !open && fold.problem !== undefined && <OpenText text={fold.problem} />}
        {fold && !open && fold.warning !== undefined && <PointText text={fold.warning} />}
        {fold && (
          <button type="button" className="export-link export-card__toggle" aria-expanded={open} aria-controls={id} aria-label={`${open ? "Hide" : "Show"} ${title}`} onClick={fold.toggle}>
            <Chevron open={open} size={13} />
            {open ? "Hide" : "Show"}
          </button>
        )}
      </div>
      <div ref={bodyRef} id={id} className="export-card__body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

// An open item or a problem, in red with an icon.
export function OpenText({ text, id }: { text: string; id?: string }) {
  return (
    <p id={id} className="export-problem">
      <StageIcon state="blocked" />
      {text}
    </p>
  );
}

// A point that does not block, in amber with an icon.
export function PointText({ text }: { text: string }) {
  return (
    <p className="export-point">
      <StageIcon state="differs" />
      {text}
    </p>
  );
}
