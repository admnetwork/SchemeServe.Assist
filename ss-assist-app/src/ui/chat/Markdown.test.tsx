// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";
import { literalText, plainText } from "./markdown-blocks";

// The Markdown of a chat reply (slice 13 Task 10, and "The injection boundary", point 4). The text is from a model, so no
// part of it becomes an address or HTML. All texts are made up.

afterEach(cleanup);

const ALLOWED = new Set(["DIV", "P", "UL", "OL", "LI", "STRONG", "CODE", "PRE", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "BLOCKQUOTE"]);

function show(text: string, open = false): HTMLElement {
  return render(<Markdown text={text} open={open} />).container;
}

function names(root: HTMLElement): string[] {
  return [...root.querySelectorAll("*")].map((element) => element.tagName);
}

describe("Markdown", () => {
  it("shows paragraphs, lists, bold text, code, and tables", () => {
    const root = show("One **two**\n\n- a\n- `b`\n\n3. c\n\n| h | i |\n|---|---|\n| 1 | 2 |\n\n```\nlet x\n```");
    expect(root.querySelector("p strong")?.textContent).toBe("two");
    expect([...root.querySelectorAll("ul > li")].map((item) => item.textContent)).toEqual(["a", "b"]);
    expect(root.querySelector("ol")?.getAttribute("start")).toBe("3");
    expect([...root.querySelectorAll("th")].map((cell) => cell.textContent)).toEqual(["h", "i"]);
    expect([...root.querySelectorAll("td")].map((cell) => cell.textContent)).toEqual(["1", "2"]);
    expect(root.querySelector("pre code")?.textContent).toBe("let x");
  });

  // Slice 19 Task 21.
  it("shows a quote as a quote, with no mark", () => {
    const root = show("Before\n\n> A rule can **still** hold it.");
    expect(root.querySelector("blockquote p")?.textContent).toBe("A rule can still hold it.");
    expect(root.textContent).not.toContain(">");
  });

  it("shows a hidden value that starts with the mark of a quote as text", () => {
    const root = show(literalText("> Quillet Ltd"));
    expect(root.querySelector("blockquote")).toBeNull();
    expect(root.textContent).toBe("> Quillet Ltd");
  });

  it("shows a heading as bold text", () => {
    const root = show("## The roof");
    expect(root.querySelector("p strong")?.textContent).toBe("The roof");
  });

  it.each([
    ["an image", "![roof](https://example.invalid/x.png?d=1)"],
    ["a link", "[press here](https://example.invalid/)"],
    ["a script link", "[press here](javascript:alert(1))"],
    ["a reference link", "[press here][1]\n[1]: https://example.invalid/"],
    ["an address in angle brackets", "<https://example.invalid/>"],
    ["a bare address", "https://example.invalid/?a=b"],
    ["raw HTML", '<img src="https://example.invalid/x.png" onerror="alert(1)"><b>x</b>'],
    ["a script", "<script>alert(1)</script>"],
    ["a comment", "<!-- hidden -->"],
    ["an entity", "&lt;b&gt;"],
  ])("shows %s as plain text", (_label, text) => {
    for (const source of [text, `**${text}**`, `- ${text}`, `# ${text}`, `> ${text}`, `| a |\n|---|\n| ${text} |`]) {
      const root = show(source);
      expect(root.textContent).toContain(text.split("\n")[0]);
      expect(names(root).filter((name) => !ALLOWED.has(name))).toEqual([]);
      const attributes = [...root.querySelectorAll("*")].flatMap((element) => element.getAttributeNames());
      expect(attributes.filter((name) => !["class", "start", "tabindex", "role", "aria-label"].includes(name))).toEqual([]);
      cleanup();
    }
  });

  it("keeps the elements of a complete block when the reply grows", () => {
    const start = "One\n\nTwo\n\n| a |\n|---|\n| 1 |\n";
    const { container, rerender } = render(<Markdown text={start} open />);
    const [one, row] = [container.querySelector("p"), container.querySelector("tbody tr")];
    rerender(<Markdown text={`${start}| 2 |\n| 3`} open />);
    expect(container.querySelector("p")).toBe(one);
    expect(container.querySelector("tbody tr")).toBe(row);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
  });
});

describe("a real value in place of a label", () => {
  const VALUES = ["**Bold** `x` | y", "- item", "1. first", "# head", "| a | b |\n|---|---|", "```", "<img src=x onerror=alert(1)>", "[a](https://example.com)", "a\\|b"];

  it.each(VALUES)("shows %j as plain text, and never as structure or HTML", (value) => {
    for (const [before, after, tag] of [["", "", "P"], ["**", "**", "STRONG"], ["`", "`", "CODE"], ["- ", "", "LI"], ["| h |\n|---|\n| ", " |", "TD"], ["```\n", "\n```", "CODE"]]) {
      const root = show(`${before}${literalText(value)}${after}`);
      const holder = [...root.querySelectorAll(tag)].at(-1);
      expect(holder?.textContent).toBe(value.replace(/\s+/g, " "));
      expect(holder?.children).toHaveLength(0);
      cleanup();
    }
    expect(plainText(literalText(value))).toBe(value.replace(/\s+/g, " "));
  });
});

// The injection boundary, point 4 (slice 13 Task 20). It reads each file of the chat, so a new one gets the check too.
describe("the elements of the chat", () => {
  const files = import.meta.glob<string>(["./*.tsx", "!./*.test.tsx"], { query: "?raw", import: "default", eager: true });

  // An address in one of these elements or attributes can carry data to another site.
  it.each(Object.entries(files))("%s makes no link, image, frame, form, or HTML", (_path, source) => {
    expect(source.match(/<(?:a|img|image|iframe|form|object|embed|video|audio|source|link|base)\b|\b(?:href|src|srcSet|action|formAction|style|dangerouslySetInnerHTML)=|\b(?:inner|outer)HTML\b|insertAdjacentHTML|createElement\(/g) ?? []).toEqual([]);
  });

  it("reads the files that show a reply", () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["./ChatReplyView.tsx", "./Markdown.tsx", "./ToolLine.tsx"]));
  });
});
