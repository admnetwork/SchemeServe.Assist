import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ANSWER_KEY, OPEN_QUESTIONS } from "./answer-key";
import { answerKeySheet } from "./answer-key-sheet";

// The answer key against the specification itself. No test calls a model.

const specification = readFileSync(new URL("specification.txt", import.meta.url), "utf8");
// Each numbered row of section 5: the ref, the question, and the column that says if it is required. A declaration has no
// such column.
const ROWS = specification
  .split("\n")
  .map((line) => line.split("|").map((cell) => cell.trim()))
  .filter(([, ref]) => /^(Q|P|CL|C|D)\d+$/.test(ref ?? ""))
  .map((cells) => ({ ref: cells[1]!, text: cells[2]!, answerType: cells.length > 6 ? cells[3]! : "Declaration", required: cells.length > 6 ? cells[4]! : "Yes", notes: cells[5] ?? "" }));

describe("ANSWER_KEY", () => {
  it("has each of the 63 numbered requirements, in order and with the words of the specification", () => {
    expect(ROWS).toHaveLength(63);
    expect(ANSWER_KEY.map(({ ref, text }) => ({ ref, text }))).toEqual(ROWS.map(({ ref, text }) => ({ ref, text })));
  });

  it("has the required value of each row, and a condition for each of the 13 conditional rows and no other", () => {
    expect(ROWS.filter(({ required }) => required === "Conditional")).toHaveLength(13);
    for (const [index, { ref, required }] of ROWS.entries()) {
      const item = ANSWER_KEY[index]!;
      expect([ref, item.showWhen !== undefined]).toEqual([ref, required === "Conditional"]);
      const accepted = { Yes: [true], No: [false], Conditional: [true, "either"], "Calculated or entered": ["either"] }[required];
      expect(accepted, ref).toContain(item.required);
    }
  });

  it("has the options of the notes of each list", () => {
    const plain = (text: string) => text.toLowerCase();
    for (const [index, { ref, answerType, notes }] of ROWS.entries()) {
      const { options } = ANSWER_KEY[index]!;
      expect([ref, options !== undefined]).toEqual([ref, answerType === "Dropdown"]);
      if (options === undefined) continue;
      if (ref === "Q11") expect(plain(notes)).toContain(plain(options[0]![0]!));
      else expect(options.map(([name]) => plain(name!))).toEqual(notes.split(", ").map(plain));
    }
  });

  it("controls each condition with a question of the key and with answers that the question has", () => {
    for (const { ref, showWhen, mayShowWhen } of ANSWER_KEY) {
      for (const control of [...(showWhen ?? []), ...(mayShowWhen ?? [])]) {
        const item = ANSWER_KEY.find((other) => other.ref === control.ref);
        const answers = item?.options?.map(([name]) => name) ?? (item?.types.includes("YesNo") ? ["Yes", "No"] : []);
        for (const answer of control.answers) expect(answers, `${ref} on ${control.ref}`).toContain(answer);
      }
    }
  });
});

describe("answer-key.md", () => {
  // To write the page again after a change of the key: npx vitest run eval/e4/answer-key.test.ts -u
  it("agrees with the key", async () => {
    await expect(answerKeySheet()).toMatchFileSnapshot("answer-key.md");
  });

  it("has one row for each requirement and each open question", () => {
    const sheet = answerKeySheet();
    for (const { ref, text } of ROWS) expect(sheet).toContain(`\n| ${ref} | ${text} |`);
    for (const { question, suggested } of OPEN_QUESTIONS) expect(sheet).toContain(`| ${question} | ${suggested} |`);
  });
});
