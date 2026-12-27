import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import type { SpecBuild } from "../../domain/build/spec-build";
import type { Checklist } from "../../domain/build/spec-checklist";
import type { SpecSection } from "../../domain/build/spec-sections";
import { specWords, type FoundWords, type WordsTarget } from "../../domain/build/spec-words";
import { markedText } from "../ingest/SubmissionSource";
import { Disclosure } from "./choice-parts";
import { PictureNote } from "./SpecPictures";

// From a question or a reason to its words in the specification (slice 11 Task 35, Part D). A button opens the text of the section below the line,
// with the words marked. The focus stays on the button, as for each other closed part of the build. The text shows as plain text only.

export const SPEC_WORDS_TEXT = {
  label: "the words in the specification",
  text: (title: string) => `Text of the section "${title}"`,
  found: (title: string) => `Section "${title}", with the words marked:`,
  notCertain: (title: string) => `Section "${title}". Assist marked the words that can be the right ones, but it is not certain:`,
  notFound: (title: string) => `Assist did not find these words in the specification. This is the whole text of the section "${title}":`,
  nowhere: "Assist did not find these words in the specification.",
} as const;

type Find = (target: WordsTarget) => FoundWords[];
const SpecWordsContext = createContext<Find | null>(null);

// The specification and the build for each button below. The parts that are not ready are undefined.
export function SpecWordsProvider({ sections, checklist, build, children }: { sections: readonly SpecSection[]; checklist: Checklist | undefined; build: SpecBuild | undefined; children: ReactNode }) {
  const find = useMemo(() => specWords({ sections, checklist, build }), [sections, checklist, build]);
  return <SpecWordsContext.Provider value={find}>{children}</SpecWordsContext.Provider>;
}

// of names the question or the reason for a screen reader, because each line has the same button.
export function SpecWords({ target, of }: { target: WordsTarget; of: string }) {
  const find = useContext(SpecWordsContext);
  if (find === null) return null;
  return (
    <Disclosure label={SPEC_WORDS_TEXT.label} of={of} verb="Show">
      {() => <Words find={find} target={target} />}
    </Disclosure>
  );
}

function Words({ find, target }: { find: Find; target: WordsTarget }) {
  const key = JSON.stringify(target);
  // The caller makes a new target object at each render, so the key has its values.
  const found = useMemo(() => find(JSON.parse(key) as WordsTarget), [find, key]);
  if (found.length === 0) return <p className="compare__note">{SPEC_WORDS_TEXT.nowhere}</p>;
  return found.map((one, index) => <MarkedSection key={one.section.id} found={one} isFirst={index === 0} />);
}

function MarkedSection({ found: { section, marks, isCertain }, isFirst }: { found: FoundWords; isFirst: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // With more than one section, the first one is in view. jsdom has no scrollIntoView.
    if (isFirst) (box.current?.querySelector("mark") ?? box.current)?.scrollIntoView?.({ block: "center" });
  }, [isFirst]);
  const { title, text } = section;
  return (
    <>
      <p className="compare__note">{marks.length === 0 ? SPEC_WORDS_TEXT.notFound(title) : isCertain ? SPEC_WORDS_TEXT.found(title) : SPEC_WORDS_TEXT.notCertain(title)}</p>
      <PictureNote section={section} />
      <div ref={box} className="spec-text" role="region" aria-label={SPEC_WORDS_TEXT.text(title)} tabIndex={0}>
        {markedText(text, marks)}
      </div>
    </>
  );
}
