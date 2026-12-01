// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { setOf } from "../../../test/property-owners-set";
import { openSession, StaleSessionError, type Session } from "../../client/session";
import type { DraftAnswer } from "../../domain/quote/quote-answers";
import type { useConfirm } from "../useConfirm";
import type { CheckState, QuoteInput } from "./useIngest";
import { useQuoteWrite } from "./useQuoteWrite";

// Review O1 of slice 5 Task 14: the proposal is fixed only when the run starts. Synthetic data only.

// No token is bound: the hook sends only the read of the scheme flag, and the test does not need it.
function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  return session;
}

const QUOTE: QuoteInput = {
  submission: { name: "synthetic.md", kind: "markdown", text: "Synthetic", characters: 9 },
  schemeId: 55,
  initialise: [{ questionName: "PolicyholderType", value: "- Select -" }],
  body: [{ questionName: "PolicyholderType", value: "Company" }],
  draft: new Map<string, DraftAnswer>([["PolicyholderType", { value: "Company", source: "person" }]]),
  cover: {},
  key: "k1",
  openDecisions: 0,
  openFacts: 0,
  openRequestIssues: 0,
  set: { ...setOf([]), schemeId: 55 },
};

const VALID: CheckState = { kind: "valid", at: "2026-11-27T10:00:00.000Z", answerCount: 1 };

describe("useQuoteWrite", () => {
  it("does not fix the proposal when the step runner does not start the run", async () => {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const confirm = vi.fn(async () => undefined);
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const session = devSession();
    const loop = { say: vi.fn() };
    const ingest = { quote: QUOTE, check: VALID };
    const { result } = renderHook(() =>
      useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest }),
    );
    expect(result.current.proposal).not.toBeNull();
    act(() => result.current.confirm());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.confirmed).toBe(false));
    // The person can press Confirm again.
    act(() => result.current.confirm());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  });
});
