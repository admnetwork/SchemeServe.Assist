import { describe, expect, it } from "vitest";
import { clientViolations, jobViolations, listProblems, splitViolations, viewViolations, type PanelList } from "../../test/job-limits";

// The limits of the job modules (slice 19 Task 4). A job file knows no view, and the view of a split panel makes no client
// call. V2 can then use a job with another view.

// The panels that are not split yet, each with its view files. The task that splits a panel removes its entry. The check of
// those files is then active. Do not add an entry for a new panel.
const NOT_SPLIT: PanelList = {
  export: ["src/ui/bundle/ExportPanel.tsx"],
  "endorsement export and load": ["src/ui/build/EndorsementExport.tsx", "src/ui/build/EndorsementLoad.tsx"],
  import: [
    "src/ui/bundle/AddedPagesReview.tsx",
    "src/ui/bundle/EndorsementMatches.tsx",
    "src/ui/bundle/ImportPanel.tsx",
    "src/ui/bundle/ImportProposal.tsx",
    "src/ui/bundle/MappingReview.tsx",
    "src/ui/bundle/QuestionMapReview.tsx",
    "src/ui/bundle/RatingsReview.tsx",
    "src/ui/bundle/RuleMatchReview.tsx",
    "src/ui/bundle/TargetChoice.tsx",
  ],
  submission: [
    "src/ui/ingest/DecisionRow.tsx",
    "src/ui/ingest/FactRow.tsx",
    "src/ui/ingest/FactsReview.tsx",
    "src/ui/ingest/IngestColumn.tsx",
    "src/ui/ingest/MappingRunView.tsx",
    "src/ui/ingest/SubmissionDrop.tsx",
    "src/ui/ingest/SubmissionSource.tsx",
    "src/ui/ingest/UnreadPagesNote.tsx",
    "src/ui/ingest/VisionMarks.tsx",
  ],
  quote: ["src/ui/ingest/ClientAgentPick.tsx", "src/ui/ingest/QuotePlaces.tsx", "src/ui/ingest/QuoteProposal.tsx"],
  build: [
    "src/ui/build/BuildOutcome.tsx",
    "src/ui/build/BuildPanel.tsx",
    "src/ui/build/BuiltSetView.tsx",
    "src/ui/build/ChoicesView.tsx",
    "src/ui/build/CompareView.tsx",
    "src/ui/build/HandOverStep.tsx",
    "src/ui/build/LeaveBuild.tsx",
    "src/ui/build/MultiPageStep.tsx",
    "src/ui/build/ReferenceStep.tsx",
    "src/ui/build/SpecBuild.tsx",
    "src/ui/build/SpecCorrection.tsx",
    "src/ui/build/SpecPages.tsx",
    "src/ui/build/SpecPictures.tsx",
    "src/ui/build/SpecPlan.tsx",
    "src/ui/build/SpecSectionNotes.tsx",
    "src/ui/build/SpecSuggestions.tsx",
    "src/ui/build/SpecWords.tsx",
    "src/ui/build/choice-parts.tsx",
  ],
  rules: [
    "src/ui/rules/ComparisonGroup.tsx",
    "src/ui/rules/ReadingLabel.tsx",
    "src/ui/rules/RuleDetail.tsx",
    "src/ui/rules/RuleRow.tsx",
    "src/ui/rules/RuleWarnings.tsx",
    "src/ui/rules/RulesColumn.tsx",
    "src/ui/rules/RulesToolbar.tsx",
    "src/ui/rules/RulesView.tsx",
    "src/ui/rules/WarningsTab.tsx",
    "src/ui/rules/WordsText.tsx",
    "src/ui/rules/rule-marks.tsx",
  ],
  "rule test": ["src/ui/rules/CombinedResult.tsx", "src/ui/rules/RuleTest.tsx", "src/ui/rules/RuleTrace.tsx"],
  case: [
    "src/ui/case/CaseAnswers.tsx",
    "src/ui/case/CaseContext.tsx",
    "src/ui/case/CaseDocumentsRow.tsx",
    "src/ui/case/CaseSourceRow.tsx",
    "src/ui/case/ClientSearch.tsx",
    "src/ui/case/Consequences.tsx",
    "src/ui/case/FindCase.tsx",
    "src/ui/case/RecordRow.tsx",
    "src/ui/case/StatusPicker.tsx",
    "src/ui/case/StatusResult.tsx",
  ],
  "scheme edit": [
    "src/ui/CompareVersions.tsx",
    "src/ui/FindScheme.tsx",
    "src/ui/Proposal.tsx",
    "src/ui/QuestionSetTree.tsx",
    "src/ui/SchemeEditParts.tsx",
    "src/ui/StepDiff.tsx",
    "src/ui/WriteResume.tsx",
  ],
  chat: [
    "src/ui/Composer.tsx",
    "src/ui/Conversation.tsx",
    "src/ui/chat/ChatButton.tsx",
    "src/ui/chat/ChatControls.tsx",
    "src/ui/chat/ChatReplyView.tsx",
    "src/ui/chat/ChatSettings.tsx",
    "src/ui/chat/FeedbackPanel.tsx",
    "src/ui/chat/FormPanel.tsx",
    "src/ui/chat/Markdown.tsx",
    "src/ui/chat/ReportPanel.tsx",
    "src/ui/chat/SourcesPanel.tsx",
    "src/ui/chat/ToolLine.tsx",
    "src/ui/voice/Microphone.tsx",
  ],
  notes: [
    "src/ui/notes/NoteDecision.tsx",
    "src/ui/notes/NoteEditor.tsx",
    "src/ui/notes/NoteMarks.tsx",
    "src/ui/notes/NotesFilePanel.tsx",
    "src/ui/notes/WhyChange.tsx",
  ],
  "product specification": [
    "src/ui/scheme-doc/BuildList.tsx",
    "src/ui/scheme-doc/InsurerPart.tsx",
    "src/ui/scheme-doc/SpecificationPanel.tsx",
    "src/ui/scheme-doc/SummaryPart.tsx",
    "src/ui/scheme-doc/ask-first.tsx",
    "src/ui/scheme-doc/show-all.tsx",
  ],
  tables: ["src/ui/scheme-doc/TablesPanel.tsx"],
  synthetic: [
    "src/ui/synthetic/BulkResult.tsx",
    "src/ui/synthetic/GeneratorPanel.tsx",
    "src/ui/synthetic/IngestScore.tsx",
    "src/ui/synthetic/Presentation.tsx",
  ],
  privacy: ["src/ui/privacy/CleanCopyReview.tsx", "src/ui/privacy/CleanSubmission.tsx", "src/ui/privacy/FindPersonal.tsx"],
  usage: ["src/ui/usage/UsagePage.tsx"],
};

