import { fireEvent } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import E4_SPEC from "../../eval/e4/specification.txt?raw";
import { addColumns, addPage, addQuestion, addTable, planReply, questionsReply, sectionReply, startsReply, type ActBody, type SectionReplyJson } from "../spec-build";
import type { BoardState } from "./board";
import { press, proposal, tick } from "./steps";

// The build of a specification. The specification is made up, with the names of the pages of A03 and A04.

const SPEC = [
  "1. Proposer details\nAsk the name of the proposer. Ask for the type of the proposer: Company, Partnership, or Person.\n",
  "2. Business description\nAsk the person to describe the business. Ask for the year the business was established.\n",
  "3. Property damage\nAsk each property: its address and its use. Refer a property over 100 years old.\n",
  "4. Heating\nFor each property, ask the type of heating.\n",
  "5. Employers' liability\nCapture the annual wage roll. Ask if the business uses manual staff.\n",
  "6. Claims history\nAsk for each claim in the last 5 years: the date and the amount.\n",
  "7. Declarations\nAsk the proposer to confirm the declaration.\n",
  "8. Rates\nThe rates are in Appendix D.\n",
].join("");

const PLAN = {
  pages: [
    { title: "Client Details", sectionIds: ["section-1", "section-2"] },
    { title: "Property damage", sectionIds: ["section-3", "section-4"] },
    { title: "Liability", sectionIds: ["section-5", "section-6"] },
    { title: "Declarations", sectionIds: ["section-7"] },
  ],
  notUsed: [{ sectionId: "section-8", reason: "It asks no question." }],
};

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

const REPLIES: Record<string, SectionReplyJson> = {
  "1. Proposer details": { operations: [addQuestion("Page1", "TradingName", { text: "Name of the proposer", required: true }), addQuestion("Page1", "ProposerType", { text: "Type of the proposer", controlType: "DropDown", options: options("Company", "Partnership", "Person") })], notBuilt: null },
  "2. Business description": { operations: [addQuestion("Page1", "BusinessDescription", { text: "Describe the business" }), addQuestion("Page1", "YearEstablished", { text: "Year the business was established" })], notBuilt: null },
  "3. Property damage": { operations: [addPage("PageProperty", "Property damage"), addTable("PageProperty", "Premises", ["Street", "Use"], { rowLimit: 25, text: "Properties" })], notBuilt: "The referral is a rule." },
  "4. Heating": { operations: [addColumns("Premises", "Heating")], notBuilt: null },
  "5. Employers' liability": { operations: [addPage("PageLiability", "Liability"), addQuestion("PageLiability", "WageRoll", { text: "Annual wage roll" }), addQuestion("PageLiability", "ManualStaff", { text: "Does the business use manual staff?", controlType: "YesNo" })], notBuilt: null },
  "6. Claims history": { operations: [addTable("PageLiability", "PastClaims", ["ClaimDate", "ClaimAmount"], { text: "Claims in the last 5 years" })], notBuilt: null },
  "7. Declarations": { operations: [addPage("PageDeclarations", "Declarations"), addQuestion("PageDeclarations", "Declaration", { text: "I confirm the declaration" })], notBuilt: null },
};

const never = () => new Promise<Response>(() => {});

type Answers = { hold?: string[]; fail?: string[]; plan?: typeof PLAN; section?: (title: string) => SectionReplyJson | undefined };

function act({ hold = [], fail = [], plan: pages = PLAN, section = (title) => REPLIES[title] }: Answers = {}): FetchHandler {
  return (_url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody;
    if (body.task === "build-sections") return startsReply(null);
    if (body.task === "build-checklist") return questionsReply([]);
    if (body.task === "build-plan") return planReply(pages);
    if (body.task === "build-correct") return sectionReply({ questions: [], remove: [], operations: [], conditions: [], reasons: [] });
    if (body.task === "build-suggest") return sectionReply({ suggestions: [], notes: [] });
    if (body.task !== "build-page") return json(400, { error: "bad_request" });
    if (hold.includes(body.section.title)) return never();
    if (fail.includes(body.section.title)) return json(502, { error: "failed", message: "The model call failed." });
    return sectionReply(section(body.section.title)!);
  };
}

const open = async () => {
  await press(/^Build from a source/);
  await proposal().findByRole("group", { name: "Source file drop" });
};
const dropOf = (text: string) => async () => {
  fireEvent.change(proposal().getByLabelText("Source specification"), { target: { files: [new File([text], "made-up-specification-v4.txt", { type: "text/plain" })] } });
  await proposal().findByRole("button", { name: "Make the page plan" });
};
const drop = dropOf(SPEC);
const plan = async () => {
  await press("Make the page plan", proposal());
  await proposal().findByRole("button", { name: /^Confirm/ });
};
const build = (text: RegExp) => async () => {
  await press(/^Confirm/, proposal());
  await proposal().findAllByText(text);
  await new Promise((resolve) => setTimeout(resolve, 500));
};

// The person chooses an import with no rules and no ratings, so nothing blocks.
const withoutRules = async () => {
  for (const name of [/^Import with no rules/, /^Import with no ratings/]) fireEvent.click(proposal().getByRole("checkbox", { name }));
  await proposal().findByRole("heading", { level: 1, name: /ready to import/ });
};
// The text of a section in Context, beside its result.
const showText = (title: string) => async () => press(`Open the text of ${title}`, proposal());

