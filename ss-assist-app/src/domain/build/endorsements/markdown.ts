// The conversion of an endorsement body between HTML and Markdown. Plan: docs/specs/doing/slice-11-build-from-specification-plan.md,
// Task 1. Core keeps the body as HTML. The endorsement file keeps it as Markdown, so that a person can read and edit it.
//
// The converter is our own and covers a small set of tags: p, br, strong, b, em, ol, ul, and li. An element with an
// attribute, any other tag, a comment, and a tag that is not closed stay as HTML, as the source wrote them. Text keeps
// its HTML entities. The rules of the Markdown:
// - strong is **text**, b is __text__, em is _text_. A backslash escapes \, *, and _ in the text.
// - br is a backslash at the end of the line.
// - A list item starts with "1. " or "- " at the start of the line. The lines that follow the item are indented to
//   the text of the item. A nested list is indented in the same way.
// - A body of p blocks gives paragraphs with a blank line between them. A body with no blank line has no p.
//   So a body with text outside a p, or with one p only, keeps each p as HTML.
// - A text line that starts with "#", "- ", or "1. " escapes that character, so that it is not a heading or a list.
// Newlines in the HTML are whitespace. The writer changes each one to a space.

import { nextTag, readTagAt, tagsOf, UNCLOSED, type Tag } from "./tag";

type HtmlNode =
  | { kind: "text"; text: string }
  | { kind: "br" }
  | { kind: "raw"; html: string }
  | { kind: "element"; name: string; plain: boolean; html: string; children: HtmlNode[] };

const PLAIN_BR = /^<br\s*\/?>$/;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
// A pre block stays HTML. The writer changes its newlines to spaces, as it does in all HTML, so a pre loses its line
// layout. No body of the labs bundles holds a pre (plan, "Facts found while planning").
const BLOCK = new Set(["p", "ol", "ul", "div", "table", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);
const DELIMITER: Readonly<Record<string, string>> = { strong: "**", b: "__", em: "_" };
const ESCAPABLE = "\\*_#-.:";
const WORD_CHAR = /[\p{L}\p{N}]/u;
const LIST_LINE = /^(\d+\.|-)(?: (.*))?$/;

// A start tag that has an end tag: not a void element, and not written as "<x />".
function isStartTag(tag: Tag): boolean {
  return tag.kind === "start" && !tag.selfClosing && !VOID.has(tag.name);
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && WORD_CHAR.test(char);
}

function oneLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ");
}

// ---- HTML to a tree ----

type Frame = { name: string; startTag: string; start: number; children: HtmlNode[] };

// A lenient parse. An end tag with no open element stays as a raw tag. An element that is not closed gives its start
// tag as a raw tag, and its children move to its parent.
function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  const stack: Frame[] = [];
  const out = (): HtmlNode[] => stack[stack.length - 1]?.children ?? root;
  const unclose = (frame: Frame): void => {
    out().push({ kind: "raw", html: frame.startTag }, ...frame.children);
  };
  let last = 0;
  for (const found of tagsOf(html)) {
    const tag = html.slice(found.start, found.end);
    const at = found.start;
    if (at > last) out().push({ kind: "text", text: html.slice(last, at) });
    last = found.end;
    const name = found.name;
    if (found.kind === "comment") {
      out().push({ kind: "raw", html: tag });
    } else if (found.kind === "end") {
      const open = stack.map((frame) => frame.name).lastIndexOf(name);
      if (open < 0) {
        out().push({ kind: "raw", html: tag });
        continue;
      }
      while (stack.length - 1 > open) {
        const frame = stack.pop();
        if (frame) unclose(frame);
      }
      const frame = stack.pop();
      if (!frame) continue;
      const plain = frame.startTag === `<${name}>` && tag === `</${name}>`;
      out().push({ kind: "element", name, plain, html: html.slice(frame.start, last), children: frame.children });
    } else if (!isStartTag(found)) {
      out().push(name === "br" && PLAIN_BR.test(tag) ? { kind: "br" } : { kind: "raw", html: tag });
    } else {
      stack.push({ name, startTag: tag, start: at, children: [] });
    }
  }
  if (last < html.length) out().push({ kind: "text", text: html.slice(last) });
  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame) unclose(frame);
  }
  return root;
}

function isBlankText(node: HtmlNode): boolean {
  return node.kind === "text" && node.text.trim() === "";
}

// ---- Tree to Markdown ----

// The elements that stay HTML in the next write, and the ones that this write finds inside a word.
type WriteContext = { raw: Set<HtmlNode>; intraword: Set<HtmlNode> };

