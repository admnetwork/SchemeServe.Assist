import { describe, expect, it } from "vitest";
import { boxText, oneBoxes } from "./spec-one-box";

// One box that holds more than one thing (slice 11 Task 35). All texts are synthetic.

describe("the words of one box", () => {
  it.each([
    ["We want one box for the name, the size, and the colour of the boat.", "Name, size, and colour of the boat"],
    ["Use a single text box that holds the breed and the age.", "Breed and age"],
    ["There is one question for the name, size and colour", "Name, size and colour"],
  ])("are read in: %s", (text, expected) => {
    expect(oneBoxes(text).map(boxText)).toEqual([expected]);
  });

  it.each([
    "We want one box for each of the name, the size, and the colour.",
    "We want one box for the name, another for the size, and one for the colour.",
    "We want one box for the name and we ask for the size.",
    "We want one box for the name or the size.",
    "We want one box for the name.",
    "We want the name, the size, and the colour of the boat.",
    "The name, the size, and the colour each have their own box.",
  ])("are not clear in: %s", (text) => {
    expect(oneBoxes(text)).toEqual([]);
  });
});
