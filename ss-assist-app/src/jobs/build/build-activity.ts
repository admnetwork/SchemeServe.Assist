import { useMemo, useState } from "react";
import type { BuildChoices } from "../../domain/build/choices";
import type { SpecBuild } from "../../domain/build/spec-build";
import type { QuestionSet } from "../../domain/question-set/types";
import { downloadFile } from "../download";
import type { HandOverActions } from "./useHandOver";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// The work in progress of a build, for the question before a click drops it (slice 19 Task 24).

// What a control outside the panel must know before it closes the panel.
// - running: a model call is in progress.
// - results: a specification build that the person did not download. bundleId is the last bundle of it that went to the
//   import panel. sections counts the sections that Assist built.
// - changes: the changes of the person to a workbook build that they did not download, with its last bundle too.
// - plan: the page plan is complete, and no section is built from it.
// - rules: the review of the rules has results, or Assist reads the rules now. running does not count this reading: it changes nothing in
//   the build, so it holds no control outside the panel, and the question before a click protects it. A download with the rules ends this work.
//   drafts counts the wordings that the person typed and did not use, and questions the questions that the person typed and did not add.
//   bundleId is the last bundle with them that went to the import panel.
// - ratings: the changes of the person to the ratings, in the same way.
// - documents: the changes of the person to the documents, with the last bundle that has them.
// reading: Assist reads the pages of a document now. running is then true too.
export type BuildActivity = { running: boolean; reading?: boolean; plan?: boolean; results?: { bundleId?: string; sections: number }; changes?: { bundleId?: string; count: number }; rules?: { bundleId?: string; decisions: number; drafts?: number; questions?: number; running?: boolean }; ratings?: { bundleId?: string; count: number }; documents?: { bundleId?: string; count: number } };
export const NO_ACTIVITY: BuildActivity = { running: false };

// What the review of the rules, and the edits of the ratings or the documents, tell the build. RulesReview.tsx and SpecRules.tsx in
// src/ui/build have the same types, and take these ones when the review of the rules moves to the jobs.
export type RulesActivity = { running: boolean; decisions?: number; drafts?: number; questions?: number; bundleId?: string };
export type EditsActivity = { count: number; bundleId?: string };

// The activity of a specification build, and the hand-over actions that record what the person did with it. The last build
// that the person downloaded or imported is known by its identity: each new result of a section makes a new build. A
// reason not to build a section is not a new build, and the person can give it again.
// The built set of the result tells an accepted suggestion apart, because the build does not have it.
type Shown = { build: SpecBuild | undefined; set: QuestionSet | undefined };
const isSame = (a: Shown | undefined, b: Shown) => a !== undefined && a.build === b.build && a.set === b.set;

export function useSpecActivity({ build, plan, result, work }: SpecBuildState, actions: HandOverActions, onHandOver: () => void): { now: BuildActivity; actions: HandOverActions } {
  const [downloaded, setDownloaded] = useState<Shown>();
  const [sent, setSent] = useState<{ shown: Shown; bundleId: string }>();
  const shown: Shown = { build, set: result?.build.set };
  // The call that suggests questions does not change the build, so it holds back no other work.
  const running = isBuilding(work);
  const sections = build?.pages.reduce((sum, page) => sum + page.sections.filter(({ state }) => state === "built" || state === "not-built").length, 0) ?? 0;
  const hasResults = build !== undefined && !isSame(downloaded, shown) && sections > 0;
  const hasPlan = plan !== undefined && sections === 0;
  const bundleId = isSame(sent?.shown, shown) ? sent?.bundleId : undefined;
  const now = useMemo<BuildActivity>(() => ({ running, ...(hasPlan ? { plan: true } : {}), ...(hasResults ? { results: { bundleId, sections } } : {}) }), [running, hasPlan, hasResults, bundleId, sections]);
  return {
    now,
    actions: {
      ...actions,
      download: (...given) => {
        (actions.download ?? downloadFile)(...given);
        setDownloaded(shown);
        onHandOver();
      },
      onImport: (bundle) => {
        if (build !== undefined) setSent({ shown, bundleId: bundle.manifest.bundleId });
        onHandOver();
        actions.onImport(bundle);
      },
    },
  };
}

// The changes of the person to a workbook build. A download has them, so they are then no work in progress (slice 19 Task 24).
export function useWorkbookActivity(choices: BuildChoices, count: number, actions: HandOverActions): { now: Pick<BuildActivity, "changes">; actions: HandOverActions } {
  const [downloaded, setDownloaded] = useState<BuildChoices>();
  const [sent, setSent] = useState<{ choices: BuildChoices; bundleId: string }>();
  const bundleId = sent?.choices === choices ? sent.bundleId : undefined;
  const isOpen = count > 0 && downloaded !== choices;
  return {
    now: useMemo(() => (isOpen ? { changes: { bundleId, count } } : {}), [isOpen, bundleId, count]),
    actions: {
      ...actions,
      download: (...given) => {
        (actions.download ?? downloadFile)(...given);
        setDownloaded(choices);
      },
      onImport: (bundle) => {
        setSent({ choices, bundleId: bundle.manifest.bundleId });
        actions.onImport(bundle);
      },
    },
  };
}
