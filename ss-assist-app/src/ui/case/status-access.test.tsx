// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import answersRaw from "../../../test/fixtures/case/answers.json?raw";
import { fakeAccessToken, fakeFetch, json, tokenResponse, type FetchHandler } from "../../../test/fake-fetch";
import { READ_BACK_TEXT } from "../../domain/case/status-read-back";
import { App } from "../App";
import { PICKER_TEXT } from "./StatusPicker";

// Slice 13 Task 17: the status that a person can set follows the access group of the session. The page is the local page with
// its own sign-in, because only that page lets a user below Administrators in. Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";
const CASE_ID = 620001;
const RECORD_ID = 790001;
const RECORD = `${DEV}/cases/caserecords/${RECORD_ID}`;
const COVER = `${DEV}/quote/${RECORD_ID}:setoncover`;
const PROCEED = `${DEV}/quote/${RECORD_ID}:proceed`;
const SET = `${DEV}/quote/${RECORD_ID}:setstatus`;
const DECIDES = "SchemeServe decides if you can put this case on cover, for example because of the scheme settings or an unpaid premium.";

type State = { status: string; referred: boolean; later?: string };

const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "DESC", totalItemCount: items.length, items });

function row(state: State, caseRecordId = RECORD_ID, status = state.status) {
  return {
    lcid: 2057, status, type: "First Premium", inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", createdDate: "2026-01-01T00:00:00", questionSetId: 9,
    caseId: CASE_ID, caseRecordRiskGroups: [], tags: [], caseRecordId, clientId: 5, schemeId: 55, agentId: 6, masterAccountId: 7, schemeSiteId: 1, referred: state.referred, totalPremium: 120,
  };
}

const replyOf = (state: State) => ({
  siteId: 1, agentId: 6, clientId: 5, schemeId: 55, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: state.status,
  inceptionDate: "2026-01-01T00:00:00", expiryDate: "2026-12-31T00:00:00", totalPremium: 120, policyFee: 0, commissionToAgent: 0, tax: 0, currency: "GBP", referred: state.referred,
});

