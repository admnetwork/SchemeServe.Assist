// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { lockRoutes, lockUrls } from "../../../test/edit-lock-double";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../../test/fake-fetch";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { openCookieSession } from "../../client/cookie-session";
import { useOpenScheme } from "../scheme/useOpenScheme";
import { useLoop } from "../useLoop";
import { editConfirm } from "./confirm-edit";
import { leaveActions } from "./leave-actions";
import { pageOff } from "./page-off";
import { panelOpeners } from "./panel-openers";
import { useBuildWork } from "./useBuildWork";
import { useCaseWork } from "./useCaseWork";
import { useEndorsements } from "./useEndorsements";
import { useFinding } from "./useFinding";
import { useLeaveDoor } from "./useLeaveDoor";
import { useRunState } from "./useRunState";
import { useSchemeWork } from "./useSchemeWork";
import { useSubmissionWork } from "./useSubmissionWork";
import { useSessionItems } from "./useTopBar";
import { useTransfers } from "./useTransfers";
import { useUnsentInput } from "./useUnsentInput";
import { workInProgress } from "./work-now";

// Slice 19 Task 22: a second UI connects the jobs of the page with the hooks only. No view of V1 renders here. Synthetic data only.

afterEach(cleanup);

const DEV = "https://api.dev.schemeserve.com";
const ACT = "/apps/assist/api/act";
const SCHEME_ID = 55;
const SET = `${DEV}/questionsets/scheme/${SCHEME_ID}`;
const OTHER_ID = 56;
const OTHER_SET = `${DEV}/questionsets/scheme/${OTHER_ID}`;
const { take: TAKE, release: RELEASE } = lockUrls(DEV);

type SetJson = { questionSetId?: number; questionPages: { questions: { formName: string; required: boolean }[] }[] };
const isRequired = (set: SetJson) => set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "ShopName")?.required;

