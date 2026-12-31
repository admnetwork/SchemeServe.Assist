// Question text from Core can hold HTML. The tree shows it as plain text only.
// DOMParser makes a separate, inert document: it runs no script and loads no image.
// No node of that document goes into the live DOM. Only the text content comes out.

// Elements whose content is not text that a person reads.
const NOT_TEXT = "script, style, template, noscript";

// Elements that end a line or a block. A space after each one keeps the words apart.
const BREAKS = "br, p, div, li, tr, td, th, h1, h2, h3, h4, h5, h6";

// The text without tags, with the entities decoded and the white space collapsed.
export function plainText(html: string | null | undefined): string {
  if (!html) return "";
  // A text with no tag and no entity needs no parse.
  if (!html.includes("<") && !html.includes("&")) return html.replace(/\s+/g, " ").trim();
  const body = new DOMParser().parseFromString(html, "text/html").body;
  for (const element of Array.from(body.querySelectorAll(NOT_TEXT))) element.remove();
  for (const element of Array.from(body.querySelectorAll(BREAKS))) element.after(" ");
  return (body.textContent ?? "").replace(/\s+/g, " ").trim();
}
