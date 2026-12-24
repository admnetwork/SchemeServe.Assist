import type { EnvironmentName } from "../../client/environments";
import type { ChatMode } from "../../domain/chat/request";
import type { SourceName } from "../../domain/chat/sources";
import { quoted } from "../../domain/session-log/report";
import type { Message } from "../useLoop";
import type { DataChoice } from "./chat-settings";
import type { ChatReply } from "./chat-reply";
import { plainText } from "./markdown-blocks";

// The file of "Give feedback" (slice 13 Task 23, first part): the comment of the person and the whole conversation, as
// Markdown. Code makes it from the state of the page. No model reads it, Assist sends it nowhere, and nothing stores it.
// The conversation has the real values, also with "Hide personal data".

export type FeedbackInput = {
  comment: string;
  environment: EnvironmentName;
  at: Date;
  messages: readonly Message[];
  scheme?: { schemeId: number; name: string; version: "saved" | "published" };
  caseId?: number;
  settings?: { mode: ChatMode; data: DataChoice | undefined };
  // The sources that are on now. An earlier message can have had others.
  sources?: readonly SourceName[];
};

const VERSIONS = { saved: "Saved", published: "Published" } as const;
const MODES: Readonly<Record<ChatMode, string>> = { fast: "Fast", deep: "Deep" };
const DATA: Readonly<Record<DataChoice, string>> = { real: "real data", hide: "personal data hidden from the model" };

// The arguments and the result of a tool stay out: a result can be very long, and it can hold more than the person saw.
function replyText(reply: ChatReply): string {
  const { parts, note, open } = reply.get();
  const lines = parts.map((part) => (part.kind === "text" ? part.text.trim() : quoted(part.line || `${part.name}: ${part.state}`)));
  if (note !== undefined) lines.push(quoted(note));
  if (open) lines.push(quoted("This reply was not complete."));
  return plainText(lines.filter((line) => line !== "").join("\n\n"));
}

// The body is a quote, so that no message can look like another message or another part of the file.
function messageText({ speaker, text, quote, chat }: Message): string {
  const body = typeof chat === "object" ? replyText(chat) : [text, ...(quote === undefined ? [] : [quoted(quote)])].join("\n\n");
  return `### ${speaker === "you" ? "You" : "Assist"}\n\n${quoted(body)}`;
}

export const conversationText = (messages: readonly Message[]): string => (messages.length === 0 ? "No messages." : messages.map(messageText).join("\n\n"));

export function feedbackReport({ comment, environment, at, messages, scheme, caseId, settings, sources }: FeedbackInput): string {
  return [
    "# Feedback on SchemeServe Assist",
    "This file can hold client details. Assist did not remove them.",
    [
      `- Environment: ${environment}`,
      `- Scheme: ${scheme ? `${scheme.name.replace(/\s+/g, " ")} (${scheme.schemeId}), ${VERSIONS[scheme.version]}` : "none open"}`,
      ...(caseId === undefined ? [] : [`- Case: ${caseId}`]),
      `- Time: ${at.toISOString()}`,
      ...(settings ? [`- Chat: ${MODES[settings.mode]}, ${settings.data ? DATA[settings.data] : "no data choice"}`] : []),
      ...(sources ? [`- The chat can see: ${sources.length === 0 ? "nothing" : sources.join(", ")}`] : []),
    ].join("\n"),
    "## Comment",
    comment.trim() || "No comment.",
    "## Conversation",
    conversationText(messages),
  ]
    .join("\n\n")
    .concat("\n");
}

export function feedbackFileName(at: Date): string {
  const [date, time] = at.toISOString().split("T");
  return `assist-feedback-${date}-${time.slice(0, 5).replace(":", "")}.md`;
}
