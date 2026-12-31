import { canBuildText, cannotBuildText } from "../../change/can-build";
import { counted } from "../index-text";
import { needsQuestion, wordsOfPerson } from "../said";
import { sourceText } from "../source-text";
import { readArgs, type ChatState, type ChatTool } from "../tool";
import { needsScheme, onOpenScheme, refused } from "./common";
import { yesBeside } from "./propose-case";
import { shownResult, viewBlocked } from "./views";

// The tool that starts a scheme edit (slice 13 Task 16). The page calls the same loop as before the chat, and the loop stops at the
// proposal. Only the Confirm button of the person writes.

const NOT_AGAIN = "Do not call the tool again for this message. Tell the person the reason. The person can ask you to try again.";

const FROM_ISSUE = { path: "$.from", message: "expected a text that is not blank" };
// The most names of lost changes in a result.
const MAX_LOST = 20;

const QUESTION = {
  none: {
    reason: "Your reply directly before the last message of the person asks no question. Leave answersQuestion out, and give the start of the request in from. If the last message is not clear, ask the person.",
    line: "Not done: your message answers no question of the chat.",
  },
  otherScheme: {
    reason: "Your question before the last message was about another scheme. The person opened this scheme after it. Do not use the answer here. Ask the person what to change in the open scheme.",
    line: "Not done: your message answers a question about another scheme.",
  },
  noStart: {
    reason: "The last message answers your question, so the request started in an earlier message. Call the tool again with answersQuestion true, and give the first words of that earlier message in from. If your question holds the full change, from is the message of the person that led to your question. If the last message is a full request of its own, set answersQuestion to false.",
    line: "Not done: the chat did not say where your request starts.",
  },
  forgotten: {
    reason: "Your reply before the last message asks a question. If the message answers the question, call the tool again with answersQuestion true, and give the start of the request in from. If the message is a request of its own, set answersQuestion to false. If it is not clear, ask the person.",
    line: "Not done: the chat did not say if your message answers its question.",
  },
} as const;

// A number from the model itself can be a wrong count.
const NOT_GIVEN: [string, string] = [
  "fromMessage takes only a number from a result of Assist in this conversation, and no result of Assist gave this number. Give the first words of the message where the request starts in from.",
  "Not done: the chat named the number of a message that Assist did not give.",
];

// The scheme edit does not get the open proposal. When code does not know its messages, the model must name them.
const openProposal = (draft: number): [string, string] => [
  `Proposal ${draft} is open, and you gave no start. The new proposal takes its place, so it must have all of the changes. Give the first words of the message that asked for proposal ${draft} in from. If that message is not in this conversation, give the first words of the last message.`,
  `Not done: the chat did not say if your message adds to proposal ${draft}.`,
];

// The tool line with this text has the button that opens the Saved version (ui/chat/ToolLine.tsx).
export const PUBLISHED_OPEN = "The Published version is open. To make a change, the person must open the Saved version.";

function proposeBlocked(state: ChatState): string {
  const reason = needsScheme(state);
  if (reason !== "") return reason;
  if (state.scheme?.version === "published") return PUBLISHED_OPEN;
  if (state.proposed !== undefined) return `Proposal ${state.proposed} is already open for this message. Wait for the next message of the person.`;
  return yesBeside(state) || viewBlocked(state);
}

type Args = { from?: string; fromMessage?: number; answersQuestion?: boolean };

// What occurs to the changes after the open one (holdDecision and runDecision in jobs/scheme/change-order.ts). The page drops them when the open one
// cannot be written. The open change can be a later one, because the page goes past a change that needs no save.
const LATER_WAIT = "The page lists each change. The next change shows after the save of this one passes. If the save fails, the later changes do not run.";
const LATER_LOST = "The page lists each change. The later changes do not run after this one, so the person must ask for them again.";

