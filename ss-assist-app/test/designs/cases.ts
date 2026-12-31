import { screen, within } from "@testing-library/dom";
import answersRaw from "../fixtures/case/answers.json?raw";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { INSURERS, page, SCHEME_ID, SCHEME_NAME, schemeAnswers } from "./scheme";
import { openScheme, press, proposal, type } from "./steps";

// The open case and the change of its status. The names are those of the artboards, and all values are made up.

const CASE_ID = 790312;
const RECORD_ID = 2417760;

const row = (caseRecordId: number, type_: string, status: string, from: string, to: string, referred = false) => ({
  caseRecordId, caseId: CASE_ID, clientId: 5, schemeId: SCHEME_ID, masterAccountId: 4471, referred, status, type: type_, inceptionDate: `${from}T00:00:00`, expiryDate: `${to}T00:00:00`, createdDate: "2026-11-20T00:00:00", totalPremium: 2065.4, caseRecordRiskGroups: null, tags: null,
});
const referral = (referralId: number, reason: string, level: number) => ({ referralId, caseRecordId: RECORD_ID, reason, referralAuthLevel: level, masterAccountId: 4471, createdById: 1, deletedById: 0, deletedDate: null });
const REFERRALS = [referral(1, "Claims in the last 5 years over 3", 2), referral(2, "Buildings over 500,000 and unoccupied", 3)];

// The rules at User Saved: a document, an email, and a referral on a condition that Assist does not read.
const rule = (ruleId: number, priority: number, condition: [string, Record<string, string>], action: [string, Record<string, string>]) => {
  const parameters = (values: Record<string, string>) => Object.entries(values).map(([name, value], index) => ({ parameterValueId: index + 1, name, value }));
  return {
    ruleId, schemeId: SCHEME_ID, insurerId: 0, enabled: true, priority, caseRecordType: "All", caseRecordStatus: "User Saved", masterAccountId: 4471,
    conditions: [{ conditionId: ruleId, conditionTypeId: 1, conditionTypeName: condition[0], operator: "Equal_To", testValue: "", parameters: parameters(condition[1]) }],
    actions: [{ actionId: ruleId, actionTypeId: 1, actionTypeName: action[0], parameters: parameters(action[1]) }],
  };
};
const RULES = [
  rule(48301, 10, ["Always Run", {}], ["Generate Document", { DocumentName: "Made-up template 1", SendEmail: "True", EmailTemplateSystemName: "MadeUpMail", Visible: "True" }]),
  rule(48305, 20, ["Always Run", {}], ["Send Email", { EmailTemplateSystemName: "Made-up template 2" }]),
  rule(48452, 30, ["Postcode Area Lookup", { QuestionName: "Harbour0_2" }], ["Refer", { Reason: "Flood area", AuthLevel: "2" }]),
];

// `holds` is true for a SchemeServe that refers the case and keeps its status.
function caseAnswers({ holds = false, referred = true } = {}): Record<string, FetchHandler> {
  const state = { status: "Pending", referred };
  const rows = () => [row(2201874, "First Premium", "On Cover", "2025-12-01", "2026-11-30"), row(2298113, "Adjustment", "On Cover", "2026-05-14", "2026-11-30"), row(RECORD_ID, "Renewal", state.status, "2026-12-01", "2027-11-30", state.referred)];
  const path = `/cases/caserecords/${RECORD_ID}`;
  return {
    ...schemeAnswers({ ruleCount: 12 }),
    ...Object.fromEntries(INSURERS.map((one) => [`GET /insurers/${one.insurerId}`, () => json(200, one)])),
    "GET /rules/": () => json(200, RULES),
    ...Object.fromEntries(RULES.map((one) => [`GET /rules/${one.ruleId}`, () => json(200, one)])),
    "GET /cases/caserecords/": () => json(200, page(rows())),
    [`GET ${path}`]: () => json(200, { ...rows()[2], lcid: 2057, questionSetId: 9, caseRecordRiskGroups: [], tags: [], agentId: 6, schemeSiteId: 1 }),
    [`GET /cases/${CASE_ID}/history`]: () => json(200, page(rows())),
    [`GET ${path}/referrals`]: () => json(200, state.referred ? REFERRALS : []),
    [`GET ${path}/answers`]: () => json(200, JSON.parse(answersRaw)),
    [`GET ${path}/matrix`]: () => json(200, { caseRecordId: RECORD_ID, riskGroups: [{ riskGroupId: 1721, insurerId: 31, riskGroupName: "Main", isAddOn: false, paymentFlow: 0, questions: [], modifiers: [], commissions: [] }], commissions: [] }),
    [`GET ${path}/endorsements`]: () => json(200, page([])),
    "GET /clients/5": () => json(200, { clientId: 5, clientRef: "CL-5", name: "Calloway Lettings Ltd", title: "", firstname: "", surname: "", badClient: false }),
    [`POST /quote/${RECORD_ID}:setstatus`]: (_url, init) => {
      if (holds) state.referred = true;
      else state.status = (JSON.parse(String(init.body)) as { status: string }).status;
      return json(200, { siteId: 1, agentId: 6, clientId: 5, schemeId: SCHEME_ID, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "Renewal", recordStatus: state.status, inceptionDate: "2026-12-01T00:00:00", expiryDate: "2027-11-30T00:00:00", totalPremium: 2065.4, policyFee: 0, commissionToAgent: 0, tax: 0, currency: "GBP", referred: state.referred });
    },
  };
}

