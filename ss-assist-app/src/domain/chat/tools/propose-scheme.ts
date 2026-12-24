import { canBuildText, cannotBuildText } from "../../change/can-build";
import { isShortYes } from "../../typed-confirm";
import { counted } from "../index-text";
import { needsQuestion, wordsOfPerson } from "../said";
import { sourceText } from "../source-text";
import { readArgs, type ChatState, type ChatTool } from "../tool";
import { needsScheme, onOpenScheme, refused } from "./common";
import { shownResult, viewBlocked } from "./views";

// The tool that starts a scheme edit (slice 13 Task 16). The page calls the same loop as before the chat, and the loop stops at the
// proposal. Only the Confirm button of the person writes.

const NOT_AGAIN = "Do not call the tool again for this message. Tell the person the reason. The person can ask you to try again.";

const FROM_ISSUE = { path: "$.from", message: "expected a text that is not blank" };
// The length of the first words that a reason gives.
const START_LENGTH = 60;

const QUESTION = {
  none: {
    reason: "Your reply directly before the last message of the person asks no question. Leave answersQuestion out, and give the start of the request in from. If the last message is not clear, ask the person.",
    line: "Not done: your message answers no question of the chat.",
  },
  forgotten: {
    reason: "The last message is short, and your reply before it asks a question. If the message answers the question, call the tool again with answersQuestion true, and give the start of the request in from. If the message is a request of its own, set answersQuestion to false. If it is not clear, ask the person.",
    line: "Not done: the chat did not say if your message answers its question.",
  },
} as const;

// The scheme edit does not get the open proposal. So the model must say if the last message adds to it.
const openProposal = (draft: number): [string, string] => [
  `Proposal ${draft} is open, and you gave no from. The new proposal takes its place, so it must have all of the changes. Give the first words of the message that asked for proposal ${draft}. If that message is not in this conversation, give the first words of the last message.`,
  `Not done: the chat did not say if your message adds to proposal ${draft}.`,
];

function proposeBlocked(state: ChatState): string {
  const reason = needsScheme(state);
  if (reason !== "") return reason;
  if (state.scheme?.version === "published") return "The Published version is open. To make a change, the person must open the Saved version.";
  if (state.proposed !== undefined) return `Proposal ${state.proposed} is already open for this message. Wait for the next message of the person.`;
  if (state.draft !== undefined && isShortYes(state.said?.at(-1) ?? "")) return `A typed yes does not confirm. To write proposal ${state.draft}, the person must select its Confirm button. For another change, the person must write it.`;
  return viewBlocked(state);
}

type Args = { from?: string; answersQuestion?: boolean };

export const proposeScheme: ChatTool<Args> = {
  name: "propose_scheme_change",
  class: "propose",
  source: "scheme",
  description: [
    `Open a proposal for a change of the open scheme. It can ${canBuildText()}. It cannot build ${cannotBuildText()}.`,
    "Assist sends the words of the person, and not your words. With no argument, it sends the last message of the person. When the request started in an earlier message, give the first words of that message in from, exactly as the person wrote them. Assist then sends each message of the person from that one to the last.",
    "The scheme edit sees more than you: the data lookups of the account, and the insurers of the scheme and of the account. If the person names a lookup or an insurer that you cannot find, call the tool, and do not ask first. If the person names none, ask.",
    "While a proposal is open, from is required. from is then the start of the message of that proposal, also when the last message asks for another change of the scheme. The new proposal takes the place of the open one and has all of the changes. After a proposal is saved, not-saved, or closed, leave from out, because the last message is a new request. Give from only when nobody can understand the last message without the earlier one, such as \"you missed two of them\".",
    "If you suggested a detail, the person must say it or choose it first. When the last message answers a question of your reply directly before it, such as \"1\", \"the first one\", or \"yes\", set answersQuestion to true, and give the start of the request in from. Assist then sends that reply too, as the question that the person answered.",
    "Call it one time for a request, also when the request has a part that Assist cannot build. It writes nothing.",
  ].join(" "),
  help: "Opens a proposal for a change of the open scheme, from your words. It writes nothing.",
  schema: {
    type: "object",
    properties: {
      from: { type: "string", description: "The first words of the message of the person where the request starts. Leave it out when the last message says it all and no proposal is open." },
      answersQuestion: { type: "boolean", description: "True when the last message answers a question of your reply directly before it. False when a short message is a request of its own." },
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["from", "answersQuestion"]);
    if (!read.ok) return read;
    const { from, answersQuestion } = read.fields;
    if (answersQuestion !== undefined && typeof answersQuestion !== "boolean") return { ok: false, issues: [{ path: "$.answersQuestion", message: "expected true or false" }] };
    const answers = answersQuestion === undefined ? {} : { answersQuestion };
    if (from === undefined) return { ok: true, args: answers };
    if (typeof from !== "string" || from.trim() === "") return { ok: false, issues: [FROM_ISSUE] };
    return { ok: true, args: { from, ...answers } };
  },
  blocked: proposeBlocked,
  run: onOpenScheme("Assist could not make a proposal.", async ({ from, answersQuestion }, { environment, scheme, said = [], saidFrom, replied, draft }, { views }) => {
    // A question mark is the sign of a question that code can check.
    const answered = answersQuestion ? replied : undefined;
    if (answersQuestion && !answered?.includes("?")) return refused(QUESTION.none.reason, QUESTION.none.line);
    if (needsQuestion(said.at(-1) ?? "", replied, answersQuestion)) return refused(QUESTION.forgotten.reason, QUESTION.forgotten.line);
    if (draft !== undefined && from === undefined) return refused(...openProposal(draft));
    const found = wordsOfPerson(said, { from, answers: answersQuestion, first: saidFrom });
    if (!found.ok) return refused(found.reason, found.line);
    const { words } = found;
    const result = shownResult(await views.proposeScheme(words, answered), ({ proposal, changes, blocked, canConfirm }) => {
      const notes = [
        `Proposal ${proposal} is open beside the chat, with ${counted(changes.length, "change")}. Nothing is written. Only the person's Confirm writes.`,
        `Compare changes with the request. Name each part of the request that the proposal does not have. Assist cannot build ${cannotBuildText()} from words.`,
        ...(changes.length > 1 ? ["The proposal shows the first change. The next one comes after the person confirms it."] : []),
        ...(blocked ? ["The proposal has an issue that blocks Confirm. The page shows the issue, so ask the person to read it."] : []),
        ...(canConfirm ? [] : ["The proposal has no Confirm in this session."]),
        ...(draft === undefined ? [] : [`Proposal ${draft} is still in "This session". The person can select it there.`]),
        `If the person asks for more while this proposal is open, call the tool with from "${words[0].slice(0, START_LENGTH).trim()}".`,
      ];
      return {
        state: "done",
        text: sourceText({ source: "the proposal of the page", environment, scheme, note: notes.join(" "), data: { proposal, changes } }),
        line: `Proposal ${proposal} is open, from ${words.length === 1 ? "your message" : `${words.length} of your messages`}`,
      };
    });
    return result.state === "failed" ? { ...result, text: `${result.text} ${NOT_AGAIN}` } : result;
  }),
};
