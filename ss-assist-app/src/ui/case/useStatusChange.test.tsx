// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cookieLiveSession, ownLiveSession } from "../../../test/live-sessions";
import { fakeFetch, json } from "../../../test/fake-fetch";
import type { Session } from "../../client/session";
import type { Proposal } from "../../domain/proposal";
import { useJobs } from "../../jobs/usage/useJobs";
import type { OpenCase } from "./useOpenCase";
import { useStatusChange } from "./useStatusChange";

// Slice 13 Task 3: a pick on live follows readOnly of the session. Synthetic data only.

const OPEN_CASE: OpenCase = {
  openId: "open-1",
  caseId: 620001,
  records: 1,
  record: { caseRecordId: 790001, schemeId: 55, riskGroupIds: [], values: { Status: "Quotation", Referred: false } },
  fields: [],
  history: null,
  referrals: null,
  answers: { ok: true, answers: [] },
  client: { kind: "not-read", clientId: null },
  sources: [],
  notRead: [],
};

function pickOn(session: Session) {
  const fake = fakeFetch(() => json(404, {}));
  const added: Proposal[] = [];
  const loop = {
    add: vi.fn(({ proposal }: { proposal: Proposal }) => void added.push(proposal)),
    say: vi.fn(),
  } as unknown as Parameters<typeof useStatusChange>[0]["loop"];
  const { result } = renderHook(() => {
    const jobs = useJobs("case", session, fake.fetch);
    return useStatusChange({ session, jobs, loop, openCase: OPEN_CASE, isOpen: () => true, isReading: false, readCaseAgain: async () => undefined, pickAgain: () => {} });
  });
  let id: string | undefined;
  act(() => {
    id = result.current.pick("User Saved");
  });
  return { id, added, stepRuns: id === undefined ? undefined : result.current.stepRuns(id), calls: fake.calls };
}

describe("useStatusChange on live", () => {
  it("builds the proposal with its step in a cookie session, and sends no call", () => {
    const { id, added, stepRuns, calls } = pickOn(cookieLiveSession());
    expect(id).toBeDefined();
    expect(added).toHaveLength(1);
    expect(added[0]!.change.steps).toMatchObject([
      { operation: "case.set-status", destination: { environment: "live" }, before: { status: "Quotation" }, after: { status: "User Saved" } },
    ]);
    expect(stepRuns).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  it("builds no proposal in an own session", async () => {
    const { id, added, calls } = pickOn(await ownLiveSession());
    expect(id).toBeUndefined();
    expect(added).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});
