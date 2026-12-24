import { isTypedConfirm } from "../typed-confirm";
import type { ChatTurnMessage } from "./request";
import { visibleText } from "./visible-text";

// The words of the person for a scheme edit (slice 13 Task 16). Spec: docs/specs/doing/slice-13-chat-and-generation.md,
// "The injection boundary".
// The model can only point at the message where the request starts, by its first words. Code then takes each message of the person
// from that one to the last, as a whole. So no text of the model, a rule, an endorsement, a case, or a submission can go to the
// scheme edit as words of the person. No message in between stays out, because it can take the request back.
// One text of the model can go, and only as a separate part: the reply directly before the last message, when the person answers a
// question in it, such as "1" or "the first one". Code takes it from the conversation. The page shows it above Confirm.

// said has each message of the person, in order. replied is the text of the reply directly before the last one, as the page showed
// it, with no tool result. Both have no character that the person cannot see.
export function conversationOf(messages: readonly ChatTurnMessage[]): { said: string[]; replied?: string } {
  const places = messages.flatMap((message, at) => (message.role === "user" ? [at] : []));
  const said = places.map((at) => visibleText(messages[at].content));
  const [before, last] = places.slice(-2);
  if (last === undefined) return { said };
  const texts = messages.slice(before + 1, last).flatMap((message) => (message.role === "assistant" && message.content.trim() !== "" ? [message.content] : []));
  return texts.length === 0 ? { said } : { said, replied: visibleText(texts.join("\n\n")) };
}

const SHORT_ANSWER_WORDS = 3;

// The model can forget to say that the last message answers its question. flag is what the model said, and hasStart is true when it
// named the message where the request starts. After a question, a message with no flag and no start does not go: in a run of E7, "On
// the page Shop details, and yes, it is required." went alone, with no word of the request. A short message needs the flag also with a
// start. A number or a yes never goes without its question, also with the flag false.
export function needsQuestion(last: string, replied: string | undefined, flag: boolean | undefined, hasStart = false): boolean {
  if (flag === true || !replied?.includes("?")) return false;
  const text = last.trim();
  if (isTypedConfirm(text) || /^[\W_]*\d*[\W_]*$/.test(text)) return true;
  return flag === undefined && (!hasStart || text.split(/\s+/).length <= SHORT_ANSWER_WORDS);
}

export type Words = Readonly<{ ok: true; words: readonly string[] }> | Readonly<{ ok: false; reason: string; line: string }>;

const flat = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
// The model can end a start of a message with dots.
const startOf = (text: string): string => flat(visibleText(text)).replace(/(?:…|\.{3,})$/, "").trimEnd();

const TEXT = {
  notSaid: {
    reason: "The person wrote no message that starts with these words. from takes the first words of a message of the person, exactly as the person wrote them. If the person did not say it, ask the person to say it.",
    line: "Not done: the chat named words that you did not write.",
  },
  noMessage: {
    reason: "This conversation has no message of the person with this number. Take fromMessage from the result of Assist, or give the first words of the message in from.",
    line: "Not done: the chat named a message that does not exist.",
  },
  otherScheme: {
    reason: "The person wrote that message before this scheme opened, so it can be about another scheme. Ask the person to write the request again for this scheme.",
    line: "Not done: you wrote that message before you opened this scheme. Write the request again.",
  },
  manyMatch: {
    reason: "These words start more than one message of the person. Give more words of the message.",
    line: "Not done: the chat named words that start more than one of your messages.",
  },
  onlyYes: {
    reason: "A typed yes does not confirm, and it does not say what to change. To write an open proposal, the person selects its Confirm button. For a new proposal, name the message of the person that says the change.",
    line: "A typed yes does not confirm. Use the Confirm button of the proposal.",
  },
} as const;

export type WordsRequest = Readonly<{
  // The number of the message where the request starts, from 1. Code gave it to the model.
  message?: number;
  // The first words of the message where the request starts. Without it, only the last message goes.
  from?: string;
  // True when the last message answers a question of the chat.
  answers?: boolean;
  // The place of the first message that belongs to the open scheme.
  first?: number;
}>;

export function wordsOfPerson(said: readonly string[], { from, message, answers = false, first = 0 }: WordsRequest = {}): Words {
  const last = said.length - 1;
  let start = last;
  if (message !== undefined) {
    start = message - 1;
    if (start < 0 || start > last) return { ok: false, ...TEXT.noMessage };
    if (start < first && start !== last) return { ok: false, ...TEXT.otherScheme };
  } else if (from !== undefined) {
    const texts = said.map(flat);
    const begin = startOf(from);
    const all = begin === "" ? [] : texts.flatMap((message, at) => (message.startsWith(begin) ? [at] : []));
    if (all.length === 0) return { ok: false, ...TEXT.notSaid };
    // The last message always belongs to the turn, and the page checks its scheme.
    const found = all.filter((at) => at >= first || at === last);
    if (found.length === 0) return { ok: false, ...TEXT.otherScheme };
    if (new Set(found.map((at) => texts[at])).size > 1) return { ok: false, ...TEXT.manyMatch };
    start = found[found.length - 1];
  }
  const words = last < 0 ? [] : said.slice(start);
  return !answers && words.every((text) => text.trim() === "" || isTypedConfirm(text)) ? { ok: false, ...TEXT.onlyYes } : { ok: true, words };
}
