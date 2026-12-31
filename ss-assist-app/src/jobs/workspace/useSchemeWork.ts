import { useCallback, useMemo } from "react";
import type { WritePlanStorage } from "../../domain/change/write-plan-store";
import type { QuestionSet } from "../../domain/question-set/types";
import type { NotesFile } from "../notes/save-note";
import { useRules } from "../rules/useRules";
import { NOT_SCHEME_EDIT_TEXT, notSchemeEditRoute } from "../scheme/not-scheme-edit";
import { useCompareVersions } from "../scheme/useCompareVersions";
import { useSchemeEdit } from "../scheme/useSchemeEdit";
import { useWriteResume } from "../scheme/useWriteResume";
import { useConfirm } from "../useConfirm";
import type { OpenSchemeState, Page } from "./page";

// The jobs of the open scheme: the write that did not finish, the scheme edit, the rules, the compare, and the step runner.

type Options = Page & {
  scheme: OpenSchemeState;
  // Tests give a double. The page uses localStorage.
  storage: WritePlanStorage | null | undefined;
  // The name of the signed-in user, for the author of a note.
  userName: string | undefined;
  // Keeps the tables of the notes that a system id change could not prove (slice 13 Task 29).
  onNotesFile: (schemeId: number, file: NotesFile) => void;
  closeFind: () => void;
};

export function useSchemeWork({ session, fetch, onSessionEnded, loop, scheme, storage, userName, onNotesFile, closeFind }: Options) {
  // Browser storage of the import and of the write plan: the import map, the kept choices of the mapping review, and
  // the stored write plan of a scheme edit. Ids, names, hashes, and scheme configuration only.
  const mapStorage = useMemo((): WritePlanStorage | null => {
    if (storage !== undefined) return storage;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }, [storage]);
  // The stored write plan of the open scheme (slice 15 Task 12). After a failure or a reload, it shows what Assist wrote
  // and what it did not write, and the person can continue the write.
  // After a Publish continue, the published read becomes the open base, as the onPublished of the slice 2 Publish does.
  const replaceOpenBase = scheme.replaceBase;
  const currentOpenBase = scheme.currentBase;
  const onResumePublished = useCallback(
    (schemeId: number, set: QuestionSet, raw: unknown) => {
      const base = currentOpenBase();
      if (base && base.schemeId === schemeId) replaceOpenBase(base, set, raw);
    },
    [currentOpenBase, replaceOpenBase],
  );
  const resume = useWriteResume({ session, fetch, storage: mapStorage, schemeId: scheme.subject?.schemeId, onPublished: onResumePublished, onNotesFile });
  const edit = useSchemeEdit({
    onNotesFile,
    writes: resume.recorder,
    session,
    fetch,
    loop,
    base: scheme.editBase,
    currentBase: scheme.currentBase,
    isOpenBase: scheme.isOpenBase,
    replaceBase: scheme.replaceBase,
    retireBase: scheme.retireBase,
    isRetired: scheme.isRetired,
    freshBase: scheme.freshBase,
    // Task T3b. A typed request that is not a scheme edit gives no proposal. A request for a submission opens the drop,
    // as the "Add a submission" button does. Each other reason gives a fixed reply, and the view from before the request
    // shows again. Both replies carry the model badge.
    onNotSchemeEdit: (reason, { token, method }) => {
      const route = notSchemeEditRoute(reason, scheme.subject !== undefined);
      if (route.kind === "open-drop" && loop.showIngest(token)) {
        closeFind();
        loop.say("assist", route.text, undefined, method);
        return;
      }
      const text = route.kind === "open-drop" ? NOT_SCHEME_EDIT_TEXT.noScheme : route.text;
      loop.settle(token, text, method);
    },
  });
  const rules = useRules({ session, fetch, onSessionEnded, loop });
  // The compare reads its own sets. It reads the lookups and insurers of the edit base, and never changes the base.
  const versions = useCompareVersions({ session, fetch, onSessionEnded, base: scheme.editBase });
  // The runs of Confirm live here, above the panels, so a result stays when the person selects another proposal.
  const stepRunner = useConfirm(session.identity, session, userName);
  return { mapStorage, resume, edit, rules, versions, stepRunner };
}

export type SchemeWork = ReturnType<typeof useSchemeWork>;