class MarkdownWriter {
  private text = "";
  private newlinePending = false;
  private lineStart = true;
  // The place of each _ delimiter, with the element that it opens or closes.
  private readonly underscores: Array<{ at: number; node: HtmlNode }> = [];

  readonly context: WriteContext;

  constructor(context: WriteContext) {
    this.context = context;
  }

  private flush(): void {
    if (this.newlinePending) this.text += "\n";
    this.newlinePending = false;
  }

  get atLineStart(): boolean {
    return this.lineStart;
  }

  addText(value: string): void {
    if (value === "") return;
    this.flush();
    let escaped = oneLine(value).replace(/[\\*_]/g, "\\$&");
    if (this.lineStart) {
      escaped = escaped
        .replace(/^#/, "\\#")
        .replace(/^-( |$)/, "\\-$1")
        .replace(/^(\d+)\.( |$)/, "$1\\.$2")
        // A list item "- Type: x" or "- Insurer: x" would read as the field line of a section.
        .replace(/^(type|insurer):/i, "$1\\:");
    }
    this.text += escaped;
    this.lineStart = false;
  }

  addSyntax(value: string): void {
    if (value === "") return;
    this.flush();
    this.text += oneLine(value);
    this.lineStart = false;
  }

  addDelimiter(value: string, node: HtmlNode): void {
    this.flush();
    if (value.startsWith("_")) this.underscores.push({ at: this.text.length, node });
    this.text += value;
    this.lineStart = false;
  }

  addBreak(): void {
    this.flush();
    this.text += "\\";
    this.endLine();
  }

  // Ends the line. The newline goes in only when more text follows, so that a body ends with no empty line.
  endLine(): void {
    this.newlinePending = true;
    this.lineStart = true;
  }

  addLines(lines: string[]): void {
    this.flush();
    this.text += lines.join("\n");
    this.lineStart = false;
  }

  // The Markdown, with no line that holds only whitespace. A blank line separates paragraphs, so a body with no p
  // must have none. Such a line holds only whitespace from the HTML, so it can go.
  // It also adds to the context each element whose _ delimiter is in a run with a word character on both sides, because
  // markdownToHtml reads such a run as text. A run can join the delimiters of more than one element.
  finish(): string {
    for (const { at, node } of this.underscores) {
      let start = at;
      while (this.text[start - 1] === "_" && this.text[start - 2] !== "\\") start -= 1;
      let end = at;
      while (this.text[end] === "_") end += 1;
      if (isWordChar(this.text[start - 1]) && isWordChar(this.text[end])) this.context.intraword.add(node);
    }
    return this.text
      .split("\n")
      .filter((line) => line.trim() !== "")
      .join("\n");
  }
}

function isListElement(node: HtmlNode): boolean {
  if (node.kind !== "element" || !node.plain || (node.name !== "ol" && node.name !== "ul")) return false;
  const items = node.children.filter((child) => !isBlankText(child));
  return items.length > 0 && items.every((child) => child.kind === "element" && child.name === "li" && child.plain);
}

// Inline content. `open` holds the converted inline elements around the node, nearest last.
function writeInline(node: HtmlNode, writer: MarkdownWriter, open: readonly string[]): void {
  if (node.kind === "text") return writer.addText(node.text);
  if (node.kind === "br") return writer.addBreak();
  if (node.kind === "raw") return writer.addSyntax(node.html);
  const delimiter = DELIMITER[node.name];
  // A run of _ is read from left to right. __ that opens b inside _ reads as the end of em, so b inside em stays HTML.
  const convert =
    delimiter !== undefined &&
    node.plain &&
    node.children.length > 0 &&
    !open.includes(node.name) &&
    !(node.name === "b" && open[open.length - 1] === "em");
  if (!convert || writer.context.raw.has(node)) return writer.addSyntax(node.html);
  writer.addDelimiter(delimiter, node);
  for (const child of node.children) writeInline(child, writer, [...open, node.name]);
  writer.addDelimiter(delimiter, node);
}

function writeList(list: Extract<HtmlNode, { kind: "element" }>, writer: MarkdownWriter): void {
  if (!writer.atLineStart) writer.endLine();
  const items = list.children.filter((child): child is Extract<HtmlNode, { kind: "element" }> => child.kind === "element");
  const lines: string[] = [];
  items.forEach((item, index) => {
    const marker = list.name === "ol" ? `${index + 1}. ` : "- ";
    const inner = new MarkdownWriter(writer.context);
    writeFlow(item.children, inner);
    const [first = "", ...rest] = inner.finish().split("\n");
    lines.push(marker + first, ...rest.map((line) => " ".repeat(marker.length) + line));
  });
  writer.addLines(lines);
  writer.endLine();
}

// Content where a list can start: the top of a body with no p blocks, and the inside of a list item.
// A list right after another list would join it, so the second list stays HTML.
function writeFlow(nodes: HtmlNode[], writer: MarkdownWriter): void {
  let afterList = false;
  nodes.forEach((node) => {
    if (node.kind === "element" && isListElement(node) && !afterList) {
      writeList(node, writer);
      afterList = true;
      return;
    }
    writeInline(node, writer, []);
    if (!isBlankText(node)) afterList = isListElement(node);
  });
}

function isParagraph(node: HtmlNode): boolean {
  if (node.kind !== "element" || node.name !== "p" || !node.plain) return false;
  const content = node.children.filter((child) => !isBlankText(child));
  if (content.length === 0) return false;
  // One element that stays HTML would read back as an HTML block with no p.
  if (content.length === 1 && node.children.length === 1) {
    const only = content[0];
    if (only.kind === "raw") return false;
    if (only.kind === "element" && (DELIMITER[only.name] === undefined || !only.plain || only.children.length === 0)) return false;
  }
  return true;
}

function writeBlock(node: HtmlNode, context: WriteContext): string {
  const writer = new MarkdownWriter(context);
  if (node.kind === "raw") {
    writer.addSyntax(node.html);
  } else if (node.kind === "element") {
    if (isParagraph(node)) for (const child of node.children) writeInline(child, writer, []);
    else if (isListElement(node)) writeList(node, writer);
    else writer.addSyntax(node.html);
  }
  return writer.finish();
}

export function htmlToMarkdown(html: string): string {
  const nodes = parseHtml(html);
  const blocks = nodes.filter((node) => !isBlankText(node));
  const paragraphForm =
    blocks.length >= 2 && blocks.every((node) => node.kind === "element" && BLOCK.has(node.name)) && blocks.some(isParagraph);
  // A _ delimiter inside a word reads as text. Each such element stays HTML, and the write runs again. Each pass adds
  // at least one element to `raw`, so the loop ends.
  const raw = new Set<HtmlNode>();
  for (;;) {
    const context: WriteContext = { raw, intraword: new Set() };
    let markdown: string;
    if (paragraphForm) {
      markdown = blocks.map((block) => writeBlock(block, context)).join("\n\n");
    } else {
      const writer = new MarkdownWriter(context);
      writeFlow(nodes, writer);
      markdown = writer.finish();
    }
    if (context.intraword.size === 0) return markdown;
    for (const node of context.intraword) raw.add(node);
  }
}

// ---- Markdown to HTML ----

type InlineFrame = { kind: "root" | "strong" | "b" | "em"; html: string };

// The end of the HTML element that starts at `from`, or undefined when it is not closed.
function rawElementEnd(text: string, from: number, name: string): number | undefined {
  let depth = 1;
  for (const tag of tagsOf(text, from)) {
    if (tag.name !== name) continue;
    if (tag.kind === "end") depth -= 1;
    else if (isStartTag(tag)) depth += 1;
    if (depth === 0) return tag.end;
  }
  return undefined;
}

function readInline(text: string): string {
  const stack: InlineFrame[] = [{ kind: "root", html: "" }];
  const top = (): InlineFrame => stack[stack.length - 1];
  const append = (value: string): void => {
    top().html += value;
  };
  const open = (kind: InlineFrame["kind"]): void => {
    stack.push({ kind, html: "" });
  };
  const close = (): void => {
    const frame = stack.pop();
    if (frame) append(`<${frame.kind}>${frame.html}</${frame.kind}>`);
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      const next = text[index + 1];
      if (next === undefined || next === "\n") {
        append("<br />");
        index += 2;
      } else if (ESCAPABLE.includes(next)) {
        append(next);
        index += 2;
      } else {
        append("\\");
        index += 1;
      }
    } else if (char === "*" || char === "_") {
      let run = 0;
      while (text[index + run] === char) run += 1;
      // A run of _ inside a word, such as snake_case, is text.
      if (char === "_" && isWordChar(text[index - 1]) && isWordChar(text[index + run])) {
        append(char.repeat(run));
        index += run;
        continue;
      }
      index += run;
      while (run > 0) {
        const kind = top().kind;
        if (char === "*") {
          if (run >= 2 && kind === "strong") close();
          else if (run >= 2) open("strong");
          else append("*");
          run -= run >= 2 ? 2 : 1;
        } else if (kind === "em") {
          close();
          run -= 1;
        } else if (run >= 2) {
          if (kind === "b") close();
          else open("b");
          run -= 2;
        } else {
          open("em");
          run -= 1;
        }
      }
    } else if (char === "<") {
      const tag = readTagAt(text, index);
      if (tag === undefined || tag === UNCLOSED) {
        append("<");
        index += 1;
        continue;
      }
      const end = isStartTag(tag) ? rawElementEnd(text, tag.end, tag.name) : undefined;
      const stop = end ?? tag.end;
      append(text.slice(index, stop));
      index = stop;
    } else {
      append(char);
      index += 1;
    }
  }
  // A marker that is not closed is text.
  while (stack.length > 1) {
    const frame = stack.pop();
    if (frame) append(DELIMITER[frame.kind] + frame.html);
  }
  return stack[0].html;
}

