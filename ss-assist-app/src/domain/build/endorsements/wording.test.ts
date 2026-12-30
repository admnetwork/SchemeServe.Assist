import { describe, expect, it } from "vitest";
import { wordingNodes, type WordingNode } from "./wording";

// The wording view of an endorsement body: a tree of the allowed tags and text only, so that the UI never renders the
// HTML of the file as HTML. Plan: Task 3, the note from the Task 1 review.

function text(value: string): WordingNode {
  return { kind: "text", text: value };
}

describe("wordingNodes", () => {
  it("keeps the allowed tags and the text", () => {
    expect(wordingNodes("<p>One <strong>two</strong><br />three</p><ul><li>Item</li></ul>")).toEqual([
      {
        kind: "element",
        tag: "p",
        attributes: {},
        children: [text("One "), { kind: "element", tag: "strong", attributes: {}, children: [text("two")] }, { kind: "element", tag: "br", attributes: {}, children: [] }, text("three")],
      },
      { kind: "element", tag: "ul", attributes: {}, children: [{ kind: "element", tag: "li", attributes: {}, children: [text("Item")] }] },
    ]);
  });

  it("keeps the list attributes type, start, and value, with valid values only", () => {
    expect(wordingNodes('<ol type="a" start="3" style="color:red"><li value="7">x</li></ol><ol type="x" start="y"></ol>')).toEqual([
      { kind: "element", tag: "ol", attributes: { type: "a", start: 3 }, children: [{ kind: "element", tag: "li", attributes: { value: 7 }, children: [text("x")] }] },
      { kind: "element", tag: "ol", attributes: {}, children: [] },
    ]);
  });

  it("drops each other tag and attribute, and keeps its text as text", () => {
    expect(wordingNodes('<p onclick="x()"><a href="javascript:x()">Link</a><img src="x" onerror="y()"><table><tr><td>Cell</td></tr></table></p>')).toEqual([
      { kind: "element", tag: "p", attributes: {}, children: [text("Link"), text("Cell")] },
    ]);
  });

  it("keeps the text of a script as text and never as an element", () => {
    const nodes = wordingNodes("<script>alert(1)</script>");
    expect(nodes).toEqual([text("alert(1)")]);
  });

  it("decodes the common character references in text", () => {
    expect(wordingNodes("A &amp; B &lt;c&gt; &quot;d&quot; &#39;e&#39; &#x41;&nbsp;&copy;")).toEqual([text("A & B <c> \"d\" 'e' A &copy;")]);
  });

  it("closes the open elements at an end tag of an outer element, and ignores a stray end tag", () => {
    expect(wordingNodes("<p><em>one</p>two</strong>")).toEqual([
      { kind: "element", tag: "p", attributes: {}, children: [{ kind: "element", tag: "em", attributes: {}, children: [text("one")] }] },
      text("two"),
    ]);
  });

  it("keeps div and span with no attribute", () => {
    expect(wordingNodes('<div class="x" style="color:red"><span style="font-weight:bold" onclick="y()">Text</span></div>')).toEqual([
      { kind: "element", tag: "div", attributes: {}, children: [{ kind: "element", tag: "span", attributes: {}, children: [text("Text")] }] },
    ]);
  });

  it("skips comments", () => {
    expect(wordingNodes("a<!-- hidden -->b")).toEqual([text("a"), text("b")]);
  });
});
