// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { DEFAULT_RULES_VIEW_STATE } from "../../domain/rules/filter";
import type { OpenCase, OpenCaseResult, OpenOptions } from "../case/open-case";
import type { OpenSchemeRef } from "../loop";
import { statusOptions, type LoadedView } from "./rule-test-choices";
import { testReply } from "./test-text";
import { useRules, type RulesData } from "./useRules";
import { useRulesList } from "./useRulesList";
import { useRulesView } from "./useRulesView";
import { useRuleTest } from "./useRuleTest";

// Slice 19 Task 18: a second UI opens the rules, filters them, and tests them on a case with the hooks of the job only.
// No view of V1 renders here. Synthetic data only.

afterEach(cleanup);

const DEV = "https://api.dev.schemeserve.com";
const SCHEME: OpenSchemeRef = { schemeId: 55, name: "Synthetic cargo", insurerIds: [41], openId: "open-1" };
const CASE_ID = 620001;
const RECORD_ID = 790001;

const ALWAYS = { conditionId: 1, conditionTypeId: 1, conditionTypeName: "Always Run", operator: "Equal_To", testValue: null, parameters: [] };
const REFER = { actionId: 1, actionTypeId: 1, actionTypeName: "Refer", parameters: [] };
const rule = (ruleId: number, fields: Record<string, unknown> = {}) => ({
  ruleId,
  schemeId: SCHEME.schemeId,
  insurerId: 0,
  enabled: true,
  priority: 10,
  caseRecordType: "All",
  caseRecordStatus: "Quotation",
  masterAccountId: 7,
  conditions: [ALWAYS],
  actions: [REFER],
  ...fields,
});
const RULES = [rule(101), rule(102, { enabled: false }), rule(103, { insurerId: 41 }), rule(104, { caseRecordStatus: "On Cover" })];
const page = (items: unknown[]) => ({ skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: items.length, items });

const CASE: OpenCase = {
  openId: "case-1",
  caseId: CASE_ID,
  records: 1,
  record: { caseRecordId: RECORD_ID, schemeId: SCHEME.schemeId, riskGroupIds: [1721], values: { CaseId: CASE_ID, Status: "Quotation", Type: "First Premium" } },
  fields: ["caseId", "status"],
  history: null,
  referrals: null,
  answers: { ok: true, answers: [] },
  client: { kind: "not-read", clientId: null },
  sources: [],
  notRead: [],
};

function start() {
  const api = fakeFetch((url) => {
    const path = url.replace(DEV, "").split("?")[0]!;
    if (path === "/rules/") return json(200, RULES);
    if (path === "/insurers/41") return json(200, { insurerId: 41, name: "Synthetic Mutual" });
    if (path === `/questionsets/scheme/${SCHEME.schemeId}/published`) return json(200, JSON.parse(validRaw));
    if (path === "/endorsements/" || path === "/documenttemplates/" || path === `/cases/caserecords/${RECORD_ID}/endorsements`) return json(200, page([]));
    if (path === `/cases/caserecords/${RECORD_ID}/matrix`) {
      const group = { riskGroupId: 1721, insurerId: 41, riskGroupName: "Main", isAddOn: false, paymentFlow: 0, questions: [], modifiers: [], commissions: [] };
      return json(200, { caseRecordId: RECORD_ID, riskGroups: [group], commissions: [] });
    }
    return json(404, { error: "not_found" });
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const shared = { session: opened.session, fetch: api.fetch, onSessionEnded: () => {} };
  const said: string[] = [];
  const loop = {
    begin: () => 1,
    stop: () => {},
    showRules: (reply?: string) => {
      if (reply !== undefined) said.push(reply);
      return true;
    },
  };
  const asked: { caseId: number; options: OpenOptions }[] = [];
  const hooks = renderHook(() => {
    const rules = useRules({ ...shared, loop });
    const [openCase, setOpenCase] = useState<OpenCase | undefined>(undefined);
    const [open] = useState(() => async (caseId: number, options: OpenOptions): Promise<OpenCaseResult> => {
      asked.push({ caseId, options });
      setOpenCase(CASE);
      return { kind: "open", openCase: CASE, otherScheme: null };
    });
    const test = useRuleTest({ ...shared, scheme: rules.data?.scheme, openCase, open, active: true });
    return { rules, test };
  });
  return { api, said, asked, now: () => hooks.result.current };
}

async function openRules({ now }: ReturnType<typeof start>): Promise<RulesData> {
  await act(async () => expect(await now().rules.open(SCHEME)).toBe(true));
  return now().rules.data!;
}

describe("the rules with the hooks only", () => {
  it("opens the rules, and filters them", async () => {
    const ui = start();
    const data = await openRules(ui);
    expect(ui.said).toEqual(["I read 4 rules of Synthetic cargo. The rules view is open, grouped by status in run order. Nothing here changes the scheme."]);

    const view = renderHook(() => {
      const column = useRulesView({ data });
      return { column, list: useRulesList(data, column.view) };
    }).result;
    const shown = () => view.current.list.shown.map(({ rule: { ruleId } }) => ruleId);
    expect([view.current.column.tab, shown(), view.current.list.off]).toEqual(["rules", [101, 103, 104], 1]);

    act(() => view.current.column.changeView({ ...DEFAULT_RULES_VIEW_STATE, status: "Quotation", show: "both" }));
    expect(shown()).toEqual([101, 102, 103]);
    act(() => view.current.column.changeView({ ...DEFAULT_RULES_VIEW_STATE, text: "Synthetic Mutual" }));
    expect(shown()).toEqual([103]);

    // A rule that the search hides shows again when the person opens it from a finding.
    act(() => view.current.column.openTab("warnings"));
    act(() => view.current.column.marks.openRule(101));
    expect([view.current.column.tab, view.current.column.marks.selectedRuleId]).toEqual(["rules", 101]);
    expect(shown()).toContain(101);
  });

  it("runs the rule test on a case, with GET only", async () => {
    const ui = start();
    const data = await openRules(ui);
    await act(async () => void (await ui.now().test.readCase(String(CASE_ID))));
    await waitFor(() => expect(ui.now().test.view.kind).toBe("loaded"));
    expect(ui.asked).toEqual([{ caseId: CASE_ID, options: { openSchemeId: SCHEME.schemeId, otherScheme: "refuse" } }]);
    const loaded = () => ui.now().test.view as LoadedView;
    expect(loaded().choices).toMatchObject({ status: "Quotation", insurerId: 41 });
    expect(statusOptions(data, "Quotation").sort()).toEqual(["On Cover", "Quotation"]);

    act(() => void ui.now().test.run(data));
    const fired = () => loaded().result!.trace.filter(({ outcome }) => outcome.kind === "fired").map(({ rule: { ruleId } }) => ruleId);
    expect(fired()).toEqual([101, 103]);
    expect(testReply(loaded().result!)).toBe("This is my reading of the rules, not a platform run. 2 rules apply: 2 would fire, 0 would not fire, and 0 are not evaluated.");

    // A change of a choice clears the result. The next run includes the switched-off rule.
    act(() => ui.now().test.choose({ includeSwitchedOff: true }));
    expect(loaded().result).toBeNull();
    act(() => void ui.now().test.run(data));
    expect(fired()).toEqual([101, 102, 103]);
    expect(ui.api.calls.filter(({ init }) => (init.method ?? "GET") !== "GET")).toEqual([]);
  });
});