export const proposeScheme: ChatTool<Args> = {
  name: "propose_scheme_change",
  class: "propose",
  source: "scheme",
  description: [
    `Open a proposal for a change of the open scheme. It can ${canBuildText()}. It cannot build ${cannotBuildText()}.`,
    "Assist sends the words of the person, and not your words. With no argument, it sends the last message of the person. When the request started in an earlier message, give the first words of that message in from, exactly as the person wrote them. Assist then sends each message of the person from that one to the last.",
    "The scheme edit sees more than you: the data lookups of the account, and the insurers of the scheme and of the account. If the person names a lookup or an insurer that you cannot find, call the tool, and do not ask first. If the person names none, ask.",
    "In place of from, fromMessage takes the number of a message that a result of Assist gives. Do not count the messages yourself.",
    "While a proposal is open, the new proposal takes its place and has all of the changes. So Assist also sends each message of the open proposal, and you do not need from. After a proposal is saved, not-saved, or closed, leave both out, because the last message is a new request. Give from only when nobody can understand the last message without the earlier one, such as \"you missed two of them\".",
    "If you suggested a detail, the person must say it or choose it first. When the last message answers a question of your reply directly before it, such as \"1\", \"the first one\", or \"yes\", set answersQuestion to true, and give the start of the request in from. Assist then sends that reply too, as the question that the person answered.",
    "Call it one time for a request, also when the request has a part that Assist cannot build. It writes nothing.",
  ].join(" "),
  help: "Opens a proposal for a change of the open scheme, from your words. It writes nothing.",
  schema: {
    type: "object",
    properties: {
      from: { type: "string", description: "The first words of the message of the person where the request starts. Leave it out when the last message says it all and no proposal is open." },
      fromMessage: { type: "integer", minimum: 1, description: "The number of that message, only when a result of Assist gives it. Do not give from too." },
      answersQuestion: { type: "boolean", description: "True when the last message answers a question of your reply directly before it. False when it is a request of its own. Give it each time your reply directly before asks a question." },
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["from", "fromMessage", "answersQuestion"]);
    if (!read.ok) return read;
    const { from, fromMessage, answersQuestion } = read.fields;
    if (answersQuestion !== undefined && typeof answersQuestion !== "boolean") return { ok: false, issues: [{ path: "$.answersQuestion", message: "expected true or false" }] };
    const answers = answersQuestion === undefined ? {} : { answersQuestion };
    if (fromMessage !== undefined) {
      if (typeof fromMessage !== "number" || !Number.isInteger(fromMessage) || fromMessage < 1 || from !== undefined) return { ok: false, issues: [{ path: "$.fromMessage", message: "expected a message number from 1, and no from" }] };
      return { ok: true, args: { fromMessage, ...answers } };
    }
    if (from === undefined) return { ok: true, args: answers };
    if (typeof from !== "string" || from.trim() === "") return { ok: false, issues: [FROM_ISSUE] };
    return { ok: true, args: { from, ...answers } };
  },
  blocked: proposeBlocked,
  run: onOpenScheme("Assist could not make a proposal.", async ({ from, fromMessage, answersQuestion }, { environment, scheme, said = [], saidFrom = 0, replied, draft, proposals = [] }, { views }) => {
    // A question mark is the sign of a question that code can check.
    const answered = answersQuestion ? replied : undefined;
    // The question belongs to the scheme of the message before it.
    const isElsewhere = replied !== undefined && saidFrom > said.length - 2;
    const isAnswer = answersQuestion === true || needsQuestion(said.at(-1) ?? "", replied, false);
    if (isElsewhere && isAnswer) return refused(QUESTION.otherScheme.reason, QUESTION.otherScheme.line);
    if (answersQuestion && !answered?.includes("?")) return refused(QUESTION.none.reason, QUESTION.none.line);
    // The new proposal takes the place of the open one, so it needs each message of it. Code decides this, and not the model.
    const open = proposals.find(({ number }) => number === draft);
    const isNamed = from !== undefined || fromMessage !== undefined;
    if (open?.message === undefined && fromMessage !== undefined && !proposals.some(({ message }) => message === fromMessage)) return refused(...NOT_GIVEN);
    const named = wordsOfPerson(said, { from, message: fromMessage, answers: answersQuestion, first: saidFrom });
    const ofOpen = open?.message === undefined ? undefined : wordsOfPerson(said, { message: open.message, answers: answersQuestion, first: saidFrom });
    // A start before the open proposal stays. A later one, and one that code cannot use, gives way.
    const found = ofOpen && !(ofOpen.ok && named.ok && named.words.length > ofOpen.words.length) ? ofOpen : named;
    if ((isNamed || ofOpen) && !found.ok) return refused(found.reason, found.line);
    // A start that is the last message itself is no earlier start, so the answer would go with no word of the request.
    if (needsQuestion(said.at(-1) ?? "", replied, answersQuestion, found.ok && found.words.length > 1)) return refused(QUESTION.forgotten.reason, QUESTION.forgotten.line);
    // An answer alone is no request, and it always has an earlier message.
    if (answersQuestion && found.ok && found.words.length === 1 && (isNamed || draft === undefined)) return refused(QUESTION.noStart.reason, QUESTION.noStart.line);
    if (draft !== undefined && !isNamed && !ofOpen) return refused(...openProposal(draft));
    if (!found.ok) return refused(found.reason, found.line);
    const { words } = found;
    const result = shownResult(await views.proposeScheme(words, answered), ({ proposal, n, changes, blocked, canConfirm, notNamed = [], decidesNotes }) => {
      const lost = (open?.changes ?? []).filter((name) => !changes.includes(name));
      // The names of changes and pages are texts of the record, so they go in data. A note has only fixed texts and numbers.
      const waits = changes.length > 1 && !blocked && canConfirm;
      const notes = [
        // First, because replies said that one Confirm writes each change.
        ...(waits ? [`Proposal ${proposal} is for change ${n} of a request with ${changes.length} changes. One Confirm never writes more than one change. Each change that needs a save has its own Confirm. Tell the person this. The proposal is open beside the chat. Nothing is written.`] : [`Proposal ${proposal} is open beside the chat, with ${counted(changes.length, "change")}. Nothing is written. Only the person's Confirm writes.`]),
        `Compare changes with the request. Name each part of the request that the proposal does not have. Assist cannot build ${cannotBuildText()} from words.`,
        ...(n < changes.length ? [waits ? LATER_WAIT : LATER_LOST] : []),
        ...(blocked ? ["The proposal has an issue that blocks Confirm. The page shows the issue, so ask the person to read it."] : []),
        ...(canConfirm ? [] : ["The proposal has no Confirm in this session."]),
        ...(decidesNotes ? ["The person must decide about the notes of the scheme before Confirm. The page shows the notes and the choice above Confirm. You cannot decide it for the person."] : []),
        ...(draft === undefined ? [] : [`Proposal ${draft} is another proposal. It is still in "This session". The person can select it there.`]),
        ...(lost.length === 0 ? [] : [`This proposal does not have ${counted(lost.length, "change")} of proposal ${draft}. lostChanges names ${lost.length > MAX_LOST ? `the first ${MAX_LOST}` : "each one"}. Tell the person that these are not in proposal ${proposal}.`]),
        ...(notNamed.length === 0 ? [] : ["The words of the person do not name each page in pagesNotNamed, and the proposal puts a new question on it. Tell the person which page the proposal uses. If the person named another page, say that this scheme does not have it."]),
        // No words of the person here: with "Hide personal data", a cut name would go to the model.
        `When a later message of the person asks for more while this proposal is open, call the tool with fromMessage ${said.length - words.length + 1}. It is the number of a message, not of the proposal. Do not call the tool again for this message.`,
      ];
      return {
        state: "done",
        text: sourceText({ source: "the proposal of the page", environment, scheme, note: notes.join(" "), data: { proposal, changes, ...(lost.length === 0 ? {} : { lostChanges: lost.slice(0, MAX_LOST) }), ...(notNamed.length === 0 ? {} : { pagesNotNamed: notNamed }) } }),
        line: `Proposal ${proposal} is open, from ${words.length === 1 ? "your message" : `${words.length} of your messages`}${lost.length === 0 ? "" : `. It does not have ${counted(lost.length, "change")} of proposal ${draft}`}`,
      };
    });
    return result.state === "failed" ? { ...result, text: `${result.text} ${NOT_AGAIN}` } : result;
  }),
};
