import { describe, expect, it } from "vitest";
import { specOutline } from "./spec-rule-text";
import { specSections } from "./spec-sections";

// The text of the specification around the words that a model quoted (slice 11 Task 34). Synthetic values only.

function shown(text: string, words: string, part: "around" | "whole" = "around") {
  const sections = specSections(text);
  const start = text.lastIndexOf(words);
  const rule = specOutline(sections)[part]({ start, end: start + words.length });
  expect(rule.text.slice(rule.mark.start, rule.mark.end)).toBe(words);
  return rule.text;
}

describe("around", () => {
  // The words of a line do not matter. The same places always show.
  it.each<[string, string, string]>([
    ["1. Dogs\nWe do not refer the following cases.\n\nA dog over 10 years.\n\nA dog that bites.\n", "A dog that bites", "1. Dogs\nWe do not refer the following cases.\n[…]\nA dog that bites."],
    ["1. Dogs\nThe rules below are not in use.\n\nRefer a dog over 10 years.\n\nRefer a dog that bites.\n", "Refer a dog over 10 years", "1. Dogs\nThe rules below are not in use.\nRefer a dog over 10 years.\n[…]"],
    ["1. Dogs\nThis rule is not in use. Refer a dog over 10 years.\n", "Refer a dog over 10 years", "1. Dogs\nThis rule is not in use. Refer a dog over 10 years."],
    ["1. Dogs\nRefer a dog over 10 years. No longer in use.\n", "Refer a dog over 10 years", "1. Dogs\nRefer a dog over 10 years. No longer in use."],
    ["1. Dogs\nRefer a dog over 10 years. Ask the name. Working dogs are exempt.\n", "Refer a dog over 10 years", "1. Dogs\nRefer a dog over 10 years. Ask the name. Working dogs are exempt."],
    ["1. Exceptions\nDo not refer any of the cases below.\n\nThe list was agreed in May.\n1.1 Boats\nA boat over 20 years old.\n", "A boat over 20 years old", "1. Exceptions\nDo not refer any of the cases below.\nThe list was agreed in May.\n1.1 Boats\nA boat over 20 years old."],
  ])("shows what the reviewer looked for in %j", (text, words, rule) => {
    expect(shown(text, words)).toBe(rule);
  });

  it("marks each place where text is left out: before, between, and after", () => {
    const text = "1. Rules\n- Cats\n\nPay first.\n\nAsk the name.\n\nRefer a dog.\n\nAsk the age.\n2. Other\nAsk the colour.\n";
    expect(shown(text, "Refer a dog")).toBe("1. Rules\n[…]\nPay first.\n[…]\nRefer a dog.\n[…]");
    // The next section is not a part of this one, but a section under it is.
    expect(shown("1. Rules\nRefer a dog.\n2. Other\nAsk the colour.\n", "Refer a dog")).toBe("1. Rules\nRefer a dog.");
    expect(shown("1. Rules\nRefer a dog.\n1.1 Other\nNot a working dog.\n", "Refer a dog")).toBe("1. Rules\nRefer a dog.\n[…]");
  });

  it.each<[string, string, string]>([
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n1.2 Cars\nA car over 20 years old.\n2. Rules\nAsk the name.\n", "A car over 20 years old", "1. Exceptions\nDo not refer any of these:\n[…]\n1.2 Cars\nA car over 20 years old."],
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n2. Rules\nRefer a car over 20 years old.\n", "Refer a car over 20", "2. Rules\nRefer a car over 20 years old."],
    ["# Do not refer\n## Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## Boats\nBoats that are raced."],
    ["# Do not refer\n## 1. Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## 1. Boats\nBoats that are raced."],
    ["# Do not refer\n1. Boats\nRaced.\n# Refer\n2. Cars\nOld cars.\n", "Old cars", "# Refer\n2. Cars\nOld cars."],
    ["1. Cats\nRefer a cat.\n\n**Do not refer**\n\n2. Boats\nBoats that are raced.\n", "Boats that are raced", "**Do not refer**\n2. Boats\nBoats that are raced."],
    ["1. Cats\n**Refer**\nOld cats.\n2. Boats\nRaced.\n", "Raced", "2. Boats\nRaced."],
    ["Do not refer any of these:\n1. Boats\nBoats that are raced.\n2. Cars\nOld cars.\n", "Old cars", "Do not refer any of these:\n[…]\n2. Cars\nOld cars."],
    ["**1. Exceptions**\n\nDo not refer:\n\n**1.1 Boats**\n\n- Old boats\n- Raced boats\n", "Raced boats", "**1. Exceptions**\nDo not refer:\n**1.1 Boats**\n[…]\n- Raced boats"],
    ["1. Rules\nAsk the name.\n\nDo not cover:\n\n**Boats**\n\nRaced.\n\n**Cars**\n\nOld.\n", "Old", "1. Rules\nAsk the name.\nDo not cover:\n[…]\n**Cars**\nOld."],
    ["# Rules\n\n### Not covered\n\n#### Boats\n\nRaced.\n\n### Covered\n\nCars.\n", "Raced", "# Rules\n### Not covered\n#### Boats\nRaced."],
  ])("shows the titles above in %j", (text, words, rule) => {
    expect(shown(text, words)).toBe(rule);
  });

  it("shows only the first and the last paragraph of a long text above the section", () => {
    const text = `1. Exceptions\nDo not refer these.\n\n${"Ask the name.\n\n".repeat(60)}Agreed in May.\n1.1 Boats\nRaced boats.\n`;
    expect(shown(text, "Raced boats")).toBe("1. Exceptions\nDo not refer these.\n[…]\nAgreed in May.\n1.1 Boats\nRaced boats.");
  });

  it("shows the whole row of a table, its header, and the line before the table", () => {
    const text = "Do not use these:\n\n| Ref | Trigger | Action |\n| --- | --- | --- |\n| R1 | Cats | Refer |\n| R2 | Over 20 dogs | Never decline |\n| R3 | Birds | Refer |\n";
    expect(shown(text, "Over 20 dogs")).toBe("Do not use these:\n| Ref | Trigger | Action |\n[…]\n| R2 | Over 20 dogs | Never decline |\n[…]");
    expect(shown("| R1 | Over 20\ndogs | Never decline |\n", "dogs")).toBe("| R1 | Over 20\ndogs | Never decline |");
  });

  it("shows the cell that an empty first cell repeats, and a row that is a title of the next rows", () => {
    const head = "| Action | Kind | Trigger |\n| --- | --- | --- |\n";
    expect(shown(`${head}| Refer | Cats | Old |\n| Do not refer | Cars | Old |\n|  | Vans | Old |\n| | | Raced |\n`, "Raced")).toBe("| Action | Kind | Trigger |\n[…]\n| Do not refer |\n[…]\n|  | Vans |\n[…]\n| | | Raced |");
    expect(shown(`${head}| Do not refer | | |\n| R1 | Cars | Old |\n| R2 | Vans | Raced |\n`, "Raced")).toBe("| Action | Kind | Trigger |\n| Do not refer | | |\n[…]\n| R2 | Vans | Raced |");
  });

  it("shows the introduction of a list, each parent of the item, and the items under it", () => {
    const text = "Decline if:\n1. Cats\n2. The kennel has:\n   - a pool\n   - a dog that:\n     - bites\n     - runs\n3. Birds\n";
    expect(shown(text, "bites")).toBe("Decline if:\n1. Cats\n2. The kennel has:\n[…]\n- a dog that:\n- bites\n[…]");
    expect(shown(text, "a dog that")).toBe("Decline if:\n1. Cats\n2. The kennel has:\n[…]\n- a dog that:\n     - bites\n     - runs");
    expect(shown("Decline a kennel with:\n\n- cats\n- birds\n", "Decline a kennel with")).toBe("Decline a kennel with:\n\n- cats\n- birds");
  });

  it("shows the introduction of a list whose items became sections", () => {
    expect(shown("1. Part\nAsk the name. Decline if:\n1. Cats\n2. Dogs that bite\n", "Dogs that bite")).toBe("1. Part\nAsk the name. Decline if:\n[…]\n2. Dogs that bite");
  });

  it("joins the two parts of a sentence with an empty line between them, and does not cut words from two blocks", () => {
    expect(shown("Do not refer\n\na van that is old. Ask the age.\n", "a van that is old")).toBe("Do not refer\n\na van that is old. Ask the age.");
    expect(shown("Never\n\nrefer a dog. Ask.\n\nPay.\n", "Never\n\nrefer a dog. Ask.\n\nPay")).toBe("Never\n\nrefer a dog. Ask.\n\nPay.");
  });

  it("reads a long section in a short time", () => {
    const text = `${"- a dog. ''''\n".repeat(30_000)}${".".repeat(100_000)}${"'".repeat(100_000)} end`;
    const startedAt = performance.now();
    shown(text, "end");
    expect(performance.now() - startedAt).toBeLessThan(3_000);
  });
});

describe("whole", () => {
  it("gives all the text of the section, of the titles that it is under, and of what is under it", () => {
    const text = `Preface.\n1. Exceptions\nDo not refer these.\n\n${"Ask the name.\n\n".repeat(60)}1.1 Boats\nAsk the age.\n\nRaced boats.\n\nAsk.\n1.1.1 Small\nNot small boats.\n1.2 Cars\nOld.\n`;
    expect(shown(text, "Raced boats", "whole")).toBe(text.slice(text.indexOf("1. Exc"), text.indexOf("1.2 Cars")).trimEnd());
    expect(shown("1. Exceptions\nNot these.\n1.1 Boats\nRaced.\n1.2 Cars\nOld.\n", "Old", "whole")).toBe("1. Exceptions\nNot these.\n[…]\n1.2 Cars\nOld.");
  });
});
