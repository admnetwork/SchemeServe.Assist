import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { BOARDS } from "../test/designs";
import { appOrigin, boardFile, boardLook, browserArgs, guard, handoffAnswer, handoffPath, parseArgs, withLimit } from "./designs.mjs";

// The pictures of `pnpm designs` (slice 19 Task 1). src/ui/designs.test.tsx opens each state.

const HANDOFF = fileURLToPath(new URL("../../design/handoff/assist-main-screen/", import.meta.url));
const inAssistRepo = existsSync(HANDOFF);
const FILES = ["B02-components.dc.html", "E03-export-plan.dc.html", "E19a-dark-export-plan.dc.html", "Main.dc.html"];

describe("parseArgs", () => {
  const known = ["E03", "E19a", "Main"];

  it("lists the boards when there is no argument", () => {
    expect(parseArgs([], known)).toEqual({ kind: "list" });
  });

  it("takes each board one time, in the given order, in any case", () => {
    expect(parseArgs(["main", "e03", "E19A", "E03"], known)).toEqual({ kind: "boards", ids: ["Main", "E03", "E19a"] });
  });

  it("names each unknown board and the known boards", () => {
    expect(parseArgs(["E03", "X9", "Z1"], known)).toEqual({ kind: "error", text: "No state for X9, Z1. Boards with a state: E03, E19a, Main." });
  });
});

describe("The files of the handoff", () => {
  it("finds the artboard of a board", () => {
    expect(boardFile("E03", FILES)).toBe("E03-export-plan.dc.html");
    expect(boardFile("Main", FILES)).toBe("Main.dc.html");
    expect(boardFile("E1", FILES)).toBeUndefined();
  });

  it("gives the size of the canvas and the theme of the file name", () => {
    const canvas = { boards: { "E03-export-plan.dc.html": { w: 1440, h: 2019 }, "E19a-dark-export-plan.dc.html": { w: 1440, h: 2019 } } };
    expect(boardLook("E03-export-plan.dc.html", canvas)).toEqual({ width: 1440, height: 2019, theme: "light" });
    expect(boardLook("E19a-dark-export-plan.dc.html", canvas).theme).toBe("dark");
  });

  it("maps the runtime scripts to their folder, and keeps each path in the handoff", () => {
    expect(handoffPath("/support.js")).toBe("_runtime/support.js");
    expect(handoffPath("/ds/schemeserve/styles.css")).toBe("ds/schemeserve/styles.css");
    expect(handoffPath("/_blob/9d5d")).toBeUndefined();
    expect(handoffPath("/%2e%2e/%2e%2e/README.md")).toBe("README.md");
  });

  it("give 404 for a path that is not a file", () => {
    for (const pathname of ["/%zz", "/%00", "/", "/ds", "/_blob/9d5d", "/not-here.js"]) expect(handoffAnswer(pathname)).toEqual({ status: 404 });
  });

  // The copy in the Workers repo has no design folder.
  it.skipIf(!inAssistRepo)("give the bytes and the type of a file", () => {
    expect(handoffAnswer("/support.js")).toMatchObject({ status: 200, contentType: "text/javascript" });
  });

  // The copy in the Workers repo has no design folder.
  it.skipIf(!inAssistRepo)("have one artboard with a size for each board with a state", () => {
    const files = readdirSync(HANDOFF);
    const canvas = JSON.parse(readFileSync(`${HANDOFF}canvas.json`, "utf8"));
    const ids = Object.keys(BOARDS);
    expect(ids).toEqual(expect.arrayContaining(["Main", "E01", "E03", "E06", "E10", "E12", "E13"]));
    // A state with no artboard of its own names the artboard beside it.
    const fileOf = (id) => boardFile(BOARDS[id].like ?? id, files);
    expect(ids.filter((id) => fileOf(id) === undefined)).toEqual([]);
    expect(ids.filter((id) => !(boardLook(fileOf(id), canvas).width > 0))).toEqual([]);
  });
});

