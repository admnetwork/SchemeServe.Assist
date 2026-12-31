// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, header, json } from "../../../test/fake-fetch";
import { cookieLiveSession, ownLiveSession } from "../../../test/live-sessions";
import { page, q, setOf } from "../../../test/property-owners-set";
import { openCookieSession } from "../../client/cookie-session";
import { openSession, StaleSessionError, type Session } from "../../client/session";
import type { StepState } from "../../domain/proposal";
import type { DraftAnswer } from "../../domain/quote/quote-answers";
import type { ConfirmProgress, StepFn, useConfirm } from "../useConfirm";
import type { CheckState, QuoteInput } from "./submission-state";
import { isQuoteWritten, previousRunText, useQuoteWrite } from "./useQuoteWrite";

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
  // The name of the new client. Without it, the proposal has a blocking issue.
  body: [{ questionName: "PolicyholderType", value: "Company" }, { questionName: "InsuredName", value: "Synthetic Holdings Ltd" }],
  sourcedBody: [{ questionName: "PolicyholderType", value: "Company", source: "person" }, { questionName: "InsuredName", value: "Synthetic Holdings Ltd", source: "default" }],
  draft: new Map<string, DraftAnswer>([["PolicyholderType", { value: "Company", source: "person" }]]),
  cover: {},
  key: "k1",
  openDecisions: 0,
  openFacts: 0,
  openRequestIssues: 0,
  set: { ...setOf([page("Page1", [q("InsuredName", "Client.CompanyName")])]), schemeId: 55 },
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

  it("starts no second run of one proposal while the first is not finished", async () => {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const confirm = vi.fn(() => new Promise<undefined>(() => {}));
    // running stays false, so only the hook itself can stop the second run.
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const session = devSession();
    const loop = { say: vi.fn() };
    const ingest = { quote: QUOTE, check: VALID };
    const { result } = renderHook(() => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest }));
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.confirmed).toBe(true));
    act(() => result.current.confirm());
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

