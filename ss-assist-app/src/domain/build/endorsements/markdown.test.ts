import { describe, expect, it } from "vitest";
import { checkBodyHtml, htmlToMarkdown, markdownToHtml, normaliseHtml } from "./markdown";

// The conversion of an endorsement body between HTML and Markdown. Plan: docs/specs/doing/slice-11-build-from-specification-plan.md,
// Task 1. Synthetic bodies only. They copy the tag shapes of the real bodies: text at the top with <br />, strong with a
// space inside, em, lists after text, p blocks, and elements with attributes.

function roundTrip(html: string): string {
  return markdownToHtml(htmlToMarkdown(html));
}

describe("htmlToMarkdown", () => {
  it("writes strong, b, and em as Markdown emphasis", () => {
    expect(htmlToMarkdown("A <strong>bold</strong> word")).toBe("A **bold** word");
    expect(htmlToMarkdown("An <em>italic</em> word")).toBe("An _italic_ word");
    expect(htmlToMarkdown("A <b>heavy</b> word")).toBe("A __heavy__ word");
  });

  it("writes a line break as a backslash at the end of the line", () => {
    expect(htmlToMarkdown("Line one<br />Line two<br /><br />Line four")).toBe("Line one\\\nLine two\\\n\\\nLine four");
  });

  it("writes lists with a marker on each item", () => {
    expect(htmlToMarkdown("Intro<ol><li>One</li><li>Two</li></ol>After")).toBe("Intro\n1. One\n2. Two\nAfter");
    expect(htmlToMarkdown("<ul><li>Red</li><li>Blue</li></ul>")).toBe("- Red\n- Blue");
  });

  it("writes p blocks as paragraphs with a blank line between them", () => {
    expect(htmlToMarkdown("<p>First</p><p>Second <strong>part</strong></p>")).toBe("First\n\nSecond **part**");
  });

  it("escapes the Markdown characters of the text", () => {
    expect(htmlToMarkdown("5 * 3 = 15, a_b, c\\d")).toBe("5 \\* 3 = 15, a\\_b, c\\\\d");
    expect(htmlToMarkdown("Note<br />- not a list<br />1. not a list<br /># not a heading")).toBe(
      "Note\\\n\\- not a list\\\n1\\. not a list\\\n\\# not a heading",
    );
  });

  it("keeps an element with an attribute, and any other tag, as HTML", () => {
    expect(htmlToMarkdown('<ol type="a"><li>One</li></ol>')).toBe('<ol type="a"><li>One</li></ol>');
    expect(htmlToMarkdown('A <span style="color:red">red*</span> word')).toBe('A <span style="color:red">red*</span> word');
    expect(htmlToMarkdown("<div>Block</div>")).toBe("<div>Block</div>");
  });
});

describe("markdownToHtml", () => {
  it("reads blank-line paragraphs as p blocks", () => {
    expect(markdownToHtml("First\n\nSecond")).toBe("<p>First</p><p>Second</p>");
  });

  it("reads one paragraph as text with no p", () => {
    expect(markdownToHtml("Only **this**")).toBe("Only <strong>this</strong>");
  });

  it("reads _ inside a word as text", () => {
    expect(markdownToHtml("snake_case_name and _em_")).toBe("snake_case_name and <em>em</em>");
  });

  it("keeps an HTML element whole across a blank line", () => {
    expect(markdownToHtml("<div>a\n\nb</div>\n\nNext")).toBe("<div>a\n\nb</div><p>Next</p>");
    expect(markdownToHtml("Text <span>a\n\nb</span> end")).toBe("Text <span>a\n\nb</span> end");
  });

  it("keeps an emphasis marker that is not closed as text", () => {
    expect(markdownToHtml("A **open")).toBe("A **open");
  });
});