// These files are not the view of one panel. The frame signs in and connects the jobs. The source cards of Context read
// their content on demand.
const FRAME: PanelList = {
  frame: ["src/ui/App.tsx", "src/ui/SignIn.tsx", "src/ui/debug.tsx", "src/ui/LoopWorkspace.tsx"],
  "source cards": [
    "src/ui/parts/ConfigViewers.tsx",
    "src/ui/parts/SchemeConfigCards.tsx",
    "src/ui/parts/SourceViewer.tsx",
    "src/ui/parts/source-reader.tsx",
    "src/ui/parts/viewer-pages.tsx",
  ],
};

const texts = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!../{domain,worker}/**"], { query: "?raw", import: "default", eager: true });
// Vite gives a file of this folder as "./off.ts", and another file as "../ui/App.tsx".
const files = Object.fromEntries(Object.entries(texts).map(([file, text]) => [file.startsWith("./") ? `src/jobs/${file.slice(2)}` : `src/${file.slice(3)}`, text]));
const jobs = Object.entries(files).filter(([file]) => file.startsWith("src/jobs/"));
const clients = Object.entries(files).filter(([file]) => file.startsWith("src/client/"));
const ui = Object.fromEntries(Object.entries(files).filter(([file]) => file.startsWith("src/ui/")));

describe("the check of a job file", () => {
  it.each([
    'import { SAVE_TEXT } from "../ui/save-step";',
    'import type { LoopView } from "../ui/useLoop";',
    'export * from "../ui/text";',
    'const m = import("../ui/App");',
    'type P = import("../ui/Proposal").GetQuote;',
    'import text from "/src/ui/text.ts?raw";',
    'const files = import.meta.glob("../ui/*.ts");',
    'const files = import.meta.glob(["./*.ts", "../**/*.ts"]);',
    'const url = new URL("../ui/text.ts", import.meta.url);',
    "const m = import(name);",
    'import "./job.css";',
    'import css from "../styles/job.css?raw";',
    'import { createPortal } from "react-dom";',
    'import { createRoot } from "react-dom/client";',
  ])("refuses %s", (source) => {
    expect(jobViolations("src/jobs/a.ts", source)).toHaveLength(1);
  });

  it("follows the path from a deeper folder", () => {
    expect(jobViolations("src/jobs/export/useExport.ts", 'import { x } from "../../ui/x";')).toEqual(["src/jobs/export/useExport.ts: src/ui/x"]);
    expect(jobViolations("src/jobs/export/useExport.ts", 'import { x } from "../ui/x";')).toEqual([]);
  });

  it("refuses a .tsx file", () => {
    expect(jobViolations("src/jobs/a.tsx", "export const A = () => <p />;")).toEqual(["src/jobs/a.tsx: a job file has no JSX"]);
  });

  it.each([
    'import { useState } from "react";',
    'import { getRules } from "../client/rules";',
    'import type { Proposal } from "../domain/proposal";',
    'import { cut } from "./export/cut";',
    'const files = import.meta.glob("../../dev-conventions/*.json");',
    '// import { x } from "../ui/x";',
    "const text = 'import \"./job.css\"';",
  ])("accepts %s", (source) => {
    expect(jobViolations("src/jobs/a.ts", source)).toEqual([]);
  });
});