// Slice 19 Task 11, review.
describe("confirm of useQuoteWrite", () => {
  type Ended = (made: boolean | undefined) => void;

  function hookWith(state: StepState | undefined) {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const runs = new Map<string, ConfirmProgress>();
    const confirm = vi.fn(async (proposal: { id: string }) => {
      if (state === undefined) return undefined;
      const run = { result: { ok: false, steps: [{ n: 1, state }], readBack: [] }, loadAgain: false };
      runs.set(proposal.id, { kind: "finished", run } as unknown as ConfirmProgress);
      return run;
    });
    const confirmer = { runs, running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const session = devSession();
    const loop = { say: vi.fn() };
    const ended = vi.fn<Ended>();
    const beginWrite = vi.fn(() => ended);
    const hook = renderHook(
      ({ quote, check }: { quote: QuoteInput; check: CheckState }) => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest: { quote, check, beginWrite, runAgain: () => true } }),
      { initialProps: { quote: QUOTE, check: VALID } },
    );
    return { ...hook, confirm, beginWrite, ended };
  }

  it("does not start a write when an issue blocks the proposal", () => {
    const { result, rerender, confirm, beginWrite } = hookWith("done");
    rerender({ quote: { ...QUOTE, openFacts: 1 }, check: VALID });
    expect(result.current.confirmOff).toBeDefined();
    act(() => result.current.confirm());
    expect([beginWrite.mock.calls.length, confirm.mock.calls.length]).toEqual([0, 0]);
    expect(result.current.confirmed).toBe(false);
  });

  it("starts one write for two calls in one tick", async () => {
    const { result, confirm, beginWrite } = hookWith("done");
    await act(async () => {
      result.current.confirm();
      result.current.confirm();
    });
    expect([beginWrite.mock.calls.length, confirm.mock.calls.length]).toEqual([1, 1]);
    expect(result.current.confirmed).toBe(true);
  });

  it("permits a new Confirm after a refusal, and says that no write started", async () => {
    const { result, confirm, ended } = hookWith(undefined);
    await act(async () => result.current.confirm());
    expect(ended.mock.calls).toEqual([[undefined]]);
    await act(async () => result.current.confirm());
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it.each<StepState>(["failed", "outcome unknown"])("permits a new Confirm after the result %s only through Run again", async (state) => {
    const request: QuoteInput = { ...QUOTE, submission: { name: "quote-request.json", kind: "quote-request", text: "{}", characters: 2 } };
    const { result, rerender, confirm } = hookWith(state);
    rerender({ quote: request, check: VALID });
    await act(async () => result.current.confirm());
    await act(async () => result.current.confirm());
    expect(confirm).toHaveBeenCalledTimes(1);
    act(() => result.current.runAgain!());
    rerender({ quote: request, check: { kind: "checking", answerCount: 1 } });
    rerender({ quote: { ...request, key: "k2" }, check: VALID });
    await act(async () => result.current.confirm());
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("permits a new Confirm for a new submission", async () => {
    const { result, rerender, confirm } = hookWith("done");
    await act(async () => result.current.confirm());
    rerender({ quote: { ...QUOTE, submission: { ...QUOTE.submission! } }, check: VALID });
    await act(async () => result.current.confirm());
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

// Slice 13 Task 3: the write follows readOnly of the session, not the environment.
describe("useQuoteWrite on live", () => {
  function hookOn(session: Session) {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const confirm = vi.fn(async () => undefined);
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const loop = { say: vi.fn() };
    const ingest = { quote: QUOTE, check: VALID };
    const { result } = renderHook(() => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest }));
    return { result, confirm, calls: fake.calls };
  }

  it("builds the proposal in a cookie session, and its Confirm starts the run", async () => {
    const { result, confirm } = hookOn(cookieLiveSession());
    expect(result.current.writable).toBe(true);
    expect(result.current.proposal?.change.steps[0]).toMatchObject({ operation: "quote.create", destination: { environment: "live" } });
    act(() => result.current.confirm());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  });

  it("builds no proposal in an own session, and Confirm starts no run", async () => {
    const { result, confirm, calls } = hookOn(await ownLiveSession());
    expect(result.current.writable).toBe(false);
    expect(result.current.proposal).toBeNull();
    act(() => result.current.confirm());
    expect(confirm).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});

// Slice 14 Task 11: the steps of a run keep the job id of the submission that the person confirmed.
describe("the job id of useQuoteWrite", () => {
  const FIRST = "11111111-1111-4111-8111-111111111111";
  const SECOND = "22222222-2222-4222-8222-222222222222";
  const RECORD_ID = 920001;

  it("a late read-back of the first submission sends the first id after a second submission opened", async () => {
    const reply = deferred<Response>();
    const fake = fakeFetch((url) => (url.endsWith("/quote/") ? reply.promise : json(200, url.includes("/answers") ? [] : { schemeId: 55, viaAgent: false })));
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const { session } = opened;
    // A step runner that runs step 1 only.
    const confirm = vi.fn(async (_proposal: unknown, runs: StepFn[]) => {
      await runs[0]!.run();
      return undefined;
    });
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const loop = { say: vi.fn() };
    const { result, rerender } = renderHook(({ quote }) => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest: { quote, check: VALID } }), {
      initialProps: { quote: { ...QUOTE, jobId: FIRST } },
    });
    act(() => result.current.confirm());
    const idOf = (part: string) => fake.calls.filter((call) => call.url.includes(part)).map((call) => header(call.init, "x-ss-correlationid"));
    await waitFor(() => expect(idOf("/quote/")).toEqual([FIRST]));
    rerender({ quote: { ...QUOTE, submission: { ...QUOTE.submission! }, jobId: SECOND } });
    await waitFor(() => expect(idOf("/schemes/55")).toContain(SECOND));
    const caseRecord = {
      siteId: 1, agentId: 7, clientId: 700001, schemeId: 55, caseId: 910001, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: "Quotation",
      inceptionDate: "2026-12-08T00:00:00", expiryDate: "2027-12-07T23:59:59", totalPremium: 1, policyFee: 0, commissionToAgent: 0, tax: 0, currency: "GBP", referred: false,
    };
    await act(async () => reply.resolve(json(200, { caseRecord })));
    await waitFor(() => expect(idOf(`/cases/caserecords/${RECORD_ID}/answers`)).toEqual([FIRST]));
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

// Slice 13 Task 47: a form with no submission.
describe("useQuoteWrite with no submission", () => {
  function hookOf(first: QuoteInput | null) {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const confirm = vi.fn(async (_proposal: unknown, _runs: StepFn[]) => ({ result: { steps: [{ n: 1, state: "failed", message: "Synthetic" }], readBack: [], sideEffects: [] }, loadAgain: false }));
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const session = devSession();
    const loop = { say: vi.fn() };
    const hook = renderHook(({ quote }) => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest: { quote, check: VALID, runAgain: () => true } }), { initialProps: { quote: first } });
    return { ...hook, confirm, loop };
  }

  it("gives one step to the runner, and the reply names no attach", async () => {
    const { result, confirm, loop } = hookOf({ ...QUOTE, submission: null });
    expect(result.current.proposal?.title).toBe("New business from your answers");
    expect(result.current.proposal?.change.steps.map((step) => step.operation)).toEqual(["quote.create"]);
    act(() => result.current.confirm());
    await waitFor(() => expect(loop.say).toHaveBeenCalledWith("assist", "Failed. Synthetic"));
    expect(confirm.mock.calls[0]![1].map((run) => run.operation)).toEqual(["quote.create"]);
    expect(result.current.runAgain).toBeUndefined();
  });

  it("starts again for the next form, with no pick and no confirmed proposal", async () => {
    const { result, rerender } = hookOf({ ...QUOTE, submission: null, jobId: "11111111-1111-4111-8111-111111111111" });
    act(() => result.current.pickClient({ clientId: 700001, name: "Synthetic Trading Ltd" } as never));
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.confirmed).toBe(true));
    rerender({ quote: { ...QUOTE, submission: null, jobId: "22222222-2222-4222-8222-222222222222" } });
    await waitFor(() => expect(result.current.confirmed).toBe(false));
    expect(result.current.client).toBeNull();
  });
});

// Slice 13 Task 47, review: a Publish after the check.
describe("useQuoteWrite with an outdated check", () => {
  it("keeps the proposal and starts no run", async () => {
    const fake = fakeFetch(() => json(200, { schemeId: 55, viaAgent: false }));
    const confirm = vi.fn(async () => undefined);
    const confirmer = { runs: new Map(), running: false, confirm } as unknown as ReturnType<typeof useConfirm>;
    const session = devSession();
    const loop = { say: vi.fn() };
    const ingest = { quote: QUOTE, check: VALID, outdated: true };
    const { result } = renderHook(() => useQuoteWrite({ session, fetch: fake.fetch, onSessionEnded: () => {}, loop, confirmer, ingest }));
    expect(result.current.proposal).not.toBeNull();
    act(() => result.current.confirm());
    expect(confirm).not.toHaveBeenCalled();
  });
});

// Slice 19 Task 24: a finished quote is no work in progress.
describe("isQuoteWritten", () => {
  const written = (...states: StepState[]) =>
    isQuoteWritten({ confirmed: true, progress: { kind: "finished", run: { result: { steps: states.map((state, index) => ({ n: index + 1, state })), readBack: [], sideEffects: [] }, loadAgain: false } } });

  it.each<[boolean, StepState[]]>([
    [true, ["done"]],
    [true, ["done", "done"]],
    // The person left the file out.
    [true, ["done", "not run"]],
    [true, ["held"]],
    [true, ["held", "done"]],
    [false, ["held", "not run"]],
    [false, ["held", "failed"]],
    [false, ["done", "failed"]],
    [false, ["done", "outcome unknown"]],
    [false, ["failed", "not run"]],
    [false, ["not run", "not run"]],
  ])("is %s for the steps %j", (expected, states) => {
    expect(written(...states)).toBe(expected);
  });
});