function readList(lines: string[], start: number): { html: string; next: number } {
  const ordered = /^\d/.test(lines[start]);
  const items: string[] = [];
  let index = start;
  for (let match = LIST_LINE.exec(lines[index] ?? ""); match && /^\d/.test(match[1]) === ordered; match = LIST_LINE.exec(lines[index] ?? "")) {
    const indent = " ".repeat(match[1].length + 1);
    const body = [match[2] ?? ""];
    index += 1;
    while (index < lines.length && lines[index].startsWith(indent)) {
      body.push(lines[index].slice(indent.length));
      index += 1;
    }
    items.push(`<li>${readFlow(body.join("\n"))}</li>`);
  }
  const name = ordered ? "ol" : "ul";
  return { html: `<${name}>${items.join("")}</${name}>`, next: index };
}

function readFlow(text: string): string {
  const lines = text.split("\n");
  let html = "";
  let run: string[] = [];
  const flush = (): void => {
    if (run.length > 0) html += readInline(run.join("\n"));
    run = [];
  };
  let index = 0;
  while (index < lines.length) {
    if (LIST_LINE.test(lines[index])) {
      flush();
      const list = readList(lines, index);
      html += list.html;
      index = list.next;
    } else {
      run.push(lines[index]);
      index += 1;
    }
  }
  flush();
  return html;
}

