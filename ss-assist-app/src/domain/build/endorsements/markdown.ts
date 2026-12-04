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

type HtmlNode =
  | { kind: "text"; text: string }
  | { kind: "br" }
  | { kind: "raw"; html: string }
  | { kind: "element"; name: string; plain: boolean; html: string; children: HtmlNode[] };

const TAG = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>/g;
const TAG_AT = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>/y;
const TAG_NAME = /^<\/?([a-zA-Z][a-zA-Z0-9]*)/;
const PLAIN_BR = /^<br\s*\/?>$/;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const BLOCK = new Set(["p", "ol", "ul", "div", "table", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);
const DELIMITER: Readonly<Record<string, string>> = { strong: "**", b: "__", em: "_" };
const ESCAPABLE = "\\*_#-.";
const LIST_LINE = /^(\d+\.|-)(?: (.*))?$/;

function tagName(tag: string): string {
  return (TAG_NAME.exec(tag)?.[1] ?? "").toLowerCase();
}

function isStartTag(tag: string): boolean {
  return !tag.startsWith("<!--") && !tag.startsWith("</") && !tag.endsWith("/>") && !VOID.has(tagName(tag));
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
  for (const match of html.matchAll(TAG)) {
    const tag = match[0];
    const at = match.index;
    if (at > last) out().push({ kind: "text", text: html.slice(last, at) });
    last = at + tag.length;
    const name = tagName(tag);
    if (tag.startsWith("<!--")) {
      out().push({ kind: "raw", html: tag });
    } else if (tag.startsWith("</")) {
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
    } else if (!isStartTag(tag)) {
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

class MarkdownWriter {
  private text = "";
  private newlinePending = false;
  private lineStart = true;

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
        .replace(/^(\d+)\.( |$)/, "$1\\.$2");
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
  finish(): string {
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
  if (!convert) return writer.addSyntax(node.html);
  writer.addSyntax(delimiter);
  for (const child of node.children) writeInline(child, writer, [...open, node.name]);
  writer.addSyntax(delimiter);
}

function writeList(list: Extract<HtmlNode, { kind: "element" }>, writer: MarkdownWriter): void {
  if (!writer.atLineStart) writer.endLine();
  const items = list.children.filter((child): child is Extract<HtmlNode, { kind: "element" }> => child.kind === "element");
  const lines: string[] = [];
  items.forEach((item, index) => {
    const marker = list.name === "ol" ? `${index + 1}. ` : "- ";
    const inner = new MarkdownWriter();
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
  for (const node of nodes) {
    if (node.kind === "element" && isListElement(node) && !afterList) {
      writeList(node, writer);
      afterList = true;
      continue;
    }
    writeInline(node, writer, []);
    if (!isBlankText(node)) afterList = isListElement(node);
  }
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

function writeBlock(node: HtmlNode): string {
  const writer = new MarkdownWriter();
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
  if (paragraphForm) return blocks.map(writeBlock).join("\n\n");
  const writer = new MarkdownWriter();
  writeFlow(nodes, writer);
  return writer.finish();
}

// ---- Markdown to HTML ----

type InlineFrame = { kind: "root" | "strong" | "b" | "em"; html: string };

// The end of the HTML element that starts at `from`, or undefined when it is not closed.
function rawElementEnd(text: string, from: number, name: string): number | undefined {
  const tags = new RegExp(TAG.source, "g");
  tags.lastIndex = from;
  let depth = 1;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    if (tagName(match[0]) !== name || match[0].startsWith("<!--")) continue;
    if (match[0].startsWith("</")) depth -= 1;
    else if (isStartTag(match[0])) depth += 1;
    if (depth === 0) return match.index + match[0].length;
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
      TAG_AT.lastIndex = index;
      const tag = TAG_AT.exec(text)?.[0];
      if (tag === undefined) {
        append("<");
        index += 1;
        continue;
      }
      const end = isStartTag(tag) ? rawElementEnd(text, index + tag.length, tagName(tag)) : undefined;
      const stop = end ?? index + tag.length;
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
  TAG_AT.lastIndex = 0;
  const tag = TAG_AT.exec(block)?.[0];
  if (tag === undefined || tag.startsWith("</")) return false;
  const end = isStartTag(tag) ? rawElementEnd(block, tag.length, tagName(tag)) : tag.length;
  return end === block.length;
}

function readBlock(block: string): string {
  if (isRawBlock(block)) return block;
  if (LIST_LINE.test(block.split("\n")[0])) return readFlow(block);
  return `<p>${readInline(block)}</p>`;
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const isBlank = (line: string): boolean => line.trim() === "";
  while (lines.length > 0 && isBlank(lines[0])) lines.shift();
  while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop();
  if (!lines.some(isBlank)) return readFlow(lines.join("\n"));
  const blocks: string[] = [];
  let current: string[] = [];
  for (const line of [...lines, ""]) {
    if (!isBlank(line)) {
      current.push(line);
    } else if (current.length > 0) {
      blocks.push(current.join("\n"));
      current = [];
    }
  }
  return blocks.map(readBlock).join("");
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
