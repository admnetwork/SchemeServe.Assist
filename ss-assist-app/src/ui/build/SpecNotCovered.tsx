import type { ReactNode } from "react";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { MissingPart, NoPageCounts, NotCoveredSection } from "../../jobs/build/spec-not-covered";
import { StageIcon } from "../icons";
import { plural } from "../text";
import { SectionText } from "./SpecText";

// The one list of what a specification build does not cover (BU9 of slice 19, artboard A04). It comes first in Action. An empty list says
// only what Assist looked at, because Assist cannot find each part that is missing.

export const NOT_COVERED_TEXT = {
  title: "What the build did not cover",
  building: "The build is not complete. Assist adds each part that the build does not cover to this list.",
  lead: (count: number, blocks: number) => `${plural(count, "part of the specification is", "parts of the specification are")} not in the build, or not in full.${blocks === 0 ? ` ${count === 1 ? "It does" : "They do"} not block the import.` : ` ${blocks === count ? (count === 1 ? "It blocks" : "They block") : `${blocks} of them ${blocks === 1 ? "blocks" : "block"}`} the import.`}`,
  none: "Assist found no part that the build does not cover. Assist cannot check each sentence, so compare the build with the specification.",
  noneYet: "Assist did not find a part that is missing, but the sections with no question below need a look. Assist cannot check each sentence, so compare the build with the specification.",
  pill: "Not covered",
  blocks: "Blocks the import",
  page: (page: number) => `Page ${page} of the PDF`,
  notRead: (detail: string) => `Assist could not read this page. ${detail}`,
  toSection: (title: string) => `Show the section "${title}"`,
  go: "Show the section",
  noPage: ({ rules, prices, noBuild }: NoPageCounts) =>
    [...(rules === 0 ? [] : [`${plural(rules, "section has", "sections have")} rules, warnings, or endorsements. Assist reads them in the steps below, and not in the pages.`]), ...(prices === 0 ? [] : [`${plural(prices, "section has", "sections have")} no question, and can be for the rating or the documents. Each one is in the list below.`]), ...(noBuild === 0 ? [] : [`${plural(noBuild, "more section", "more sections")} probably ${noBuild === 1 ? "needs" : "need"} no build.`])].join(" "),
} as const;

function partText(part: MissingPart): string {
  switch (part.kind) {
    case "failed":
      return "Assist could not build this section, so the build has nothing from it.";
    case "not-run":
      return "Assist did not start this section, so the build has nothing from it.";
    case "asks":
      return "The plan puts this section on no page, but the section asks for something.";
    case "no-page":
      return "Assist builds no question, price, or document from this section. It still reads it for rules. Read it to see if it asks for something.";
    case "left-out":
      return `You left this section out. Your reason: ${part.reason}`;
    case "not-built":
      return `The model did not build this section. The model says: "${part.reason}"`;
    case "in-part":
      return `The model did not build a part of this section. The model says: "${part.reason}"`;
    case "skipped":
      return `Assist did not use ${plural(part.count, "part", "parts")} of the reply for this section.`;
    case "not-seen":
      return `Assist did not add ${plural(part.count, "answer or question", "answers or questions")} of this section.`;
    case "questions":
      return `The build does not have ${plural(part.count, "question", "questions")} of this section.`;
    case "conditions":
      return `The build does not have ${plural(part.count, "condition", "conditions")} of this section, so ${part.count === 1 ? "its question always shows" : "their questions always show"}.`;
  }
}

type Props = { items: readonly NotCoveredSection[]; noPage: NoPageCounts; unread: readonly UnreadPage[]; isBuilding: boolean; sections: readonly SpecSection[]; onSection: (sectionId: string) => void; children?: ReactNode };

export function SpecNotCovered({ items, noPage, unread, isBuilding, sections, onSection, children }: Props) {
  const count = items.length + unread.length;
  const blocks = items.filter((item) => item.blocks).length;
  const later = NOT_COVERED_TEXT.noPage(noPage);
  return (
    <section className="export-card" aria-label={NOT_COVERED_TEXT.title}>
      <h4 className="export-card__title" tabIndex={-1} data-not-covered="">
        {NOT_COVERED_TEXT.title}
        {count > 0 && <span className="not-covered__count">{plural(count, "part", "parts")}</span>}
      </h4>
      {isBuilding && <p className="compare__note">{NOT_COVERED_TEXT.building}</p>}
      {(count > 0 || !isBuilding) && <p className="compare__note">{count === 0 ? (noPage.prices > 0 ? NOT_COVERED_TEXT.noneYet : NOT_COVERED_TEXT.none) : NOT_COVERED_TEXT.lead(count, blocks)}</p>}
      {count > 0 && (
        <ul className="not-covered" aria-label={NOT_COVERED_TEXT.title}>
          {unread.map(({ page, detail }) => (
            <li key={`page-${page}`} className="not-covered__row">
              <StageIcon state="differs" />
              <div className="not-covered__text">
                <strong>{NOT_COVERED_TEXT.page(page)}</strong>
                <p>{NOT_COVERED_TEXT.notRead(detail)}</p>
              </div>
              <span className="mapping-pill mapping-pill--choice">{NOT_COVERED_TEXT.pill}</span>
            </li>
          ))}
          {items.map((item) => {
            const section = sections.find(({ id }) => id === item.sectionId);
            return (
              <li key={item.sectionId} className={`not-covered__row${item.blocks ? " not-covered__row--blocks" : ""}`}>
                <StageIcon state={item.blocks ? "blocked" : "differs"} />
                <div className="not-covered__text">
                  <strong>{item.title}</strong>
                  <p>{item.parts.map(partText).join(" ")}</p>
                  {item.isOnPage ? (
                    <button type="button" className="export-link" aria-label={NOT_COVERED_TEXT.toSection(item.title)} onClick={() => onSection(item.sectionId)}>
                      {NOT_COVERED_TEXT.go}
                    </button>
                  ) : (
                    section && <SectionText section={section} />
                  )}
                </div>
                <span className={`mapping-pill mapping-pill--${item.blocks ? "unresolved" : "choice"}`}>{item.blocks ? NOT_COVERED_TEXT.blocks : NOT_COVERED_TEXT.pill}</span>
              </li>
            );
          })}
        </ul>
      )}
      {later !== "" && <p className="compare__note">{later}</p>}
      {children}
    </section>
  );
}
