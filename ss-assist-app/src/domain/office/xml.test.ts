// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { XML_DECLARATION, xmlText } from "./xml";

// Each text goes through a real XML parser, as element text and as an attribute value. All text is made up.
function parsed(text: string): { element: string | null; attribute: string | null } {
  const xml = `${XML_DECLARATION}<a b="${xmlText(text)}">${xmlText(text)}</a>`;
  const root = new DOMParser().parseFromString(xml, "application/xml").documentElement;
  if (root.nodeName !== "a" || root.children.length > 0) throw new Error(`Not the one element: ${root.outerHTML}`);
  return { element: root.textContent, attribute: root.getAttribute("b") };
}

describe("xmlText", () => {
  it.each([
    ["the XML characters", `Tom & Co <b>"bold"</b> 'x' ]]> &amp; &#65; <!-- c --> <![CDATA[d]]>`],
    ["tabs and line ends", "a\tb\nc\rd\r\ne"],
    ["leading and trailing spaces", "  two spaces  "],
    ["right-to-left text", "שלום עולם, مرحبا"],
    ["emoji, with a joiner and a flag", "\u{1F468}‍\u{1F469}‍\u{1F467} \u{1F1EC}\u{1F1E7} \u{1F600}"],
    ["the last permitted characters", "\uD7FF\uE000\uFFFD\u{10FFFF}"],
    ["an empty text", ""],
  ])("gives back %s without change", (_, text) => {
    expect(parsed(text)).toEqual({ element: text, attribute: text });
  });

  it("replaces each character that XML 1.0 does not permit with U+FFFD", () => {
    const controls = Array.from({ length: 32 }, (_, code) => code).filter((code) => ![9, 10, 13].includes(code));
    for (const code of [...controls, 0xfffe, 0xffff]) {
      expect(parsed(`a${String.fromCharCode(code)}b`).element, `U+${code.toString(16)}`).toBe("a\uFFFDb");
    }
  });

  it("replaces each lone surrogate, and keeps each pair", () => {
    expect(parsed("a\uD83Db").element).toBe("a\uFFFDb");
    expect(parsed("a\uDE00b").element).toBe("a\uFFFDb");
    expect(parsed("\uD83D\uD83D\uDE00\uDE00").element).toBe("\uFFFD\u{1F600}\uFFFD");
  });
});
