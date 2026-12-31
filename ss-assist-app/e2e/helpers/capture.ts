import type { BrowserType } from "@playwright/test";
import { ENVIRONMENTS, type EnvironmentName } from "../../src/domain/environments";
import { CaptureLog, type CaptureResult } from "./captureFilter";

// The browser of pnpm e2e:capture (slice 5 Task 31). captureFilter.ts makes each decision. This module writes no file,
// and it prints nothing.
// - It uses the plain chromium library with a temporary context, not the test runner. So no trace, video, screenshot,
//   HAR, or storage state exists.
// - Two guards keep a request from another host: the route handler, and the host rules of Chromium. Playwright does not
//   give a redirect to the route handler. The host rules stop a redirect to another host. They do not stop a 307 to
//   another route of the same host. The API client and the sign-in stop it: both send with redirect "error"
//   (src/client/api.ts:307, src/client/auth.ts:64).
// - A shared worker can send a request outside the route handler, so Chromium runs none. The capture closes each
//   WebSocket that is not of the UI.

// The parts of Playwright that the capture uses, so that a test can give a fake.
type CaptureRoute = {
  request(): { method(): string; url(): string; response(): Promise<{ status(): number; text(): Promise<string> } | null> };
  continue(): Promise<void>;
  abort(code: string): Promise<void>;
};
type CaptureSocket = { url(): string; close(): Promise<void> };
export type CaptureContext = {
  route(pattern: string, handler: (route: CaptureRoute) => Promise<void>): Promise<unknown>;
  routeWebSocket(blocks: (url: URL) => boolean, handler: (socket: CaptureSocket) => Promise<void>): Promise<unknown>;
};

type ClosingPage = { on(event: "close", listener: () => void): unknown };
type ClosingContext = { pages(): readonly ClosingPage[]; on(event: "page", listener: (page: ClosingPage) => void): unknown; on(event: "close", listener: () => void): unknown };

// The replies that are still open when the person closes the browser get this time.
const SETTLE_MS = 5_000;

export async function attachCapture(context: CaptureContext, log: CaptureLog): Promise<{ settled(limitMs: number): Promise<void> }> {
  // The URL of each GET with no reply yet.
  const open = new Map<object, { url: string; done: Promise<void> }>();
  await context.routeWebSocket(
    (url) => log.blocksSocket(url.href),
    async (socket) => {
      log.addSocket(socket.url());
      await socket.close().catch(() => {});
    },
  );
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    const decision = log.decide(request.method(), url);
    // The page can close during a call. Then there is nothing left to continue or abort.
    if (decision.action === "abort") return route.abort("blockedbyclient").catch(() => {});
    if (decision.save) {
      const key = {};
      const read = async (): Promise<void> => {
        const response = await request.response();
        if (response === null) throw new Error("no response");
        const status = response.status();
        // A redirect has no body.
        const body = status >= 300 && status < 400 ? "" : await response.text();
        if (open.has(key)) log.add({ url, status, body });
      };
      const done = read()
        .catch(() => {
          if (open.has(key)) log.add({ url, status: 0, body: null });
        })
        .finally(() => open.delete(key));
      open.set(key, { url, done });
    }
    await route.continue().catch(() => {});
  });
  return {
    async settled(limitMs) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((resolve) => (timer = setTimeout(resolve, limitMs)));
      await Promise.race([Promise.all([...open.values()].map((item) => item.done)), limit]);
      clearTimeout(timer);
      for (const { url } of open.values()) log.add({ url, status: 0, body: null });
      open.clear();
    },
  };
}

export function launchArgs(environment: EnvironmentName): string[] {
  return [`--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE ${new URL(ENVIRONMENTS[environment].base).host}`, "--disable-shared-workers"];
}

// Ends when the person closes the last tab, or when the browser stops.
export function waitForEnd(context: ClosingContext): Promise<void> {
  return new Promise((resolve) => {
    const watch = (page: ClosingPage): void => void page.on("close", () => context.pages().length === 0 && resolve());
    context.pages().forEach(watch);
    context.on("page", watch);
    context.on("close", resolve);
  });
}

export type CaptureOptions = {
  chromium: BrowserType;
  environment: EnvironmentName;
  port: number;
  // Resolves when the person stops the capture in the terminal.
  stopped: Promise<void>;
  // For a check against a loopback server with fake data. The capture command sets neither.
  headless?: boolean;
  args?: string[];
};

export async function runCapture(options: CaptureOptions): Promise<CaptureResult> {
  const { chromium, environment, port, stopped, headless = false, args = launchArgs(environment) } = options;
  const uiOrigin = `http://localhost:${port}`;
  // The launcher handles the signals. Playwright would stop the process before the launcher writes the mocks.
  const browser = await chromium.launch({ headless, args, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
  try {
    const context = await browser.newContext({ viewport: null, serviceWorkers: "block", acceptDownloads: false });
    const log = new CaptureLog({ environment, uiOrigin });
    const capture = await attachCapture(context, log);
    const page = await context.newPage();
    let closed = false;
    const ended = Promise.race([waitForEnd(context), stopped]).then(() => void (closed = true));
    try {
      await page.goto(`${uiOrigin}/apps/assist/`);
    } catch {
      // The page load also fails when the person closes the window or stops the capture. The event can come just after.
      await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 200))]);
      if (!closed) throw new Error(`No page at ${uiOrigin}/apps/assist/. Start pnpm dev first, with the same ASSIST_PORT.`);
    }
    await ended;
    await capture.settled(SETTLE_MS);
    return log.result();
  } finally {
    await browser.close().catch(() => {});
  }
}
