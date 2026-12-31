import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// The marks of the specification text and of the submission text in the two themes (slice 11 Task 35). WCAG 1.4.3 needs 4.5:1.

const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const tokens = css("./tokens.css");
const blockOf = (text: string, selector: string) => text.slice(text.indexOf(`${selector} {`)).split("}", 1)[0]!;
const valueOf = (block: string, name: string) => new RegExp(`(?:^|[\\s;{])${name}:\\s*([^;]+);`).exec(block)?.[1];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

it.each([
  ["./bundle/export.css", ".spec-text mark"],
  ["./ingest/ingest.css", ".submission-source__text mark"],
])("%s: the words in %s are readable in both themes", (path, selector) => {
  const rule = blockOf(css(path), selector);
  for (const theme of [":root", ':root[data-theme="dark"]']) {
    const colourOf = (property: string) => valueOf(blockOf(tokens, theme), /var\((--[\w-]+)\)/.exec(valueOf(rule, property)!)![1]!)!;
    expect(contrast(colourOf("background"), colourOf("color"))).toBeGreaterThanOrEqual(4.5);
  }
});

// The quotes of the submission and its text (Nic, 2026-12-31: cream in the light theme, and near to the neutral surface in the dark one).
it.each([":root", ':root[data-theme="dark"]', '  :root:not([data-theme="light"])'])("the quote colours in %s are readable", (theme) => {
  const colour = (name: string) => valueOf(blockOf(tokens, theme.trim()), name)!;
  for (const text of ["--quote-text", "--muted"]) expect(contrast(colour("--quote-surface"), colour(text))).toBeGreaterThanOrEqual(4.5);
  if (theme === ":root") return;
  const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  for (const name of ["--quote-surface", "--quote-border"]) expect(Math.max(...channels(colour(name))) - Math.min(...channels(colour(name)))).toBeLessThanOrEqual(4);
});

it("gives a banner with no kind an icon, and not a full square", () => {
  expect(valueOf(blockOf(css("./parts.css"), ".banner::before"), "clip-path")).toMatch(/^path\(/);
});
