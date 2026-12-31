import { useId, useRef } from "react";
import { subjectOf, type RequestedItem } from "../../domain/build/documents/requested";
import { openWork } from "../../domain/build/documents/review";
import { downloadFile, type Download } from "../../jobs/download";
import { dropQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { DocumentCard } from "./DocumentCard";
import { ItemRow, timesLead, WordingRow } from "./DocumentDecisions";
import { DOCUMENT_NAMES, listOf, REASON_TEXT, sentence, textOf } from "./documents-text";
import type { DocumentsState } from "../../jobs/build/useDocumentsReview";

// The review of the Statement of Fact and the Policy Schedule of a build. The decisions come first, then the matches to check. The rest is
// closed. Assist gives a default for each part, and the person can change it.

const lineOf = ({ document, group, text }: RequestedItem) => `${DOCUMENT_NAMES[document]}${group === null || group === text ? "" : `, ${group}`}: ${text}`;

// withoutRules: the person chose to import with no rules, so no rule makes a document and its times have no effect.
export function DocumentsReview({ review: state, withoutRules = false, download = downloadFile }: { review: DocumentsState; withoutRules?: boolean; download?: Download }) {
  const { review, base, itemChoices, count, changeDocument, changeItem, reset } = state;
  const { items, wordings, questions, mentions, intros, counts, documents } = review;
  const leaving = useLeave();
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  const before = new Map(base.items.map((item) => [item.id, item]));
  const own = items.filter((item) => !documents[item.document].isOut && subjectOf(item) === null);
  const wasOpen = (item: RequestedItem) => before.get(item.id)?.state === "needs-decision" || item.state === "needs-decision";
  const decisions = own.filter(wasOpen);
  const matches = own.filter((item) => !wasOpen(item) && (before.get(item.id)?.isCertain === false || !item.isCertain || itemChoices[item.id]?.use !== undefined || itemChoices[item.id]?.isOut === true));
  const rows = new Set([...decisions, ...matches].map((item) => item.id));
  const built = items.filter((item) => item.state === "built" && !rows.has(item.id));
  const notBuilt = items.filter((item) => item.state === "not-built" && !rows.has(item.id));
  const { decisions: toDecide, texts } = openWork(review);
  const openMatches = matches.filter((item) => item.state === "built" && !item.isCertain).length;
  const decisionText = plural(toDecide.length, "decision", "decisions");
  const textText = plural(texts.length, "text to write", "texts to write");
  // An item of the specification that asks for a text to write is no decision.
  const asked = counts.needsDecision - toDecide.length;
  const matchText = plural(openMatches, "match to check", "matches to check");

  const itemRow = (isDecision: boolean) => (item: RequestedItem) => <ItemRow key={item.id} item={item} wasOpen={isDecision} choice={itemChoices[item.id]} questions={questions} withoutRules={withoutRules} onItem={changeItem} />;
  return (
    <section className="export-card documents-review" aria-labelledby={id}>
      <div className="export-card__head">
        <h2 ref={heading} id={id} data-documents="" className="export-card__title" tabIndex={-1}>
          Documents
        </h2>
        <span role="status" className="compare__note">{`${decisionText}, ${textText}, and ${matchText}.`}</span>
        {count > 0 && (
          <button
            type="button"
            className="small-button export-card__toggle"
            onClick={() =>
              leaving.ask(dropQuestion("remove", { documents: count }), () => {
                reset();
                heading.current?.focus();
              })
            }
          >
            Use the defaults of Assist
          </button>
        )}
      </div>
      <p className="compare__note">
        {`The specification asks for ${counts.total} items: ${counts.built - counts.uncertain} built, ${counts.uncertain} built with a match to check, ${toDecide.length} with a decision, ${asked} with a text to write, ${counts.notBuilt} not built.`}
      </p>
      <p className="compare__note">The decisions and the texts here do not block the import. The document prints "Wording needed" in the place of a text that you did not write.</p>
      {decisions.length > 0 && (
        <>
          <h3 className="export-card__title">{decisionText}</h3>
          <ul className="mapping-list" aria-label="Decisions">
            {decisions.map(itemRow(true))}
          </ul>
        </>
      )}
      {wordings.length > 0 && (
        <>
          <h3 className="export-card__title">{textText}</h3>
          <ul className="mapping-list" aria-label="Texts to write">
            {wordings.map((wording) => (
              <WordingRow key={`${wording.document}/${wording.key}`} wording={wording} onDocument={changeDocument} />
            ))}
          </ul>
        </>
      )}
      {matches.length > 0 && (
        <>
          <h3 className="export-card__title">{matchText}</h3>
          <p className="compare__note">Only some words are the same. Look at what the document shows, and change it if it is wrong.</p>
          <ul className="mapping-list" aria-label="Matches to check">
            {matches.map(itemRow(false))}
          </ul>
        </>
      )}
      <DocumentCard kind="statement" state={state} withoutRules={withoutRules} download={download} />
      <DocumentCard kind="schedule" state={state} withoutRules={withoutRules} download={download} />
      {notBuilt.length > 0 && (
        <Disclosure label={`the ${plural(notBuilt.length, "item", "items")} that Assist did not build`}>
          {() => (
            <ul className="document-list">
              {notBuilt.map((item) => (
                <li key={item.id}>{`${sentence(lineOf(item))} ${item.reason === null ? "" : REASON_TEXT[item.reason]}`}</li>
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {built.length > 0 && (
        <Disclosure label={`the ${plural(built.length, "built item", "built items")}`}>
          {() => (
            <ul className="document-list">
              {built.map((item) => (
                <li key={item.id}>{`${sentence(lineOf(item))} ${item.kind === "production" ? timesLead(withoutRules) : "In the document"}: ${sentence(listOf(item.by))}`}</li>
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {mentions.length > 0 && (
        <Disclosure label={`the ${plural(mentions.length, "other text", "other texts")} about the documents`}>
          {() => (
            <>
              <p className="compare__note">Assist did not use these texts of the specification.</p>
              <ul className="document-list">
                {mentions.map((unit) => (
                  <li key={unit.id}>{textOf(unit)}</li>
                ))}
              </ul>
            </>
          )}
        </Disclosure>
      )}
      {intros.length > 0 && (
        <Disclosure label={`the ${plural(intros.length, "introduction", "introductions")}`}>
          {() => (
            <>
              <p className="compare__note">These texts come before a list. Assist gives a state to the items of the list only.</p>
              <ul className="document-list">
                {intros.map((unit) => (
                  <li key={unit.id}>{textOf(unit)}</li>
                ))}
              </ul>
            </>
          )}
        </Disclosure>
      )}
      <LeaveBox leaving={leaving} onNoOpener={() => heading.current?.focus()} />
    </section>
  );
}
