import validRaw from "./fixtures/question-sets/valid.json?raw";
import type { ChatPorts, ChatReads, ChatState, ChatViews, SchemeRules, ToolCall } from "../src/domain/chat/tool";
import { buildNameIndex } from "../src/domain/question-set/names";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import { parseRules } from "../src/domain/rules/parse";

// The doubles of the chat reads for the tool tests (slice 13 Task 13). All names and values are made up.

export const OPEN: ChatState = { environment: "dev", scheme: { schemeId: 40001, name: "Synthetic homes", version: "saved" }, openId: 1 };

const absent = async () => ({ ok: false, kind: "not-in-this-test" }) as const;

// Every read fails, so that a test gives each read that its tool needs.
export const NO_READS: ChatReads = {
  findSchemes: absent,
  getScheme: absent,
  getQuestionSet: absent,
  loadRules: absent,
  listEndorsements: absent,
  listLookups: absent,
  getLookupRows: absent,
  listRatings: absent,
  getRating: absent,
  listInsurers: absent,
  listRiskGroups: absent,
  loadNotes: absent,
};

// The page opens each scheme, and refuses each other view action. A test gives the views that its tool needs.
const noView = async () => ({ ok: false, refused: "Not in this test." }) as const;
export const NO_VIEWS: ChatViews = { openScheme: async () => true, showRules: noView, testRules: noView, compareVersions: noView, listCases: noView, searchClients: noView, openCase: noView, openPanel: noView, proposeScheme: noView, openReport: noView, openFeedback: noView, proposeStatus: noView, mapSubmission: noView, proposeQuote: noView, openNote: noView };

export function portsWith(reads: Partial<ChatReads>): ChatPorts {
  // A tag strip that is enough for the made-up texts. The page uses plainText of src/ui.
  return { reads: { ...NO_READS, ...reads }, views: NO_VIEWS, plainText: (html) => html.replace(/<[^>]*>/g, "").trim(), work: { now: () => 0, pause: async () => undefined, stopped: () => false, today: () => "2026-12-24" }, log: () => ({ lines: [], dropped: 0 }) };
}

export const answers = <T>(data: T) => async () => ({ ok: true, data }) as const;
export const fails = (kind: string, status?: number) => async () => (status === undefined ? ({ ok: false, kind } as const) : ({ ok: false, kind, status } as const));

export const validSet = (): unknown => JSON.parse(validRaw) as unknown;

const parsedSet = parseQuestionSet(validSet());
if (!parsedSet.ok) throw new Error("The fixture does not parse.");
const NAMES = buildNameIndex(parsedSet.set);

let nextId = 1;
const parametersOf = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => ({ parameterValueId: nextId++, name, value }));

// A rule in the form of GET /rules.
export function rawRule(
  ruleId: number,
  conditions: { type: string | null; values?: Record<string, string>; operator?: string; testValue?: string | null }[],
  actions: { type: string | null; values?: Record<string, string> }[],
  over: Record<string, unknown> = {},
) {
  return {
    ruleId,
    schemeId: 40001,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 300,
    conditions: conditions.map(({ type, values = {}, operator = "Equal_To", testValue = "Yes" }) => ({
      conditionId: nextId++, conditionTypeId: 902, conditionTypeName: type, operator, testValue, parameters: parametersOf(values),
    })),
    actions: actions.map(({ type, values = {} }) => ({ actionId: nextId++, actionTypeId: 911, actionTypeName: type, parameters: parametersOf(values) })),
    ...over,
  };
}

// The rule of the acceptance criterion.
export const THATCH = rawRule(
  5010,
  [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: "Thatched" }],
  [{ type: "Refer", values: { AuthLevel: "2", Reason: "Made-up reason: roof construction" } }],
);

// The rules as the page gives them to a tool.
export function rulesOf(raw: unknown[], over: Partial<SchemeRules> = {}): SchemeRules {
  const { rules, problems } = parseRules(raw);
  return {
    total: raw.length,
    rules,
    problems,
    insurerNames: new Map([[41, "Synthetic Mutual"]]),
    questionTexts: new Map([["RoofType", "What is the roof made of?"]]),
    checkSources: { library: [], templates: [], insurerIds: [41], nameIndex: NAMES, liveRules: null, rulesNotRead: problems.length },
    notRead: [],
    ...over,
  };
}

export const callFor = (name: string, args: unknown): ToolCall => ({ id: "call-1", name, arguments: JSON.stringify(args) });

// The JSON between the marks of a source text, and the text before it.
export function dataOf<T>(text: string): T {
  return JSON.parse(text.split("<source-data>\n")[1].split("\n</source-data>")[0]) as T;
}
export const noteOf = (text: string): string => text.split("<source-data>")[0];
