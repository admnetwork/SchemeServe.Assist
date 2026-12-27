import { describe, expect, it } from "vitest";
import { boxText, oneBoxes } from "./spec-one-box";

// One box that holds more than one thing (slice 11 Task 35). All texts are synthetic.

describe("the words of one box", () => {
  it.each([
    ["We want one box for the name, the size, and the colour of the boat.", "Name, size, and colour of the boat"],
    ["Use a single text box that holds the breed and the age.", "Breed and age"],
    ["There is one question for the name, size and colour", "Name, size and colour"],
    ["Give us one box for the name, the size and the colour, and a surveyor will check it.", "Name, size and colour"],
    ["Give us one box for the name, the size and the colour and we read them later.", "Name, size and colour"],
    ["Give us one box for the name and the size, and then the harbour master must sign it, if there is one.", "Name and size"],
  ])("are read in: %s", (text, expected) => {
    expect(oneBoxes(text).map(boxText)).toEqual([expected]);
  });

  it.each([
    "We want one box for each of the name, the size, and the colour.",
    "We want one box for the name, another for the size, and one for the colour.",
    "We want one box for the name and we ask for the size.",
    "We want one box for the name or the size.",
    "We want one box for the name and each size, or the colour.",
    "We want one box for the name and each size, and a surveyor will check it.",
    "We want one box for the name, and a surveyor will check it.",
    "We want one box for the name and the size, and the colour must have its own box.",
    "We want one box for the name, the size, and whether it can float.",
    "We want one box for the name.",
    "We want the name, the size, and the colour of the boat.",
    "The name, the size, and the colour each have their own box.",
  ])("are not clear in: %s", (text) => {
    expect(oneBoxes(text)).toEqual([]);
  });

  it("end before the second statement", () => {
    const text = "Give us one box for the name and the size, and a surveyor will check it.";
    const [box] = oneBoxes(text);
    expect(text.slice(box!.start, box!.end)).toBe("the name and the size");
    expect(box!.things).toHaveLength(2);
  });
});
