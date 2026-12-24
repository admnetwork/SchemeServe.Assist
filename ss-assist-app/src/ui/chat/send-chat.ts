import type { FetchLike } from "../../client/auth";
import { outgoingText, type ChatPrivacy, type OutgoingText } from "../../domain/chat/hide-request";
import type { ChatRequestBody } from "../../domain/chat/request";
import { CHAT_ERROR_KINDS, chatEvents, type ChatErrorKind, type ChatEvent } from "../../domain/chat/stream";
import type { ToolCall } from "../../domain/chat/tool";
import { literalText } from "./markdown-blocks";

// The one function that sends a chat request. Each text for the model goes through it, so the data choice covers every message
// (slice 13 Task 12). It puts labels in the request and the real values in the reply. It carries no token.

export const CHAT_ROUTE = "/apps/assist/api/chat";

// unreachable: the request did not reach the Worker. refused: the Worker answered with another code, such as bad_request.
// too-many-requests: this person is over the limit of the Worker. rate-limited: the model is busy, for each person.
// not-hidden: the hiding of the personal data failed, so nothing went out.
export type SendErrorKind = ChatErrorKind | "lost" | "unreachable" | "refused" | "too-many-requests" | "not-hidden";

// text is for the conversation, and show is the same text for the page: a real value in it is never Markdown.
// calls have the real values. unknown has the id of each call with a label that code did not give. Such a call must not run.
export type SentEvent =
  | { type: "thinking" }
  | { type: "text"; text: string; show: string }
  | { type: "end"; end: "complete"; calls: readonly ToolCall[]; unknown: ReadonlySet<string> }
  | { type: "end"; end: "cut" }
  | { type: "error"; error: SendErrorKind };

// The codes of the act route for a conversation that is too large.
const TOO_LARGE = ["too_large", "too_large_for_model"];

async function kindOf(response: Response): Promise<SendErrorKind> {
  try {
    const body = (await response.json()) as { error?: unknown } | null;
    if (TOO_LARGE.some((code) => code === body?.error)) return "too-large";
    // The Worker could not check the limit of the person, so it called no model.
    if (body?.error === "limit_unavailable") return "unavailable";
    if (body?.error === "too-many-requests") return "too-many-requests";
    return CHAT_ERROR_KINDS.find((kind) => kind === body?.error) ?? "refused";
  } catch {
    return "refused";
  }
}

// Send the conversation and read the reply. The last event is always an end or an error, also after an abort. So check the
// signal first.
export async function* sendChat(send: FetchLike, request: ChatRequestBody, signal: AbortSignal, privacy: ChatPrivacy): AsyncGenerator<SentEvent, void, undefined> {
  let body: OutgoingText;
  try {
    body = outgoingText(request, privacy);
  } catch {
    // The error can hold a text of the conversation, so nothing of it goes on.
    yield { type: "error", error: "not-hidden" };
    return;
  }
  let response: Response;
  try {
    response = await send(CHAT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body,
      signal,
    });
  } catch {
    yield { type: "error", error: "unreachable" };
    return;
  }
  if (response.status !== 200) {
    yield { type: "error", error: await kindOf(response) };
    return;
  }
  const labels = privacy.data === "hide" ? privacy.labels : undefined;
  const reader = labels?.reader(literalText);
  for await (const event of chatEvents(response.body)) {
    if (event.type === "thinking") yield event;
    else if (event.type === "text") {
      const { text, show } = reader ? reader.push(event.text) : { text: event.text, show: event.text };
      if (text !== "") yield { type: "text", text, show };
    } else {
      // The text that waited for the end of a label.
      const last = reader?.end();
      if (last && last.text !== "") yield { type: "text", ...last };
      if (event.type === "error") yield { type: "error", error: event.error };
      else if (event.end === "cut") yield event;
      else {
        const unknown = new Set<string>();
        const calls = event.calls.map((call) => {
          const read = labels?.restoreArguments(call.arguments);
          if (read?.unknown) unknown.add(call.id);
          return read ? { ...call, arguments: read.text } : call;
        });
        yield { type: "end", end: "complete", calls, unknown };
      }
    }
  }
}