function isRawBlock(block: string): boolean {
  if (!block.startsWith("<")) return false;
  const tag = readTagAt(block, 0);
  if (tag === undefined || tag === UNCLOSED || tag.kind === "end") return false;
  const end = isStartTag(tag) ? rawElementEnd(block, tag.end, tag.name) : tag.end;
  return end === block.length;
}

function readBlock(block: string): string {
  if (isRawBlock(block)) return block;
  if (LIST_LINE.test(block.split("\n")[0])) return readFlow(block);
  return `<p>${readInline(block)}</p>`;
}

// The ranges of the text that an HTML element covers, from its start tag to its end tag. An element that is not closed
// covers its start tag only.
function rawRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (let tag = nextTag(text, 0); tag; ) {
    const end = isStartTag(tag) ? rawElementEnd(text, tag.end, tag.name) : undefined;
    if (end !== undefined) ranges.push([tag.start, end]);
    tag = nextTag(text, end ?? tag.end);
  }
  return ranges;
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const isBlank = (line: string): boolean => line.trim() === "";
  while (lines.length > 0 && isBlank(lines[0])) lines.shift();
  while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop();
  // A blank line inside an HTML element does not separate paragraphs, so that the element stays whole.
  const ranges = rawRanges(lines.join("\n"));
  let offset = 0;
  const separators = lines.map((line) => {
    const at = offset;
    offset += line.length + 1;
    return isBlank(line) && !ranges.some(([start, end]) => start < at && at < end);
  });
  if (!separators.includes(true)) return readFlow(lines.join("\n"));
  const blocks: string[] = [];
  let current: string[] = [];
  lines.forEach((line, index) => {
    if (!separators[index]) {
      current.push(line);
    } else if (current.length > 0) {
      blocks.push(current.join("\n"));
      current = [];
    }
  });
  if (current.length > 0) blocks.push(current.join("\n"));
  return blocks.map(readBlock).join("");
}

// ---- Checks of the HTML of a body ----

