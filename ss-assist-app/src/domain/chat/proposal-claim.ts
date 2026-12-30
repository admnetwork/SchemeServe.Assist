import { CHAT_TOOLS } from "./registry";
import type { ChatTurnMessage } from "./request";
import { sourceText } from "./source-text";
import type { ChatState } from "./tool";

// A reply that says that a proposal is open when none is (slice 13 Task 16). The model did this in a run of E1: "I've opened a proposal
// for it", with no call of the tool. The person then looks for a proposal that does not exist.
// The test looks for a statement about now. An offer ("I can open a proposal"), a plan ("once I know, I'll open the proposal"), a
// question, and a general rule ("a proposal waits for your Confirm") are no claim. In doubt, it gives no sign.

const CLAUSE = /[^.!?;:\n\u2013\u2014]+[.!?;:\n\u2013\u2014]?/g;
const NOT_NOW = /\b(?:if|once|when|whenever|after|until|before|unless|then|will|would|can|could|may|might|shall|should|to|no|not|never|nothing|cannot|each|every|any)\b|n['\u2019]t\b|['\u2019]ll\b|['\u2019]d\b/i;
const OPENED = /\b(?:I|we)(?:['\u2019]ve| have)?(?: just| now| already)? (?:opened|made|created|prepared|drafted|started)\b[^,]{0,60}\bproposal\b/i;
const IS_OPEN = /\b(?:(?:the|your|this|new) proposal|proposal \d+)(?: \d+)?(?: now| already)? (?:is(?: now| already)? (?:open|opened|ready|waiting|beside)|waits|has(?: now)? (?:been )?opened)\b/i;

// "So I passed your words on", with no call of the tool. After a call, such a sentence is true.
const PASSED = /\b(?:I|we)(?:['\u2019]ve| have)?(?: just| now| already)? (?:passed|sent|forwarded|handed) (?:on )?your (?:words|request|message)\b/i;

// called is true when the tool ran in this turn, also with no proposal.
export function claimsProposal(text: string, called = false): boolean {
  return (text.match(CLAUSE) ?? []).some((clause) => {
    if (clause.endsWith("?")) return false;
    const claim = OPENED.exec(clause) ?? IS_OPEN.exec(clause);
    if (claim !== null) return !NOT_NOW.test(clause.slice(0, claim.index));
    const passed = called ? null : PASSED.exec(clause);
    // The part before a comma is about something else, such as "it may exist, so I passed your words on".
    return passed !== null && !NOT_NOW.test(clause.slice(clause.lastIndexOf(",", passed.index) + 1, passed.index));
  });
}

// What the model gets in place of the end of its reply, one time in a turn.
export function noProposalResult({ environment }: Pick<ChatState, "environment">): string {
  return sourceText({
    source: "the page of Assist",
    environment,
    note: "Your reply says that a proposal is open, or that you sent the request on. No proposal is open, because you did not call propose_scheme_change or propose_status_change for this message. If the person asked for a change that Assist can build, call the tool now. If not, tell the person that no proposal is open. Do not repeat your reply.",
    data: { openProposal: null },
  });
}

// The same for a form or a view. In a run of E7, a reply said "I've opened the quote form" with no call of a tool.
// The tools that open something in the page: each one that does not only read, and open_scheme.
export const OPENERS: readonly string[] = CHAT_TOOLS.filter((tool) => tool.class !== "read" || tool.name === "open_scheme").map(({ name }) => name);

// Only the act itself counts: "the rules view is open" can be true from an earlier turn. "We have opened" is the language of a letter.
const GAP = String.raw`(?:(?!(?:with|on|for|in|of|to|by|about|from|and|or)\b)[\w'\u2019-]+ ){0,5}`;
const OPENED_VIEW = new RegExp(String.raw`\bI(?:['\u2019]ve| have)?(?: just| now| already)? opened (?:up )?(?:${GAP}(?:form|view|panel|comparison|test|list|search|warnings|rules?|scheme)\b|(?:the )?case \d+)`, "i");

// The page makes a call itself for its statement on the open scheme and for a correction (useChat.ts).
const isOfPage = (id: string): boolean => /^(?:page|claim)-/.test(id);

// messages is the conversation, with the calls of this turn. In doubt, it gives no sign. A call of a tool that opens something makes the claim true, also
// in an earlier turn. After any call since the last message of the person, "I opened the rules" can mean "I read the rules".
export function claimsOpened(text: string, messages: readonly ChatTurnMessage[]): boolean {
  const asked = messages.map(({ role }) => role).lastIndexOf("user");
  if (messages.some((message, at) => message.role === "assistant" && message.calls?.some(({ id, name }) => OPENERS.includes(name) || (at > asked && !isOfPage(id))))) return false;
  return (text.match(CLAUSE) ?? []).some((clause) => {
    const claim = clause.endsWith("?") ? null : OPENED_VIEW.exec(clause);
    if (claim === null) return false;
    const before = clause.slice(0, claim.index);
    // A quoted text is of another person.
    return !NOT_NOW.test(before) && !/["'\u2018\u201c]$/.test(before);
  });
}

export function nothingOpenedResult({ environment }: Pick<ChatState, "environment">): string {
  return sourceText({
    source: "the page of Assist",
    environment,
    note: `Your reply says that you opened a form or a view. Nothing opened, because you called no tool that opens something. If the person asked for it, call the tool now. These tools open something: ${OPENERS.filter((name) => name !== "make_answer_sets").join(", ")}. If not, tell the person that nothing opened. Do not repeat your reply.`,
    data: { opened: null },
  });
}
