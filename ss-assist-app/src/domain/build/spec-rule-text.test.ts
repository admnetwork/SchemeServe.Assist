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

// A section is long with this text at its end, and code then shows only the parts of it.
const MORE = `\n${"Ask the name of each dog.\n\n".repeat(40)}`;

describe("around", () => {
  // The words of a line do not matter. The same places always show.
  it.each<[string, string, string]>([
    ["1. Dogs\nWe do not refer the following cases.\n\nA dog over 10 years.\n\nA dog that bites.\n", "A dog that bites", "1. Dogs\nWe do not refer the following cases.\nA dog over 10 years.\nA dog that bites."],
    ["1. Dogs\nThe rules below are not in use.\n\nRefer a dog over 10 years.\n\nRefer a dog that bites.\n", "Refer a dog over 10 years", "1. Dogs\nThe rules below are not in use.\nRefer a dog over 10 years.\nRefer a dog that bites."],
    ["1. Dogs\nThis rule is not in use. Refer a dog over 10 years.\n", "Refer a dog over 10 years", "1. Dogs\nThis rule is not in use. Refer a dog over 10 years."],
    ["1. Dogs\nRefer a dog over 10 years. No longer in use.\n", "Refer a dog over 10 years", "1. Dogs\nRefer a dog over 10 years. No longer in use."],
    ["1. Dogs\nRefer a dog over 10 years. Ask the name. Working dogs are exempt.\n", "Refer a dog over 10 years", "1. Dogs\nRefer a dog over 10 years. Ask the name. Working dogs are exempt."],
    ["1. Exceptions\nDo not refer any of the cases below.\n\nThe list was agreed in May.\n1.1 Boats\nA boat over 20 years old.\n", "A boat over 20 years old", "1. Exceptions\nDo not refer any of the cases below.\nThe list was agreed in May.\n1.1 Boats\nA boat over 20 years old."],
  ])("shows what the reviewer looked for in %j", (text, words, rule) => {
    expect(shown(text, words)).toBe(rule);
  });

  it("marks each place where text is left out: before, between, and after", () => {
    const text = `1. Rules\n- Cats\n\nPay first.\n\n${"Ask the owner. ".repeat(45).trim()}\n\nAsk the name.\n\nRefer a dog.\n\nAsk the age.\n${MORE}2. Other\nAsk the colour.\n`;
    expect(shown(text, "Refer a dog")).toBe("1. Rules\n[…]\nPay first.\n[…]\nAsk the name.\nRefer a dog.\n[…]");
    // The next section is not a part of this one, but a section under it is.
    expect(shown("1. Rules\nRefer a dog.\n2. Other\nAsk the colour.\n", "Refer a dog")).toBe("1. Rules\nRefer a dog.");
    expect(shown("1. Rules\nRefer a dog.\n1.1 Other\nNot a working dog.\n", "Refer a dog")).toBe("1. Rules\nRefer a dog.\n[…]");
  });

  it("shows a short section in full, and in a long one the paragraphs before the quote", () => {
    const text = "1. Rules\nRefer these cases\n\nA dog.\n\nA cat.\n\nDo not refer these cases\n\nA boat.\n\nA van.\n";
    expect(shown(text, "A van")).toBe("1. Rules\nRefer these cases\nA dog.\nA cat.\nDo not refer these cases\nA boat.\nA van.");
    const FAR = `Refer these cases\n\n${"Ask the name of the owner. ".repeat(25).trim()}\n\n`;
    for (const [last, rows] of [["A boat", "A boat."], ["A van", "A boat.\nA van."], ["A bike", "A boat.\nA van.\nA bike."]]) expect(shown(`1. Rules\n${FAR}Do not refer these cases\n\nA boat.\n\nA van.\n\nA bike.\n`, last!)).toMatch(new RegExp(`^1\\. Rules\\nRefer these cases\\n\\[…\\]\\n(.*\\n)*Do not refer these cases\\n${rows}`));
  });

  it.each(["around", "whole", "above"] as const)("has the end of the section before when it can be a title: %s", (part) => {
    const get = (text: string) => (part === "above" ? specOutline(specSections(text)).above(1).join("\n") : shown(text, "Raced", part));
    const own = part === "above" ? "" : "\n2. Boats\nRaced.";
    for (const line of ["Do not refer", "PART B - WITHDRAWN RULES", "**Do not refer**\nThese are old rules."]) expect(get(`1. Cats\nOld cats.\n\n${line}\n\n2. Boats\nRaced.\n`)).toContain(`${line}${own}`);
    for (const line of ["Refer each cat.", "- Old cats\n- Young cats"]) expect(get(`1. Cats\nOld cats.\n\n${line}\n\n2. Boats\nRaced.\n`)).toBe(own.trim());
  });

  it("has the end of the section before its parent", () => {
    expect(shown("1. Cats\nOld cats.\n\nDo not refer\n\n2. Boats\n2.1 Small\nRaced.\n", "Raced")).toBe("[…]\nDo not refer\n2. Boats\n2.1 Small\nRaced.");
  });

  it("cuts a long paragraph above the section, and never the paragraph of the quote", () => {
    const long = `Do not refer these. ${"Ask the name. ".repeat(80)}Agreed in May.`;
    const rule = shown(`1. Rules\n${long}\n1.1 Boats\nRaced boats.\n`, "Raced");
    expect(rule).toMatch(/^1\. Rules\nDo not refer these\. .*\n\[…\]\n.*Agreed in May\.\n1\.1 Boats\nRaced boats\.$/);
    expect(rule.length).toBeLessThan(700);
    expect(shown(`1. Rules\n${long}\n`, "name. Agreed")).toBe(`1. Rules\n${long}`);
  });

  it.each<[string, string, string]>([
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n1.2 Cars\nA car over 20 years old.\n2. Rules\nAsk the name.\n", "A car over 20 years old", "1. Exceptions\nDo not refer any of these:\n[…]\n1.2 Cars\nA car over 20 years old."],
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n2. Rules\nRefer a car over 20 years old.\n", "Refer a car over 20", "2. Rules\nRefer a car over 20 years old."],
    ["# Do not refer\n## Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## Boats\nBoats that are raced."],
    ["# Do not refer\n## 1. Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## 1. Boats\nBoats that are raced."],
    ["# Do not refer\n1. Boats\nRaced.\n# Refer\n2. Cars\nOld cars.\n", "Old cars", "# Refer\n2. Cars\nOld cars."],
    ["1. Cats\nRefer a cat.\n\n**Do not refer**\n\n2. Boats\nBoats that are raced.\n", "Boats that are raced", "**Do not refer**\n2. Boats\nBoats that are raced."],
    ["1. Cats\n**Refer**\nOld cats.\n2. Boats\nRaced.\n", "Raced", "**Refer**\nOld cats.\n2. Boats\nRaced."],
    ["Do not refer any of these:\n1. Boats\nBoats that are raced.\n2. Cars\nOld cars.\n", "Old cars", "Do not refer any of these:\n[…]\n2. Cars\nOld cars."],
    ["**1. Exceptions**\n\nDo not refer:\n\n**1.1 Boats**\n\n- Old boats\n- Raced boats\n", "Raced boats", "**1. Exceptions**\nDo not refer:\n**1.1 Boats**\n- Old boats\n- Raced boats"],
    ["1. Rules\nAsk the name.\n\nDo not cover:\n\n**Boats**\n\nRaced.\n\n**Cars**\n\nOld.\n", "Old", "1. Rules\nAsk the name.\nDo not cover:\n**Boats**\nRaced.\n**Cars**\nOld."],
    ["# Rules\n\n### Not covered\n\n#### Boats\n\nRaced.\n\n### Covered\n\nCars.\n", "Raced", "# Rules\n### Not covered\n#### Boats\nRaced."],
  ])("shows the titles above in %j", (text, words, rule) => {
    expect(shown(text, words)).toBe(rule);
  });

  it("shows only the first and the last paragraph of a long text above the section", () => {
    const text = `1. Exceptions\nDo not refer these.\n\n${"Ask the name.\n\n".repeat(60)}Agreed in May.\n1.1 Boats\nRaced boats.\n`;
    expect(shown(text, "Raced boats")).toBe("1. Exceptions\nDo not refer these.\n[…]\nAgreed in May.\n1.1 Boats\nRaced boats.");
  });

  it("gives a row of a second table its own header, and no row of the first table", () => {
    const first = "| Ref | Dogs |\n|---|---|\n| Large |  |\n| R1 | Over 10 years |\n";
    const second = "| Code | Who | Level |\n|---|---|---|\n| D9 | Vet | 2 |\n|  | Owner | 3 |\n";
    const rule = shown(`1. Rules\n${MORE}Refer these cases:\n\n${first}\n${second}`, "Owner");
    expect(rule).toContain("| Code | Who | Level |");
    expect(rule).toContain("| D9 |");
    expect(rule).toContain("Refer these cases:");
    expect(rule).not.toContain("| Ref | Dogs |");
    expect(rule).not.toContain("Large");
    // A row of the first table keeps the header of the first table.
    const other = shown(`1. Rules\n${MORE}${first}\n${second}`, "Over 10 years");
    expect(other).toContain("| Ref | Dogs |");
    expect(other).not.toContain("| Code |");
    // A line under each row does not start a table, also after an empty line.
    const lined = shown(`1. Rules\n${MORE}| Ref | Dogs |\n|---|---|\n| R1 | Old |\n|---|---|\n\n| R2 | Loud |\n|---|---|\n`, "Loud");
    expect(lined).toContain("| Ref | Dogs |");
  });

  it("keeps a title row that can turn the meaning of the next table", () => {
    const table = "| Ref | Dogs |\n|---|---|\n";
    // The title is a row of its own before the table.
    const titled = shown(`1. Rules\n${MORE}| Do not refer | |\n\n${table}| R1 | Old |\n| R2 | Loud |\n`, "Loud");
    expect(titled).toContain("| Do not refer | |\n| Ref | Dogs |");
    // The table goes on after an empty line with the same header.
    const goesOn = shown(`1. Rules\n${MORE}${table}| Never refer | |\n| R1 | Old |\n\n| Ref | Dogs |\n|---|---|\n| R2 | Loud |\n|  | Big |\n`, "Big");
    expect(goesOn).toContain("| Never refer | |");
    expect(goesOn).toContain("| R2 |");
    expect(goesOn.split("| Ref | Dogs |")).toHaveLength(2);
  });

  it("does not show the ordinary rows of a table as titles of the next table", () => {
    const wolves = "| Decline if | Notes |\n|---|---|\n| Any wolf | |\n| Any lion | |\n";
    const cats = "| Refer if | Level |\n|---|---|\n| Any cat | 2 |\n";
    // The nearest row can be a title, so it stays. The rows above it do not.
    const rule = shown(`1. Rules\n${MORE}${wolves}\n${cats}`, "Any cat");
    expect(rule).toContain("| Any lion | |\n| Refer if | Level |");
    expect(rule).not.toContain("Any wolf");
    // Title rows after an empty line are not rows of the table above, so all of them stay.
    expect(shown(`1. Rules\n${MORE}${wolves}\n| Not in use | |\n| Do not refer | |\n\n${cats}`, "Any cat")).toContain("| Not in use | |\n| Do not refer | |\n| Refer if | Level |");
  });

  it("reads a header with other spaces as the same header", () => {
    const text = `1. Rules\n${MORE}| Ref | Dogs |\n|---|---|\n| Never refer | |\n| R1 | Old |\n\n|Ref|Dogs|\n|---|---|\n| R2 | Loud |\n`;
    expect(shown(text, "Loud")).toContain("| Never refer | |");
  });

  it("shows the whole row of a table, its header, and the line before the table", () => {
    const text = `Do not use these:\n\n| Ref | Trigger | Action |\n| --- | --- | --- |\n| R1 | Cats | Refer |\n| R2 | Over 20 dogs | Never decline |\n| R3 | Birds | Refer |\n${MORE}`;
    expect(shown(text, "Over 20 dogs")).toBe("Do not use these:\n| Ref | Trigger | Action |\n[…]\n| R2 | Over 20 dogs | Never decline |\n[…]");
    expect(shown("| R1 | Over 20\ndogs | Never decline |\n", "dogs")).toBe("| R1 | Over 20\ndogs | Never decline |");
  });

  it("shows the cell that an empty first cell repeats, and a row that is a title of the next rows", () => {
    const head = "| Action | Kind | Trigger |\n| --- | --- | --- |\n";
    expect(shown(`${head}| Refer | Cats | Old |\n| Do not refer | Cars | Old |\n|  | Vans | Old |\n| | | Raced |\n${MORE}`, "Raced")).toBe("| Action | Kind | Trigger |\n[…]\n| Do not refer |\n[…]\n|  | Vans |\n[…]\n| | | Raced |\nAsk the name of each dog.\n[…]");
    expect(shown(`${head}| Do not refer | | |\n| R1 | Cars | Old |\n| R2 | Vans | Raced |\n${MORE}`, "Raced")).toBe("| Action | Kind | Trigger |\n| Do not refer | | |\n[…]\n| R2 | Vans | Raced |\nAsk the name of each dog.\n[…]");
  });

  it("shows the introduction of a list, each parent of the item, and the items under it", () => {
    const text = "Decline if:\n1. Cats\n2. The kennel has:\n   - a pool\n   - a dog that:\n     - bites\n     - runs\n3. Birds\n";
    expect(shown(text, "bites")).toBe("Decline if:\n1. Cats\n2. The kennel has:\n- a pool\n- a dog that:\n- bites\n- runs");
    expect(shown(text, "a dog that")).toBe("Decline if:\n1. Cats\n2. The kennel has:\n- a pool\n- a dog that:\n     - bites\n     - runs");
    // In a long section, the other items are not there.
    expect(shown(`1. Rules\nPay first.\n\nDecline if the kennel has:\n- a pool\n- a cat\n- a dog that:\n  - runs\n  - bites\n${MORE}`, "bites")).toBe("1. Rules\nPay first.\nDecline if the kennel has:\n[…]\n- a dog that:\n[…]\n- bites\n[…]");
    expect(shown("Decline a kennel with:\n\n- cats\n- birds\n", "Decline a kennel with")).toBe("Decline a kennel with:\n\n- cats\n- birds");
  });

  it("shows the introduction of a list whose items became sections", () => {
    expect(shown("1. Part\nAsk the name. Decline if:\n1. Cats\n2. Dogs that bite\n", "Dogs that bite")).toBe("1. Part\nAsk the name. Decline if:\n1. Cats\n2. Dogs that bite");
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
