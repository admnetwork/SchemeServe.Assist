import { describe, expect, it } from "vitest";
import { afterOverlap, insertSpoken, isLittleSpeech, movePlace } from "./spoken-text";

describe("afterOverlap", () => {
  it.each([
    ["the words of the overlap once", "The roof is flat and the limit is", "the limit is five million.", "five million."],
    ["another case and other marks", "It covers fire, theft", "Fire theft, and flood.", "and flood."],
    ["a whole part that is only the overlap", "and that is the end.", "That is the end.", ""],
    ["a first word that the cut broke", "the indemnity limit is", "demnity limit is five.", "five."],
    ["a last word that the cut broke", "the limit is fi", "limit is five hundred.", "five hundred."],
  ])("keeps %s", (_, before, text, rest) => {
    expect(afterOverlap(before, text)).toBe(rest);
  });

  it.each([
    ["no shared words", "The roof is flat.", "Now the walls."],
    ["a different first word", "the roof limit is", "Our limit is five."],
    ["one shared word that is not at the end", "check the roof", "The walls."],
    ["one shared word", "Is it flat", "Flat roofs cost more."],
    ["the same start of two sentences", "The roof is flat.", "The roof is old."],
    ["no text before", "", "The walls."],
  ])("removes nothing with %s", (_, before, text) => {
    expect(afterOverlap(before, text)).toBe(text);
  });
});

describe("insertSpoken", () => {
  it.each([
    ["", 0, "Hello.", "Hello.", 6],
    ["One two", 3, "and", "One and two", 7],
    ["One", 3, "two", "One two", 7],
    ["One\n", 4, "Two", "One\nTwo", 7],
    ["(see )", 5, "page 2", "(see page 2)", 11],
    ["One.", 3, "two", "One two.", 7],
    ["ab", 1, "x", "a x b", 3],
  ])("puts the text in %j at %i", (value, at, text, next, end) => {
    expect(insertSpoken(value, at, text)).toEqual({ value: next, end });
  });
});

describe("movePlace", () => {
  it.each([
    ["typed text before the place", "ab", "xxab", 2, 4],
    ["typed text after the place", "abcd", "abcdxx", 2, 2],
    ["typed text at the place", "ab", "abcd", 2, 4],
    ["removed text around the place", "abcdef", "af", 3, 1],
    ["a message that went out", "abc", "", 3, 0],
  ])("follows %s", (_, before, after, place, moved) => {
    expect(movePlace(before, after, place)).toBe(moved);
  });
});

describe("isLittleSpeech", () => {
  it("compares the speech with the length of the recording", () => {
    expect(isLittleSpeech(60_000, 9_000)).toBe(true);
    expect(isLittleSpeech(60_000, 40_000)).toBe(false);
    expect(isLittleSpeech(null, 1)).toBe(false);
    expect(isLittleSpeech(60_000, null)).toBe(false);
    expect(isLittleSpeech(0, 0)).toBe(false);
  });
});
