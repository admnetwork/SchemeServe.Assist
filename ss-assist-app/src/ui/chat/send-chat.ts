import type { FetchLike } from "../../client/auth";
import type { ChatRequestBody } from "../../domain/chat/request";
import { CHAT_ERROR_KINDS, chatEvents, type ChatErrorKind, type ChatEvent } from "../../domain/chat/stream";

// The one function that sends a chat request. Each text for the model goes through it, so that the data choice of Task 12
// can cover every message. It carries no token.

export const CHAT_ROUTE = "/apps/assist/api/chat";

// unreachable: the request did not reach the Worker. refused: the Worker answered with another code, such as bad_request.
export type SendErrorKind = ChatErrorKind | "lost" | "unreachable" | "refused";

export type SentEvent = Exclude<ChatEvent, { type: "error" }> | { type: "error"; error: SendErrorKind };

// The codes of the act route for a conversation that is too large.
const TOO_LARGE = ["too_large", "too_large_for_model"];

async function kindOf(response: Response): Promise<SendErrorKind> {
  try {
    const body = (await response.json()) as { error?: unknown } | null;
    if (TOO_LARGE.some((code) => code === body?.error)) return "too-large";
    return CHAT_ERROR_KINDS.find((kind) => kind === body?.error) ?? "refused";
  } catch {
    return "refused";
  }
}

// Send the conversation and read the reply. The last event is always an end or an error, also after an abort. So check the
// signal first.
export async function* sendChat(send: FetchLike, body: ChatRequestBody, signal: AbortSignal): AsyncGenerator<SentEvent, void, undefined> {
  let response: Response;
  try {
    response = await send(CHAT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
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
  yield* chatEvents(response.body);
}
