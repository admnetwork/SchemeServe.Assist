// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { boundSession } from "../../../test/bound-session";
import { fakeFetch } from "../../../test/fake-fetch";
import { fakeLookups } from "../../../test/fake-lookups";
import type { SchemeItems } from "../../domain/notes/items";
import { SAVE_NOTE_TEXT } from "../../jobs/notes/save-note";
import { useNotes } from "./useNotes";

afterEach(cleanup);

it("shows a failure when an unexpected error stops the load, and keeps the session", async () => {
  const session = boundSession("cookie", "dev");
  const signOut = vi.spyOn(session, "signOut");
  const current = vi.spyOn(session, "current").mockImplementation(() => {
    throw new TypeError("Made-up fault.");
  });
  const { fetch } = fakeFetch(fakeLookups().handler);
  const scheme = { opened: {}, name: "Synthetic cargo", items: { schemeId: 55, set: null, ruleIds: [], endorsementIds: [] } satisfies SchemeItems };
  const { result } = renderHook(() => useNotes({ session, fetch, scheme }));
  const failed = { kind: "failed", message: `${SAVE_NOTE_TEXT.readFailed} ${SAVE_NOTE_TEXT.unexpected}` };
  await waitFor(() => expect(result.current.load).toEqual(failed));

  // The next load works.
  current.mockRestore();
  await act(async () => void (await result.current.reload()));
  expect(result.current.load).toMatchObject({ kind: "ready", notes: [] });
  expect(signOut).not.toHaveBeenCalled();
});