// The tags and the attributes of the endorsement bodies of the labs bundles (plan, "Facts found while planning"), and
// dir, which 2 of them use. data-* attributes stay unusual.
export const USUAL_TAGS: ReadonlySet<string> = new Set(["p", "br", "strong", "b", "em", "ol", "ul", "li", "div", "span"]);
export const USUAL_ATTRIBUTES: ReadonlySet<string> = new Set(["style", "type", "start", "value", "dir"]);
const UNSAFE_ELEMENTS: ReadonlySet<string> = new Set(["script", "iframe", "object", "embed", "style", "meta", "base", "link", "form", "svg", "math", "frame", "frameset", "portal", "applet", "plaintext"]);
// The attributes that hold a URL. A URL may use only these schemes. A URL with no scheme is relative, and stays.
const URL_ATTRIBUTES: ReadonlySet<string> = new Set(["href", "src", "action", "formaction", "xlink:href", "background", "poster", "cite", "srcset", "ping"]);
const SAFE_SCHEMES: ReadonlySet<string> = new Set(["http", "https", "mailto"]);
const SCHEME = /^([a-z][a-z0-9+.-]*):/;

// The character of a numeric character reference. As a browser does, 0, a surrogate, and a value above 0x10FFFF give
// U+FFFD, so that no value throws.
function charOf(code: number): string {
  if (!Number.isSafeInteger(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\uFFFD";
  return String.fromCodePoint(code);
}

// An attribute value as a browser reads a URL: character references decoded, and spaces and control characters taken
// out, so that "jav&#x61;script:" and "java script:" are found. Quotes at the start go, for a value quoted with &quot;.
function decodedValue(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_all, hex: string) => charOf(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_all, digits: string) => charOf(Number(digits)))
    .replace(/&colon;/gi, ":")
    .replace(/&(tab|newline);/gi, "")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/[\s\u0000-\u001f]/g, "")
    .replace(/^["']+/, "")
    .toLowerCase();
}

// The HTML of a body that Assist does not save as it is, and the HTML that a person should check. tag.ts reads the
// tags as a browser does.
// - `unsafe`: a script, iframe, object, embed, style, meta, base, link, form, svg, or math element, an on* attribute, a
//   URL with a scheme other than http, https, or mailto, a javascript: URL in any attribute, and a "<" that starts a
//   tag with no closing ">". This check reads a tag at each "<", in comments and attribute values too, so a comment
//   or a quote cannot hide a tag from it.
// - `unusual`: each tag and attribute that the real bodies do not use, from the tags in the order a browser reads them,
//   and url( or position:fixed in a style.
export function checkBodyHtml(html: string): { unsafe: string[]; unusual: string[] } {
  const unsafe = new Set<string>();
  const unusual = new Set<string>();
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at + 1)) {
    const tag = readTagAt(html, at);
    if (tag === UNCLOSED) unsafe.add("a tag with no closing >");
    if (tag === undefined || tag === UNCLOSED || tag.kind === "comment") continue;
    if (UNSAFE_ELEMENTS.has(tag.name)) unsafe.add(`the element ${tag.name}`);
    for (const { name, value } of tag.attributes) {
      if (name.startsWith("on")) unsafe.add(`the attribute ${name}`);
      const url = decodedValue(value);
      if (url.includes("javascript:")) unsafe.add("a javascript: URL");
      const scheme = SCHEME.exec(url)?.[1];
      if (URL_ATTRIBUTES.has(name) && scheme !== undefined && !SAFE_SCHEMES.has(scheme)) unsafe.add(`a ${scheme}: URL`);
    }
  }
  for (const tag of tagsOf(html)) {
    if (tag.kind === "comment") continue;
    if (!USUAL_TAGS.has(tag.name)) unusual.add(`the tag ${tag.name}`);
    for (const { name, value } of tag.attributes) {
      if (!name.startsWith("on") && !USUAL_ATTRIBUTES.has(name)) unusual.add(`the attribute ${name}`);
      if (name !== "style") continue;
      const style = decodedValue(value);
      if (style.includes("url(")) unusual.add("url( in a style");
      if (style.includes("position:fixed")) unusual.add("position:fixed in a style");
    }
  }
  return { unsafe: [...unsafe], unusual: [...unusual] };
}

// HTML with the whitespace that does not change what a person sees taken out: each run of whitespace is one space,
// each form of br is <br />, and whitespace next to a block tag or a br goes. The read-back compare uses it.
export function normaliseHtml(html: string): string {
  return html
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>/gi, "<br />")
    .replace(/\s*(<\/?(?:p|ol|ul|li|div|br)(?:\s[^<>]*)?\/?>)\s*/gi, "$1")
    .trim();
}
