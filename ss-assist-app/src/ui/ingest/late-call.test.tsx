// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, header, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import type { Submission } from "../../domain/ingest/submission";
import { useIngest } from "./useIngest";

// Slice 14 Task 11: a call keeps the job id of the submission that started it. Synthetic data only.

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const SUBMISSION: Submission = { name: "synthetic.md", kind: "markdown", text: "Synthetic", characters: 9 };

it("a second try of the first submission sends the first id after a second submission started", async () => {
  const page = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
  const opened = openCookieSession(page);
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  // The first call waits. Each later call fails, so that a start sends one call only.
  const late = deferred<Response>();
  let count = 0;
  const fake = fakeFetch(() => (++count === 1 ? late.promise : json(500, {})));
  const { result } = renderHook(() => useIngest({ session, fetch: fake.fetch, onSessionEnded: () => {}, schemeId: 55 }));
  const sent = () => fake.calls.map((call) => header(call.init, "x-ss-correlationid"));

  act(() => void result.current.start(SUBMISSION, "manual", null, { jobId: FIRST }));
  await waitFor(() => expect(sent()).toEqual([FIRST]));
  act(() => void result.current.start(SUBMISSION, "manual", null, { jobId: SECOND }));
  await waitFor(() => expect(sent()).toEqual([FIRST, SECOND]));
  // SchemeServe set a new token in the cookie, so the client sends the first call again after its 401.
  page.cookie = `ss_access=${fakeAccessToken({ exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  await act(async () => late.resolve(json(401, {})));
  await waitFor(() => expect(sent()).toEqual([FIRST, SECOND, FIRST]));
});
