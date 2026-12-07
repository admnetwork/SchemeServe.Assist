import type { ModelTask, Workflow } from "./event";

// The workflow of each act task, and of the echo task (docs/specs/doing/slice-14-usage-cost-logging.md, The usage event).
// The callers of each task: choose-option and read-page run inside an ingestion (src/ui/ingest/mapping-run.ts,
// src/ui/ingest/page-vision-run.ts).
const WORKFLOW_OF_TASK: Readonly<Record<ModelTask, Workflow>> = {
  "scheme-edit": "scheme-edit",
  "rules-request": "rules",
  "case-request": "case",
  "case-status": "case",
  "extract-facts": "ingestion",
  "map-submission": "ingestion",
  "choose-option": "ingestion",
  "read-page": "ingestion",
  "build-plan": "build",
  "build-page": "build",
  echo: "echo",
};

export function workflowOfTask(task: ModelTask): Workflow {
  return WORKFLOW_OF_TASK[task];
}
