// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { lockRoutes, lockUrls } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { openCookieSession } from "../../client/cookie-session";
import { editConfirmOffReason } from "../off";
import { useConfirm } from "../useConfirm";
import { isStepIncluded } from "./scheme-edit-proposal";
import type { OtherProposal, SchemeLoop } from "./session-proposal";
import { useOpenScheme } from "./useOpenScheme";
import { useSchemeEdit } from "./useSchemeEdit";

// Slice 19 Task 20: a second UI opens a scheme at Saved, asks for a change, and confirms it with the hooks of the job only.
// No view of V1 renders here. Synthetic data only.

afterEach(cleanup);

const DEV = "https://api.dev.schemeserve.com";
const ACT = "/apps/assist/api/act";
const SCHEME_ID = 55;
const SET = `${DEV}/questionsets/scheme/${SCHEME_ID}`;
const REQUEST = "Make the shop name optional.";
const { take: TAKE, release: RELEASE } = lockUrls(DEV);

type SetJson = { questionSetId?: number; questionPages: { questions: { formName: string; required: boolean }[] }[] };
const isRequired = (set: SetJson) => set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "ShopName")?.required;

function start() {
  // The sets on the fake server. A save and a Publish change them, as Core does.
  let saved = JSON.parse(validRaw) as SetJson;
  let published = saved;
  const page = (size: number) => ({ skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: 0, items: [] });
  const routes: Record<string, FetchHandler> = {
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, { schemeId: SCHEME_ID, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 }),
    [`${DEV}/datalookups/`]: () => json(200, page(100)),
    [`${SET}/saved`]: () => json(200, saved),
    [`${SET}/published`]: () => json(200, published),
    [`${SET}/`]: (_url, init) => {
      saved = JSON.parse(String(init.body)) as SetJson;
      delete saved.questionSetId;
      return json(200, saved);
    },
    [`${SET}:publish`]: () => {
      saved = published = { ...saved, questionSetId: 3002 };
      return json(200, published);
    },
    ...lockRoutes(DEV),
    // The fake model gives one change.
    [ACT]: () => json(200, { changes: [{ op: "update-question", formName: "ShopName", field: "required", value: false }], model: "@cf/zai-org/glm-5.3", durationMs: 1500, issues: [] }),
  };
  const api = fakeFetch((url, init) => routes[url.split("?")[0]!]?.(url, init) ?? json(404, { error: "not_found" }));
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const proposals: OtherProposal[] = [];
  const stops: string[] = [];
  const hooks = renderHook(() => {
    const [loop] = useState<SchemeLoop>(() => ({
      begin: () => 1,
      settle: () => {},
      stop: (_stage, issue) => void stops.push(issue.reason),
      add: (entry) => proposals.push(entry),
      say: () => {},
      setDraft: () => {},
    }));
    const scheme = useOpenScheme({ session, fetch: api.fetch, onSessionEnded: () => {}, loop });
    const edit = useSchemeEdit({ ...scheme, session, fetch: api.fetch, loop, base: scheme.editBase, onNotSchemeEdit: () => {} });
    const confirmer = useConfirm(session.identity, session);
    return { scheme, edit, confirmer };
  });
  const now = () => hooks.result.current;
  return {
    proposals,
    stops,
    now,
    callsAfter: (count: number) => api.calls.slice(count).filter(({ url }) => url.startsWith(DEV)).map(({ url, init }) => `${init.method ?? "GET"} ${url}`),
    count: () => api.calls.length,
    writes: () => api.calls.filter(({ url, init }) => url.startsWith(DEV) && (init.method ?? "GET") !== "GET"),
    offReason: (id: string) =>
      editConfirmOffReason({
        bulkChecking: false,
        confirming: now().confirmer.running,
        resuming: false,
        noteSaving: false,
        canApply: now().edit.canConfirm(id),
        retired: now().edit.isRetired(id),
        current: now().edit.isCurrent(id),
        writeWaits: now().edit.isBlockedByWrite(id),
        notesUndecided: now().edit.noteDecision(id)?.isDecided === false,
        movesNotes: false,
      }),
  };
}

describe("the edit of a scheme with the hooks only", () => {
  it("opens the scheme at Saved, makes a change, writes only after the confirm, and gives the read-back", async () => {
    const ui = start();
    await act(async () => void (await ui.now().scheme.open({ schemeId: SCHEME_ID, name: "Synthetic cargo", version: "saved" })));
    expect(ui.now().scheme).toMatchObject({ status: "opened", openedSet: { schemeId: SCHEME_ID, version: "saved" } });
    expect(ui.now().scheme.editBase).toBeDefined();

    // The fake model answers, and code makes the before and after values from the Saved set.
    await act(async () => ui.now().edit.send(REQUEST));
    await waitFor(() => expect(ui.proposals).toHaveLength(2));
    expect(ui.stops).toEqual([]);
    const { proposal, plain } = ui.proposals[1]!;
    expect(proposal.change.steps.map(({ operation }) => operation)).toEqual(["question-set.save", "question-set.publish"]);
    expect(ui.offReason(proposal.id)).toBeUndefined();

    // The step functions exist, and nothing calls them before the person confirms.
    const runs = ui.now().edit.stepRuns(proposal.id)!;
    expect(ui.writes()).toEqual([]);
    const before = ui.count();

    // The person confirms.
    await act(async () => {
      const run = await ui.now().confirmer.confirm(proposal, runs.steps, (step) => isStepIncluded(step, undefined, plain), runs.cleanup);
      await ui.now().edit.afterRun(proposal.id, run!);
    });
    // Assist reads the Saved set again before the save, and again after the run.
    expect(ui.callsAfter(before)).toEqual([`POST ${TAKE}`, `GET ${SET}/saved`, `POST ${SET}/`, `POST ${SET}:publish`, `GET ${SET}/published`, `POST ${RELEASE}`, `GET ${SET}/saved`]);
    const sent = ui.writes().find(({ url }) => url === `${SET}/`);
    expect(isRequired(JSON.parse(String(sent!.init.body)) as SetJson)).toBe(false);
    const progress = ui.now().confirmer.runs.get(proposal.id);
    expect(progress).toMatchObject({ kind: "finished", run: { result: { steps: [{ n: 1, state: "done", check: "matches" }, { n: 2, state: "done", check: "matches" }] } } });
    expect(ui.now().edit.savedSets.has(proposal.id)).toBe(true);
    expect(ui.now().edit.savedReads.has(proposal.id)).toBe(true);

    // The saved set is the new base, so the same proposal cannot save again.
    expect(ui.offReason(proposal.id)).toBe("This proposal starts from an earlier load of the scheme. Send the request again.");
  });
});
