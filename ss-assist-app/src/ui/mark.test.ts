import { describe, expect, it } from "vitest";
import tokensCss from "./tokens.css?raw";

// The one highlight of the app: each mark element uses the tokens, in light and in dark (slice 11 Task 38).

const block = (selector: string) => tokensCss.split(`${selector} {`)[1]!.split("}")[0]!;
const value = (css: string, name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(css)![1]!;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(one: string, two: string): number {
  const [high, low] = [luminance(one), luminance(two)].sort((a, b) => b - a) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe("the highlight", () => {
  it("uses the tokens and not the colours of the browser", () => {
    expect(tokensCss).toMatch(/\nmark \{\s*background: var\(--warning-surface\);\s*color: var\(--warning-text\);\s*\}/);
  });

  it.each([":root", ':root:not([data-theme="light"])', ':root[data-theme="dark"]'])("has a text contrast of 4.5 to 1 or more in %s", (selector) => {
    const css = block(selector);
    expect(contrast(value(css, "--warning-text"), value(css, "--warning-surface"))).toBeGreaterThanOrEqual(4.5);
  });
});
