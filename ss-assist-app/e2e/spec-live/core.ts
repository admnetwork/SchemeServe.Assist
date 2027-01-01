import { ENVIRONMENTS } from "../../src/domain/environments";
import { fakeAccessToken, json } from "../../test/fake-fetch";
import { pathCore, type Row } from "../../test/fake-core";
import type { SentDocument } from "./records";

// The fake SchemeServe of the start-to-end run. It is the only place that a SchemeServe request of the page can go to. A request that the
// fake does not know stops the run, and no request goes on to a real environment.

export const CREDENTIALS = { username: "e2e.synthetic.user", password: "synthetic-password", accountId: 4471 } as const;

export type CoreRequest = { method: string; url: string; body?: string | Blob; headers?: Record<string, string> };
export type SpecCore = {
  // The answer, or undefined for a request that the fake refuses.
  answer: (request: CoreRequest) => Promise<Response | undefined>;
  posts: { path: string; body: Row }[];
  // The files that the import attached to the document templates.
  documents: () => SentDocument[];
  // How many schemes have a published question set.
  published: () => number;
  // "<METHOD> <URL>" of each refused request.
  refused: string[];
};

const DEV = new URL(ENVIRONMENTS.dev.base).origin;

export function specCore(): SpecCore {
  const refused: string[] = [];
  let isUnknown = false;
  const core = pathCore(CREDENTIALS.accountId, { onUnknown: () => (isUnknown = true) });
  const signIn = (method: string, path: string): Response | undefined => {
    if (method === "POST" && path === "/auth/token") return json(200, { expiry: "2099-01-01T00:00:00Z", accessToken: fakeAccessToken({ MasterAccountId: String(CREDENTIALS.accountId), AccessGroup: "AdmSuperUsers" }), refreshToken: "synthetic-refresh" });
    if (method === "GET" && path === "/users/self") return json(200, { firstname: "Synthetic", surname: "Tester", username: CREDENTIALS.username });
    if (method === "GET" && path === `/agents/${CREDENTIALS.accountId}`) return json(200, { agentId: CREDENTIALS.accountId, name: "Synthetic Underwriting" });
    return undefined;
  };
  // One request at a time, so that isUnknown belongs to this request.
  let last: Promise<unknown> = Promise.resolve();
  const answer = async ({ method, url, body, headers }: CoreRequest): Promise<Response | undefined> => {
    const { origin, pathname } = new URL(url);
    const refuse = () => {
      refused.push(`${method} ${url}`);
      return undefined;
    };
    if (origin !== DEV || (method !== "GET" && method !== "POST")) return refuse();
    const own = signIn(method, pathname);
    if (own !== undefined) return own;
    isUnknown = false;
    const response = await core.answer(url, { method, headers, ...(body === undefined ? {} : { body }) });
    return isUnknown ? refuse() : response;
  };
  return {
    posts: core.posts,
    refused,
    published: () => core.publishedSets.size,
    documents: () => [...core.templates.values()].flatMap(({ name, file }) => (file instanceof Uint8Array ? [{ name: String(name), text: new TextDecoder().decode(file) }] : [])),
    answer: (request) => {
      const next = last.then(() => answer(request));
      last = next.catch(() => undefined);
      return next;
    },
  };
}
