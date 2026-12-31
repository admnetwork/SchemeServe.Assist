import { describe, expect, it } from "vitest";
import { attachCapture, launchArgs, runCapture, waitForEnd, type CaptureContext, type CaptureOptions } from "./capture";
import { CaptureLog } from "./captureFilter";

// The browser side of pnpm e2e:capture (slice 5 Task 31), with a fake browser context. Every value is made up.

const LABS = "https://api.labs.schemeserve.com";
const SCOPE = { environment: "labs", uiOrigin: "http://localhost:5174" } as const;

type Reply = { status: number; text: () => Promise<string> };
type Handler = Parameters<CaptureContext["route"]>[1];

function fakeContext(): { context: CaptureContext; send: (method: string, url: string, response: () => Promise<Reply | null>) => Promise<string[]>; openSocket: (url: string) => Promise<boolean> } {
  let handler: Handler | undefined;
  let socket: Parameters<CaptureContext["routeWebSocket"]> | undefined;
  return {
    context: {
      route: async (_pattern, given) => {
        handler = given;
      },
      routeWebSocket: async (...given) => void (socket = given),
    },
    // Gives true when the WebSocket was closed, and false when the capture let it through.
    openSocket: async (url) => {
      if (socket === undefined) throw new Error("No WebSocket handler.");
      const [blocks, close] = socket;
      if (!blocks(new URL(url))) return false;
      let closed = false;
      await close({ url: () => url, close: async () => void (closed = true) });
      return closed;
    },
    send: async (method, url, response) => {
      const done: string[] = [];
      if (handler === undefined) throw new Error("No route handler.");
      await handler({
        request: () => ({ method: () => method, url: () => url, response: async () => ((given) => (given === null ? null : { status: () => given.status, text: given.text }))(await response()) }),
        continue: async () => void done.push("continue"),
        abort: async () => void done.push("abort"),
      });
      return done;
    },
  };
}

const json = (value: unknown, status = 200) => async (): Promise<Reply> => ({ status, text: async () => JSON.stringify(value) });

describe("attachCapture", () => {
  it("lets a GET through and saves its reply, and aborts a write before it leaves", async () => {
    const { context, send } = fakeContext();
    const log = new CaptureLog(SCOPE);
    const capture = await attachCapture(context, log);
    expect(await send("GET", `${LABS}/schemes/910055`, json({ schemeId: 910055 }))).toEqual(["continue"]);
    expect(await send("POST", `${LABS}/quote/`, json({}))).toEqual(["abort"]);
    expect(await send("GET", "https://api.schemeserve.com/schemes/1", json({}))).toEqual(["abort"]);
    await capture.settled(1000);
    expect(log.result().mocks.map((mock) => mock.file.openapi.route)).toEqual(["/schemes/910055"]);
  });

  it("closes a WebSocket to an API host with a note, and leaves the one of the UI", async () => {
    const { context, openSocket } = fakeContext();
    const log = new CaptureLog(SCOPE);
    await attachCapture(context, log);
    expect(await openSocket("wss://api.labs.schemeserve.com/hub")).toBe(true);
    expect(await openSocket("ws://localhost:5174/apps/assist/")).toBe(false);
    expect(log.result().notes).toEqual(["Blocked: a WebSocket to api.labs.schemeserve.com (1 time)."]);
  });

  it("never reads the reply of sign-in, of the user record, or of a check", async () => {
    const { context, send } = fakeContext();
    const log = new CaptureLog(SCOPE);
    const capture = await attachCapture(context, log);
    let reads = 0;
    const counted = async (): Promise<Reply> => {
      reads += 1;
      return { status: 200, text: async () => "{}" };
    };
    expect(await send("POST", `${LABS}/auth/token`, counted)).toEqual(["continue"]);
    expect(await send("GET", `${LABS}/users/self`, counted)).toEqual(["continue"]);
    expect(await send("POST", `${LABS}/logs/search/adm`, counted)).toEqual(["continue"]);
    expect((await send("POST", `${LABS}/quote/3f6c1e2a-0000-4000-8000-000000000001:validate-all`, counted)).join()).toMatch(/^abort/);
    await capture.settled(1000);
    expect(reads).toBe(0);
    expect(log.result().mocks.map((mock) => mock.name)).toEqual(["quote-validate-all.json"]);
  });

  it("names a reply that failed or that did not end, and does not wait for it past the limit", async () => {
    const { context, send } = fakeContext();
    const log = new CaptureLog(SCOPE);
    const capture = await attachCapture(context, log);
    await send("GET", `${LABS}/schemes/910055`, async () => null);
    await send("GET", `${LABS}/rules/5`, async () => ({ status: 200, text: () => Promise.reject(new Error("closed at https://x.invalid/?search=Synthetic")) }));
    await send("GET", `${LABS}/insurers/5`, () => new Promise(() => {}));
    await capture.settled(20);
    const { mocks, notes } = log.result();
    expect(mocks).toEqual([]);
    expect(notes.sort()).toEqual([
      "Not saved: GET /insurers/{id} (Assist could not read the reply).",
      "Not saved: GET /rules/{id} (Assist could not read the reply).",
      "Not saved: GET /schemes/{id} (Assist could not read the reply).",
    ]);
  });
});

describe("launchArgs", () => {
  it("resolves the API host of the chosen environment and localhost only", () => {
    expect(launchArgs("labs")).toEqual(["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE api.labs.schemeserve.com", "--disable-shared-workers"]);
    expect(launchArgs("dev").join(" ")).not.toContain("labs");
  });
});

describe("waitForEnd", () => {
  it("ends when the last page closes, not when a second tab closes", async () => {
    type Page = { on: (event: "close", listener: () => void) => void; close: () => void };
    const pages: Page[] = [];
    const newPage = (): Page => {
      let listener = (): void => {};
      const page: Page = { on: (_event, given) => void (listener = given), close: () => (pages.splice(pages.indexOf(page), 1), listener()) };
      pages.push(page);
      return page;
    };
    let onPage: (page: Page) => void = () => {};
    const first = newPage();
    let ended = false;
    const end = waitForEnd({ pages: () => pages, on: (event: "page" | "close", listener: (page: never) => void) => void (event === "page" && (onPage = listener as (page: Page) => void)) }).then(() => (ended = true));
    const second = newPage();
    onPage(second);
    second.close();
    await Promise.resolve();
    expect(ended).toBe(false);
    first.close();
    await end;
    expect(ended).toBe(true);
  });
});

describe("runCapture", () => {
  // A browser whose page load fails. closed says whether the person closed the window during the load.
  function chromiumWith(closed: boolean): CaptureOptions["chromium"] {
    const page = { on: () => {}, isClosed: () => closed, goto: () => Promise.reject(new Error("synthetic failure")) };
    const context = { route: async () => {}, routeWebSocket: async () => {}, newPage: async () => page, pages: () => (closed ? [] : [page]), on: (event: string, listener: () => void) => void (closed && event === "close" && listener()) };
    return { launch: async () => ({ newContext: async () => context, close: async () => {}, isConnected: () => !closed }) } as unknown as CaptureOptions["chromium"];
  }
  const options = { environment: "labs", port: 5174, stopped: new Promise<void>(() => {}) } as const;

  it("says that pnpm dev must start when no page answers", async () => {
    await expect(runCapture({ ...options, chromium: chromiumWith(false) })).rejects.toThrow(/Start pnpm dev first/);
  });

  it("ends with no mock when the person closes the window during the first page load", async () => {
    expect(await runCapture({ ...options, chromium: chromiumWith(true) })).toEqual({ mocks: [], notes: [] });
  });
});