describe("round trip", () => {
  it.each([
    ["text with breaks and emphasis", "<strong>Title </strong><br /><br />It is agreed that <em>the cover</em> excludes it.<br />End"],
    ["text then list then text", "Intro:<ol><li>The <strong>first</strong> item</li><li>The second<br />on two lines</li></ol>After the list"],
    ["nested lists", "<ol><li>Top<ol><li>Inner one</li><li>Inner two</li></ol>Back in top</li><li>Next</li></ol>"],
    ["a list that starts an item", "<ul><li><ol><li>Deep</li></ol></li></ul>"],
    ["a break before and after a list", "A<br /><ul><li>x</li></ul><br />B"],
    ["a break at the end", "Text<br />"],
    ["p blocks with a list", "<p>First</p><ul><li>One</li><li>Two</li></ul><p>Last <em>word</em></p>"],
    ["p blocks with breaks", "<p>A<br /><br />B<br />C</p><p>D</p>"],
    ["emphasis in emphasis", "<strong>Bold <em>and italic</em></strong> and <b>heavy <em>it</em></b> and <em>it <b>heavy</b></em>"],
    ["adjacent emphasis", "<strong>a</strong><strong>b</strong><em>c</em><em>d</em><b>e</b><em>f</em>"],
    ["emphasis across a break", "<strong>one<br />two</strong>"],
    ["markdown characters", "a*b_c\\d #e<br /># f<br />- g<br />12. h<br />-i"],
    ["entities", "&quot;Quoted&quot; &amp; 5 &lt; 6"],
    ["tabs and spaces", "Col\tvalue<br />\tIndented<br />  two spaces"],
    ["a single p", "<p>Alone</p>"],
    ["a p in text", "Lead<p>Para</p>Tail"],
    ["two lists in a row", "<ol><li>a</li></ol><ul><li>b</li></ul>"],
    ["an empty strong", "A<strong></strong>B"],
    ["a list after text in an item", "<ol><li>x<ul><li>y<br />z</li></ul>w</li></ol>"],
    ["emphasis inside a word", "un<em>usual</em>ly and a<b>b</b>c and <em>x</em>y and z<em>w</em>"],
    ["a list item that starts like a field", "<ul><li>Type: Property</li><li>insurer: ABC</li></ul>"],
    ["an ol with ten items", `<ol>${Array.from({ length: 11 }, (_, i) => `<li>Item ${i + 1}<br />more</li>`).join("")}</ol>`],
  ])("keeps %s", (_name, html) => {
    expect(roundTrip(html)).toBe(html);
  });

  it.each([
    ["an ol with type", '<ol type="a"><li>One</li><li>Two</li></ol>'],
    ["an ol with start", '<ol start="3" type="i"><li>Three</li></ol>'],
    ["an ol with escaped quotes", "<ol type=&quot;a&quot;><li>One</li></ol>"],
    ["an ol with style", '<ol style="margin-left:20px"><li>A *star*</li></ol>'],
    ["an li with value", '<ol><li value="4">Four</li></ol>'],
    ["a span with style", 'Text <span style="font-weight:bold">a_b</span> more'],
    ["a div", "<div>Block <strong>text</strong></div>After"],
    ["a p with style", '<p style="font-size:10pt">Styled</p><p>Plain</p>'],
    ["a br with an attribute", 'A<br type="_moz" />B'],
    ["an unclosed tag", "A <strong>never closed"],
    ["a stray end tag", "A </em> B"],
    ["a less-than sign", "a <b and c"],
    ["a comment", "A <!-- note --> B"],
  ])("keeps %s as HTML", (_name, html) => {
    expect(roundTrip(html)).toBe(html);
  });

  it("gives the same HTML after whitespace normalisation for whitespace in lists and br forms", () => {
    const html = "Intro<ol>\n  <li>One</li>\n  <li>Two</li>\n</ol> After<br>End<br/>";
    expect(roundTrip(html)).not.toBe(html);
    expect(normaliseHtml(roundTrip(html))).toBe(normaliseHtml(html));
  });
});

describe("checkBodyHtml", () => {
  it("finds nothing in the tags and attributes of the real bodies", () => {
    expect(checkBodyHtml('<p style=&quot;font-size:10pt;&quot;>a</p><ol type="a" start="2"><li value="3"><strong>b</strong></li></ol><br />')).toEqual({ unsafe: [], unusual: [] });
  });
});

describe("normaliseHtml", () => {
  it("collapses whitespace and the forms of br", () => {
    expect(normaliseHtml("  A\n\tB <br>C<br/>D <ol> <li> x </li> </ol> ")).toBe("A B<br />C<br />D<ol><li>x</li></ol>");
  });
});
