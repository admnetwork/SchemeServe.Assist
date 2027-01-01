import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { schemePlan, type SchemePartKind } from "../../domain/build/scheme-plan";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { SpecContext } from "../../jobs/build/spec-context";
import { Chevron } from "../icons";
import { ShowContext } from "../ingest/ShowInSubmission";
import { Disclosure } from "./choice-parts";
import { PictureNote, SpecPicturesProvider } from "./SpecPictures";

// The text of a section of the specification, beside its result (BU3 of slice 19). With a workspace, the text opens in Context. Without
// one, it opens below the button.

export const SPEC_TEXT = {
  list: "Sections of the specification in Context",
  states: { done: "Built", part: "Built in part", out: "Not built", running: "In progress", waiting: "Waiting", failed: "Failed" },
  notStarted: "Not started",
  // A section with no question of its own. The word says which part of the scheme it is for.
  partOf: { questions: "", rules: "For the rules", endorsements: "For the endorsements", rating: "For the rating", documents: "For the documents" } satisfies Record<SchemePartKind, string>,
  noQuestion: "No question",
  textOf: (title: string) => `Text of ${title}`,
} as const;

const OpenText = createContext<((sectionId: string) => void) | undefined>(undefined);
export const SpecTextProvider = ({ onOpen, children }: { onOpen: ((sectionId: string) => void) | undefined; children: ReactNode }) => <OpenText.Provider value={onOpen}>{children}</OpenText.Provider>;

export function SectionText({ section }: { section: SpecSection }) {
  const onOpen = useContext(OpenText);
  const showContext = useContext(ShowContext);
  if (onOpen === undefined) {
    return (
      <Disclosure label="the text" of={section.title}>
        {() => (
          <>
            <PictureNote section={section} />
            <p className="spec-text">{section.text}</p>
          </>
        )}
      </Disclosure>
    );
  }
  return (
    <div className="export-row">
      <button
        type="button"
        className="export-link"
        aria-label={`Open the text of ${section.title}`}
        onClick={(event) => {
          onOpen(section.id);
          showContext(event.currentTarget);
        }}
      >
        Open the text
      </button>
    </div>
  );
}

// The card of the specification in Context: each section with its state, and the text of the open one.
export function SpecInContext({ context: { source, sections, states, isBuilding, open, onOpen } }: { context: SpecContext }) {
  const row = useRef<HTMLLIElement>(null);
  // jsdom has no scrollIntoView. The focus stays on the button of the person.
  useEffect(() => row.current?.scrollIntoView?.({ block: "nearest" }), [open]);
  const parts = useMemo(() => schemePlan(sections).parts, [sections]);
  const partOf = (id: string) => parts.find(({ sectionIds }) => sectionIds?.includes(id) ?? false)?.kind;
  const stateText = (id: string) => {
    const state = states.get(id);
    return state === undefined ? (states.size === 0 ? "" : SPEC_TEXT.partOf[partOf(id) ?? "questions"] || SPEC_TEXT.noQuestion) : state === "waiting" && !isBuilding ? SPEC_TEXT.notStarted : SPEC_TEXT.states[state];
  };
  return (
    <SpecPicturesProvider pictures={source.read.pictures}>
      <ul className="spec-context" aria-label={SPEC_TEXT.list} data-clarity-mask="true">
        {sections.map((section) => {
          const isOpen = open?.sectionId === section.id;
          const state = states.get(section.id);
          return (
            <li key={section.id} ref={isOpen ? row : undefined} className={`spec-context__row${isOpen ? " spec-context__row--open" : ""}`}>
              <button type="button" className="spec-context__head" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? undefined : section.id)}>
                <Chevron open={isOpen} size={12} />
                <span className="spec-context__title">{section.title}</span>
                <span className={`spec-context__state spec-context__state--${state ?? "none"}`}>{stateText(section.id)}</span>
              </button>
              {isOpen && (
                <>
                  <PictureNote section={section} />
                  <div className="submission-source__text" role="region" aria-label={SPEC_TEXT.textOf(section.title)} tabIndex={0}>
                    {section.text}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </SpecPicturesProvider>
  );
}
