// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import type { Proposal } from "../../domain/proposal";
import { statusConfirmOffReason } from "../off";
import { useConfirm } from "../useConfirm";
import { useJobs } from "../usage/useJobs";
import { statusChoices } from "./status-choices";
import { useCaseList } from "./useCaseList";
import { useCaseRows } from "./useCaseRows";
import { useOpenCase } from "./useOpenCase";
import { accessRecordOf, useStatusChange } from "./useStatusChange";

// Slice 19 Task 19: a second UI finds a case, opens it, and changes its status with the hooks of the job only.
// No view of V1 renders here. Synthetic data only.

afterEach(cleanup);

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const CASE_ID = 620001;
const RECORD_ID = 790001;
const OLDER_RECORD_ID = 789500;
const CLIENT_ID = 5;

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });

function start() {
  // The status of the latest record on the fake server. A write changes it, as Core would.
  let status = "Quotation";
  const record = (caseRecordId: number) => ({
    lcid: 2057,
    caseRecordId,
    caseId: CASE_ID,
    clientId: CLIENT_ID,
    schemeId: SCHEME_ID,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    questionSetId: 9,
    referred: false,
    status: caseRecordId === RECORD_ID ? status : "On Cover",
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    createdDate: "2026-01-01T00:00:00",
    totalPremium: 120,
    caseRecordRiskGroups: [],
    tags: [],
  });
  const records = () => page([record(RECORD_ID), record(OLDER_RECORD_ID)]);
  const api = fakeFetch((url, init) => {
    const path = url.replace(DEV, "").split("?")[0]!;
    if (path === "/cases/caserecords/" || path === `/cases/${CASE_ID}/history`) return json(200, records());
    if (path === `/cases/caserecords/${RECORD_ID}`) return json(200, record(RECORD_ID));
    if (path === `/cases/caserecords/${RECORD_ID}/referrals` || path === `/cases/caserecords/${RECORD_ID}/answers`) return json(200, []);
    if (path === `/clients/${CLIENT_ID}`) return json(200, { clientId: CLIENT_ID, clientRef: "SYN-0005", name: "Synthetic Lettings Ltd", badClient: false });
    if (path === `/quote/${RECORD_ID}:setstatus` && init.method === "POST") {
      status = (JSON.parse(String(init.body)) as { status: string }).status;
      return json(200, { ...record(RECORD_ID), siteId: 1, recordType: "First Premium", recordStatus: status, policyFee: 0, commissionToAgent: 0, tax: 0, currency: "GBP" });
    }
    return json(404, { error: "not_found" });
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const shared = { session, fetch: api.fetch, onSessionEnded: () => {} };
  const said: string[] = [];
  const proposals: Proposal[] = [];
  const hooks = renderHook(() => {
    const [loop] = useState(() => ({
      add: ({ proposal }: { proposal: Proposal }) => proposals.push(proposal),
      say: (_speaker: "you" | "assist", text: string) => void said.push(text),
    }));
    const jobs = useJobs("case", session, api.fetch);
    const list = useCaseList({ ...shared, schemeId: SCHEME_ID, active: true });
    const cases = useOpenCase(shared);
    const again = useRef<Parameters<typeof useStatusChange>[0]["pickAgain"]>(() => {});
    const change = useStatusChange({
      session,
      jobs,
      loop,
      openCase: cases.openCase,
      isOpen: cases.isOpen,
      isReading: cases.state.kind === "reading",
      readCaseAgain: async (caseId, client) => {
        const result = await cases.open(caseId, { openSchemeId: SCHEME_ID, otherScheme: "open" }, client);
        return result.kind === "open" ? result.openCase : undefined;
      },
      pickAgain: (target, pick) => again.current(target, pick),
    });
    again.current = (target, pick) => void change.pick(target, undefined, pick);
    const confirmer = useConfirm(session.identity, session);
    return { list, cases, change, confirmer };
  });
  const now = () => hooks.result.current;
  return {
    session,
    said,
    proposals,
    now,
    writes: () => api.calls.filter(({ init }) => (init.method ?? "GET") !== "GET").map(({ url, init }) => [init.method, url.replace(DEV, ""), init.body]),
    offReason: (id: string) => statusConfirmOffReason({ bulkChecking: false, confirming: now().confirmer.running, outdated: now().change.blockReason(id) }),
  };
}

// Finds the case in the list of the scheme, opens it, and picks a status.
async function pickSaved(ui: ReturnType<typeof start>): Promise<string> {
  await waitFor(() => expect(ui.now().list.state.kind).toBe("listed"));
  const state = ui.now().list.state;
  if (state.kind !== "listed") throw new Error("no list");
  const { shown, perCase } = renderHook(() => useCaseRows(state)).result.current;
  expect(shown.map(({ caseId, caseRecordId }) => [caseId, caseRecordId])).toEqual([
    [CASE_ID, RECORD_ID],
    [CASE_ID, OLDER_RECORD_ID],
  ]);
  expect(perCase.get(CASE_ID)).toBe(2);

  await act(async () => void (await ui.now().cases.open(shown[0]!.caseId, { openSchemeId: SCHEME_ID, otherScheme: "open" })));
  const openCase = ui.now().cases.openCase!;
  expect(openCase).toMatchObject({ caseId: CASE_ID, records: 2, record: { caseRecordId: RECORD_ID }, client: { name: "Synthetic Lettings Ltd" } });
  const { choices } = statusChoices(accessRecordOf(openCase), ui.session.identity.accessGroup);
  expect(choices).toContainEqual({ status: "User Saved" });

  let id: string | undefined;
  act(() => {
    id = ui.now().change.pick("User Saved");
  });
  return id!;
}

describe("the change of a status with the hooks only", () => {
  it("finds a case, opens it, picks a status, and writes only after the confirm", async () => {
    const ui = start();
    const id = await pickSaved(ui);
    expect(ui.proposals.map((proposal) => proposal.id)).toEqual([id]);
    expect(ui.proposals[0]!.change.steps).toMatchObject([{ operation: "case.set-status", before: { status: "Quotation" }, after: { status: "User Saved" } }]);
    expect(ui.offReason(id)).toBeUndefined();
    // The step functions exist, and nothing calls them before the person confirms.
    const runs = ui.now().change.stepRuns(id)!;
    expect(ui.writes()).toEqual([]);

    // The person confirms.
    await act(async () => {
      const run = await ui.now().confirmer.confirm(ui.proposals[0]!, runs, () => true);
      ui.now().change.afterRun(id, run!);
    });
    expect(ui.writes()).toEqual([["POST", `/quote/${RECORD_ID}:setstatus`, JSON.stringify({ status: "User Saved" })]]);
    expect(ui.now().change.details.get(id)).toMatchObject({ sent: true, result: { kind: "done", landed: "User Saved" }, before: { status: "Quotation" }, after: { status: "User Saved" } });
    expect(ui.said).toEqual(["Done. I read the record again and it is at User Saved. I cannot see which documents went out, so check the case screen."]);

    // Assist reads the case again, so the old proposal cannot run a second time.
    await waitFor(() => expect(ui.now().cases.openCase?.record.values.Status).toBe("User Saved"));
    expect(ui.offReason(id)).toBe("Assist read the case again after this proposal. Pick the status again in the case view.");
  });

  it("blocks the first proposal after a second pick, and sends nothing", async () => {
    const ui = start();
    const first = await pickSaved(ui);
    act(() => void ui.now().change.pick("Declined"));
    expect(ui.offReason(first)).toBe("A later pick replaced this proposal. Pick the status again in the case view.");
    expect(ui.offReason(ui.proposals[1]!.id)).toBeUndefined();
    expect(ui.writes()).toEqual([]);
  });
});
