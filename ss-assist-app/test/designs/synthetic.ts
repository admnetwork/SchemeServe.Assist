import { json, type FetchHandler } from "../fake-fetch";
import { rawRule } from "../chat-reads";
import { page as questionPage, q, setOf, show, rule, yesNo } from "../property-owners-set";
import type { BoardState } from "./board";
import { ACT, inLooks, never, openShops, settle, SHOPS_ID, shopsAnswers } from "./shops";
import { press, proposal, type } from "./steps";

// The panel "Make answer sets" (slice 19 Task 21): the form, the made-up sets, the check, and the presentation. Synthetic data only.

const QUESTION_SET_ID = 9;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const SET = {
  ...setOf([
    questionPage("Page1", [
      q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "When does the cover start?" }),
      q("ClaimsYN", "Radio", { required: true, options: yesNo(), text: "Were there claims in the last 5 years?" }),
      q("ClaimCount", "Number", { required: true, text: "How many claims?" }),
      q("BuildingSum", "Money", { required: true, text: "What is the sum insured of the building?" }),
      q("ListedYN", "Radio", { required: true, options: yesNo(), text: "Is the building listed?" }),
      q("Notes", "TextArea", { text: "Notes" }),
    ], [show("ClaimCount", rule("ClaimsYN", "EQUAL", "String", "Yes"))]),
  ]),
  questionSetId: QUESTION_SET_ID,
};
const formula = (FormulaOne: string) => [{ type: "Formula", values: { FormulaOne }, testValue: "true" }];
const RULES = [
  rawRule(3, formula("[BuildingSum_Value] > 98765432"), [{ type: "Refer", values: { Reason: "Made-up reason: the sum insured is high" } }]),
  rawRule(8, formula("[BuildingSum_Cover] > 10"), [{ type: "Set Fee", values: { QuestionName: "BuildingSum" } }]),
];
// This rule refers each case, so no set is clean.
const ALWAYS = [rawRule(4, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "Made-up reason" } }]), RULES[1]];

type Item = { id: string; label: string; values: string[] };
// The document says nothing on the claims, so the check of the text fails.
const writes: FetchHandler = (_url, init) => {
  const { items } = JSON.parse(String(init.body)) as { items: Item[] };
  return json(200, { blocks: [{ kind: "list", title: null, statements: items.filter(({ label }) => !/claims/i.test(label)).map(({ id, label, values }) => ({ text: `${label}: ${values.join(" ")}`, ids: [id] })) }], model: "synthetic", durationMs: 5, issues: [] });
};
const ids = { requestId: REQUEST_ID, schemeId: SHOPS_ID, questionSetId: QUESTION_SET_ID };
const base = {
  ...shopsAnswers({ set: SET, rules: RULES, notes: [] }),
  [ACT]: writes,
  [`GET /quote/schemes/${SHOPS_ID}:initialise`]: () => json(200, { ...ids, answers: [], quoteType: "First Premium", quoteStage: "Quote" }),
  // SchemeServe refuses one answer that Assist takes as valid.
  [`POST /quote/${REQUEST_ID}:validate-all`]: () => json(200, { ...ids, status: "Invalid", pages: {}, questions: { BuildingSum: { isVisible: true, isValid: false, validationError: "Made-up message: the sum insured is too high." } } }),
};
const noClean = { ...base, "GET /rules/": () => json(200, ALWAYS) };
const checkWaits = { ...base, [`POST /quote/${REQUEST_ID}:validate-all`]: never };
const notRead = { ...base, "GET /rules/": () => json(400, {}) };

const openPanel = async () => {
  await openShops();
  await press("Make answer sets");
};
const form = async () => {
  await proposal().findByLabelText("Outcome");
};
const wrongLine = async () => {
  await type("Answers to keep", "The claims are none", proposal());
  await press("Make", proposal());
  await proposal().findByRole("alert");
};
const make = (outcome: string, count: string) => async () => {
  await type("Outcome", outcome, proposal());
  await type("Count", count, proposal());
  await press("Make", proposal());
  await proposal().findByRole("button", { name: `Write the presentation of answer set ${count}` });
  await proposal().findByRole("heading", { name: "Check with SchemeServe" });
  await settle();
};
const makeRefer = make("refer", "2");
const makeClean = make("clean", "1");
const makeAgain = async () => {
  await press("Make", proposal());
  await settle();
};
const startCheck = () => press("Check 2 sets", proposal());
const check = async () => {
  await startCheck();
  await proposal().findByRole("list", { name: "Assist and SchemeServe disagree" });
};
const write = async () => {
  await press("Write the presentation of answer set 1", proposal());
  await proposal().findByRole("list", { name: "Answers that failed the check" });
  await press("Show the text", proposal());
};
const failed = async () => {
  await settle(2500);
};

export const SYNTHETIC_BOARDS: Record<string, BoardState> = {
  ...inLooks("SetsForm", { answers: base, steps: [openPanel, form] }, { narrow: true }),
  ...inLooks("SetsWrongLine", { answers: base, steps: [openPanel, form, wrongLine] }),
  ...inLooks("SetsMade", { answers: base, steps: [openPanel, form, makeRefer] }, { dark: true, narrow: true }),
  ...inLooks("SetsAgain", { answers: base, steps: [openPanel, form, makeRefer, makeAgain] }),
  ...inLooks("SetsBlocked", { answers: noClean, steps: [openPanel, form, makeClean] }),
  ...inLooks("SetsChecking", { answers: checkWaits, steps: [openPanel, form, makeRefer, startCheck] }),
  ...inLooks("SetsChecked", { answers: base, steps: [openPanel, form, makeRefer, check] }),
  ...inLooks("SetsPresentation", { answers: base, steps: [openPanel, form, makeRefer, write] }),
  ...inLooks("SetsNotRead", { answers: notRead, steps: [openPanel, failed] }),
};
