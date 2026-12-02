import { describe, expect, it } from "vitest";
import { caseDocumentsPath } from "../../client/documents";
import type { Source } from "../../domain/proposal";
import { viewerOf } from "../parts/source-reader";

// Slice 7 Task 21: the card "Documents on the case" has a viewer kind for the path of the document list of the case.
// Synthetic ids only.

function source(path: string): Source {
  return { id: "case-documents", name: "Documents on the case", environment: "dev", path, readAt: "2026-12-02T10:00:00Z", size: {} };
}

describe("viewerOf for the documents on the case", () => {
  it("gives the case-documents viewer for the path of the list of one case", () => {
    expect(viewerOf(source(caseDocumentsPath(620001)))).toEqual({ kind: "case-documents", caseId: 620001 });
  });

  it.each([
    "/documents/830001",
    "/documents/830001/file",
    "/documents/deleted",
    "/documents/?Clients=5",
    "/documents/?Cases=620001&Cases=620002",
    "/documents/?Cases=0",
    "/documents/",
  ])("gives no viewer for %s", (path) => {
    expect(viewerOf(source(path))).toBeUndefined();
  });
});
