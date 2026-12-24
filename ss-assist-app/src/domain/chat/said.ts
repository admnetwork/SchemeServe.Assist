import { isTypedConfirm } from "../typed-confirm";

// The words of the person for a scheme edit (slice 13 Task 16). Spec: docs/specs/doing/slice-13-chat-and-generation.md,
// "The injection boundary".
// The model can only point at an earlier message, by its first words. Code then takes the whole message from the conversation.
// So no text of the model, a rule, an endorsement, a case, or a submission can go to the scheme edit as words of the person.
// A message goes as a whole, because a part of it can say the opposite.

export type Words = Readonly<{ ok: true; words: readonly string[] }> | Readonly<{ ok: false; reason: string; line: string }>;

const flat = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
// The model can end a start of a message with dots.
const startOf = (text: string): string => flat(text).replace(/(?:…|\.{3,})$/, "").trimEnd();

const TEXT = {
  notSaid: {
    reason: "The person wrote no message that starts with these words. earlier takes the first words of a message of the person, exactly as the person wrote them. If the person did not say it, ask the person to say it.",
    line: "Not done: the chat named words that you did not write.",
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

// said has each message of the person, in order. The last one always goes, unless it is a typed yes.
export function wordsOfPerson(said: readonly string[], earlier: readonly string[] = []): Words {
  const last = said.length - 1;
  const texts = said.map(flat);
  const places = new Set<number>(last < 0 ? [] : [last]);
  for (const text of earlier) {
    const start = startOf(text);
    const found = start === "" ? [] : texts.flatMap((message, at) => (message.startsWith(start) ? [at] : []));
    if (found.length === 0) return { ok: false, ...TEXT.notSaid };
    if (new Set(found.map((at) => texts[at])).size > 1) return { ok: false, ...TEXT.manyMatch };
    places.add(found[found.length - 1]);
  }
  const words = [...places].sort((a, b) => a - b).map((at) => said[at]).filter((text) => !isTypedConfirm(text));
  return words.length === 0 ? { ok: false, ...TEXT.onlyYes } : { ok: true, words };
}