async function start(accessGroup: string | undefined, given: Partial<State> = {}, extra: Record<string, FetchHandler> = {}) {
  const state: State = { status: "Quotation", referred: false, ...given };
  const set = (status: string) => () => ((state.status = status), json(200, replyOf(state)));
  const table: Record<string, FetchHandler> = {
    "/apps/assist/api/session": () => json(200, { mode: "local" }),
    [`${DEV}/auth/token`]: () => tokenResponse(fakeAccessToken({ AccessGroup: accessGroup })),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/55`]: () => json(200, { schemeId: 55, name: "Synthetic cargo", masterAccountId: 7, insurers: [] }),
    [`${DEV}/cases/caserecords/`]: () => json(200, page([row(state)])),
    [RECORD]: () => json(200, row(state)),
    [`${DEV}/cases/${CASE_ID}/history`]: () => json(200, page([row(state), ...(state.later ? [row(state, RECORD_ID + 1, state.later)] : [])])),
    [`${RECORD}/referrals`]: () => json(200, []),
    [`${RECORD}/answers`]: () => json(200, JSON.parse(answersRaw)),
    [`${DEV}/clients/5`]: () => json(200, { clientId: 5, clientRef: "SYN-0005", name: "Synthetic Lettings Ltd", badClient: false }),
    [COVER]: set("On Cover"),
    [PROCEED]: set("Pending"),
    ...extra,
  };
  const api = fakeFetch((url, init) => (table[url.split("?")[0]!] ?? (() => json(404, { error: "not_found" })))(url, init));
  render(<App fetch={api.fetch} page={{ cookie: "", hostname: "localhost" }} />);
  await screen.findByRole("heading", { name: "Sign in" });
  for (const [label, value] of [["User name", "test"], ["Password", "synthetic"], ["Account id", "7"]] as const) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in to dev" }));
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.click(screen.getByRole("button", { name: "Case id" }));
  fireEvent.change(screen.getByLabelText("Case id"), { target: { value: String(CASE_ID) } });
  fireEvent.click(screen.getByRole("button", { name: "Open case" }));
  await panel().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
  return { ...api, state };
}

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const picker = () => within(panel().getByRole("group", { name: PICKER_TEXT.title }));
const choices = () => picker().queryAllByRole<HTMLButtonElement>("button").map((button) => `${button.textContent?.replace(/current$/, "").trim()}${button.disabled ? " (off)" : ""}`);
const pick = async (label: RegExp, target: string) => {
  fireEvent.click(picker().getByRole("button", { name: label }));
  await panel().findByRole("heading", { name: `Proposal 1: Set case ${CASE_ID} to ${target}` });
};
const confirm = async () => {
  fireEvent.click(within(panel().getByRole("region", { name: "Change" })).getByRole("button", { name: /^Confirm/ }));
  await panel().findByRole("list", { name: "Results" }, { timeout: 3000 });
  return within(panel().getByRole("region", { name: "Result" }));
};
const writes = (api: { calls: { url: string; init: RequestInit }[] }) =>
  api.calls.filter(({ url, init }) => url.startsWith(`${DEV}/quote/`) && init.method === "POST").map(({ url, init }) => [url, init.body]);

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the choices of the picker", () => {
  it.each(["Underwriters", "PowerUsers", "Users", "AgentAdministrators", "AgentPowerUsers"])("are Pending and On Cover for %s, with one line on the others", async (group) => {
    await start(group);
    expect(choices()).toEqual(["Pending (Invited)", "On Cover"]);
    expect(picker().getByText(PICKER_TEXT.others)).toBeTruthy();
  });

  it("are all 10 for an administrator, with no such line", async () => {
    await start("Administrators", { status: "On Cover", referred: true });
    expect(choices()).toHaveLength(10);
    expect(choices().join()).not.toContain("(off)");
    expect(picker().queryByText(PICKER_TEXT.others)).toBeNull();
  });

  it("are Pending only for a client, and none for a guest or an unknown group", async () => {
    await start("Clients");
    expect(choices()).toEqual(["Pending (Invited)"]);
    for (const group of ["Guests", "Made-up", undefined]) {
      cleanup();
      await start(group);
      expect(choices()).toEqual([]);
    }
    expect(picker().getByText("Assist does not know your access group, so it cannot set a status.")).toBeTruthy();
  });

  it.each<[string, Partial<State>, string[], string[]]>([
    ["a referred record", { referred: true }, ["Pending (Invited)", "On Cover (off)"], ["The record is referred, so you cannot put it on cover. An administrator can."]],
    ["a case with a later quote", { later: "On Cover" }, ["Pending (Invited)", "On Cover (off)"], ["The case has a later quote, so you cannot put this record on cover. An administrator can."]],
    [
      "a case on cover",
      { status: "On Cover" },
      ["Pending (Invited) (off)", "On Cover (off)"],
      ["This case is On Cover. An administrator can change it.", "Only a case at Quotation, Pending, or User Saved can go on cover. An administrator can set it from another status."],
    ],
  ])("give the reason beside the choice for %s", async (_name, state, buttons, reasons) => {
    await start("AgentPowerUsers", state);
    expect(choices()).toEqual(buttons);
    for (const reason of reasons) {
      const text = picker().getByText(reason);
      expect(picker().getAllByRole("button").some((button) => button.getAttribute("aria-describedby") === text.id)).toBe(true);
    }
  });
});

describe("the proposal and the write below Administrators", () => {
  it("puts a case on cover through :setoncover, once, with a body that leaves the renewal setting", async () => {
    const api = await start("AgentPowerUsers");
    await pick(/^On Cover/, "On Cover");
    expect(panel().getByText(DECIDES)).toBeTruthy();
    expect(writes(api)).toEqual([]);
    const result = await confirm();
    expect(result.getByText("The record read again has the status On Cover.")).toBeTruthy();
    expect(writes(api)).toEqual([[COVER, "null"]]);
  });

  it("sets Pending through :proceed, once, with no body", async () => {
    const api = await start("Clients");
    await pick(/^Pending/, "Pending");
    expect(panel().queryByText(DECIDES)).toBeNull();
    await confirm();
    expect(writes(api)).toEqual([[PROCEED, undefined]]);
  });

  it.each([
    [400, { title: "Case record has outstanding payments of 120" }, "SchemeServe said: Case record has outstanding payments of 120"],
    [403, { Message: "Cases on this scheme cannot be set on cover by you" }, "SchemeServe said: Cases on this scheme cannot be set on cover by you"],
  ])("shows the message of a %i, and tries no other route", async (status, body, line) => {
    const api = await start("Users", {}, { [COVER]: () => json(status, body) });
    await pick(/^On Cover/, "On Cover");
    const result = await confirm();
    expect(result.getByText(READ_BACK_TEXT.refusedNoChange(status))).toBeTruthy();
    expect(result.getByText(line)).toBeTruthy();
    expect(writes(api)).toEqual([[COVER, "null"]]);
    expect(api.calls.some(({ url }) => url === SET || url === PROCEED)).toBe(false);
  });

  it("does not say that nothing changed when the record cannot be read again", async () => {
    let refused = false;
    const state: State = { status: "Quotation", referred: false };
    await start("Users", {}, { [COVER]: () => ((refused = true), json(403, {})), [RECORD]: () => (refused ? json(500, {}) : json(200, row(state))) });
    await pick(/^On Cover/, "On Cover");
    const result = await confirm();
    expect(result.getByText(READ_BACK_TEXT.refusedNoRead(403))).toBeTruthy();
    await waitFor(() => expect(result.queryByText(/did not change/)).toBeNull());
  });

  // Review of Task 17: somebody else put the case on cover after the pick.
  it("sends nothing when the case changed after the pick, and shows the proposal again with the status now", async () => {
    const api = await start("Users");
    await pick(/^Pending/, "Pending");
    api.state.status = "On Cover";
    fireEvent.click(within(panel().getByRole("region", { name: "Change" })).getByRole("button", { name: /^Confirm/ }));
    await panel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to Pending` }, { timeout: 5000 });
    expect(writes(api)).toEqual([]);
    expect(within(screen.getByRole("log")).getByText(/The case was at Quotation when you picked the status, and it is at On Cover now\./)).toBeTruthy();
    expect(panel().getByText("This case is On Cover. An administrator can change it.")).toBeTruthy();
    expect(panel().getByRole<HTMLButtonElement>("button", { name: /^Confirm/ }).disabled).toBe(true);
  });

  it("shows the status now as before, and an administrator can confirm it then", async () => {
    const api = await start("Administrators", {}, { [SET]: () => json(200, {}) });
    await pick(/^Pending/, "Pending");
    api.state.status = "On Cover";
    fireEvent.click(within(panel().getByRole("region", { name: "Change" })).getByRole("button", { name: /^Confirm/ }));
    await panel().findByRole("heading", { name: `Proposal 2: Set case ${CASE_ID} to Pending` }, { timeout: 5000 });
    expect(writes(api)).toEqual([]);
    expect(within(panel().getByRole("region", { name: "Change" })).getAllByText(/On Cover/).length).toBeGreaterThan(0);
    await confirm();
    expect(writes(api)).toEqual([[SET, JSON.stringify({ status: "Pending" })]]);
  });

  it("keeps the picker and the write of an administrator as they were", async () => {
    const api = await start("Administrators", {}, { [SET]: () => json(400, { title: "Synthetic refusal" }) });
    await pick(/^On Cover/, "On Cover");
    expect(panel().queryByText(DECIDES)).toBeNull();
    await confirm();
    expect(writes(api)).toEqual([[SET, JSON.stringify({ status: "On Cover" })]]);
  });
});

