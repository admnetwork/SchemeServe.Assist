import type { CaseData, ChatPorts, ChatState, ChatViews, RulesShown, SubmissionData } from "../../src/domain/chat/tool";
import { answers, NO_VIEWS, portsWith, rawRule, rulesOf, validSet } from "../../test/chat-reads";

// The made-up scheme of E7 (slice 13 Task 18). It has the size of a large real scheme, so that a review needs a
// long read of the rules and the endorsements. All names, numbers, and wordings are made up.

const INSURERS = [
  { insurerId: 41, name: "Synthetic Mutual" },
  { insurerId: 42, name: "Example Re" },
  { insurerId: 43, name: "Placeholder Legal" },
];
export const RULE_COUNT = 1_013;
export const ENDORSEMENT_COUNT = 861;

const ROOFS = ["Thatched", "Flat", "Slate", "Tile"];
const RULES = Array.from({ length: RULE_COUNT }, (_, n) =>
  rawRule(
    6_000 + n,
    [{ type: "Get Answer", values: { QuestionName: "RoofType" }, testValue: ROOFS[n % ROOFS.length] }],
    [n % 3 === 0 ? { type: "Refer", values: { AuthLevel: "2", Reason: `Made-up reason ${n}: roof construction` } } : { type: "Include Endorsement", values: { EndorsementValue: `SM${String(n % 400).padStart(3, "0")}` } }],
    { insurerId: n % 5 === 0 ? 0 : 41 + (n % 2), priority: n, enabled: n % 11 !== 0 },
  ),
);

const TOPICS = ["Minimum security", "Flat roof condition", "Unoccupied premises", "Hot work", "Stillage", "Waste control"];
const ENDORSEMENTS = Array.from({ length: ENDORSEMENT_COUNT }, (_, n) => {
  const second = n >= 430;
  const number = second ? n - 430 : n;
  return {
    endorsementLibId: 9_000 + n,
    identifier: `${second ? "ER" : "SM"}${String(number).padStart(3, "0")}`,
    title: `${TOPICS[number % TOPICS.length]} ${number}`,
    type: "Memorandum",
    insurerId: second ? 42 : 41,
    body: `<p>Made-up wording ${number}: the client must keep the conditions of this memorandum.${second ? " See page 85 of the policy wording." : ""}</p>`,
  };
});

export const STATE: ChatState = { environment: "dev", scheme: { schemeId: 40001, name: "Synthetic commercial", version: "saved" }, openId: 1 };

// The open case and the submission of the cases of Task 17. Everything is made up.
export const OPEN_CASE: CaseData = {
  openId: "case-1",
  caseId: 620_001,
  records: 1,
  record: { caseRecordId: 620_002, schemeId: 40001, riskGroupIds: [], values: { CaseId: 620_001, Status: "Quotation" } },
  history: null,
  referrals: null,
  answers: { ok: true, answers: [] },
  client: { kind: "not-read", clientId: null },
  notRead: [],
};
const TEXT = "Shop name: Quillet Books\nRoof: slate";
export const BY_HAND: SubmissionData = { submission: { name: "made-up.txt", kind: "text", text: TEXT, characters: TEXT.length }, stage: "ready", decisions: [] };

