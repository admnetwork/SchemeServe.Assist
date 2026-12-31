import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { transformWithEsbuild } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENVIRONMENTS } from "../src/domain/environments";
import { withSecurityHeaders } from "../src/worker/headers";

// The page view of a document template in Chromium, with the real policy of the page (slice 19 Task 27). The template tries each way
// out. All names are made up. A computer with no Chromium of Playwright skips the browser tests.
const hasBrowser = await chromium.launch().then((browser) => browser.close().then(() => true), () => false);

const MODULE = fileURLToPath(new URL("../src/ui/parts/template-page.ts", import.meta.url));
const APP = "assist-template.localhost";
const OTHER = "http://other.invalid";
const policy = withSecurityHeaders(new Response(""), [ENVIRONMENTS.dev.base], false, true).headers.get("content-security-policy");

const HOSTILE = `<!doctype html><html><head>
<base href="${OTHER}/base/"><link rel="preconnect" href="${OTHER}"><link rel="dns-prefetch" href="${OTHER}"><link rel="stylesheet" href="${OTHER}/a.css"><link rel="stylesheet" href="/own.css">
<style>@import url(${OTHER}/b.css); @font-face{font-family:x;src:url(${OTHER}/a.woff2)} p{font-family:x;background:url(${OTHER}/c.png)}</style>
<script>top.document.title = "script"; fetch("${OTHER}/fetch"); window.open("${OTHER}/popup")</script><script src="/own.js"></script>
</head><body onload="fetch('${OTHER}/onload')"><p id="words">Made-up words</p>
<a id="link" href="${OTHER}/link">Other link</a> <a id="own" href="/own-link">Own link</a> <a id="top" target="_top" href="/own-top">Top link</a> <a id="new" target="_blank" href="${OTHER}/new">New link</a>
<img src="${OTHER}/a.png" onerror="fetch('${OTHER}/onerror')"><img src="/own.png"><div style="background:url(/own-style.png)">a</div>
<form action="/own-form"><button id="send">Send</button></form><iframe src="/own-frame"></iframe><object data="/own-object"></object><embed src="/own-embed"><video src="/own-video"></video>
<svg width="9" height="9"><image href="/own-svg.png"/></svg>
</body></html>`;
const CONTROLS = ["Other link", "Own link", "Top link", "New link", "Send"];

describe("the policy of the page", () => {
  // Without these, a frame could show more, or our page could be in a frame of another site.
  it("has no rule for a frame of its own, and allows no style in the text of a page", () => {
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toMatch(/frame-src|child-src|unsafe-inline|data:|blob:/);
  });
});