function start() {
  // The sets on the fake server. A save and a Publish change them, as Core does.
  let saved = JSON.parse(validRaw) as SetJson;
  let published = saved;
  const otherSet = { ...saved, schemeId: OTHER_ID, questionSetId: 4001 };
  // With a gate, the save waits after it reached the server.
  let gate: Promise<void> | undefined;
  // Each Publish that the Confirm reported to the submission.
  const counted: [number | undefined, string | undefined][] = [];
  const page = (size: number) => ({ skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: 0, items: [] });
  const routes: Record<string, FetchHandler> = {
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, { schemeId: SCHEME_ID, name: "Synthetic cargo", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 }),
    [`${DEV}/datalookups/`]: () => json(200, page(100)),
    [`${SET}/saved`]: () => json(200, saved),
    [`${SET}/published`]: () => json(200, published),
    [`${DEV}/schemes/${OTHER_ID}`]: () => json(200, { schemeId: OTHER_ID, name: "Synthetic shops", description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 }),
    [`${OTHER_SET}/saved`]: () => json(200, otherSet),
    [`${SET}/`]: async (_url, init) => {
      await gate;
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
  const hooks = renderHook(() => {
    const { readOnly } = session.identity;
    const loop = useLoop({ session });
    const page = { session, fetch: api.fetch, onSessionEnded: () => {}, loop };
    const scheme = useOpenScheme(page);
    const openSchemeId = scheme.subject?.schemeId;
    const { openFind, closeFind, setFindTab } = useFinding();
    const door = useLeaveDoor();
    const { unsent } = useUnsentInput();
    const { mapStorage, resume, edit, rules, versions, stepRunner: confirmer } = useSchemeWork({ ...page, scheme, storage: null, userName: undefined, onNotesFile: () => {}, closeFind });
    const { cases } = useCaseWork({ ...page, scheme, rules, confirmer, door });
    const { countPublish, ingest, quoteWrite } = useSubmissionWork({ ...page, schemeId: openSchemeId, dataChoice: undefined, confirmer, resuming: resume.continuing, userName: undefined });
    const countAndRecord: typeof countPublish = (id, state) => {
      counted.push([id, state]);
      countPublish(id, state);
    };
    const { exporter, importJob, importRun } = useTransfers({ ...page, confirmer, storage: mapStorage, rulesScheme: rules.data?.scheme });
    const build = useBuildWork({ ...page, importJob });
    const endorsements = useEndorsements({ ...page, confirmer, queue: exporter.queue, storage: mapStorage, schemeId: openSchemeId });
    const run = useRunState({
      view: loop.view.kind,
      schemeStatus: scheme.status,
      editBusy: edit.busy,
      confirmer,
      stepRunner: confirmer,
      importRun,
      endorsements,
      resuming: resume.continuing,
      submissionRuns: false,
      exportReads: false,
      build,
      door,
    });
    const offFacts = { ...run.facts, readOnly, composerBusy: edit.busy, submissionOpen: false, noteSaving: false, bulkChecking: false };
    const off = pageOff(offFacts);
    const { showPanel } = panelOpeners({ loop, confirming: confirmer.running, openSchemeId, readOnly, off: run, startCompare: versions.start, openFind, closeFind, onBuildOpen: () => {} });
    const askLeaveTo = leaveActions({
      door,
      loop,
      scheme,
      workNow: () =>
        workInProgress({
          unsent: unsent.current,
          build,
          importWork: undefined,
          areChoicesKept: importJob.areChoicesKept,
          readOnly,
          proposals: loop.proposals,
          isCurrent: edit.isCurrent,
          runs: confirmer.runs,
          answerSets: 0,
          ingest,
          quoteWrite,
          endorsements,
          openSchemeId,
          noteEditor: null,
          canLoseNotes: false,
          draft: loop.draft,
          hasOwnWords: false,
          writes: run.writes,
        }),
      off: { ...run, startOff: off.startOff },
      closeFind,
      setFindTab,
      closeCase: cases.close,
      openFound: async () => {},
      select: loop.select,
      showPanel,
      openRules: rules.open,
      onLoadedAgain: () => {},
      sendEdit: edit.send,
    });
    const { view } = loop;
    const shown = view.kind === "proposal" ? loop.proposals.find(({ proposal }) => proposal.id === view.id) : undefined;
    const confirm = shown && editConfirm({ shown, loop, edit, confirmer, countPublish: countAndRecord, notes: { view: null, reload: async () => {} }, notesHeld: false, offFacts });
    const history = useSessionItems(loop.proposals);
    return { loop, scheme, edit, confirmer, run, off, door, shown, confirm, history, askLeaveTo };
  });
  return {
    now: () => hooks.result.current,
    counted,
    holdSave: () => {
      let release = () => {};
      gate = new Promise((resolve) => (release = resolve));
      return release;
    },
    count: () => api.calls.length,
    callsAfter: (count: number) => api.calls.slice(count).filter(({ url }) => url.startsWith(DEV)).map(({ url, init }) => `${init.method ?? "GET"} ${url}`),
    writes: () => api.calls.filter(({ url, init }) => url.startsWith(DEV) && (init.method ?? "GET") !== "GET"),
  };
}

// Opens the scheme at Saved and asks for a change, both through the question that guards the work in progress.
async function startWithProposal() {
  const ui = start();
  act(() => ui.now().askLeaveTo({ to: "open", choice: { schemeId: SCHEME_ID, name: "Synthetic cargo", version: "saved" }, purpose: "open" }));
  await waitFor(() => expect(ui.now().scheme).toMatchObject({ status: "opened", openedSet: { schemeId: SCHEME_ID, version: "saved" } }));
  expect(ui.now().door.leaving.question).toBeUndefined();
  act(() => ui.now().askLeaveTo({ to: "edit", text: "Make the shop name optional." }));
  await waitFor(() => expect(ui.now().shown?.proposal.change.steps.map(({ operation }) => operation)).toEqual(["question-set.save", "question-set.publish"]));
  return ui;
}

describe("the workspace with the hooks only", () => {
  it("opens a scheme, makes a change, writes only after the confirm, and reads the scheme again", async () => {
    const ui = await startWithProposal();
    const { id } = ui.now().shown!.proposal;
    expect(ui.now().confirm).toMatchObject({ waitReason: undefined, progress: undefined });
    expect(ui.writes()).toEqual([]);
    const before = ui.count();

    // The person confirms. During the run, "Start" is off.
    act(() => ui.now().confirm!.onConfirm!());
    expect(ui.now().run).toMatchObject({ writes: true, importOff: true, compareOff: true });
    expect(ui.now().off.startOff).toBe(true);
    await waitFor(() => expect(ui.now().edit.savedReads.has(id)).toBe(true));

    // The Saved set before the save, the save, the Publish with its read, the release of the lock, and the Saved set again.
    expect(ui.callsAfter(before)).toEqual([`POST ${TAKE}`, `GET ${SET}/saved`, `POST ${SET}/`, `POST ${SET}:publish`, `GET ${SET}/published`, `POST ${RELEASE}`, `GET ${SET}/saved`]);
    const sent = ui.writes().find(({ url }) => url === `${SET}/`);
    expect(isRequired(JSON.parse(String(sent!.init.body)) as SetJson)).toBe(false);

    // The new state: the run is finished, the page can start other work, and the same proposal cannot save again.
    expect(ui.now().confirm?.progress).toMatchObject({ kind: "finished", run: { result: { steps: [{ n: 1, state: "done", check: "matches" }, { n: 2, state: "done", check: "matches" }] } } });
    expect(ui.now().confirm?.waitReason).toBe("This proposal starts from an earlier load of the scheme. Send the request again.");
    expect(ui.now().run.writes).toBe(false);
    // The submission learns about the Publish, so the check of an open form becomes old.
    expect(ui.counted).toEqual([[SCHEME_ID, "done"]]);
    expect(ui.now().off.startOff).toBe(false);
  });

  it("asks before Start drops a proposal that waits, and drops it only after the answer", async () => {
    const ui = await startWithProposal();
    act(() => ui.now().askLeaveTo({ to: "start" }));
    expect(ui.now().door.leaving.question).toBeDefined();
    expect(ui.now().scheme.subject?.schemeId).toBe(SCHEME_ID);

    act(() => ui.now().door.leaving.stay());
    expect(ui.now().door.leaving.question).toBeUndefined();
    expect(ui.now().shown).toBeDefined();

    act(() => ui.now().askLeaveTo({ to: "start" }));
    act(() => ui.now().door.leaving.leave());
    expect(ui.now().scheme.subject).toBeUndefined();
    expect(ui.now().loop.view).toEqual({ kind: "empty" });
    expect(ui.writes()).toEqual([]);
  });

  it("ends a write on its own scheme when the person opens another scheme", async () => {
    const ui = await startWithProposal();
    const { id } = ui.now().shown!.proposal;
    const release = ui.holdSave();
    const before = ui.count();
    act(() => ui.now().confirm!.onConfirm!());
    await waitFor(() => expect(ui.callsAfter(before)).toContain(`POST ${SET}/`));
    act(() => ui.now().askLeaveTo({ to: "open", choice: { schemeId: OTHER_ID, name: "Synthetic shops", version: "saved" }, purpose: "open" }));
    // The write goes on in this page, so Assist does not ask.
    expect(ui.now().door.leaving.question).toBeUndefined();
    await waitFor(() => expect(ui.now().scheme).toMatchObject({ status: "opened", openedSet: { schemeId: OTHER_ID } }));
    expect(ui.now().run.writes).toBe(true);
    await act(async () => release());
    await waitFor(() => expect(ui.callsAfter(before)).toContain(`POST ${RELEASE}`));
    await waitFor(() => expect(ui.now().run.writes).toBe(false));

    // The save, the Publish, and its read are of the first scheme. The other scheme gets reads only.
    expect(ui.writes().map(({ url }) => url)).toEqual([TAKE, `${SET}/`, `${SET}:publish`, RELEASE]);
    expect(JSON.parse(String(ui.writes()[0]!.init.body))).toMatchObject({ objectId: SCHEME_ID });
    expect(ui.callsAfter(before)).toContain(`GET ${SET}/published`);
    expect(ui.counted).toEqual([[SCHEME_ID, "done"]]);

    // The other scheme stays open and in view, with its own set as the base.
    expect(ui.now().scheme).toMatchObject({ status: "opened", subject: { schemeId: OTHER_ID }, editBase: { schemeId: OTHER_ID } });
    expect(isRequired(ui.now().scheme.editBase!.set as SetJson)).toBe(true);
    const opened = ui.now().shown!;
    expect(opened.scheme?.schemeId).toBe(OTHER_ID);
    expect([...ui.now().confirmer.runs.keys()]).toEqual([id]);

    // The history keeps the proposal of the first scheme, and the result shows there.
    expect(ui.now().history).toEqual([
      { id: expect.any(String), number: 1, title: "Open Synthetic cargo" },
      { id, number: 2, title: "Change question Shop name" },
      { id: opened.proposal.id, number: 3, title: "Open Synthetic shops" },
    ]);
    act(() => ui.now().askLeaveTo({ to: "proposal", id }));
    expect(ui.now().shown?.scheme?.schemeId).toBe(SCHEME_ID);
    expect(ui.now().confirm?.progress).toMatchObject({ kind: "finished", run: { result: { steps: [{ n: 1, state: "done", check: "matches" }, { n: 2, state: "done", check: "matches" }] } } });
  });
});
