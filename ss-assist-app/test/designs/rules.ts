import { screen, within } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { page, INSURERS, SCHEME_ID, SCHEME_NAME, schemeAnswers } from "./scheme";
import { openScheme, press, proposal, type } from "./steps";

// The rules view and the rule test. The scheme and the names are those of the artboards, and all values are made up.

const CASE_ID = 790312;
const RECORD_ID = 2417760;
const [ALDGATE, NORTHGATE] = INSURERS.map(({ insurerId }) => insurerId);
// Three questions of the made-up scheme (scheme.ts).
const [SUM, UNOCCUPIED, BAND] = ["Harbour0_1", "Harbour2_3", "Harbour4_4"];

let id = 1;
const parameters = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => ({ parameterValueId: id++, name, value }));
const when = (conditionTypeName: string, values: Record<string, string> = {}, testValue = "", operator = "Equal_To") => ({ conditionId: id++, conditionTypeId: 1, conditionTypeName, operator, testValue, parameters: parameters(values) });
const then = (actionTypeName: string, values: Record<string, string> = {}) => ({ actionId: id++, actionTypeId: 1, actionTypeName, parameters: parameters(values) });
const always = () => when("Always Run");
const answerIs = (question: string, value: string) => when("Get Answer", { QuestionName: question }, value);
const formula = (text: string) => when("Formula", { FormulaOne: text, QuestionName: "" }, "True");

type Over = { insurerId?: number; enabled?: boolean; caseRecordType?: string; caseRecordStatus?: string };
const rule = (ruleId: number, priority: number, conditions: object[], actions: object[], over: Over = {}) => ({
  ruleId, schemeId: SCHEME_ID, insurerId: 0, enabled: true, priority, caseRecordType: "All", caseRecordStatus: "Quotation", masterAccountId: 4471, conditions, actions, ...over,
});

const include = (code: string) => then("Include Endorsement", { EndorsementValue: code });
const refer = (Reason: string) => then("Refer", { Reason, AuthLevel: "2" });

const RULES = [
  rule(48102, 10, [always()], [then("Set Answer", { QuestionName: BAND, AnswerValue: "Standard" })]),
  rule(48107, 20, [answerIs(UNOCCUPIED, "Over 90 days")], [then("Decline", { Reason: "Unoccupied for over 90 days" })]),
  rule(48111, 20, [answerIs("Harbour6_1", "4")], [refer("More than 3 claims in 5 years")]),
  rule(48124, 40, [answerIs("Harbour1_1", "Flat")], [include("061A")]),
  rule(48190, 90, [formula(`[${SUM}_Value] > 1000000`)], [refer("Buildings over 1,000,000")]),
  rule(48207, 95, [answerIs("Harbour1_1", "Flat")], [then("Set Answer", { QuestionName: BAND, AnswerValue: "Enhanced" })]),
  rule(48213, 100, [formula(`[${SUM}_Value] > 500000`), answerIs(UNOCCUPIED, "Yes")], [refer("Buildings over 500,000 and unoccupied"), include("084A")]),
  rule(48217, 110, [answerIs(BAND, "Enhanced")], [then("Set Rate", { QuestionName: SUM, Rate: "0.185" })]),
  rule(48377, 25, [answerIs("Harbour6_1", "4")], [then("Decline", { Reason: "More than 3 claims in 5 years" })], { enabled: false }),
  rule(48441, 10, [answerIs("Harbour2_1", "Student let")], [then("Set Rate", { QuestionName: SUM, Rate: "0.162" })], { insurerId: ALDGATE }),
  rule(48452, 30, [when("Postcode Area Lookup", { QuestionName: "Harbour0_2" }, "aldgate_flood_areas.csv", "In_File")], [refer("Flood area")], { insurerId: ALDGATE }),
  rule(48466, 40, [formula(`[${SUM}_Value] > 750000`)], [include("112A")], { insurerId: ALDGATE }),
  rule(48470, 40, [always()], [include("ZZ9A")], { insurerId: NORTHGATE, enabled: false }),
  rule(48331, 10, [answerIs(UNOCCUPIED, "Yes")], [include("112M")], { caseRecordType: "First Premium" }),
  rule(48332, 10, [answerIs(UNOCCUPIED, "Yes")], [include("112M")], { caseRecordType: "Renewal" }),
  rule(48501, 10, [always()], [then("Send Email", { EmailTemplate: "Made-up template 1" })], { caseRecordStatus: "On Cover" }),
  rule(48502, 10, [always()], [then("Create Document", { DocumentTemplate: "Made-up template 2" })], { caseRecordStatus: "Pending" }),
];
const AGENT = rule(48251, 50, [formula('[Agent.Group] = "Made-up group"')], [refer("Agent of the made-up group")]);

