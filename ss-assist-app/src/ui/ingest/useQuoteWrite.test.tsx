// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { setOf } from "../../../test/property-owners-set";
import { openSession, StaleSessionError, type Session } from "../../client/session";
import type { DraftAnswer } from "../../domain/quote/quote-answers";
import type { ConfirmProgress, useConfirm } from "../useConfirm";
import type { CheckState, QuoteInput } from "./useIngest";
import { previousRunText, useQuoteWrite } from "./useQuoteWrite";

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
  sourcedBody: [{ questionName: "PolicyholderType", value: "Company", source: "person" }],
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

// Slice 5 Task 24, review of the task: Run again shows only on the finished result of a new business quote request,
// and frees the result only when useIngest starts the read.
describe("Run again in useQuoteWrite", () => {
  const REQUEST: QuoteInput = { ...QUOTE, submission: { name: "quote-request.json", kind: "quote-request", text: "{}", characters: 2 } };

  // A step runner that records a finished run with step 1 in the given state.
  function finishingConfirmer(state: "done" | "failed" | "outcome unknown") {
    const runs = new Map<string, ConfirmProgress>();
    const confirm = vi.fn(async (proposal: { id: string }) => {
      const run = { result: { ok: state === "done", steps: [{ n: 1, state }], readBack: [] }, loadAgain: false };
      runs.set(proposal.id, { kind: "finished", run } as unknown as ConfirmProgress);
      return run;
    });
    return { confirmer: { runs, running: false, confirm } as unknown as ReturnType<typeof useConfirm>, confirm };
  }

  async function confirmed(quote: QuoteInput, runAgain?: () => boolean, state: "done" | "failed" | "outcome unknown" = "outcome unknown") {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const { confirmer, confirm } = finishingConfirmer(state);
    const session = devSession();
    const loop = { say: vi.fn() };
    const ingest = runAgain === undefined ? { quote, check: VALID } : { quote, check: VALID, runAgain };
    const hook = renderHook(() => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest }));
    act(() => hook.result.current.confirm());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    hook.rerender();
    await waitFor(() => expect(hook.result.current.progress?.kind).toBe("finished"));
    return hook;
  }

  it("offers Run again on a quote request, and frees the result when the read starts", async () => {
    const runAgain = vi.fn(() => true);
    const { result } = await confirmed(REQUEST, runAgain);
    expect(result.current.runAgain).toBeDefined();
    act(() => result.current.runAgain!());
    expect(runAgain).toHaveBeenCalledTimes(1);
    expect(result.current.confirmed).toBe(false);
    expect(result.current.previousRun).toBe("Previous run: outcome unknown. SchemeServe may have made the quote.");
  });

  it("keeps the result when the read does not start", async () => {
    const runAgain = vi.fn(() => false);
    const { result } = await confirmed(REQUEST, runAgain);
    act(() => result.current.runAgain!());
    expect(runAgain).toHaveBeenCalledTimes(1);
    expect(result.current.confirmed).toBe(true);
    expect(result.current.previousRun).toBeNull();
  });

  it("does not offer Run again on an adjustment quote request", async () => {
    const adjustment = { purpose: "adjustment" as const, caseId: 910001, caseRecordId: 920001, changes: [{ questionName: "PolicyholderType", before: null, after: "Company", source: "request" as const }], effectiveFact: null, inceptionQuestions: [] };
    const { result } = await confirmed({ ...REQUEST, adjustment }, () => true);
    expect(result.current.confirmed).toBe(true);
    expect(result.current.runAgain).toBeUndefined();
  });

  it("does not offer Run again on a broker text submission", async () => {
    const { result } = await confirmed(QUOTE, () => true);
    expect(result.current.confirmed).toBe(true);
    expect(result.current.runAgain).toBeUndefined();
  });
});

describe("previousRunText", () => {
  function record(fields: Record<string, unknown>) {
    return { caseRecordId: 920001, referred: false, recordStatus: "Quotation", totalPremium: 512.5, currency: "GBP", ...fields };
  }
  function held(fields: Record<string, unknown>) {
    return { result: { kind: "held", record: record(fields), differences: null }, compared: 1 } as unknown as Parameters<typeof previousRunText>[1];
  }

  it("gives the record and the premium of a done quote", () => {
    const detail = { result: { kind: "done", record: record({}), differences: null }, compared: 1 } as unknown as Parameters<typeof previousRunText>[1];
    expect(previousRunText("done", detail)).toBe("Previous run: record 920001, total premium 512.50 GBP");
  });

  it("gives no premium for a referred or a declined record", () => {
    expect(previousRunText("held", held({ referred: true, totalPremium: 0 }))).toBe("Previous run: record 920001. The rules referred the quote.");
    expect(previousRunText("held", held({ recordStatus: "Declined" }))).toBe("Previous run: record 920001. The record is Declined.");
  });

  it("says that a failed run made no record", () => {
    const detail = { result: { kind: "failed", reason: "Synthetic", errors: [] }, compared: 0 } as unknown as Parameters<typeof previousRunText>[1];
    expect(previousRunText("failed", detail)).toBe("Previous run: failed, with no record.");
  });

  it("does not say that a run with an unknown outcome made no record", () => {
    const detail = { result: { kind: "unknown", reason: "Synthetic" }, compared: 0 } as unknown as Parameters<typeof previousRunText>[1];
    expect(previousRunText("outcome unknown", detail)).toBe("Previous run: outcome unknown. SchemeServe may have made the quote.");
    expect(previousRunText("outcome unknown", undefined)).toBe("Previous run: outcome unknown. SchemeServe may have made the quote.");
  });
});