describe("The build", () => {
  // vite build starts at index.html and follows the imports. So no file of the app may name the test folder.
  it("has no file of the app that imports a state or the script", () => {
    const root = fileURLToPath(new URL("../", import.meta.url));
    const app = readdirSync(`${root}src`, { recursive: true }).filter((file) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(app.length).toBeGreaterThan(100);
    const reaches = (text) => /["'(][^"'()\n]*\/(test|scripts)\//.test(text);
    expect(app.filter((file) => reaches(readFileSync(`${root}src/${file}`, "utf8")))).toEqual([]);
    expect(reaches(readFileSync(`${root}index.html`, "utf8"))).toBe(false);
  });
});

describe("The styles", () => {
  it("come from one list, for the app and for the pictures", () => {
    const read = (file) => readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8");
    const styles = (text) => [...text.matchAll(/^import "([^"]+)";$/gm)].map(([, file]) => file);
    expect(styles(read("src/ui/main.tsx"))).toEqual(["./styles"]);
    expect(styles(read("test/designs/page.tsx"))).toEqual(["../../src/ui/styles"]);
  });
});

describe("withLimit", () => {
  it("gives the result of work that ends in time", async () => {
    await expect(withLimit(Promise.resolve("done"), 1000, "E03")).resolves.toBe("done");
  });

  it("names the board when the work does not end", async () => {
    await expect(withLimit(new Promise(() => {}), 20, "E03")).rejects.toThrow("The page of E03 was not ready in 0.02 s.");
  });
});

// A real browser tries to connect to a local server that counts its connections. A computer with no Chromium of
// Playwright skips this test.
const hasBrowser = await chromium.launch().then((browser) => browser.close().then(() => true), () => false);

describe.skipIf(!hasBrowser)("The browser", () => {
  // Opens each socket in the page and in a worker, and waits until each one opens, fails, or closes.
  async function trySockets(page, urls) {
    await page.evaluate(async (list) => {
      const open = `(urls) => Promise.all(urls.map((url) => new Promise((done) => {
        setTimeout(done, 2000);
        try { const socket = new WebSocket(url); socket.onopen = socket.onerror = socket.onclose = done; } catch { done(); }
      })))`;
      const inWorker = new Promise((done) => {
        const source = `(${open})(${JSON.stringify(list)}).then(() => postMessage("done"))`;
        const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
        worker.onmessage = done;
      });
      await Promise.all([(0, eval)(open)(list), inWorker]);
    }, urls);
  }

  const listen = (server) => new Promise((done) => server.listen(0, () => done(server.address().port)));

  it("connects no socket of a page or a worker to another port or host", { timeout: 30_000 }, async () => {
    let connections = 0;
    const other = createNetServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    const app = createHttpServer((_request, response) => response.setHeader("content-type", "text/html").end("<!doctype html><p>app</p>"));
    const [otherPort, appPort] = await Promise.all([listen(other), listen(app)]);
    const lan = Object.values(networkInterfaces()).flat().find(({ family, internal }) => family === "IPv4" && !internal)?.address;
    const origin = appOrigin(appPort);
    const hosts = ["127.0.0.1", "localhost", "[::1]", "other.localhost", new URL(origin).hostname, ...(lan ? [lan] : [])];
    const urls = hosts.map((host) => `ws://${host}:${otherPort}/`);
    const browsers = [];
    try {
      // The control: a browser with no guard connects from the page and from the worker.
      const open = await chromium.launch();
      browsers.push(open);
      const free = await open.newPage();
      await free.goto(`http://localhost:${appPort}/`);
      await trySockets(free, [`ws://127.0.0.1:${otherPort}/`]);
      expect(connections).toBe(2);

      connections = 0;
      const guarded = await chromium.launch({ args: browserArgs(appPort) });
      browsers.push(guarded);
      const context = await guarded.newContext();
      await guard(context, origin);
      const page = await context.newPage();
      await page.goto(`${origin}/`);
      expect(await page.textContent("p")).toBe("app");
      await trySockets(page, urls);
      expect(connections).toBe(0);

      // The browser arguments stop them too, with no route.
      const bare = await guarded.newPage();
      await bare.goto(`${origin}/`);
      await trySockets(bare, urls);
      expect(connections).toBe(0);
    } finally {
      await Promise.all(browsers.map((browser) => browser.close()));
      app.closeAllConnections();
      app.close();
      other.close();
    }
  });
});
