// Pictures of a design beside our panel: `pnpm designs E03 E10`. With no argument, it lists the boards with a state.
//
// Each picture has the artboard of design/handoff/ on the left and the V1 page with a synthetic state on the right. The
// pictures go to designs-out/, which git ignores. test/designs/ has the states.
// The run is offline. The browser gets the handoff files from the disk, and the page from a Vite server on a free port.
// Each other request stops, and so does each socket of a page or a worker. scripts/designs.test.mjs proves the sockets.
// The guard covers the browser only. It does not stop WebRTC, which the app does not use, or a call of the Vite server.
// The script changes no file of the handoff.
//
// Read a picture with care:
// - The window grows to the height of the longest panel. So a size in vh is not the size that a user sees. The states
//   of the S boards must handle the limit in vh of layout.css.
// - The fonts are substitutes. The run has no Graphik, Inter, or Roboto Mono of the web.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HANDOFF = path.resolve(ROOT, "../design/handoff/assist-main-screen");
const OUT = path.join(ROOT, "designs-out");
const BASE = "/apps/assist/";
// A host that does not exist. The browser gets each file of it from the handoff folder.
const HANDOFF_ORIGIN = "http://handoff.invalid";
// The only host that the browser can reach. A host below localhost is a secure context, which the hashes of a bundle need.
const APP_HOST = "assist-designs.localhost";
// The time for the page of one board. The board of a later batch does a whole import first.
const LIMIT_MS = 120_000;
// Boards at the same time.
const AT_ONCE = 4;
// The largest height of a Chromium picture is 16,384 pixels.
const MAX_HEIGHT = 16_000;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };

/** Reads the board ids of the command line. `known` has the ids with a state. */
export function parseArgs(args, known) {
  if (args.length === 0) return { kind: "list" };
  const byName = new Map(known.map((id) => [id.toLowerCase(), id]));
  const unknown = args.filter((arg) => !byName.has(arg.toLowerCase()));
  if (unknown.length > 0) return { kind: "error", text: `No state for ${unknown.join(", ")}. Boards with a state: ${known.join(", ")}.` };
  return { kind: "boards", ids: [...new Set(args.map((arg) => byName.get(arg.toLowerCase())))] };
}

/** Finds the artboard file of a board. */
export function boardFile(id, files) {
  return files.find((file) => file === `${id}.dc.html` || (file.startsWith(`${id}-`) && file.endsWith(".dc.html")));
}

/** Gives the size of an artboard from canvas.json, and its theme from its file name. */
export function boardLook(file, canvas) {
  const { w: width, h: height } = canvas.boards[file];
  return { width, height, theme: file.includes("-dark-") ? "dark" : "light" };
}

/** Maps a URL path to a file of the handoff. The artboards load support.js from a folder that does not have it. */
export function handoffPath(pathname) {
  // The path starts with "/", so normalize removes each "..".
  const file = path.posix.normalize(decodeURIComponent(pathname)).replace(/^\/+/, "");
  if (file.startsWith("_blob/")) return undefined;
  return file === "support.js" ? "_runtime/support.js" : file;
}

/** Gives the answer for a URL path of the handoff. A path that is not a readable file gives 404. */
export function handoffAnswer(pathname) {
  try {
    const file = handoffPath(pathname);
    if (file === undefined) return { status: 404 };
    return { status: 200, body: readFileSync(path.join(HANDOFF, file)), contentType: TYPES[path.extname(file)] ?? "application/octet-stream" };
  } catch {
    // A path that does not decode, a folder, or no file.
    return { status: 404 };
  }
}

/** Gives the result of `work`, or an error that names the board after `ms`. */
export function withLimit(work, ms, id) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`The page of ${id} was not ready in ${ms / 1000} s.`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export const appOrigin = (port) => `http://${APP_HOST}:${port}`;

/** Chromium arguments that give one address for the app, and none for each other host, IP addresses included. */
export function browserArgs(port) {
  return [`--host-resolver-rules=MAP ${APP_HOST} 127.0.0.1:${port}, MAP * ~NOTFOUND`];
}

/** Lets a context reach the app and the handoff files only. browserArgs stops what a route does not see, such as a socket of a worker. */
export async function guard(context, origin) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    return url.origin === HANDOFF_ORIGIN ? route.fulfill(handoffAnswer(url.pathname)) : route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    // The Vite client loads the page again when its socket closes. So that socket stays open, with no server behind it.
    if (new URL(socket.url()).host !== new URL(origin).host) return socket.close();
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// The server does not read vite.config.ts, because its proxy goes to the Worker of `pnpm dev`.
async function startVite() {
  const { createServer } = await import("vite");
  const server = await createServer({
    root: ROOT,
    configFile: false,
    base: BASE,
    logLevel: "error",
    // A cache of its own, so that a run does not change the cache of `pnpm dev`.
    cacheDir: "node_modules/.vite-designs",
    define: { __ASSIST_VERSION__: JSON.stringify("design pictures") },
    // Vite does not see the JSX runtime in its scan. A dependency that it finds late gives the page a second React.
    optimizeDeps: { entries: ["test/designs/index.html"], include: ["react/jsx-dev-runtime"] },
    server: { host: "127.0.0.1", port: await freePort(), strictPort: true, hmr: false, watch: null },
    plugins: [
      {
        // The page reads and writes with no pause, as the tests of the whole page do.
        name: "assist-designs-no-read-pause",
        transform(code, id) {
          if (!id.split("?")[0].endsWith("/src/client/retry.ts")) return undefined;
          const text = code.replace(/READ_PAUSE_MS = (?:1000|1e3)/, "READ_PAUSE_MS = 0");
          if (text === code) throw new Error("scripts/designs.mjs did not find the read pause in src/client/retry.ts.");
          return { code: text, map: null };
        },
      },
    ],
  });
  await server.listen();
  return server;
}