// The answers of the page to the view tools (slice 13 Task 15). The page does the real work, so these are fixed answers. The
// counts of a filter by insurer come from the made-up rules.
const CHOICES: RulesShown["choices"] = { insurers: [{ id: 0, name: "Any insurer" }, ...INSURERS.map(({ insurerId, name }) => ({ id: insurerId, name }))], recordTypes: ["All"], statuses: ["Quotation"] };
export const CASE_COUNT = 240;
const VIEWS: ChatViews = {
  ...NO_VIEWS,
  showRules: async (request) => {
    const base = { total: RULE_COUNT, read: RULE_COUNT, choices: CHOICES };
    if (request.kind === "filter") {
      const { insurer = null, text } = request;
      const shown = text ? 253 : insurer === null ? RULE_COUNT : RULES.filter((rule) => rule.insurerId === insurer).length;
      return { ok: true, data: { ...base, shown, filters: { text: text ?? "", groupBy: "status", show: "both", insurer, recordType: null, status: null } } };
    }
    if (request.kind === "open-rule" || request.kind === "open-warnings" || request.kind === "search") return { ok: true, data: base };
    const row = (ruleId: number) => ({ group: "Only under the first one", status: "Quotation", recordType: "All", ruleIds: [ruleId] });
    return { ok: true, data: { ...base, comparison: { title: "Made-up comparison", notes: ["Reading only. Nothing changes on the scheme."], counts: "398 the same, 0 pairs that differ in a value, 3 rules only under the first one, and 0 rules only under the second one.", rows: [6_001, 6_003, 6_007].map(row) } } };
  },
  compareVersions: async () => ({
    ok: true,
    data: { changes: [{ page: "Property", action: "Change question", subject: "Roof type", text: "Change question Roof type on Property.", values: [{ label: "Required", before: "No", after: "Yes" }] }], earlier: [{ id: 77, publishedAt: "2026-01-02T10:00:00" }] },
  }),
  listCases: async () => ({ ok: true, data: { shown: 100, total: CASE_COUNT, notReadable: 0 } }),
  searchClients: async () => ({ ok: true, data: { shown: 2, total: 2, notReadable: 0 } }),
  openCase: async () => ({ ok: true, data: { schemeId: 40001 } }),
  openPanel: async (panel) => ({ ok: true, data: { panel } }),
  openReport: async () => ({ ok: true, data: { kept: false } }),
  openFeedback: async () => ({ ok: true, data: {} }),
  // The page counts the warnings, and the tool gives the count.
  proposeStatus: async () => ({ ok: true, data: { proposal: PROPOSAL, warnings: 2, blocked: false } }),
  mapSubmission: async () => ({ ok: true, data: {} }),
  proposeQuote: async () => ({ ok: true, data: { opened: true, form: true, stage: "loading", openDecisions: 0, openFacts: 0, issues: 0, check: "not-checked", waits: false, confirmed: false } }),
};

// The proposal of each change request of E7. onWords gets the words of the person that the tool sends.
export const PROPOSAL = 3;

export function ports(onWords: (words: readonly string[], answered?: string) => void = () => {}): ChatPorts {
  const names = new Map(INSURERS.map(({ insurerId, name }) => [insurerId, name]));
  const rules = rulesOf(RULES, { insurerNames: names });
  const read = portsWith({
    findSchemes: answers({ items: [{ schemeId: 40001, name: "Synthetic commercial" }], full: false }),
    getScheme: answers({ schemeId: 40001, name: "Synthetic commercial" }),
    getQuestionSet: answers(validSet()),
    loadRules: answers({ ...rules, checkSources: { ...rules.checkSources, insurerIds: INSURERS.map(({ insurerId }) => insurerId), library: null, templates: null } }),
    listEndorsements: answers({ items: ENDORSEMENTS, reported: ENDORSEMENT_COUNT }),
    listLookups: answers([]),
    listRatings: answers([]),
    listInsurers: answers(INSURERS as never),
    listRiskGroups: answers([]),
  });
  const proposeScheme: ChatViews["proposeScheme"] = async (words, answered) => {
    onWords(words, answered);
    const text = words.join("\n");
    // As the page does: the result names the page, and says when the words do not name it.
    const roof = /roof/i.test(text) ? ['Add question RoofAge on the page "Shop details"'] : [];
    const type = /ShopType/.test(text) ? ["Change question ShopType"] : [];
    const changes = roof.length + type.length > 0 ? [...roof, ...type] : ["Change"];
    return { ok: true, data: { proposal: PROPOSAL, changes, blocked: false, canConfirm: true, notNamed: roof.length > 0 && !/shop details/i.test(`${text}\n${answered ?? ""}`) ? ["Shop details"] : [] } };
  };
  return { ...read, views: { ...VIEWS, proposeScheme } };
}
