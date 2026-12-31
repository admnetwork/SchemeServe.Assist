import type { ModelTask, Workflow } from "./event";

// The workflow of each task of a usage event: the act tasks, the echo task, the chat task, the transcribe
// task, and convert
// (docs/specs/doing/slice-14-usage-cost-logging.md, The usage event). The convert route reads the DOCX of a submission.
// The callers of each task: choose-option, match-options, and read-page run inside an ingestion
// (src/jobs/submission/mapping-run.ts, src/jobs/submission/list-run.ts, src/jobs/submission/page-vision-run.ts). A build also uses read-page for the pages of a
// specification. The act route then gives the workflow "build" (readPage in src/worker/routes/act.ts).
const WORKFLOW_OF_TASK: Readonly<Record<ModelTask | "convert", Workflow>> = {
  "scheme-edit": "scheme-edit",
  "rules-request": "rules",
  "case-request": "case",
  "case-status": "case",
  "extract-facts": "ingestion",
  "map-submission": "ingestion",
  "choose-option": "ingestion",
  "match-options": "ingestion",
  "read-page": "ingestion",
  "build-plan": "build",
  "build-page": "build",
  "build-correct": "build",
  "build-suggest": "build",
  "build-rules": "build",
  "build-ratings": "build",
  "build-opposites": "build",
  "build-sections": "build",
  "build-checklist": "build",
  "write-submission": "synthetic",
  "find-personal": "privacy",
  "scheme-summary": "specification",
  echo: "echo",
  chat: "chat",
  transcribe: "voice",
  convert: "ingestion",
};

export function workflowOfTask(task: ModelTask | "convert"): Workflow {
  return WORKFLOW_OF_TASK[task];
}