describe("the check of a client file", () => {
  it.each(['import { text } from "../ui/text";', 'import type { LoopView } from "../ui/useLoop";', 'import { OFF_TEXT } from "../jobs/off";', 'export * from "../jobs/off";'])("refuses %s", (source) => {
    expect(clientViolations("src/client/a.ts", source)).toHaveLength(1);
  });

  it.each(['import type { FetchLike } from "./auth";', 'import type { Proposal } from "../domain/proposal";'])("accepts %s", (source) => {
    expect(clientViolations("src/client/a.ts", source)).toEqual([]);
  });
});

const VIEW = "src/ui/demo/Demo.tsx";

describe("the check of a view", () => {
  it.each([
    'import { getRules } from "../../client/rules";',
    'import { getRules, type Rule } from "../../client/rules";',
    'import * as rules from "../../client/rules";',
    'import rules from "../../client/rules";',
    'import "../../client/rules";',
    'export { getRules } from "../../client/rules";',
    'export * from "../../client/rules";',
    'const m = import("../../client/rules");',
    'const files = import.meta.glob("../../client/*.ts");',
  ])("refuses %s", (source) => {
    expect(viewViolations(VIEW, { [VIEW]: source })).toHaveLength(1);
  });

  it.each([
    'import type { Session } from "../../client/session";',
    'import { type Session, type Mode } from "../../client/session";',
    'export type { Session } from "../../client/session";',
    'type S = import("../../client/session").Session;',
    'import { useDemo } from "../../jobs/demo/useDemo";',
    'import { x } from "../client/x";',
  ])("accepts %s", (source) => {
    expect(viewViolations(VIEW, { [VIEW]: source })).toEqual([]);
  });

  it("follows the runtime imports through the .ts files of src/ui, and gives the chain", () => {
    const demo = {
      [VIEW]: 'import { useDemo } from "./useDemo";',
      "src/ui/demo/useDemo.ts": 'import { read } from "../shared/read"; import { useDemo as again } from "./useDemo";',
      "src/ui/shared/read.ts": 'import { getRules } from "../../client/rules";',
    };
    expect(viewViolations(VIEW, demo)).toEqual([`${VIEW} > src/ui/demo/useDemo.ts > src/ui/shared/read.ts > src/client/rules`]);
  });

  it.each([
    ["a type of a hook", 'import type { Demo } from "./useDemo";'],
    ["a job", 'import { useDemo } from "../../jobs/demo/useDemo";'],
    ["another view, which has its own check", 'import { Other } from "./Other";'],
  ])("does not follow %s", (_name, source) => {
    const call = 'import { getRules } from "../../client/rules";';
    expect(viewViolations(VIEW, { [VIEW]: source, "src/ui/demo/useDemo.ts": call, "src/ui/demo/Other.tsx": call, "src/jobs/demo/useDemo.ts": call })).toEqual([]);
  });
});

describe("the list of panels that are not split", () => {
  const demo = { [VIEW]: 'import { getRules } from "../../client/rules";' };

  it("starts the check of a view when its entry goes", () => {
    expect(splitViolations(demo, { demo: [VIEW] })).toEqual([]);
    expect(splitViolations(demo, {})).toEqual([`${VIEW} > src/client/rules`]);
  });

  it("finds an entry with a file that does not exist, a file in two entries, and an entry with no file", () => {
    expect(listProblems([VIEW], { demo: [VIEW] })).toEqual([]);
    expect(listProblems([VIEW], { demo: ["src/ui/demo/Gone.tsx"] })).toEqual(["demo: src/ui/demo/Gone.tsx does not exist"]);
    expect(listProblems([VIEW], { demo: [VIEW] }, { other: [VIEW] })).toEqual([`other: ${VIEW} is also in demo`]);
    expect(listProblems([VIEW], { demo: [] })).toEqual(["demo: no view file"]);
  });
});

describe("the source tree", () => {
  it("has the files of the jobs, the client, and the views", () => {
    expect(jobs.map(([file]) => file)).toContain("src/jobs/off.ts");
    expect(clients.map(([file]) => file)).toContain("src/client/api.ts");
    expect(Object.keys(ui)).toContain("src/ui/bundle/ExportPanel.tsx");
  });

  it("has a list with files that exist, each in one entry", () => {
    expect(listProblems(Object.keys(ui), NOT_SPLIT, FRAME)).toEqual([]);
  });

  it("has no job file that knows a view", () => {
    expect(jobs.flatMap(([file, source]) => jobViolations(file, source))).toEqual([]);
  });

  it("has no client file that knows a job or a view", () => {
    expect(clients.flatMap(([file, source]) => clientViolations(file, source))).toEqual([]);
  });

  it("has no client call in a view that is not on the list", () => {
    expect(splitViolations(ui, NOT_SPLIT, FRAME)).toEqual([]);
  });
});
