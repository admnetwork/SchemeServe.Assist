// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { plainText } from "./plain-text";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("plainText", () => {
  it("does not parse a text with no tag and no entity", () => {
    const parser = vi.spyOn(window, "DOMParser");
    expect(plainText("  Shop \n name  ")).toBe("Shop name");
    expect(parser).not.toHaveBeenCalled();
    expect(plainText("Shop &amp; name")).toBe("Shop & name");
    expect(plainText("<b>Shop</b>")).toBe("Shop");
    expect(parser).toHaveBeenCalledTimes(2);
  });

  it("removes the tags and keeps the text", () => {
    expect(plainText("<b>Can you confirm</b>")).toBe("Can you confirm");
    expect(plainText('<span style="color:red">Shop</span> <i>name</i>')).toBe("Shop name");
  });

  it("decodes the entities", () => {
    expect(plainText("Fish &amp; chips &lt;3 &pound;5&nbsp;max")).toBe("Fish & chips <3 £5 max");
  });

  it("collapses the white space and trims it", () => {
    expect(plainText("  Shop \n\t name  ")).toBe("Shop name");
  });

  it("keeps a space where a line break or a block ends", () => {
    expect(plainText("Line one<br>Line two<br/>Line three")).toBe("Line one Line two Line three");
    expect(plainText("<p>One</p><p>Two</p><div>Three</div>")).toBe("One Two Three");
  });

  it("leaves out the content of script and style elements", () => {
    expect(plainText("Hi<script>alert(1)</script><style>b { color: red }</style> there")).toBe("Hi there");
  });

  it("gives an empty text for null, undefined, and a text with tags only", () => {
    expect(plainText(null)).toBe("");
    expect(plainText(undefined)).toBe("");
    expect(plainText("")).toBe("");
    expect(plainText("<br><p></p>")).toBe("");
  });

  it("puts no element from the text in the live document", () => {
    const before = document.body.innerHTML;
    expect(plainText('<img src="x" onerror="document.title = \'hit\'"><b id="planted">Bold</b>')).toBe("Bold");
    expect(document.getElementById("planted")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(document.body.innerHTML).toBe(before);
    expect(document.title).not.toBe("hit");
  });
});
