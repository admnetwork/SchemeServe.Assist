import { base64Url } from "./jwt";

// Test doubles for browser code that calls fetch. Each test makes its own fake. No global is patched.

export type FetchCall = { url: string; init: RequestInit };
export type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

export type FakeFetch = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  calls: FetchCall[];
};

export function fakeFetch(handler: FetchHandler): FakeFetch {
  const calls: FetchCall[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return handler(url, init);
    },
  };
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// An unsigned token with the given claims. The browser reads claims only. It never checks a signature.
export function fakeAccessToken(claims: Record<string, unknown> = {}): string {
  const payload = { UserId: "42", MasterAccountId: "7", AccessGroup: "Administrators", TokenType: "FULL", ...claims };
  return `${base64Url(JSON.stringify({ alg: "RS512", typ: "JWT" }))}.${base64Url(JSON.stringify(payload))}.c2ln`;
}

// A token response in the shape that Core sends.
export function tokenResponse(accessToken = fakeAccessToken(), refreshToken = "refresh-1"): Response {
  return json(200, { expiry: "2026-11-25T12:15:00Z", accessToken, refreshToken });
}

export function header(init: RequestInit, name: string): string | undefined {
  return new Headers(init.headers).get(name) ?? undefined;
}

// A promise with its resolve function, so a test can hold a response until a set time.
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// A Storage double that records every write.
export function fakeStorage(): Storage & { writes: string[] } {
  const items = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      writes.push(key);
      items.set(key, String(value));
    },
  };
}