// 44 pages with one section each.
const SUBJECTS = Array.from({ length: 44 }, (_one, index) => `Subject ${index + 1}`);
const LONG_SPEC = SUBJECTS.map((name, index) => `${index + 1}. ${name}\nAsk for the value and the date of ${name.toLowerCase()}.\n`).join("");
const LONG_PLAN = { pages: SUBJECTS.map((name, index) => ({ title: `Page of ${name.toLowerCase()}`, sectionIds: [`section-${index + 1}`] })), notUsed: [] };
const longSection = (title: string): SectionReplyJson => {
  const [number, name] = [title.split(".")[0], title.replace(/^\d+\. /, "")];
  const page = `PageOf${number}`;
  return { operations: [addPage(page, `Page of ${name.toLowerCase()}`), addQuestion(page, `Value${number}`, { text: `Value of ${name.toLowerCase()}` }), addQuestion(page, `Date${number}`, { text: `Date of ${name.toLowerCase()}` })], notBuilt: null };
};
const long = act({ plan: LONG_PLAN, section: longSection, fail: ["7. Subject 7"] });

const FULL = (title: string): SectionReplyJson | undefined => ({ ...REPLIES[title]!, notBuilt: null });
// The Declarations page of the plan gets no question, because its section puts it on another page.
const ELSEWHERE = (title: string): SectionReplyJson | undefined => (title === "7. Declarations" ? { operations: [addQuestion("Page1", "Declaration", { text: "I confirm the declaration" })], notBuilt: null } : FULL(title));
const board = { environment: "dev" as const, at: "2026-11-25T09:52:00Z" };
const compareOne = async () => {
  await press(/^Client Details/, proposal());
  await tick(/^I have compared this page .*: Client Details$/, proposal());
};

export const BUILD_BOARDS: Record<string, BoardState> = {
  A03Drop: { ...board, like: "A03", answers: { "POST /apps/assist/api/act": act() }, steps: [open] },
  // The plan of the whole scheme, before the first model call.
  A03Scheme: { ...board, like: "A03", answers: { "POST /apps/assist/api/act": act() }, steps: [open, dropOf(E4_SPEC)] },
  A03Plan: { ...board, like: "A03", answers: { "POST /apps/assist/api/act": act() }, steps: [open, drop, plan] },
  A03: { ...board, answers: { "POST /apps/assist/api/act": act({ hold: ["6. Claims history", "7. Declarations"] }) }, steps: [open, drop, plan, build(/6 of 7/)] },
  A03Failed: { ...board, like: "A03", answers: { "POST /apps/assist/api/act": act({ fail: ["5. Employers' liability"] }) }, steps: [open, drop, plan, build(/The build ended|not complete/)] },
  A04: { ...board, answers: { "POST /apps/assist/api/act": act() }, steps: [open, drop, plan, build(/The build ended/)] },
  A13a: { ...board, answers: { "POST /apps/assist/api/act": act({ hold: ["6. Claims history", "7. Declarations"] }) }, steps: [open, drop, plan, build(/6 of 7/)] },
  // Slice 19 Task 16: the states of the build in both themes, and a build with 44 pages.
  A03PlanDark: { ...board, like: "A03", theme: "dark", answers: { "POST /apps/assist/api/act": act() }, steps: [open, drop, plan] },
  A03Dark: { ...board, like: "A03", theme: "dark", answers: { "POST /apps/assist/api/act": act({ hold: ["6. Claims history", "7. Declarations"] }) }, steps: [open, drop, plan, build(/6 of 7/)] },
  A03FailedDark: { ...board, like: "A03", theme: "dark", answers: { "POST /apps/assist/api/act": act({ fail: ["5. Employers' liability"] }) }, steps: [open, drop, plan, build(/The build ended|not complete/)] },
  A03FailedLight: { ...board, like: "A03", theme: "light", answers: { "POST /apps/assist/api/act": act({ fail: ["5. Employers' liability"] }) }, steps: [open, drop, plan, build(/The build ended|not complete/), showText("5. Employers' liability")] },
  A04Ready: { ...board, like: "A04", theme: "light", answers: { "POST /apps/assist/api/act": act({ section: FULL }) }, steps: [open, drop, plan, build(/The build ended/), withoutRules] },
  A04ReadyDark: { ...board, like: "A04", theme: "dark", answers: { "POST /apps/assist/api/act": act({ section: FULL }) }, steps: [open, drop, plan, build(/The build ended/), withoutRules] },
  // The person compared one page, and not the other ones.
  A04Compared: { ...board, like: "A04", theme: "light", answers: { "POST /apps/assist/api/act": act({ section: FULL }) }, steps: [open, drop, plan, build(/The build ended/), withoutRules, compareOne] },
  A03Stopped: { ...board, like: "A03", theme: "light", answers: { "POST /apps/assist/api/act": act({ hold: ["6. Claims history", "7. Declarations"] }) }, steps: [open, drop, plan, build(/6 of 7/), async () => press("Stop build", proposal())] },
  A04NoQuestion: { ...board, like: "A04", theme: "light", answers: { "POST /apps/assist/api/act": act({ section: ELSEWHERE }) }, steps: [open, drop, plan, build(/The build ended/), withoutRules] },
  A04Long: { ...board, like: "A04", answers: { "POST /apps/assist/api/act": long }, steps: [open, dropOf(LONG_SPEC), plan, build(/The build ended/)] },
};
