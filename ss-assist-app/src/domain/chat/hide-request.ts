import type { Labels } from "../privacy/labels";
import type { ChatRequestBody, ChatTurnMessage } from "./request";
import type { ToolCall } from "./tool";
import { withoutRepeat } from "./without-repeat";

// The text of a chat request, with the data choice of the person (slice 13 Task 12). It is the one place that makes the text,
// and each text of the body goes through it. A failure throws, and then nothing goes out.

// labels is absent when Assist does not know the personal data of a case that the page opened: its read failed, or it still
// runs (useChat.ts). Then no text can go out.
export type ChatPrivacy = { data: "real" } | { data: "hide"; labels: Labels | undefined };

declare const outgoing: unique symbol;

// Only outgoingText makes this type, and only this type goes to the chat route.
export type OutgoingText = string & { readonly [outgoing]: true };

// A rule for each field, so that a new field of the body does not compile until somebody decides what it holds.
type Hide<Value> = (value: Value, labels: Labels, body: ChatRequestBody) => Value;
type Rules<Item> = { [Field in keyof Required<Item>]: Hide<NonNullable<Item[Field]>> };
type MessageOf<Role extends ChatTurnMessage["role"]> = Extract<ChatTurnMessage, { role: Role }>;

// A value from a closed list, or the id of a call. Code makes each id (ChatStreamReader in src/worker/chat-stream.ts). It holds no text of a person or of a record.
const fixed = <Value>(value: Value): Value => value;
const text: Hide<string> = (value, labels) => labels.hideData(value);

const CALL: Rules<ToolCall> = {
  id: fixed,
  // The name can be one that the model made up.
  name: (value, labels, body) => (body.tools.includes(value) ? value : labels.hide(value)),
  arguments: text,
};

const MESSAGE: { [Role in ChatTurnMessage["role"]]: Rules<MessageOf<Role>> } = {
  user: { role: fixed, content: text },
  assistant: { role: fixed, content: text, calls: (calls, labels, body) => calls.map((call) => hideFields(CALL, call, labels, body)), endedEarly: fixed },
  tool: { role: fixed, callId: fixed, content: text },
};

const BODY: Rules<ChatRequestBody> = {
  mode: fixed,
  tools: fixed,
  // The Worker takes a calendar date only.
  today: fixed,
  // The Worker takes a boolean only.
  caseOpen: fixed,
  caseShared: fixed,
  hasLabels: fixed,
  messages: (messages, labels, body) =>
    messages.flatMap((message) => {
      const hidden = hideMessage(message, labels, body);
      // Nothing of the reply was finished. The Worker refuses an empty message, and it takes two messages of the person in sequence.
      return message.role === "assistant" && message.endedEarly && hidden.content === "" ? [] : [hidden];
    }),
};

function hideFields<Item extends object>(rules: Rules<Item>, item: Item, labels: Labels, body: ChatRequestBody): Item {
  const result: Partial<Item> = {};
  for (const field of Object.keys(item) as (keyof Item)[]) {
    if (!Object.hasOwn(rules, field)) throw new Error("A field of the chat request has no rule for personal data.");
    const value = item[field];
    if (value !== undefined && value !== null) result[field] = rules[field](value, labels, body);
  }
  return result as Item;
}

// The end of a line, or the end of a sentence. A point after a digit, one letter, or a usual short form ends no sentence.
const FINISHED = /\n|[!?](?=\s|$)|(?<=\p{L}\p{L})(?<!(?<!\p{L})(?:st|rd|ave|mr|mrs|ms|dr|rev|prof|no|tel|ext|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec))\.(?=\s)/giu;

// A reply that stopped early can end in half of a value, and no label hides a half. So with "Hide personal data" its unfinished last
// sentence does not go out. A point inside a value, such as "St. Example", can leave a half in front of it, so the known values count too.
export function withoutUnfinished(message: ChatTurnMessage, labels: Labels): ChatTurnMessage {
  if (message.role !== "assistant" || message.endedEarly === undefined) return message;
  const last = [...message.content.matchAll(FINISHED)].at(-1);
  let content = message.content.slice(0, last === undefined ? 0 : last.index + 1);
  for (let at = labels.unfinishedAt(content); at < content.length; at = labels.unfinishedAt(content)) content = content.slice(0, at);
  return { ...message, content };
}

// The message as it goes out, with no mark of the page. It runs after the labels are in the text, so that a cut takes no part of a value.
export function readyToSend(message: ChatTurnMessage): ChatTurnMessage {
  if (message.role !== "assistant" || message.endedEarly === undefined) return message;
  const { endedEarly: _mark, ...rest } = message;
  return { ...rest, content: withoutRepeat(rest.content) };
}

// The hidden form of each message. A long conversation goes out again with each model call, and a message never changes.
const kept = new WeakMap<Labels, WeakMap<ChatTurnMessage, { revision: number; hidden: ChatTurnMessage }>>();

function hideMessage(message: ChatTurnMessage, labels: Labels, body: ChatRequestBody): ChatTurnMessage {
  let messages = kept.get(labels);
  if (!messages) kept.set(labels, (messages = new WeakMap()));
  const { revision } = labels;
  const earlier = messages.get(message);
  if (earlier?.revision === revision) return earlier.hidden;
  if (!Object.hasOwn(MESSAGE, message.role)) throw new Error("A message of the chat request has no rule for personal data.");
  // The table has the rules of the same role.
  const rules = MESSAGE[message.role] as Rules<ChatTurnMessage>;
  const hidden = readyToSend(hideFields(rules, withoutUnfinished(message, labels), labels, body));
  messages.set(message, { revision, hidden });
  return hidden;
}

// hasLabels comes from the data choice here, so that it always agrees with the text. The history of the page has the real values. The one
// exception is the label of an author whose name is one common word: after a change to real data, it stays in an older reply.
export function outgoingText(body: ChatRequestBody, privacy: ChatPrivacy): OutgoingText {
  if (privacy.data === "real") return JSON.stringify({ ...body, messages: body.messages.map(readyToSend), hasLabels: false }) as OutgoingText;
  if (privacy.data !== "hide" || privacy.labels === undefined) throw new Error("Assist cannot hide the personal data.");
  return JSON.stringify(hideFields(BODY, { ...body, hasLabels: true }, privacy.labels, body)) as OutgoingText;
}

// The result for a call whose arguments hold a label that code did not give. The tool does not run.
export const UNKNOWN_LABEL = {
  line: "Refused a label that Assist does not know",
  text: "The call was refused. The arguments hold a text such as [Example name 1] that Assist did not give. Copy such a text exactly, or ask the person for the value.",
} as const;

// The results of a call whose data must not go out.
export const NO_DATA = {
  changed: {
    text: "The call was refused. The source changed while Assist read it, so you get no data of it. If you still need it, ask the person.",
    line: "Not sent: the source changed during the read.",
  },
  inAddress: {
    text: "The call was refused. The arguments hold personal data, and they go into the address of a request, which SchemeServe keeps in its log. Use another text or an id, or ask the person to open the scheme.",
    line: "Not sent: a hidden personal value cannot go into the address of a request.",
  },
  notChecked: {
    text: "The call was refused. Its arguments go into the address of a request, which SchemeServe keeps in its log, and Assist cannot check them for personal data. If you still need it, make a new call with a text or an id that is not personal data.",
    line: "Not sent: Assist could not check the address of a request for personal data.",
  },
  notHidden: {
    text: "The call was refused. Assist cannot hide all the personal data of this source now, because it could not read a part of it. Tell the person.",
    line: "Not sent: Assist could not find all the personal data to hide.",
  },
} as const;
