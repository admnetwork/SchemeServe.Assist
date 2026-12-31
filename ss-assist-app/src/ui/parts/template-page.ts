// The page view of a document template (slice 19 Task 27). A QSD or HTML file holds HTML that Assist did not write, so the page
// has four guards:
// 1. pageView makes new HTML from a list of known tags and attributes. No name on the list holds a URL, a style, or a script. Only
//    this guard is proven against two things. One is a press on a link to our own site, because the policy of the page allows a
//    frame of our own site. The other is an early connection, from a preconnect or dns-prefetch link. The Chromium test does not
//    try such a link without the list.
// 2. The frame has an empty sandbox: no script, no origin, no form, no popup, and no navigation of the top window.
// 3. The document in the frame has its own policy, which allows no load at all.
// 4. The frame is a srcdoc document, so it also gets the policy of the page (src/worker/headers.ts).
// The policy of the page refuses the styles of a template, so the view does not try to keep them.

export const PAGE_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'";

const TAGS: ReadonlySet<string> = new Set(
  "address article aside b bdi bdo big blockquote body br caption center cite code col colgroup dd del details dfn dir div dl dt em fieldset figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i ins kbd legend li main mark nav ol p pre q s samp section small span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var wbr".split(" "),
);
const EMPTY: ReadonlySet<string> = new Set(["br", "col", "hr", "wbr"]);
const ATTRIBUTES: ReadonlySet<string> = new Set("align bgcolor border cellpadding cellspacing color colspan dir face height lang nowrap rowspan size span start text type valign width".split(" "));
// The content of these is not text of the page.
const NOT_TEXT: ReadonlySet<string> = new Set(["audio", "canvas", "datalist", "embed", "head", "iframe", "math", "object", "script", "select", "style", "svg", "template", "title", "video"]);
const IMAGES: ReadonlySet<string> = new Set(["img", "svg"]);
const NOT_LOADED = 'img, svg, picture, video, audio, object, embed, iframe, style, link[rel~="stylesheet" i], [style], [background], input[type="image" i]';

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function write(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escaped(node.nodeValue ?? "");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = element.localName;
  if (IMAGES.has(tag)) {
    const words = element.getAttribute("alt")?.trim();
    return escaped(words ? `[Image: ${words}]` : "[Image]");
  }
  if (NOT_TEXT.has(tag)) return "";
  const inner = Array.from(element.childNodes, write).join("");
  // An unknown tag goes, and its text stays. A link is such a tag.
  if (!TAGS.has(tag)) return inner;
  const attributes = Array.from(element.attributes)
    .filter(({ name }) => ATTRIBUTES.has(name))
    .map(({ name, value }) => ` ${name}="${escaped(value)}"`)
    .join("");
  return `<${tag}${attributes}>${EMPTY.has(tag) ? "" : `${inner}</${tag}>`}`;
}

// leavesOut: the template has an image or a style, which the page view does not load.
export type PageView = Readonly<{ html: string; leavesOut: boolean }>;

// DOMParser makes a separate document. It runs no script and loads nothing, and none of its nodes goes into a live document.
export function pageView(source: string): PageView {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const head = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}"><meta name="color-scheme" content="light"></head>`;
  return { html: `${head}${write(parsed.body)}</html>`, leavesOut: parsed.querySelector(NOT_LOADED) !== null };
}

// Clarity records each attribute that it finds, and it does not mask srcdoc (clarity-js, src/core/scrub.ts). So the frame is in a
// closed shadow root, which Clarity cannot open. Clarity also replaces attachShadow to see new roots. This module loads with the app,
// before Clarity starts, so it keeps the function of the browser. A test in Node has no Element.
const attachShadow = globalThis.Element?.prototype.attachShadow;

// The element to put in the page. It holds the frame, and it goes with its content when the viewer closes.
export function pageFrame(html: string, title: string): HTMLElement {
  const host = document.createElement("div");
  host.className = "file-viewer__frame";
  const frame = document.createElement("iframe");
  // The sandbox comes first. A frame takes its sandbox at the start of a load.
  frame.setAttribute("sandbox", "");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = title;
  // No style sheet of the app reaches the shadow root, and the policy refuses a style attribute. A style from script is allowed.
  // The page is a white sheet in both themes, as the printed document is.
  Object.assign(frame.style, { display: "block", width: "100%", height: "100%", border: "0", background: "white", colorScheme: "light" });
  frame.srcdoc = html;
  attachShadow.call(host, { mode: "closed" }).append(frame);
  return host;
}
