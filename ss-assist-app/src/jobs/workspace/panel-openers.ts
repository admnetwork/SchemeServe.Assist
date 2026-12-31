import { endorsementLoadEntry } from "../build/endorsement-load";
import type { FindPurpose } from "../find/kinds";
import type { useCompareVersions } from "../scheme/useCompareVersions";
import type { Loop } from "../useLoop";
import type { PanelName } from "./leave-to";

// What the button of each panel does. An entry is undefined when the page does not offer the panel. A person uses these controls
// through the question of leaveActions. A tool of the chat uses them as they are, because the chat never closes a panel with
// work in it.

type Options = {
  loop: Loop;
  // A Confirm runs its steps.
  confirming: boolean;
  openSchemeId: number | undefined;
  readOnly: boolean;
  off: Readonly<{ importOff: boolean; compareOff: boolean; endorsementLoadOff: boolean }>;
  startCompare: ReturnType<typeof useCompareVersions>["start"];
  openFind: (purpose: FindPurpose) => void;
  closeFind: () => void;
  onBuildOpen: () => void;
};

export function panelOpeners({ loop, confirming, openSchemeId, readOnly, off: { importOff, compareOff, endorsementLoadOff }, startCompare, openFind, closeFind, onBuildOpen }: Options) {
  // A panel of the open scheme takes the proposal column. It is off while any run is in progress.
  const ofScheme = (show: () => boolean) =>
    openSchemeId !== undefined
      ? () => {
          if (compareOff) return;
          closeFind();
          show();
        }
      : undefined;
  // The import entry: only in a session that can write, and only while no scheme is open (artboard E07).
  // It is off while any run is in progress. With no scheme, the open status stays "opening", so compareOff is no guide.
  const isImportOffered = !readOnly && openSchemeId === undefined;
  // "Load endorsements" (slice 11 Task 3): an open scheme, in a session that can write. It shows, but is off, while any run or
  // a bundle export read is in progress, because the load reads through the queue of the export.
  const endorsementEntry = endorsementLoadEntry({ readOnly, schemeOpen: openSchemeId !== undefined, busy: endorsementLoadOff });
  const showPanel: Record<PanelName, (() => void) | undefined> = {
    // "Compare versions" in the subject bar: the compare view of the open scheme takes the proposal column.
    compare:
      openSchemeId !== undefined
        ? () => {
            if (compareOff) return;
            void startCompare(openSchemeId);
            loop.showCompare();
          }
        : undefined,
    ingest: ofScheme(loop.showIngest),
    export: ofScheme(loop.showExport),
    synthetic: ofScheme(loop.showSynthetic),
    specification: ofScheme(loop.showSpecification),
    tables: ofScheme(loop.showTables),
    "endorsement-load":
      endorsementEntry === "hidden"
        ? undefined
        : () => {
            if (endorsementLoadOff) return;
            closeFind();
            loop.showEndorsementLoad();
          },
    import: isImportOffered
      ? () => {
          if (importOff) return;
          closeFind();
          loop.showImport();
        }
      : undefined,
    // "Build from a source" (slice 11 Task 7) has the rule of the import entry. The build writes nothing. The build of a
    // specification makes model calls (Task 22).
    build: isImportOffered
      ? () => {
          if (importOff) return;
          closeFind();
          if (loop.showBuild()) onBuildOpen();
        }
      : undefined,
  };
  // The "Quote a case from a submission" starting point. With a scheme open, it opens the submission drop, as "Add a
  // submission" in the subject bar does. With no scheme open, it opens the search, and the pick opens the drop.
  function findForSubmission() {
    if (openSchemeId !== undefined) {
      closeFind();
      loop.showIngest();
      return;
    }
    openFind("submission");
  }
  function findAnotherCase() {
    // A run in progress keeps the proposal column. With no open scheme, there is no list of cases, so the search opens.
    if (confirming) return;
    if (openSchemeId !== undefined) loop.showFind();
    else openFind("open");
  }
  return { showPanel, endorsementEntry, findForSubmission, findAnotherCase };
}
