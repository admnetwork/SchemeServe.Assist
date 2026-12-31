// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, fakeStorage, json } from "../../../test/fake-fetch";
import { jobIdOf } from "../../../test/usage-jobs";
import { createApiClient, type ApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { saveWritePlan, storedWritePlan, type StoredWritePlan } from "../../domain/change/write-plan-store";
import { buildWritePlan } from "../../domain/change/write-steps";
import { useWriteResume } from "./useWriteResume";

// Slice 14 Task 13: the client of a stored write goes with its plan. Synthetic values only.

vi.mock("./write-resume", () => ({
  continueWrite: async ({ api, plan }: { api: ApiClient; plan: StoredWritePlan }) => {
    await api.get("/schemes/55");
    return { plan, messages: new Map([[3, "The rules step failed."]]) };
  },
}));

afterEach(cleanup);

const JOB_ID = "11111111-1111-4111-8111-111111111111";
// The rules step of this write failed, so the person can continue it.
function stoppedPlan(userId: number): StoredWritePlan {
  const ruleEdits = [{ ruleId: 9002, conditionId: 71, before: "Shop", after: "Trading" }];
  const plan = buildWritePlan({ publish: "in-write", schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits, ratingEdits: [], textEdits: [] });
  const stored = storedWritePlan(plan, "dev", userId, () => true);
  return { ...stored, steps: stored.steps.map((step) => ({ ...step, state: step.operation === "rules.update" ? "failed" : "done" })) };
}

function open() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const plan = stoppedPlan(session.identity.userId);
  const { fetch, calls } = fakeFetch(() => json(200, {}));
  const storage = fakeStorage();
  const { result, rerender } = renderHook(({ schemeId }) => useWriteResume({ session, fetch, storage, schemeId }), { initialProps: { schemeId: 55 } });
  act(() => result.current.recorder.start(plan, createApiClient(session, { fetch, jobId: JOB_ID })));
  // Another tab of the browser stores a plan of the same scheme. The scheme opens again, so the hook reads it.
  const continueStored = async () => {
    saveWritePlan(storage, plan);
    rerender({ schemeId: 56 });
    rerender({ schemeId: 55 });
    await act(async () => void (await result.current.continueRun()));
    return calls.map(jobIdOf);
  };
  return { result, plan, continueStored };
}

it("uses the client of the write while its plan is stored", async () => {
  expect(await open().continueStored()).toEqual([JOB_ID]);
});

it.each<[string, (result: ReturnType<typeof open>["result"]) => void]>([
  ["is dismissed", (result) => result.current.dismiss()],
  ["is finished", (result) => result.current.recorder.step(55, 3, "done")],
  ["is forgotten because the save wrote nothing", (result) => result.current.recorder.step(55, 1, "failed")],
])("forgets the client when the plan %s", async (_name, change) => {
  const { result, continueStored } = open();
  act(() => change(result));
  expect(await continueStored()).toEqual([undefined]);
});

it("drops the messages of an earlier continue when a new write starts", async () => {
  const { result, plan, continueStored } = open();
  await continueStored();
  expect(result.current.messages?.get(3)).toBe("The rules step failed.");
  act(() => result.current.recorder.start(plan));
  expect(result.current.messages).toBeUndefined();
});
