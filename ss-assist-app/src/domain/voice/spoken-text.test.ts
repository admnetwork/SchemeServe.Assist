import { describe, expect, it } from "vitest";
import { afterOverlap, insertSpoken, isLittleSpeech, movePlace, wordsInOverlap } from "./spoken-text";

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

  // The number is the count of the words of the part that start in the overlap.
  it.each([
    ["an end mark at the cut", "I want the message to be a little...", "want the message to be a little more friendly.", 7, "little more friendly.", "little..."],
    ["a filler at the start", "and somebody checks the store,", "Erm, somebody checks the store at night", 5, "at night", ""],
    ["a broken word with a mark", "we decline, and I would like the word-", "We decline, and I would like the wording of it", 8, "wording of it", "word-"],
    ["a figure with no sign at the cut", "the excess is 50", "excess is 50% of the loss", 3, "50% of the loss", "50"],
    ["a comma between thousands", "the limit is 1,000", "limit is 1000 pounds", 3, "pounds", ""],
    ["a sign and an end mark", "the limit is £50.", "limit is £50, and no more", 3, "£50, and no more", "£50."],
    ["a cut word at the two edges", "the indemnity limit is fi", "demnity limit is five hundred", 4, "five hundred", "fi"],
    ["one word more than the count", "we go to the yard and", "the yard and then out", 2, "then out", ""],
  ])("joins at the same words with %s", (_, before, text, count, rest, broken) => {
    expect(afterOverlap(before, text, count)).toEqual({ text: rest, broken });
  });

  // A word that is there two times is a smaller fault than a word or a figure that goes away with no sign.
  const TWO_COVERS = ["The contents cover is fifty thousand pounds.", "The stock cover is fifty thousand pounds, and the tools are extra."] as const;
  it.each([
    ["a pause at the cut, and a sentence of the same form", ...TWO_COVERS, 0],
    ["the same sentences and a wrong count of 1", ...TWO_COVERS, 1],
    ["the same sentences and a wrong count of 8", ...TWO_COVERS, 8],
    ["the same sentences and no word times", ...TWO_COVERS, null],
    ["one word in the overlap", "the contents cover is fifty thousand pounds", "pounds. The stock cover is fifty thousand pounds and", 1],
    ["a pause in a list", "the first excess is 250 pounds, the second excess is 500 pounds", "The third excess is 500 pounds, and the last one is nil", 0],
    ["the same list and a wrong count", "the second excess is 500 pounds", "The third excess is 500 pounds, and the last is nil", 6],
    ["the same words again after a pause", "Do not bind the case.", "Do not bind the case. I mean it.", 0],
    ["another figure in digits", "so the sum insured is 15,000 pounds for stock", "The sum insured is 50,000 pounds for stock and", 8],
    ["another figure in words", "so the sum insured is fifteen thousand pounds now", "The sum insured is fifty thousand pounds now and", 8],
    ["not and now", "the flat roof is not covered by this policy", "The flat roof is now covered by this policy because", 9],
    ["not and now at the start", "is not covered by this policy at any time", "Now covered by this policy at any time unless", 8],
    ["can and can't", "the client can cancel the policy at any time", "The client can't cancel the policy at any time unless", 9],
    ["fifteen and fifty at the cut", "we agreed that the limit for this is fifteen", "we agreed that the limit for this is fifty thousand", 9],
    ["not in one text", "we say that the flat roof of the shop is covered", "say that the flat roof of the shop is not covered", 9],
    ["a no that only the next text has", "wants a plan for the water, and a named person.", "There is no plan for the water, and a named person who signs it.", 11],
    ["another word between the same words", "so we ask once for the whole site, and...", "We ask once for the pole site, and then about the shed.", 8],
    ["a figure with other digits", "the limit is 1.5", "limit is 15 million", 3],
    ["another sentence on the same case", "please do not bind the case today", "Please do not close the case today either", 7],
    ["figures with a hyphen at the cut", "we said that the limit for tools is thirty-five", "said that the limit for tools is forty-five thousand", 8],
    ["figures with a hyphen at the start", "so forty-five thousand is the limit for the", "thirty-five thousand is the limit for the tools", 8],
    ["a hyphen in one text", "the limit for the tools is fifty-five", "limit for the tools is fifty five thousand", 7],
    ["another month", "the cover for the shop starts on the first of March", "cover for the shop starts on the first of May next year", 11],
    ["another day", "the cover for the shop starts on the first", "cover for the shop starts on the third of May", 9],
    ["double and triple", "the limit for the whole site is double", "limit for the whole site is triple now", 7],
    ["another date", "it starts for the shop on 1/12/2026", "starts for the shop on 11/2/2026 at noon", 6],
    ["a fraction", "the share of the loss is 1/2", "share of the loss is 12 percent", 6],
    ["a time", "the shop opens at 1:30", "shop opens at 130 High Street", 4],
    ["a percent sign that goes away", "the excess is 50%", "excess is 50 of the loss", 3],
    ["a percent sign between the same words", "the excess is 50% of the", "excess is 50 of the loss", 5],
    ["another money sign", "the excess is £50 for the", "excess is $50 for the shop", 5],
    ["another size of money", "limit is £5 for all", "limit is £5m for all claims", 5],
    ["excluded and included", "for the shop the flood cover is excluded", "the shop the flood cover is included now", 7],
    ["another first word", "and that is where most of our losses...", "And this is where most of our losses are from.", 9],
    ["another last word", "when the turnover goes up, and the wages take...", "When the turnover goes up, and the wages stay the same.", 9],
    ["another small word", "the water must be off, or the escape of water.", "Water must be off, or the escape on water cover stops.", 8],
    ["two words more than the count", "we go to the yard and then", "the yard and then out", 2],
  ])("keeps both texts with %s", (_, before, text, count) => {
    expect(afterOverlap(before, text, count)).toEqual({ text, broken: "" });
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

// The time of a word is not exact, so one more word than the overlap can go. The made-up lists below never give this case.
it("removes one shared word more than the overlap has, and not two", () => {
  const [before, next] = ["we cover the stock and tools", "stock and tools in the yard"];
  expect(afterOverlap(before, next, 2)).toEqual({ text: "in the yard", broken: "" });
  expect(afterOverlap(before, next, 1)).toEqual({ text: next, broken: "" });
});

// Two readings of made-up lists of figures, with a cut at each place. A fixed start gives the same cases in each run.
describe("the join of many made-up lists", () => {
  let seed = 0;
  const upTo = (n: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((seed / 4_294_967_296) * n);
  };
  const pick = <T,>(items: readonly T[]): T => items[upTo(items.length)]!;
  const AMOUNTS = ["fifty thousand", "fifty five thousand", "fifteen thousand", "250", "500", "1,000", "1.5 million", "15 million", "15,000", "50,000"];
  const THINGS = ["contents", "stock", "tools", "buildings", "glass", "money"];
  const MISREAD = ["the", "plan", "not", "now", "15,000", "fifty", "a", "no", "can", "can't", "thirty-five", "forty-five", "1/12/2026", "11/2/2026", "£50", "$50", "50%", "50", "March", "May", "excluded", "included"];
  // The words are the same without the letter case, the marks at the end, and the comma between thousands.
  const plain = (word: string) => word.toLowerCase().replace(/[.,!?-]+$/, "").replace(/,(?=\d{3})/g, "");

  function list(): string[] {
    const form = upTo(4);
    const lines = Array.from({ length: 6 + upTo(4) }, (_, at) => {
      const [amount, thing] = [pick(AMOUNTS), pick(THINGS)];
      if (form === 0) return `the ${["first", "second", "third", "fourth", "last"][at % 5]} excess is ${amount} pounds,`;
      if (form === 1) return `the ${thing} cover is ${amount} pounds.`;
      return form === 2 ? `we do ${upTo(2) === 0 ? "not " : ""}cover the ${thing} in the open yard.` : `${thing} ${amount},`;
    });
    return lines.join(" ").split(" ");
  }

  it.each([
    ["no overlap, as after a pause", 0, 0],
    ["one or two words in the overlap", 2, 0],
    ["many words in the overlap", 8, 0],
    ["words that the model read in another way", 8, 3],
  ])("removes no word after the overlap, and no word with no copy left: %s", (_, most, misread) => {
    seed = 7;
    for (let n = 0; n < 3000; n += 1) {
      const words = list();
      const count = most === 0 ? 0 : 1 + upTo(most);
      const cut = Math.max(count, 6 + upTo(words.length - 8));
      const before = words.slice(0, cut);
      const next = words.slice(cut - count);
      for (let k = 0; k < misread; k += 1) {
        before[cut - 1 - upTo(4)] = pick(MISREAD);
        next[upTo(Math.min(4, count))] = pick(MISREAD);
      }
      if (upTo(2) === 0) before[cut - 1] = `${plain(before[cut - 1]!)}${pick(["...", ".", "-"])}`;
      const [a, b] = [before.join(" "), next.join(" ")];
      const { text, broken } = afterOverlap(a, b, count);
      expect(a.endsWith(broken)).toBe(true);
      const kept = a.slice(0, a.length - broken.length).split(" ").filter(Boolean);
      const rest = text.split(" ").filter(Boolean);
      const said = `${a} | ${b} | ${text}`;

      // One more word can go, because the time of a word is not exact. The text before then ends with that word.
      const gone = next.length - rest.length;
      expect(gone, said).toBeLessThanOrEqual(count + 1);
      expect(next.slice(gone), said).toEqual(rest);
      if (gone > count) expect(plain(kept[kept.length - 1]!), said).toBe(plain(next[count]!));
      // Each word that goes away has an equal copy in the box, or its full form when the cut broke it.
      const left = [...kept, ...rest].map(plain);
      const removed = [...broken.split(" ").filter(Boolean), ...next.slice(0, gone)].map(plain);
      const cutWords = [plain(before[cut - 1]!), plain(next[0]!)];
      for (const word of removed) expect(left.includes(word) || (cutWords.includes(word) && left.some((full) => full.startsWith(word) || full.endsWith(word))), `${word}: ${said}`).toBe(true);
    }
  }, 20_000);
});

describe("wordsInOverlap", () => {
  const segment = (text: string, starts: readonly unknown[]) => ({ text, words: text.trim().split(" ").map((word, at) => ({ word: ` ${word}`, start: starts[at], end: 0 })) });

  it("counts the words that start in the first 2 seconds of the recording", () => {
    expect(wordsInOverlap([segment(" The roof is flat.", [0, 0.9, 1.99, 2]), segment(" Yes.", [2.4])])).toBe(3);
    expect(wordsInOverlap([segment(" Late.", [2.9])])).toBe(0);
    expect(wordsInOverlap([])).toBe(0);
  });

  it("joins the pieces of one word", () => {
    expect(wordsInOverlap([{ text: " 100,000 pounds", words: [{ word: " 100", start: 0 }, { word: ",000", start: 0.3 }, { word: " pounds", start: 0.8 }] }])).toBe(2);
  });

  it.each([
    ["no list", undefined],
    ["a segment with no word times", [{ text: " The roof." }]],
    ["an empty list of words", [{ text: " The roof.", words: [] }]],
    ["a word with no start", [segment(" The roof.", [0, null])]],
    ["words that are not the text", [{ text: " The roof is flat.", words: [{ word: " The", start: 0 }] }]],
  ])("gives null with %s", (_, segments) => {
    expect(wordsInOverlap(segments)).toBeNull();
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
