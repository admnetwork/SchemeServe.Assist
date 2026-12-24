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
// nothing. The chat also opens a scheme with it.
export function refuseWrites(client: ReadClient): ApiClient {
  const refuse = () => Promise.resolve({ ok: false, kind: "read-only" } as const);
  return { get: client.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
}

// The reads that a chat tool can use.
export function chatReads(client: ReadClient): ChatReads {
  const api = refuseWrites(client);
  return {
    findSchemes: (text) => findSchemes(api, text),
    getScheme: (schemeId) => getScheme(api, schemeId),
    getQuestionSet: (schemeId, version) => getQuestionSet(api, schemeId, version),
  };
}
