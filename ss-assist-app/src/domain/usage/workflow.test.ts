import { describe, expect, it } from "vitest";
import { ACT_TASKS, WORKFLOWS } from "./event";
import { workflowOfTask } from "./workflow";

describe("workflowOfTask", () => {
  it("covers exactly the 21 act tasks of the act route", () => {
    expect([...ACT_TASKS].sort()).toEqual([
      "build-checklist",
      "build-correct",
      "build-opposites",
      "build-page",
      "build-plan",
      "build-ratings",
      "build-rules",
      "build-sections",
      "build-suggest",
      "case-request",
      "case-status",
      "choose-option",
      "extract-facts",
      "find-personal",
      "map-submission",
      "match-options",
      "read-page",
      "rules-request",
      "scheme-edit",
      "scheme-summary",
      "write-submission",
    ]);
  });

  it.each([
    ["scheme-edit", "scheme-edit"],
    ["rules-request", "rules"],
    ["case-request", "case"],
    ["case-status", "case"],
    ["extract-facts", "ingestion"],
    ["map-submission", "ingestion"],
    ["choose-option", "ingestion"],
    ["match-options", "ingestion"],
    ["read-page", "ingestion"],
    ["build-plan", "build"],
    ["build-page", "build"],
    ["build-correct", "build"],
    ["build-suggest", "build"],
    ["build-rules", "build"],
    ["build-ratings", "build"],
    ["build-opposites", "build"],
    ["build-sections", "build"],
    ["build-checklist", "build"],
    ["write-submission", "synthetic"],
    ["find-personal", "privacy"],
    ["scheme-summary", "specification"],
    ["echo", "echo"],
    ["convert", "ingestion"],
    ["chat", "chat"],
    ["transcribe", "voice"],
  ] as const)("gives the task %s the workflow %s", (task, workflow) => {
    expect(workflowOfTask(task)).toBe(workflow);
  });

  it("gives each act task a workflow of the closed list", () => {
    for (const task of ACT_TASKS) expect(WORKFLOWS).toContain(workflowOfTask(task));
  });
});