describe("a request in words below Administrators", () => {
  const ask = async (status: string, group: string, state: Partial<State> = {}) => {
    const reply = { request: { kind: "propose-status", status }, model: "@cf/zai-org/glm-5.3", durationMs: 5, issues: [] };
    const api = await start(group, state, { "/apps/assist/api/act": () => json(200, reply) });
    fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: `Set it to ${status}` } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    return api;
  };

  it.each<[string, string, Partial<State>, RegExp]>([
    ["Declined", "AgentPowerUsers", {}, /Your access group cannot set the status Declined\. An administrator can\./],
    ["On Cover", "Users", { referred: true }, /The record is referred, so you cannot put it on cover\. An administrator can\./],
    ["Pending", "Clients", { status: "Lapsed" }, /This case is Lapsed\. An administrator can change it\./],
  ])("%s for %s gives the reason, and no proposal", async (status, group, state, reason) => {
    const api = await ask(status, group, state);
    expect(await within(screen.getByRole("log")).findByText(reason)).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 0 proposals" })).toBeTruthy();
    expect(writes(api)).toEqual([]);
  });

  it("opens the proposal for a status that the user can set", async () => {
    await ask("On Cover", "Users");
    expect(await panel().findByText(DECIDES)).toBeTruthy();
  });
});
