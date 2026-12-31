import { fakeFetch, json, type FakeFetch } from "./fake-fetch";
import { isOppositesCall, noOpposites } from "./rule-match";

// The replies of the act route for a specification build (slice 11 Task 22). All values are synthetic.

export const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

export const SPEC = [
  "1. Proposer\nAsk the name of the proposer.\n",
  "2. Premises\nAsk each property: its address and its use. Refer a property over 100 years old.\n",
  "3. Heating\nFor each property, ask the type of heating.\n",
  "4. Notes for the team\nNothing to ask here.\n",
].join("");

export const PLAN = {
  pages: [
    { title: "Client Details", sectionIds: ["section-1"] },
    { title: "Premises", sectionIds: ["section-2", "section-3"] },
  ],
  notUsed: [{ sectionId: "section-4", reason: "It asks no question." }],
};

export function item(formName: string, fields: object = {}) {
  return { formName, controlType: "Text", text: `Text of ${formName}`, required: false, options: [], ...FLAGS, ...fields };
}

export const addPage = (id: string, title: string) => ({ op: "add-page", page: { questionPageId: id, pageTitle: title, stubTitle: title, ...FLAGS } });
export const addQuestion = (page: string, formName: string, fields: object = {}) => ({ op: "add-question", page, question: item(formName, fields) });
export const addColumns = (formName: string, ...names: string[]) => ({ op: "add-columns", formName, columns: names.map((name) => item(name)) });
export function addTable(page: string, formName: string, columns: string[], fields: object = {}) {
  const { options: _options, ...own } = item(formName, { controlType: "MultiPage" });
  return { op: "add-table", page, question: { ...own, keyColumn: null, linkText: null, rowLimit: null, columns: columns.map((name) => item(name)), ...fields } };
}

export type SectionReplyJson = { operations: object[]; notBuilt: string | null };

// A good reply for each section of SPEC, by section title.
export const REPLIES: Record<string, SectionReplyJson> = {
  "1. Proposer": { operations: [addQuestion("Page1", "TradingName")], notBuilt: null },
  "2. Premises": { operations: [addPage("PagePremises", "Premises"), addTable("PagePremises", "Premises", ["Street", "Use"], { rowLimit: 25 })], notBuilt: "The referral is a rule." },
  "3. Heating": { operations: [addColumns("Premises", "Heating")], notBuilt: null },
};

export const planReply = (plan: unknown, issues: unknown[] = [], problems: unknown[] = []) => json(200, { plan, problems, model: "synth-model", durationMs: 1000, issues });
export const sectionReply = (reply: unknown, issues: unknown[] = []) => json(200, { reply, model: "synth-model", durationMs: 1000, issues });
// The reply of the call that finds the sections of a text with no heading.
export const startsReply = (starts: unknown, issues: unknown[] = []) => json(200, { starts, model: "synth-model", durationMs: 1000, issues });
// The reply of the call that lists the questions in the text of a section.
export const questionsReply = (questions: unknown, issues: unknown[] = []) => json(200, { questions, model: "synth-model", durationMs: 1000, issues });
export const modelFailure = (code?: number) => json(502, { error: "failed", message: "The model call failed.", ...(code === undefined ? {} : { code }) });

export type ActBody = { task: string; pageTitle: string; pageId: string | null; section: { title: string; text: string }; sections: { id: string; title: string }[]; pageTitles: string[] } & Record<string, unknown>;
type Answer = Response | Promise<Response>;

// A fake of the act route. The defaults give PLAN and REPLIES, a correction that changes nothing, no question in a text, and no suggestion.
const NO_CORRECTION = { questions: [], remove: [], operations: [], conditions: [], reasons: [] };
const NO_SUGGESTION = { suggestions: [], notes: [] };
type Answers = { divide?: (body: ActBody) => Answer; plan?: (body: ActBody) => Answer; section?: (body: ActBody) => Answer; correct?: (body: ActBody) => Answer; list?: (body: ActBody) => Answer; suggest?: (body: ActBody) => Answer; rules?: (body: ActBody) => Answer; opposites?: (body: ActBody) => Answer };
// No unit of the text has a rule.
const noRules = (body: ActBody) => sectionReply({ units: (body.units as { id: string }[]).map(({ id }) => ({ unitId: id, results: [] })) });
export function specAct({ plan = () => planReply(PLAN), section = (body) => sectionReply(REPLIES[body.section.title]), correct = () => sectionReply(NO_CORRECTION), suggest = () => sectionReply(NO_SUGGESTION), divide = () => startsReply(null), list = () => questionsReply([]), rules = noRules, opposites = (body) => sectionReply(noOpposites(body)) }: Answers = {}): FakeFetch & { bodies: (task: "build-plan" | "build-page" | "build-correct" | "build-suggest" | "build-sections" | "build-checklist" | "build-rules") => ActBody[] } {
  const api = fakeFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as ActBody;
    return isOppositesCall(body) ? opposites(body) : body.task === "build-rules" ? rules(body) : body.task === "build-sections" ? divide(body) : body.task === "build-checklist" ? list(body) : body.task === "build-plan" ? plan(body) : body.task === "build-correct" ? correct(body) : body.task === "build-suggest" ? suggest(body) : section(body);
  });
  return { ...api, bodies: (task) => api.calls.map(({ init }) => JSON.parse(String(init.body)) as ActBody).filter((body) => body.task === task) };
}