const open = async () => {
  await openScheme(SCHEME_NAME, SCHEME_ID);
  await press("Open or find");
  await press("List the cases of this scheme");
  await press("Case id");
  await type("Case id", String(CASE_ID));
  await press("Open case");
  await proposal().findByRole("heading", { name: `Case ${CASE_ID}: no proposal open` });
};
const openCards = async () => {
  const context = within(screen.getByRole("region", { name: "Context" }));
  for (const name of [/^History/, /^Answers/, /^Referrals/, /^Latest record/]) context.queryAllByRole("button", { name, expanded: false }).forEach((card) => card.click());
  await new Promise((resolve) => setTimeout(resolve, 300));
};
const pick = async () => {
  await press(/^User Saved/, within(await proposal().findByRole("group", { name: "Set the status of the latest record" })));
  await proposal().findByRole("button", { name: /^Confirm 1 change on / });
  await new Promise((resolve) => setTimeout(resolve, 1500));
};
const typedYes = async () => {
  await type("Message to Assist", "yes");
  await press("Send");
  await new Promise((resolve) => setTimeout(resolve, 500));
};
const confirm = async () => {
  await press(/^Confirm 1 change on /, proposal());
  await proposal().findByRole("list", { name: "Results" });
  await new Promise((resolve) => setTimeout(resolve, 500));
};

const board = { environment: "dev" as const, at: "2026-11-25T14:20:00Z" };
export const CASE_BOARDS: Record<string, BoardState> = {
  C03: { ...board, answers: caseAnswers(), steps: [open, openCards] },
  C04: { ...board, environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick] },
  C05: { ...board, environment: "labs", answers: caseAnswers(), steps: [open, pick] },
  C06: { ...board, environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick, confirm] },
  C07: { ...board, environment: "beta", answers: caseAnswers({ holds: true, referred: false }), steps: [open, pick, confirm] },
  // A typed "yes" beside an open proposal, which writes nothing.
  C08: { ...board, environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick, typedYes] },
  // V1 can change a live case (CA13), so this state has the status picker. The artboard is read only.
  C09: { ...board, environment: "live", answers: caseAnswers({ referred: false }), steps: [open] },
  // The dark theme of the states that have no dark artboard (slice 19 Task 19).
  C05Dark: { ...board, like: "C05", theme: "dark", environment: "labs", answers: caseAnswers(), steps: [open, pick] },
  C06Dark: { ...board, like: "C06", theme: "dark", environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick, confirm] },
  C07Dark: { ...board, like: "C07", theme: "dark", environment: "beta", answers: caseAnswers({ holds: true, referred: false }), steps: [open, pick, confirm] },
  C08Dark: { ...board, like: "C08", theme: "dark", environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick, typedYes] },
  C09Dark: { ...board, like: "C09", theme: "dark", environment: "live", answers: caseAnswers({ referred: false }), steps: [open] },
  C10b: { ...board, environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick] },
  C11a: { ...board, answers: caseAnswers(), steps: [open, openCards] },
  C11b: { ...board, environment: "beta", answers: caseAnswers({ referred: false }), steps: [open, pick] },
};
