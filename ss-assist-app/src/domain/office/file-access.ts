import type { FileDocument, FilePlace } from "./file-document";

// Who can edit a file in the viewer (slice 19 Task 26). An edit changes only the copy in the viewer, so this is no guard of
// SchemeServe. Nic decides each row. To change who can edit in a place, change its row.
// - administrators: Administrators and AdmSuperUsers. This is the default (Nic, 2026-12-30).
// - super-users: AdmSuperUsers only.
// - no-one: the file is read only for each person.
export type FileEditors = "administrators" | "super-users" | "no-one";

export const FILE_EDITORS: Readonly<Record<FilePlace, FileEditors>> = {
  "export-summary": "administrators",
  "build-summary": "administrators",
  "endorsement-export": "administrators",
  specification: "administrators",
  "build-list": "administrators",
  presentation: "administrators",
  report: "administrators",
  submission: "administrators",
  "build-specification": "administrators",
  "endorsement-load": "administrators",
  "personal-document": "administrators",
  "import-result": "administrators",
  "rating-files": "administrators",
  "rating-upload": "administrators",
  "lookup-copy": "administrators",
  "notes-file": "administrators",
  "usage-report": "administrators",
  // A template of SchemeServe. An edit goes to the download only.
  "document-template": "administrators",
  // An edit can put personal data back.
  "clean-copy": "no-one",
  // These places have only files that the viewer cannot edit: JSON, PDF, Word, and Excel.
  "export-bundle": "no-one",
  "import-bundle": "no-one",
  "import-map": "no-one",
  "export-tables": "no-one",
  "submission-original": "no-one",
};

const GROUPS: Readonly<Record<FileEditors, readonly string[]>> = {
  administrators: ["Administrators", "AdmSuperUsers"],
  "super-users": ["AdmSuperUsers"],
  "no-one": [],
};

// accessGroup is the claim of the session. It can hold more than one name (src/worker/access.ts has the same split). With no
// claim, nobody can edit.
export function canEditFile(accessGroup: string | undefined, place: FilePlace, editors: Readonly<Record<FilePlace, FileEditors>> = FILE_EDITORS): boolean {
  const names = (accessGroup ?? "").split(/[,\s|]+/);
  return GROUPS[editors[place]].some((group) => names.includes(group));
}

const EDITED_KINDS: ReadonlySet<FileDocument["kind"]> = new Set(["markdown", "csv", "qsd"]);

// True for a kind that the viewer can edit.
export const isEditedKind = ({ kind }: Pick<FileDocument, "kind">): boolean => EDITED_KINDS.has(kind);
