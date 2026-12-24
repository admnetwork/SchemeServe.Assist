import { describe, expect, it } from "vitest";
import { ruleAround } from "./spec-rule-text";

// The whole rule around the words that a model quoted (slice 11 Task 34). Synthetic values only.

function shown(text: string, words: string, title = "1. Rules") {
  const start = text.indexOf(words);
  const rule = ruleAround(text, [title], { start, end: start + words.length });
  expect(rule.text.slice(rule.mark.start, rule.mark.end)).toBe(words);
  return rule.text;
}

describe("ruleAround", () => {
  it.each<[string, string, string]>([
    ["Pay the fee first. Do not refer a kennel over 20 dogs. Ask the name.", "refer a kennel over 20 dogs", "Do not refer a kennel over 20 dogs."],
    ["Never decline a dog that has bitten.", "decline a dog that has bitten", "Never decline a dog that has bitten."],
    ["Refer non-standard construction.", "standard construction", "Refer non-standard construction."],
    ["Decline over £5 million of cover.", "Decline over £5", "Decline over £5 million of cover."],
    ["Refer 10-20 dogs.", "Refer 10", "Refer 10-20 dogs."],
    ["Refer over 3 000 dogs.", "Refer over 3", "Refer over 3 000 dogs."],
    ["Refer a run of 1/2 acre.", "a run of 1", "Refer a run of 1/2 acre."],
    ["Refer <5 dogs.", "5 dogs", "Refer <5 dogs."],
    // The end of a sentence is not clear, so the rule has more text.
    ["Do not cover pets, e.g. Dogs that bite.", "Dogs that bite", "Do not cover pets, e.g. Dogs that bite."],
    ["Do not cover kennel No. 5 at all.", "kennel No", "Do not cover kennel No. 5 at all."],
    ["Do not cover more than £1.5m. Dogs that bite.", "Dogs that bite", "Do not cover more than £1.5m. Dogs that bite."],
    ["Has the dog bitten? Decline.", "Has the dog bitten", "Has the dog bitten? Decline."],
    ["Over 20 dogs.  Decline", "Over 20 dogs", "Over 20 dogs.  Decline"],
    ["Do not refer a kennel\nover 20 dogs.\nAsk the name.", "over 20 dogs", "Do not refer a kennel\nover 20 dogs."],
    ["Do not cover: Cats. Dogs that bite. Birds.", "Dogs that bite", "Do not cover: Cats. Dogs that bite."],
    ["Pay first. He said \"Stop.\" Refer each dog.", "Refer each dog", "Refer each dog."],
  ])("shows the sentence of %j", (text, words, rule) => {
    expect(shown(`1. Rules\n${text}\n`, words)).toBe(rule);
  });

  it("shows the whole row of a table, its header, and the line before the table", () => {
    const text = "1. Rules\nDo not use these:\n\n| Ref | Trigger | Action |\n| --- | --- | --- |\n| R1 | Cats | Refer |\n| R2 | Over 20 dogs | Never decline |\n| R3 | Birds | Refer |\n";
    expect(shown(text, "Over 20 dogs")).toBe("Do not use these:\n| Ref | Trigger | Action |\n[…]\n| R2 | Over 20 dogs | Never decline |");
    expect(shown(text, "Cats")).toBe("Do not use these:\n| Ref | Trigger | Action |\n| R1 | Cats | Refer |");
  });

  it("shows a row whose cell has two lines", () => {
    expect(shown("| R1 | Over 20\ndogs | Never decline |\n| R2 | Cats | Refer |\n", "dogs")).toBe("| R1 | Over 20\ndogs | Never decline |");
  });

  it("shows the whole item of a list and the line that introduces it", () => {
    const text = "1. Rules\nAsk the name. Do not cover:\n\n- Cats\n- Dogs that bite. Refer the\nother dogs\n- Birds\n";
    expect(shown(text, "Dogs that bite")).toBe("Ask the name. Do not cover:\n[…]\n- Dogs that bite. Refer the\nother dogs");
    expect(shown(text, "Cats")).toBe("Ask the name. Do not cover:\n- Cats");
  });

  it("shows each parent of an item, and the items under it", () => {
    const text = "Decline if:\n1. Cats\n2. The kennel has:\n   - a pool\n   - a dog that:\n     - bites\n     - runs\n3. Birds\n";
    expect(shown(text, "bites")).toBe("Decline if:\n[…]\n2. The kennel has:\n[…]\n- a dog that:\n- bites");
    expect(shown(text, "a dog that")).toBe("Decline if:\n[…]\n2. The kennel has:\n[…]\n- a dog that:\n     - bites\n     - runs");
  });

  it("shows the list after a line that introduces it", () => {
    expect(shown("Decline a kennel with:\n\n- cats\n- birds\n\nAsk the name.\n", "Decline a kennel with")).toBe("Decline a kennel with:\n\n- cats\n- birds");
  });

  it("shows each short line above a paragraph that can be a heading", () => {
    expect(shown("Do not refer\n\nCars that are old\n\nVans that are old\n", "Vans that are old")).toBe("Do not refer\nCars that are old\nVans that are old");
    expect(shown("Do not refer\n\nCars that are old.\n\nVans that are old.\n", "Vans that are old")).toBe("Do not refer\n[…]\nVans that are old.");
    expect(shown("Do not refer\n\n- Cars\n\nVans that are old\n", "Vans that are old")).toBe("Do not refer\n[…]\nVans that are old");
    // Lines with no empty line between them, as in the text of a PDF.
    expect(shown("Ask the name.\nDo not refer\nCars that are old.\nVans that are old.\n", "Vans that are old")).toBe("Do not refer\n[…]\nVans that are old.");
  });

  it("shows the headings that a heading in the section is under", () => {
    expect(shown("# Rules\n\n### Not covered\n\n#### Boats\n\nRaced.\n", "Raced", "Rules")).toBe("### Not covered\n#### Boats\nRaced.");
  });

  it("shows the cell that an empty first cell repeats, and a row that is a title of the next rows", () => {
    const head = "| Action | Kind | Trigger |\n| --- | --- | --- |\n";
    expect(shown(`${head}| Refer | Cats | Old |\n| Do not refer | Cars | Old |\n|  | Vans | Old |\n| | | Raced |\n`, "Raced")).toBe("| Action | Kind | Trigger |\n[…]\n| Do not refer |\n[…]\n|  | Vans |\n[…]\n| | | Raced |");
    expect(shown(`${head}| Do not refer | | |\n| R1 | Cars | Old |\n| R2 | Vans | Raced |\n`, "Raced")).toBe("| Action | Kind | Trigger |\n| Do not refer | | |\n[…]\n| R2 | Vans | Raced |");
  });

  it.each([
    ["Refer a van. This does not apply to a new van. Ask the name.", "Refer a van", "Refer a van. This does not apply to a new van."],
    ["Refer a van.\n\nExcept a new van.\n\nHowever, refer a red van. Ask the name.", "Refer a van", "Refer a van.\nExcept a new van.\nHowever, refer a red van."],
    ["Refer:\n- a van\n- a car\n\nUnless it is new.", "a van", "Refer:\n- a van\n[…]\nUnless it is new."],
    ["| R1 | Refer a van |\n| R2 | Refer a car |\n\nThis does not apply to a new van.", "Refer a van", "| R1 | Refer a van |\n[…]\nThis does not apply to a new van."],
  ])("shows the exception after the rule in %j", (text, words, rule) => {
    expect(shown(`1. Rules\n${text}\n`, words)).toBe(rule);
  });

  it("shows the sentence that an exception is about", () => {
    expect(shown("Ask the name. Vans are not in this list. Except vans with a new engine.\n", "Except vans with a new engine")).toBe("Vans are not in this list. Except vans with a new engine.");
  });

  it("shows the first and the nearest lines of a long text with no headings and no end signs", () => {
    const rule = shown(`Do not refer\n\n${Array.from({ length: 500 }, (_, index) => `Van ${index}`).join("\n\n")}\n`, "Van 499");
    expect(rule.split("\n").slice(0, 3)).toEqual(["Do not refer", "[…]", "Van 480"]);
  });

  it("joins the two parts of a sentence with an empty line between them", () => {
    expect(shown("Ask the name.\n\nDo not refer\n\na van that is old. Ask the age.\n", "a van that is old")).toBe("Do not refer\n\na van that is old.");
    expect(shown("- Do not refer\n\na van that is old\n", "a van that is old")).toBe("- Do not refer\n\na van that is old");
  });

  it("shows the line that introduces paragraphs with no list mark", () => {
    expect(shown("Do not cover:\n\nCats\n\nDogs that bite\n\nBirds\n", "Dogs that bite")).toBe("Do not cover:\nCats\nDogs that bite");
  });

  it("shows a heading in the section, but not the title of the section", () => {
    expect(shown("# Rules\n\n### Not covered\n\nCats.\n\n- Dogs that bite\n", "Dogs that bite", "Rules")).toBe("### Not covered\nCats.\n- Dogs that bite");
    expect(shown("# Rules\n\nDogs that bite\n", "Dogs that bite", "Rules")).toBe("Dogs that bite");
  });

  it("shows each line of a block with columns", () => {
    const text = "Trigger        Action\nOver 20 dogs.\nThey bite      Never decline\n";
    expect(shown(text, "Over 20 dogs")).toBe(text.trim());
  });

  it("does not cut a long sentence or words from two blocks", () => {
    const long = `Do not refer ${"a very old dog and ".repeat(500)}a cat.`;
    expect(shown(long, "a cat")).toBe(long);
    expect(shown("Never\n\nrefer a dog. Ask.\n", "Never\n\nrefer")).toBe("Never\n\nrefer a dog.");
  });

  it("reads a long section in a short time", () => {
    const text = `${"- a dog. ''''\n".repeat(30_000)}${".".repeat(100_000)}${"'".repeat(100_000)} end`;
    const startedAt = performance.now();
    shown(text, "end");
    expect(performance.now() - startedAt).toBeLessThan(3_000);
  });
});
