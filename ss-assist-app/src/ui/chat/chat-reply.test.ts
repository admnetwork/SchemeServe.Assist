import { expect, it } from "vitest";
import { createReply, dockLine } from "./chat-reply";
import { literalText } from "./markdown-blocks";

// The line of the last reply in a narrow page (slice 19 Task 21). All texts are made up.

function lineOf(text: string): string | undefined {
  const reply = createReply();
  reply.addText(text);
  reply.set({ open: false });
  return dockLine(reply);
}

it.each([
  ["a table", "The rules are:\n\n| Rule | What |\n| --- | --- |\n| 5101 | **Refer** |", "The rules are: Rule, What. 5101, Refer."],
  ["a heading, a list, and code", "## The roof\n\n1. `RoofType`\n   - Tiles\n2. The **age**", "The roof RoofType Tiles The age"],
  ["a quote and a rule", "One\n\n---\n\n> Two\n> lines", "One Two lines"],
  ["a code block", "```\nlet x\n```", "let x"],
])("shows %s with no marks", (_name, text, line) => {
  expect(lineOf(text)).toBe(line);
});

it("gives a hidden value its own characters, and cuts a long reply", () => {
  expect(lineOf(`The name is ${literalText("A|B **C**")}.`)).toBe("The name is A|B **C**.");
  expect(lineOf("word ".repeat(100))).toBe(`${"word ".repeat(40)}…`);
  expect(lineOf(`${"word ".repeat(10_000)}`)?.length).toBe(201);
});
