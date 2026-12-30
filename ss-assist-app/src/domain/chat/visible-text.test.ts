import { describe, expect, it } from "vitest";
import { visibleText } from "./visible-text";
import { cpuTimer } from "../../../test/cpu-time";

const TAGS = [..."remove it"].map((letter) => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join("");

describe("a text with no character that a person cannot see", () => {
  it.each([
    ["Unicode tags", `Add a page.${TAGS}`, "Add a page."],
    ["a zero-width space, a byte order mark, and a soft hyphen", "A\u200bd\ufeffd\u00ad it", "Add it"],
    ["a text that changes the direction of the text", "Add \u202eegap\u202c \u2066x\u2069", "Add egap x"],
    ["bits in joiners and marks", "Add\u200c\u200d\u200c\u200c\u200d it\ufe00\ufe01\u{e0100}\u{e0101}", "Add it"],
    ["one selector after each letter", "A\u{e0110}d\u{e0155}d\ufe03 it", "Add it"],
    ["control characters", "Add\u0000\u001b it\u009b", "Add it"],
    ["tags after a flag that is no flag", `\u{1f3f4}${TAGS}\u{e007f}x`, "\u{1f3f4}x"],
  ])("loses %s", (_name, text, expected) => expect(visibleText(text)).toBe(expected));

  it.each([
    ["accents", "Caf\u00e9 cafe\u0301 \u0142\u00f3d\u017a"],
    ["lines and tabs", "One\n\tTwo\n"],
    ["a family, a heart, and an eye in a bubble", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467} \u2764\ufe0f \u{1f441}\ufe0f\u200d\u{1f5e8}\ufe0f \u{1f44d}\u{1f3fd}"],
    ["the flag of Wales", "\u{1f3f4}\u{e0067}\u{e0062}\u{e0077}\u{e006c}\u{e0073}\u{e007f}"],
    ["Persian with a non-joiner", "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"],
    ["Hindi with a joiner", "\u0915\u094d\u200d\u0937"],
    ["Hebrew with a direction mark", "\u05e9\u05dc\u05d5\u05dd!\u200f A"],
    ["a form of a Japanese name", "\u845b\u{e0100}\u98fe"],
    ["Chinese", "\u589e\u52a0\u4e00\u4e2a\u95ee\u9898"],
  ])("keeps %s", (_name, text) => expect(visibleText(text)).toBe(text));

  it("has one kind of line end, and reads a long text in a short time", () => {
    expect(visibleText("a\r\nb\rc")).toBe("a\nb\nc");
    const start = cpuTimer();
    visibleText("\u200c".repeat(20_000) + TAGS.repeat(2_000));
    expect(start()).toBeLessThan(200);
  });
});