const record = {
  lcid: 2057, status: "Quotation", type: "First Premium", inceptionDate: "2026-12-01T00:00:00", expiryDate: "2027-11-30T00:00:00", questionSetId: 9, caseId: CASE_ID, caseRecordRiskGroups: [{ riskGroupId: 1721, paymentFlow: 0 }], tags: [],
  caseRecordId: RECORD_ID, clientId: 5, schemeId: SCHEME_ID, agentId: 6, masterAccountId: 4471, schemeSiteId: 1, referred: false, totalPremium: 2065.4,
};
const ANSWERS = { [SUM]: "620000", [UNOCCUPIED]: "Yes", Harbour1_1: "Flat", [BAND]: "Standard", Harbour6_1: "4", Harbour0_2: "ZZ9 9ZZ" };

const answersWith = (rules: readonly { ruleId: number }[]): Record<string, FetchHandler> => ({
  ...schemeAnswers(),
  "GET /rules/": () => json(200, rules),
  ...Object.fromEntries(rules.map((one) => [`GET /rules/${one.ruleId}`, () => json(200, one)])),
  ...Object.fromEntries(INSURERS.map((one) => [`GET /insurers/${one.insurerId}`, () => json(200, one)])),
  "GET /cases/caserecords/": () => json(200, page([record])),
  [`GET /cases/caserecords/${RECORD_ID}`]: () => json(200, record),
  [`GET /cases/caserecords/${RECORD_ID}/answers`]: () => json(200, Object.entries(ANSWERS).map(([questionName, value], index) => ({ questionId: index + 1, questionName, value, questionType: "Text" }))),
  [`GET /cases/caserecords/${RECORD_ID}/matrix`]: () => json(200, { caseRecordId: RECORD_ID, riskGroups: [{ riskGroupId: 1721, insurerId: ALDGATE, riskGroupName: "Main", isAddOn: false, paymentFlow: 0, questions: [], modifiers: [], commissions: [] }], commissions: [] }),
  [`GET /cases/caserecords/${RECORD_ID}/endorsements`]: () => json(200, page([])),
  [`GET /cases/caserecords/${RECORD_ID}/referrals`]: () => json(200, []),
  "GET /clients/5": () => json(200, { clientId: 5, clientRef: "CL-5", name: "Calloway Lettings Ltd", title: "", firstname: "", surname: "", badClient: false }),
  [`GET /cases/${CASE_ID}/history`]: () => json(200, page([])),
});

const open = async () => {
  await openScheme(SCHEME_NAME, SCHEME_ID);
  await press("Rules", within(screen.getByRole("region", { name: "Context" })));
  await proposal().findByRole("heading", { name: `Rules of ${SCHEME_NAME}: no proposal open` });
  await proposal().findByRole("tab", { name: "Test on a case" });
  await new Promise((resolve) => setTimeout(resolve, 800));
};
const openTab = (name: RegExp) => async () => {
  (await proposal().findByRole("tab", { name })).click();
};
const search = async () => {
  await type("Search the rules", SUM, proposal());
  await new Promise((resolve) => setTimeout(resolve, 400));
  proposal().getAllByRole("button", { name: /48213/ })[0].click();
};
const byInsurer = async () => {
  await press("Insurer", within(await proposal().findByRole("group", { name: "Group by" })));
  await press("Both", within(await proposal().findByRole("group", { name: "Show" })));
};
const readCase = async () => {
  await openTab(/^Test on a case/)();
  await type("Case id", String(CASE_ID), proposal());
  proposal().getByLabelText("Case id").closest("form")!.requestSubmit();
  await proposal().findByRole("group", { name: "Test inputs" });
};
const run = async () => {
  await press("Run the test", proposal());
  await new Promise((resolve) => setTimeout(resolve, 400));
};
const offRule = async () => {
  const group = within(await proposal().findByRole("group", { name: "Also include" }));
  group.getByRole("switch", { name: "One rule you choose" }).click();
  await type("Rule id to include", "48377", group);
  await press("Include the rule", group);
};

const answers = answersWith(RULES);
const board = { environment: "dev" as const, at: "2026-11-25T11:16:00Z", answers };
export const RULES_BOARDS: Record<string, BoardState> = {
  R01: { ...board, steps: [open] },
  R02: { ...board, steps: [open, search] },
  R03: { ...board, steps: [open, openTab(/^Warnings/)] },
  R04: { ...board, steps: [open, byInsurer] },
  R05: { ...board, answers: answersWith([...RULES, AGENT]), steps: [open, readCase, run] },
  R06: { ...board, steps: [open, readCase, run] },
  // The dark theme of the warnings, which have no dark artboard.
  R03Dark: { ...board, like: "R03", theme: "dark", steps: [open, openTab(/^Warnings/)] },
  R07: { ...board, steps: [open, readCase, offRule, run] },
  R08: { ...board, environment: "live", steps: [open] },
  R09a: { ...board, steps: [open, search] },
  R09b: { ...board, steps: [open, readCase, run] },
  R10a: { ...board, steps: [open, search] },
  R10b: { ...board, steps: [open, readCase, run] },
};
