import { DEFAULTS_KEPT_TEXT, keptAnswers, type KeptPage } from "../../jobs/submission/question-list";

// The questions that kept the scheme default, because no fact answers them (Nic, 2026-12-31). The group tells the person.
// It never blocks Confirm. An accept makes the shown values the answers of the person, so they leave the group.

type Props = { pages: readonly KeptPage[]; onAccept: (answers: Record<string, string>) => void; onChange: (name: string) => void };
export function DefaultsKept({ pages, onAccept, onChange }: Props) {
  return (
    <>
      <div className="review-decisions__bar">
        <span className="proposal-part__text">{DEFAULTS_KEPT_TEXT.note}</span>
        <button type="button" className="small-button" onClick={() => onAccept(keptAnswers(pages))}>
          {DEFAULTS_KEPT_TEXT.accept}
        </button>
      </div>
      {pages.map((page) => (
        <section key={page.pageId} aria-label={page.title}>
          <p className="proposal-part__text">{page.title}</p>
          <ul className="manual-form__rows">
            {page.items.map(({ row, title, value }) => (
              <li key={row.name} className="review-answered">
                <span>{`${title}: ${value}`}</span>
                <button type="button" className="check-status__link" aria-label={DEFAULTS_KEPT_TEXT.changeOf(title)} onClick={() => onChange(row.name)}>
                  {DEFAULTS_KEPT_TEXT.change}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
