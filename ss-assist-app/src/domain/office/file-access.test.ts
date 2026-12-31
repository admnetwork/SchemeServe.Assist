import { describe, expect, it } from "vitest";
import { canEditFile, FILE_EDITORS, isEditedKind, type FileEditors } from "./file-access";
import type { FilePlace } from "./file-document";

// Who can edit in each place (slice 19 Task 26). A change of a row needs a change here too.
const ROWS: readonly [FilePlace, FileEditors][] = [
  ["export-summary", "administrators"],
  ["build-summary", "administrators"],
  ["endorsement-export", "administrators"],
  ["specification", "administrators"],
  ["build-list", "administrators"],
  ["presentation", "administrators"],
  ["report", "administrators"],
  ["submission", "administrators"],
  ["build-specification", "administrators"],
  ["endorsement-load", "administrators"],
  ["personal-document", "administrators"],
  ["import-result", "administrators"],
  ["rating-files", "administrators"],
  ["rating-upload", "administrators"],
  ["lookup-copy", "administrators"],
  ["notes-file", "administrators"],
  ["usage-report", "administrators"],
  ["document-template", "administrators"],
  ["clean-copy", "no-one"],
  ["export-bundle", "no-one"],
  ["import-bundle", "no-one"],
  ["import-map", "no-one"],
  ["export-tables", "no-one"],
  ["submission-original", "no-one"],
];

// The answers for AdmSuperUsers, Administrators, another group, and no group.
const ANSWERS: Readonly<Record<FileEditors, readonly boolean[]>> = {
  administrators: [true, true, false, false],
  "super-users": [true, false, false, false],
  "no-one": [false, false, false, false],
};
const PEOPLE = ["AdmSuperUsers", "Administrators", "Underwriters", undefined];

describe("who can edit a file", () => {
  it("has a row in this test for each place", () => {
    expect(ROWS.map(([place]) => place).sort()).toEqual(Object.keys(FILE_EDITORS).sort());
  });

  it.each(ROWS)("in the place %s: %s", (place, editors) => {
    expect(PEOPLE.map((group) => canEditFile(group, place))).toEqual(ANSWERS[editors]);
  });

  it("can limit a place to AdmSuperUsers", () => {
    const table = { ...FILE_EDITORS, submission: "super-users" as const };
    expect(PEOPLE.map((group) => canEditFile(group, "submission", table))).toEqual(ANSWERS["super-users"]);
  });

  it.each(["Users, Administrators", "Users|AdmSuperUsers", "Users AdmSuperUsers"])("reads each name of the claim %j", (group) => {
    expect(canEditFile(group, "submission")).toBe(true);
  });

  it("does not take a part of a name", () => {
    expect(canEditFile("AgentAdministrators", "submission")).toBe(false);
  });

  it("edits Markdown, CSV, and QSD only", () => {
    expect((["markdown", "csv", "qsd", "html", "json", "pdf", "other"] as const).filter((kind) => isEditedKind({ kind }))).toEqual(["markdown", "csv", "qsd"]);
  });
});