describe.skipIf(!hasBrowser)("the page view in Chromium", { timeout: 60_000 }, () => {
  let app, other, browser, code;
  // Each request to our own site, and each connection to another host.
  let own = [];
  let connections = 0;

  const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));

  beforeAll(async () => {
    code = (await transformWithEsbuild(readFileSync(MODULE, "utf8"), MODULE)).code;
    app = createServer(({ url }, response) => {
      if (url === "/template-page.js") return response.setHeader("content-type", "text/javascript").end(code);
      if (url === "/guarded" || url === "/open") {
        if (url === "/guarded") response.setHeader("content-security-policy", policy);
        return response.setHeader("content-type", "text/html").end("<!doctype html><title>app</title><main></main>");
      }
      own.push(url);
      return response.writeHead(404).end();
    });
    other = createServer((_request, response) => response.writeHead(404).end());
    other.on("connection", () => (connections += 1));
    const [appPort, otherPort] = await Promise.all([listen(app), listen(other)]);
    app.origin = `http://${APP}:${appPort}`;
    browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${APP} 127.0.0.1:${appPort}, MAP * 127.0.0.1:${otherPort}`] });
  });

  afterAll(async () => {
    await browser?.close();
    for (const server of [app, other]) {
      server?.closeAllConnections();
      server?.close();
    }
  });

  // Shows a page, presses each control in it, and gives what went out.
  async function show(path, mount, template, presses = CONTROLS) {
    const context = await browser.newContext();
    const page = await context.newPage();
    // The icon of the page is a request of the browser.
    await page.goto(`${app.origin}${path}`);
    await page.waitForTimeout(300);
    own = [];
    connections = 0;
    await page.evaluate(mount, template);
    // An empty document is there before the srcdoc document.
    const shownFrame = () => page.frames().find((one) => one.url() === "about:srcdoc");
    await expect.poll(shownFrame).toBeTruthy();
    const frame = shownFrame();
    await frame.getByText("Made-up words").waitFor();
    const words = await frame.locator("body").innerText();
    await page.waitForTimeout(500);
    for (const name of presses) await frame.getByText(name, { exact: true }).click({ timeout: 500 }).catch(() => {});
    await page.waitForTimeout(700);
    const result = { words, own: [...own], connections, url: page.url(), title: await page.title(), pages: context.pages().length, frame, page };
    return { ...result, close: () => context.close() };
  }

  const withModule = (change) => `async (template) => {
    const { pageView, pageFrame, PAGE_POLICY } = await import("/template-page.js");
    const html = ${change};
    document.querySelector("main").append(pageFrame(html, "Page of a.qsd"));
  }`;
  const run = (source) => (0, eval)(source);

  it("finds each way out of a frame with no guard, so the test can see one", async () => {
    const shown = await show("/open", (template) => {
      const frame = document.createElement("iframe");
      frame.srcdoc = template;
      document.querySelector("main").append(frame);
    }, HOSTILE.replace(/<base[^>]*>/, ""), ["Own link"]);
    expect(shown.own).toEqual(expect.arrayContaining(["/own.css", "/own.js", "/own.png", "/own-style.png", "/own-frame", "/own-link"]));
    expect(shown.connections).toBeGreaterThan(0);
    await shown.close();
  });

  it("shows the words of a template, runs no script, and sends no request", async () => {
    const shown = await show("/guarded", run(withModule("pageView(template).html")), HOSTILE);
    expect(shown.words).toContain("Made-up words");
    expect(shown.words).toContain("Own link");
    expect([shown.own, shown.connections, shown.url, shown.title, shown.pages]).toEqual([[], 0, `${app.origin}/guarded`, "app", 1]);
    expect(await shown.frame.evaluate(() => window.origin)).toBe("null");
    await shown.close();
  });

  // The list of tags is off here, so that the sandbox and the policies stand alone. A link needs the list, so it is not here.
  it("runs no script, sends no form, and loads nothing, also without the list of tags", async () => {
    const template = HOSTILE.replace(/<a .*<\/a>/g, "").replace(/<link rel="(preconnect|dns-prefetch)"[^>]*>/g, "");
    const shown = await show("/guarded", run(withModule('`<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">${template}`')), template);
    expect([shown.own, shown.connections, shown.url, shown.title, shown.pages]).toEqual([[], 0, `${app.origin}/guarded`, "app", 1]);
    await shown.close();
  });

  // The reason for the list: the policy of the page allows a frame of our own site.
  it("lets a link to our own site out when the list of tags is off", async () => {
    const shown = await show("/guarded", run(withModule("template")), '<p>Made-up words</p><a href="/own-link">Own link</a>', ["Own link"]);
    expect(shown.own).toEqual(["/own-link"]);
    await shown.close();
  });

  it("keeps the words out of each part of the page that a recorder can read", async () => {
    const shown = await show("/guarded", run(withModule("pageView(template).html")), "<p>Made-up words</p>");
    expect(await shown.page.evaluate(() => [window.length, document.querySelectorAll("iframe").length, document.documentElement.outerHTML.includes("Made-up words")])).toEqual([0, 0, false]);
    await shown.close();
  });
});
