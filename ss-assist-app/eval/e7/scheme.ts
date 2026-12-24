import type { ChatPorts, ChatState } from "../../src/domain/chat/tool";
import { answers, portsWith, rawRule, rulesOf, validSet } from "../../test/chat-reads";

// The made-up scheme of E7 (slice 13 Task 18). It has the size of a large real scheme, so that no first read of the rules
// or the endorsements gives the whole list. All names, numbers, and wordings are made up.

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

export function ports(): ChatPorts {
  const names = new Map(INSURERS.map(({ insurerId, name }) => [insurerId, name]));
  const rules = rulesOf(RULES, { insurerNames: names });
  return portsWith({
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
}