// The page scrolls each panel. So make the window as high as the longest panel, and the picture shows the full panel.
async function growToContent(page, width, height) {
  let now = height;
  for (let turn = 0; turn < 8 && now < MAX_HEIGHT; turn += 1) {
    // The page sets the height of a panel after the window changes. A measure before that finds nothing hidden.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const hidden = await page.evaluate(() => Math.max(...[document.scrollingElement, ...document.querySelectorAll(".panel__scroll, .panel__body, .find-page")].map((box) => box.scrollHeight - box.clientHeight)));
    if (hidden <= 0) return now;
    now = Math.min(MAX_HEIGHT, now + hidden);
    await page.setViewportSize({ width, height: now });
  }
  return now;
}

async function pictureOfArtboard(context, file, { width, height }) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  // support.js gets React from a CDN, unless the page has it already.
  for (const script of ["react.js", "react-dom.js"]) await page.addInitScript({ path: path.join(HANDOFF, "_runtime", script) });
  await page.goto(`${HANDOFF_ORIGIN}/${file}`);
  // The runtime hides x-dc, and draws the artboard with React beside it.
  await page.waitForFunction(() => document.body.innerText.trim().length > 100);
  // The web font for code is not on the disk, and the fallback of a computer can be a serif font. So name one that is.
  await page.addStyleTag({ content: '@font-face{font-family:"Roboto Mono";src:local("Liberation Mono"),local("DejaVu Sans Mono"),local("Menlo"),local("Consolas")}' });
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ fullPage: true });
}

async function pictureOfPanel(context, origin, id, { width, height }) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.goto(`${origin}${BASE}test/designs/index.html?board=${id}`);
  await page.waitForFunction(() => window.designs !== undefined);
  const { error, unanswered } = await page.evaluate(() => window.designs);
  if (error) throw new Error(error);
  if (unanswered.length > 0) throw new Error(`The state has no answer for ${[...new Set(unanswered)].join(", ")}.`);
  if (errors.length > 0) throw new Error(errors[0]);
  await page.mouse.move(0, 0);
  await growToContent(page, width, height);
  // A step can move the scroll position of a panel, and leave a focus ring that a mouse does not give.
  await page.evaluate(() => {
    document.activeElement?.blur();
    document.querySelectorAll("*").forEach((box) => box.scrollTo?.(0, 0));
  });
  return page.screenshot();
}

async function joinPictures(browser, id, file, left, right, width, out) {
  const page = await browser.newPage({ viewport: { width: 2 * width + 24, height: 400 } });
  const image = (png) => `<img src="data:image/png;base64,${png.toString("base64")}" width="${width}">`;
  await page.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:${width}px ${width}px;gap:0 24px;background:#999;align-items:start}p{margin:0;padding:8px 20px;background:#fff;color:#000;font:700 16px sans-serif}img{display:block}</style>
    <p>${id}: design (${file})</p><p>${id}: V1</p>${image(left)}${image(right)}`,
  );
  await page.waitForFunction(() => [...document.images].every((picture) => picture.complete));
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

async function makePicture(browser, origin, id, at, file, look) {
  const context = await browser.newContext({ locale: "en-GB", timezoneId: "UTC", colorScheme: look.theme, reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    // Before the first page, because the clock is that of the whole context.
    await context.clock.setFixedTime(new Date(at));
    await guard(context, origin);
    // withLimit gives the error with the board, so no wait of a page ends before it.
    context.setDefaultTimeout(LIMIT_MS + 5000);
    const [left, right] = await Promise.all([pictureOfArtboard(context, file, look), withLimit(pictureOfPanel(context, origin, id, look), LIMIT_MS, id)]);
    const out = path.join(OUT, `${id}.png`);
    await joinPictures(browser, id, file, left, right, look.width, out);
    return out;
  } finally {
    await context.close();
  }
}

async function main(args) {
  if (!existsSync(HANDOFF)) {
    console.error(`designs: ${HANDOFF} does not exist. Run the script in the Assist repo.`);
    return 1;
  }
  const started = Date.now();
  const files = readdirSync(HANDOFF);
  const canvas = JSON.parse(readFileSync(path.join(HANDOFF, "canvas.json"), "utf8"));
  const server = await startVite();
  let browser;
  try {
    const { BOARDS } = await server.ssrLoadModule("/test/designs/index.ts");
    const known = Object.keys(BOARDS);
    const asked = parseArgs(args, known);
    if (asked.kind === "error") {
      console.error(`designs: ${asked.text}`);
      return 1;
    }
    if (asked.kind === "list") {
      console.log("Boards with a state. Give one or more ids: pnpm designs E03 E10");
      for (const id of known) console.log(`  ${id.padEnd(9)}${canvas.boards[boardFile(BOARDS[id].like ?? id, files)].title}`);
      return 0;
    }
    mkdirSync(OUT, { recursive: true });
    const { chromium } = await import("@playwright/test");
    const { port } = server.config.server;
    browser = await chromium.launch({ args: browserArgs(port) });
    const origin = appOrigin(port);
    const waiting = [...asked.ids];
    let failed = 0;
    const work = async () => {
      for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
        const { at, like, theme } = BOARDS[id];
        const file = boardFile(like ?? id, files);
        try {
          console.log(await makePicture(browser, origin, id, at, file, { ...boardLook(file, canvas), ...(theme ? { theme } : {}) }));
        } catch (error) {
          failed += 1;
          console.error(`designs: ${id} failed. ${error.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    console.log(`designs: ${asked.ids.length - failed} of ${asked.ids.length} pictures in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    return failed > 0 ? 1 : 0;
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
