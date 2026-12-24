import { describe, expect, it } from "vitest";
import { afterOverlap, insertSpoken, isLittleSpeech, movePlace } from "./spoken-text";

describe("afterOverlap", () => {
  it.each([
    ["the words of the overlap once", "The roof is flat and the limit is", "the limit is five million.", "five million."],
    ["another case and other marks", "It covers fire, theft", "Fire theft, and flood.", "and flood."],
    ["a whole part that is only the overlap", "and that is the end.", "That is the end.", ""],
    ["a first word that the cut broke", "the indemnity limit is", "demnity limit is five.", "five."],
    ["a number with its last digits", "The sum insured is 50", "insured is 50 pounds", "pounds"],
    ["two equal numbers", "it is 50 50", "is 50 50 between them", "between them"],
  ])("keeps %s", (_, before, text, rest) => {
    expect(afterOverlap(before, text)).toEqual({ text: rest, broken: "" });
  });

  it.each([
    ["The sum insured is 1", "sum insured is 100,000 pounds", "100,000 pounds", "1"],
    ["The sum insured is 50", "sum insured is 50,000 pounds", "50,000 pounds", "50"],
    ["The premium was 7.", "premium was 7.5 percent", "7.5 percent", "7."],
    ["the excess is not", "excess is nothing", "nothing", "not"],
    ["the limit is fi", "limit is five hundred.", "five hundred.", "fi"],
  ])("takes the whole word of the next part: %j, %j", (before, text, rest, broken) => {
    expect(afterOverlap(before, text)).toEqual({ text: rest, broken });
  });

  // Each pair has the form of a join in the dictation probe: a word that the cut broke or that the model read in another way.
  it.each([
    ["an end mark at the cut", "I want the message to be a little...", "I want the message to be a little more friendly.", "little more friendly.", "little..."],
    ["other words at the start", "and that is where most of our losses...", "And this is where most of our losses are from.", "losses are from.", "losses..."],
    ["a sentence that the model made of the end", "wants a plan for the water, and a named person.", "There is no plan for the water, and a named person who signs it.", "person who signs it.", "person."],
    ["another last word", "when the turnover goes up, and the wages take...", "Then the turnover goes up, and the wages stay the same.", "stay the same.", "take..."],
    ["one other word before the last word", "the water must be off, or the escape of water.", "Water must be off, or the escape on water cover stops.", "water cover stops.", "water."],
    ["two other last words", "I think that we would also like the system.", "Think that we would also like a message for it.", "a message for it.", "the system."],
    ["another word between the shared words", "so we ask once for the whole site, and...", "We ask once for the pole site, and then about the shed.", "and then about the shed.", "and..."],
    ["a filler at the start", "and somebody checks the store,", "Erm, somebody checks the store at night", "at night", ""],
    ["a broken word with a mark", "When there is no plan we decline, and I would like the word-", "When we decline, and I would like the wording of it", "wording of it", "word-"],
  ])("joins at the shared words with %s", (_, before, text, rest, broken) => {
    expect(afterOverlap(before, text)).toEqual({ text: rest, broken });
  });

  it.each([
    ["shared words too far from the join", "we refer the case when the oven is old and nobody checks it", "The next point is we refer the case when the roof is flat."],
    ["four shared words with other words", "the roof of the shop is dry now", "Look at the roof of the shed"],
    ["no shared words", "The roof is flat.", "Now the walls."],
    ["a different first word", "the roof limit is", "Our limit is five."],
    ["another word between few shared words", "the roof is flat", "The wall is flat too."],
    ["one shared word", "Is it flat", "Flat roofs cost more."],
    ["one shared word before a number", "the limit 5", "limit 500"],
    ["the same start of two sentences", "The roof is flat.", "The roof is old."],
    ["another number", "the limit is 20", "limit is 50"],
    ["no text before", "", "The walls."],
  ])("removes nothing with %s", (_, before, text) => {
    expect(afterOverlap(before, text)).toEqual({ text, broken: "" });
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
    expect(insertSpoken(value, at, text)).toEqual({ value: next, start: at, end });
  });

  it("puts the text in the place of the broken word", () => {
    expect(insertSpoken("It is 1 now", 7, "100,000 pounds", "1")).toEqual({ value: "It is 100,000 pounds now", start: 6, end: 20 });
  });

  it("puts the text in the place of two broken words", () => {
    expect(insertSpoken("or the escape of water.", 23, "on water cover stops.", "of water.").value).toBe("or the escape on water cover stops.");
  });

  it("keeps the words when the person changed the broken word", () => {
    expect(insertSpoken("It is 21", 8, "100,000", "1").value).toBe("It is 21 100,000");
    expect(insertSpoken("It is one", 9, "100,000", "1").value).toBe("It is one 100,000");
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
