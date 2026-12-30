import { describe, expect, it } from "vitest";
import type { ChecklistSection } from "./spec-checklist";
import { emptyWords, isSameList } from "./spec-empty-table";

// What the specification says about a list with no item (slice 11 Task 35). Synthetic values only.

const TABLE = { text: "Dogs in the kennel", columns: ["Name of the dog", "Date of birth", "Vet"] };
const read = (text: string, title = "The kennel") => emptyWords(TABLE, { sectionId: "section-1", title, items: [], notRead: [{ kind: "text", text }] } as ChecklistSection, [])?.isCertain ?? null;

describe("emptyWords", () => {
  it.each([
    "List the dogs, if any.",
    "Dogs (if there are any):",
    "If there are no dogs, go to the next page.",
    "Repeat this for zero or more dogs.",
    "The dogs are optional.",
    "The list of dogs can be empty.",
  ])("is certain for words about the list: %s", (text) => {
    expect(read(text)).toBe(true);
  });

  it.each([
    "If any dog on the list has bitten a person, we also need the name of its vet.",
    "If any dog is over ten years old, refer the case.",
    "If there are any dogs under one year old, give the date of birth.",
    "If the dog has a chip, give its number.",
    "If one of the dogs is ill, tell us.",
    "The vet of the dog is optional.",
    "Give the vet of the dog, if known.",
    "List each dog if it has bitten.",
    "We refer the dogs if the owner has them all.",
    "We need each dog, with its name and its date of birth.",
    "Refer the case when the owner keeps dogs.",
    "If the owner has a van, we need its age.",
  ])("says nothing for words about one item, a rule, or another thing: %s", (text) => {
    expect(read(text)).toBeNull();
  });

  it.each(["If the owner keeps dogs, we need these facts of each one.", "Details of the dogs are kept in a book, and the page can be empty.", "The list may be left empty.", "Dogs, where applicable.", "List the dogs if the owner has them.", "Give the details of the dogs, when relevant."])("is not certain for other words that can be about an empty list: %s", (text) => {
    expect(read(text)).toBe(false);
  });

  it("reads the title", () => {
    expect(read("We need these facts.", "Dogs (where kept)")).toBe(true);
    expect(read("We need these facts.", "Dogs")).toBeNull();
  });

  it("gives the sentence", () => {
    const section = { sectionId: "section-1", title: "The kennel", items: [], notRead: [{ kind: "text", text: "It is new. If the owner keeps\ndogs, we need them. Go on." }] } as ChecklistSection;
    expect(emptyWords(TABLE, section, [])).toEqual({ isCertain: false, text: "If the owner keeps dogs, we need them." });
  });
});

it.each([["Dogs", "Details of each dog", true], ["Extra helpers", "Helpers", true], ["People", "Person", true], ["Dogs", "The walks of each dog", false], ["Give the details.", "Give the details.", false]])("isSameList: %s and %s", (a, b, expected) => {
  expect(isSameList(a, b)).toBe(expected);
});
