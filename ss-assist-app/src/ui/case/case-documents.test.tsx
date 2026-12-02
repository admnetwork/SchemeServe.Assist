// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch } from "../../../test/fake-fetch";
import { caseDocumentsPath } from "../../client/documents";
import { openCookieSession } from "../../client/cookie-session";
import type { Source } from "../../domain/proposal";
import { DebugProvider } from "../debug";
import { SourceReaderProvider, viewerOf } from "../parts/source-reader";
import { CaseDocumentsRow } from "./CaseDocumentsRow";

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the card of the documents on the case in another environment", () => {
  it("says that Assist reads it only in a session on labs, and sends no request", () => {
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error(`no session: ${opened.kind}`);
    const fake = fakeFetch((url) => {
      throw new Error(`no route for ${url}`);
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(
      <DebugProvider available storage={{ getItem: () => "false", setItem: () => {} }}>
        <SourceReaderProvider session={opened.session} fetch={fake.fetch} onSessionEnded={() => {}}>
          <ul>
            <CaseDocumentsRow caseId={620001} environment="labs" />
          </ul>
        </SourceReaderProvider>
      </DebugProvider>,
    );
    const card = within(screen.getByRole("listitem", { name: "Documents on the case" }));
    fireEvent.click(card.getByRole("button", { name: "Show Documents on the case" }));
    expect(card.getByText("Assist reads this source only in a session on labs. This session is on dev.")).toBeTruthy();
    expect(fake.calls.filter((call) => new URL(call.url).pathname.toLowerCase().startsWith("/documents"))).toHaveLength(0);
    expect(fake.calls).toHaveLength(0);
    expect(setItem).not.toHaveBeenCalled();
  });
});
