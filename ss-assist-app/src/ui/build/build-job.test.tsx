// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { leaveWork } from "../../../test/leave-work";
import { deferred, fakeAccessToken, fakeFetch, header, json, type FakeFetch } from "../../../test/fake-fetch";
import { PLAN, planReply, modelFailure, REPLIES, sectionReply, SPEC, specAct } from "../../../test/spec-build";
import { jobIdOf, jobIdsOf, summariesOf } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { JOB_HEADER, parseJobContext } from "../../domain/usage/job-context";
import { createJobs, USAGE_ROUTE } from "../../jobs/usage/job";
import { BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// Slice 14 Task 13: one build run is one usage job, from the drop of the file, with its sections and its retries.
// Synthetic values only.

afterEach(cleanup);

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string) => screen.findByRole("button", { name });
const finished = () => waitFor(() => expect(screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));

function drop(text = SPEC, name = "synth.txt") {
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], name)] } });
}

function open(act: FakeFetch) {
  const session = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!session.ok) throw new Error("no session");
  const imported: BuiltBundle[] = [];
  const api = fakeFetch((url, init) => (url === USAGE_ROUTE ? new Response(null, { status: 204 }) : act.fetch(url, init)));
  const jobs = createJobs("build", session.session, api.fetch);
  const handOver = { environment: "dev" as const, ids: buildIds(), off: false, schemeOf: () => undefined, onImport: (bundle: BuiltBundle) => void imported.push(bundle), download: () => {} };
  const { unmount } = render(<BuildPanel handOver={handOver} jobs={jobs} onSessionEnded={() => {}} />);
  const calls = () => api.calls.filter(({ url }) => url !== USAGE_ROUTE);
  return { api, calls, imported, unmount };
}

async function makePlan(text?: string, name?: string) {
  drop(text, name);
  fireEvent.click(await button(SPEC_PLAN_TEXT.make));
}

describe("the job of a specification build", () => {
  it("has one id on the plan and on each section and retry, and ends as confirmed after the hand-over", async () => {
    let fail = true;
    const { api, calls, imported, unmount } = open(specAct({ section: (body) => (fail && body.section.title === "3. Heating" ? modelFailure(3046) : sectionReply(REPLIES[body.section.title])) }));
    await makePlan();
    fireEvent.click(await button(SPEC_PLAN_TEXT.confirm));
    importWithNoRules();
    await finished();
    fail = false;
    press(`${SPEC_BUILD_TEXT.runAgain}: 3. Heating`);
    // The plan, three sections, and the questions of their three texts. Then the section again, and the suggestions, because each section is
    // built.
    await waitFor(() => expect(calls()).toHaveLength(9));
    await finished();
    expect(summariesOf(api)).toEqual([]);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    unmount();
    const [summary] = summariesOf(api);
    // Ids, closed names, counts, and sizes only: no file name and no text of the specification.
    expect(summariesOf(api)).toEqual([
      {
        jobId: expect.any(String),
        workflow: "build",
        outcome: "confirmed",
        browserMs: expect.any(Number),
        browserEvents: 0,
        browserInputKind: "text",
        browserInputBytes: SPEC.length,
        browserInputChars: SPEC.length,
        browserInputFiles: 1,
      },
    ]);
    expect(jobIdsOf(calls())).toEqual(Array(9).fill(summary!.jobId));
    // Each act call has the count of the characters too.
    expect(calls().map((call) => parseJobContext(header(call.init, JOB_HEADER))?.browserInputChars)).toEqual(Array(9).fill(SPEC.length));
  });

  it("ends as not confirmed when a new file replaces the build, and as failed when the last call failed", async () => {
    let fail = false;
    const { api, calls, unmount } = open(specAct({ plan: () => (fail ? modelFailure(3046) : planReply(PLAN)) }));
    await makePlan();
    await button(SPEC_PLAN_TEXT.confirm);
    fail = true;
    drop(SPEC, "next.txt");
    leaveWork();
    await waitFor(() => expect(summariesOf(api)).toHaveLength(1));
    fireEvent.click(await button(SPEC_PLAN_TEXT.make));
    await waitFor(() => expect(calls()).toHaveLength(2));
    await screen.findByText(SPEC_PLAN_TEXT.problems);
    unmount();
    expect(summariesOf(api).map(({ outcome }) => outcome)).toEqual(["not-confirmed", "failed"]);
    expect(jobIdsOf(calls())).toEqual(summariesOf(api).map(({ jobId }) => jobId));
  });

  it("gives a late reply of the old file no part in the new job", async () => {
    const held = deferred<Response>();
    let first = true;
    const { api, calls, unmount } = open(
      specAct({
        plan: () => {
          if (!first) return planReply(PLAN);
          first = false;
          return held.promise;
        },
      }),
    );
    await makePlan();
    await waitFor(() => expect(calls()).toHaveLength(1));
    drop(SPEC, "next.txt");
    leaveWork();
    await waitFor(() => expect(summariesOf(api)).toHaveLength(1));
    held.resolve(planReply(PLAN));
    fireEvent.click(await button(SPEC_PLAN_TEXT.make));
    await button(SPEC_PLAN_TEXT.confirm);
    unmount();
    expect(summariesOf(api).map(({ outcome }) => outcome)).toEqual(["not-confirmed", "not-confirmed"]);
    expect(jobIdsOf(calls())).toEqual(summariesOf(api).map(({ jobId }) => jobId));
  });

  it("keeps the job of the build when Assist refuses a new file", async () => {
    const { api, calls, unmount } = open(specAct());
    await makePlan();
    await button(SPEC_PLAN_TEXT.confirm);
    drop("  ", "empty.txt");
    leaveWork();
    await screen.findByRole("alert");
    expect(summariesOf(api)).toEqual([]);
    unmount();
    expect(summariesOf(api)).toMatchObject([{ outcome: "not-confirmed", jobId: jobIdOf(calls()[0]!) }]);
  });

  it("has the conversion of a DOCX in its job, and a refused conversion ends as failed", async () => {
    const act = specAct();
    const { api, calls } = open({ ...act, fetch: async (url, init) => (url.endsWith("/convert") ? json(502, { error: "failed", message: "Synthetic error." }) : act.fetch(url, init)) });
    drop("synthetic", "synth.docx");
    await within(document.body).findByRole("alert");
    expect(calls()).toHaveLength(1);
    expect(summariesOf(api)).toMatchObject([{ workflow: "build", outcome: "failed", browserInputKind: "docx", jobId: jobIdOf(calls()[0]!) }]);
  });

  it("sends no summary when the panel closes before the first call", async () => {
    const { api, unmount } = open(specAct());
    drop();
    await button(SPEC_PLAN_TEXT.make);
    unmount();
    expect(api.calls).toEqual([]);
  });
});
