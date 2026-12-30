import type { ChatReads } from "../domain/chat/tool";
import type { ApiClient } from "./api";
import { findSchemes, getQuestionSet, getScheme } from "./schemes";

// The client of the chat tools (slice 13, The injection boundary, point 1). It has get only, so a function that writes
// does not take it. read-client.test.ts also checks that no chat tool and no read of this file reaches a write.
export type ReadClient = Readonly<Pick<ApiClient, "get">>;

export function readClientOf(api: ApiClient): ReadClient {
  return Object.freeze({ get: api.get });
}

// The read functions of src/client take an ApiClient. This client gives them one that refuses each write and sends
// nothing.
function refuseWrites(client: ReadClient): ApiClient {
  const refuse = () => Promise.resolve({ ok: false, kind: "read-only" } as const);
  return { get: client.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
}

// The client that opens a scheme for the chat, from the client of the usage job. The open of a scheme reads only, and this
// client makes sure of it.
export function readOnlyApi(api: ApiClient): ApiClient {
  return refuseWrites(readClientOf(api));
}

// The reads of a scheme and its question set. src/ui/chat/chat-ports.ts adds the reads that need code of the views.
export type SchemeReads = Pick<ChatReads, "findSchemes" | "getScheme" | "getQuestionSet">;

export function chatReads(client: ReadClient): SchemeReads {
  const api = refuseWrites(client);
  return {
    findSchemes: (text) => findSchemes(api, text),
    getScheme: (schemeId) => getScheme(api, schemeId),
    getQuestionSet: (schemeId, version) => getQuestionSet(api, schemeId, version),
  };
}
