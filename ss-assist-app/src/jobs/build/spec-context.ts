import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { BUILD_TEXT } from "./build-words";
import type { SectionProgress } from "./spec-progress";
import type { SpecSource } from "./useSpecBuild";

// What Context shows of a specification build (BU3 of slice 19): the specification with its sections, and the reference scheme. The text
// stays in the React state of the browser.

export const SPEC_SOURCE_ID = "specification";

export type SpecContext = {
  source: SpecSource;
  readAt: string;
  sections: readonly SpecSection[];
  states: ReadonlyMap<string, SectionProgress["state"]>;
  isBuilding: boolean;
  reference: LoadedReference | undefined;
  // The section with its text open. count goes up at each press, so a second press shows the same text again.
  open: { sectionId: string; count: number } | undefined;
  onOpen: (sectionId: string | undefined) => void;
};

export function specSources({ source: { file, read }, readAt, sections, reference }: SpecContext, environment: EnvironmentName): Source[] {
  return [
    { id: SPEC_SOURCE_ID, name: file, environment, path: "loaded file", readAt, size: { sections: sections.length, characters: read.text.length } },
    ...(reference === undefined ? [] : [{ id: "reference", name: `Reference scheme "${reference.source.schemeName}"`, environment: reference.exported.environment, path: "loaded bundle", readAt: reference.exported.readAt, size: { pages: reference.set.questionPages.length } }]),
  ];
}

export const specNotRead = ({ source }: SpecContext): string[] => [...source.read.unread.map(({ page, detail }) => `Page ${page} of the PDF: ${detail}`), BUILD_TEXT.notRead];
