// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { pageFrame, pageView } from "./template-page";

// The page view of a document template (slice 19 Task 27). scripts/template-page.test.mjs opens it in Chromium. All texts are made up.

afterEach(() => vi.restoreAllMocks());

const bodyOf = (source: string) => /<body[^]*<\/body>/.exec(pageView(source).html)![0];

describe("the page of a template", () => {
  it("keeps the words, the tables, and the tokens", () => {
    const body = '<h1 align="center">Schedule</h1><table border="1"><tbody><tr><td colspan="2">[[Client.Name]] &amp; &lt;Co&gt;</td></tr></tbody></table><br>';
    expect(bodyOf(body)).toBe(`<body>${body}</body>`);
  });

  it.each([
    ["a script", "<script>alert(1)</script>a"],
    ["a handler", '<p onclick="alert(1)">a</p>'],
    ["a link", '<a href="https://example.invalid/">a</a>'],
    ["a link of a script", '<a href="javascript:alert(1)">a</a>'],
    ["a style", '<style>p{background:url(https://example.invalid/a.png)}</style><p style="background:url(//example.invalid/b.png)" class="c" id="d">a</p>'],
    ["a background", '<table background="https://example.invalid/a.png"><tr><td>a</td></tr></table>'],
    ["a head that loads", '<head><base href="https://example.invalid/"><link rel="preconnect" href="https://example.invalid/"><link rel="stylesheet" href="https://example.invalid/a.css"><meta http-equiv="refresh" content="0;url=https://example.invalid/"></head>a'],
    ["a link and a refresh in the body", '<link rel="dns-prefetch" href="https://example.invalid/"><meta http-equiv="refresh" content="0;url=https://example.invalid/">a'],
    ["a form", '<form action="https://example.invalid/"><input name="b"><button formaction="https://example.invalid/">a</button></form>'],
    ["a frame and an object", '<iframe src="https://example.invalid/"></iframe><object data="https://example.invalid/"></object><embed src="https://example.invalid/">a'],
    ["an SVG and MathML", '<svg><a href="https://example.invalid/"><text>b</text></a></svg><math><mtext>b</mtext></math>a'],
    ["a comment", "<!-- https://example.invalid/ -->a"],
    ["a second policy", `<meta http-equiv="Content-Security-Policy" content="default-src *">a`],
  ])("drops %s and keeps the text", (_name, source) => {
    const view = new DOMParser().parseFromString(pageView(source).html, "text/html");
    expect(view.body.textContent!.replace("[Image]", "")).toBe("a");
    expect(view.querySelectorAll("a, script, style, link, base, form, input, button, iframe, object, embed, svg, math")).toHaveLength(0);
    expect(Array.from(view.body.querySelectorAll("*")).flatMap((element) => element.getAttributeNames())).toEqual([]);
    expect(Array.from(view.querySelectorAll("meta[http-equiv]"), (meta) => meta.getAttribute("content"))).toEqual(["default-src 'none'; base-uri 'none'; form-action 'none'"]);
    expect(pageView(source).html).not.toMatch(/example\.invalid|javascript/);
  });

  it("does not let a value end its attribute", () => {
    expect(bodyOf(`<p align='"><script>alert(1)</script>'>a</p>`)).toBe('<body><p align="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">a</p></body>');
  });

  it("names the place of an image", () => {
    expect(bodyOf('<img src="data:image/png;base64,AA==" alt="Made-up <logo>"><img src="a.png">')).toBe("<body>[Image: Made-up &lt;logo&gt;][Image]</body>");
  });

  it.each([
    ["<p>a</p>", false],
    ['<img src="a.png">', true],
    ["<style>p{}</style>", true],
    ['<p style="color:red">a</p>', true],
    ['<link rel="stylesheet" href="a.css">', true],
    ['<body background="a.png">', true],
  ])("knows if the view of %s leaves something out: %s", (source, answer) => {
    expect(pageView(source).leavesOut).toBe(answer);
  });
});

describe("the policy of a page", () => {
  it("allows no load, no base, and no form", () => {
    const head = pageView("<p>a</p>").html.split("<body>")[0];
    expect(head).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">`);
  });
});

describe("the frame of a page", () => {
  function made() {
    const create = vi.spyOn(document, "createElement");
    const host = pageFrame("<p>Made-up words</p>", "Page of a.qsd");
    const frame = create.mock.results.map(({ value }) => value as Element).find((element) => element.localName === "iframe") as HTMLIFrameElement;
    return { host, frame };
  }

  it("has an empty sandbox, no address, and a title", () => {
    const { frame } = made();
    expect(["sandbox", "src", "allow", "referrerpolicy", "title"].map((name) => frame.getAttribute(name))).toEqual(["", null, null, "no-referrer", "Page of a.qsd"]);
    expect(frame.getAttribute("srcdoc")).toBe("<p>Made-up words</p>");
  });

  // Clarity records the attributes that it finds. It replaces attachShadow after the app loads, to see new roots.
  it("keeps the words of the template out of the reach of a recorder", () => {
    const seen = vi.spyOn(Element.prototype, "attachShadow");
    const { host } = made();
    expect(host.shadowRoot).toBeNull();
    expect(host.outerHTML).toBe('<div class="file-viewer__frame"></div>');
    expect(seen).not.toHaveBeenCalled();
  });
});
