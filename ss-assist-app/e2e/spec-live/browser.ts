import type { BrowserContext, Page } from "@playwright/test";
import type { SpecCore } from "./core";
import { readPage } from "./page-state";
import type { Screen } from "./steps";

// The page of the start-to-end run in Chromium, and the router of its requests.

export type Traffic = {
  consoleErrors: string[];
  failedRequests: string[];
  // Each request that had no place to go. One is sufficient to stop the run.
  refused: string[];
};

// The font files of src/ui/tokens.css. The router stops them with no record, and the page uses another font.
const FONTS = /^https:\/\/frontend\.schemeserve\.com\/frontend\/fonts\/[^/]+\.woff2$/;

const corsOf = (headers: Record<string, string>) => ({
  "access-control-allow-origin": headers.origin ?? "*",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
  "access-control-allow-headers": headers["access-control-request-headers"] ?? "authorization, content-type, accept",
  vary: "Origin",
});

// Only the origin of the page gets its requests. The fake SchemeServe answers the dev API, and no other request leaves the browser.
export async function guardTraffic(context: BrowserContext, page: Page, origin: string, core: SpecCore): Promise<Traffic> {
  const traffic: Traffic = { consoleErrors: [], failedRequests: [], refused: core.refused };
  page.on("console", (message) => {
    if (message.type() === "error" && !FONTS.test(message.location().url)) traffic.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => traffic.consoleErrors.push(`${error.name}: ${error.message}`));
  page.on("requestfailed", (request) => {
    // Assist closes the request of a model call when it has the result, and Chromium reports that as an abort. The collector of the model
    // calls has each call that failed or that stopped before its end.
    if (request.url() === `${origin}/apps/assist/api/act` && request.failure()?.errorText === "net::ERR_ABORTED") return;
    if (!FONTS.test(request.url())) traffic.failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "no reason"}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) traffic.failedRequests.push(`${response.request().method()} ${response.url()}: HTTP ${response.status()}`);
  });
  await context.routeWebSocket(/.*/, async (socket) => {
    core.refused.push(`WebSocket ${socket.url()}`);
    await socket.close();
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const [url, method, headers] = [request.url(), request.method(), request.headers()];
    if (new URL(url).origin === origin) return route.continue();
    if (FONTS.test(url)) return route.abort("blockedbyclient");
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: corsOf(headers) });
    const bytes = request.postDataBuffer();
    const isJson = headers["content-type"]?.includes("json") ?? false;
    const body = bytes === null ? undefined : isJson ? bytes.toString("utf8") : new Blob([new Uint8Array(bytes)]);
    const response = await core.answer({ method, url, headers, body });
    if (response === undefined) return route.abort("failed");
    return route.fulfill({ status: response.status, headers: { ...corsOf(headers), "content-type": response.headers.get("content-type") ?? "application/json" }, body: Buffer.from(await response.arrayBuffer()) });
  });
  return traffic;
}

const PRESS_MS = 30_000;

export function browserScreen(page: Page, address: string): Screen {
  return {
    open: async () => {
      await page.goto(address);
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
    },
    read: () => page.evaluate(readPage),
    press: async ({ index, name }) => {
      const button = page.locator("button").nth(index);
      const now = await button.evaluate((one) => (one.getAttribute("aria-label") ?? one.textContent ?? "").replace(/\s+/g, " ").trim());
      if (now !== name) throw new Error(`The page changed before the press of "${name}". The button there is now "${now}".`);
      await button.click({ timeout: PRESS_MS });
    },
    choose: async (at, value) => {
      await page.locator("select").nth(at).selectOption(value, { timeout: PRESS_MS });
    },
    toggle: (at) => page.locator("input").nth(at).click({ timeout: PRESS_MS }),
    fillAt: (at, value) => page.locator("input").nth(at).fill(value, { timeout: PRESS_MS }),
    writeAt: (at, value) => page.locator("textarea").nth(at).fill(value, { timeout: PRESS_MS }),
    retype: async (at, value) => {
      const cell = page.locator('[data-column="value"]').nth(at);
      await cell.dblclick({ timeout: PRESS_MS });
      const box = cell.locator("input");
      await box.fill(value, { timeout: PRESS_MS });
      await box.press("Enter", { timeout: PRESS_MS });
    },
    fill: (label, value) => page.getByLabel(label, { exact: true }).first().fill(value, { timeout: PRESS_MS }),
    has: async (label) => (await page.getByLabel(label, { exact: true }).count()) > 0,
    attach: (label, path) => page.getByLabel(label, { exact: true }).setInputFiles(path, { timeout: PRESS_MS }),
  };
}

const HIGHEST = 16_000;

// A picture of the full page. The panel of Assist scrolls inside the page, so the window first gets the height of the longest part.
export async function fullPicture(page: Page, path: string): Promise<void> {
  const before = page.viewportSize() ?? { width: 1680, height: 900 };
  const height = await page.evaluate(() => Math.max(...[...document.querySelectorAll("*")].map((one) => one.scrollHeight)));
  await page.setViewportSize({ width: before.width, height: Math.min(Math.max(height + 200, before.height), HIGHEST) });
  try {
    await page.screenshot({ path, fullPage: true, animations: "disabled" });
  } finally {
    await page.setViewportSize(before);
  }
}
