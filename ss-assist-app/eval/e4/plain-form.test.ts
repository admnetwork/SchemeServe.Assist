import { describe, expect, it } from "vitest";
import { newQuestion } from "../../src/domain/change/apply";
import type { Question, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import type { SpecSection } from "../../src/domain/build/spec-sections";
import { ANSWER_KEY } from "./answer-key";
import { loadE4 } from "./build";
import { PERFECT_REASONS, perfectBuild } from "./perfect-build";
import { conditionAsked, plainForm } from "./plain-form";
import { PLAIN_QUOTES } from "./plain-trace";
import { scoreKey, type SectionReason } from "./score-key";
import plain from "./specification-plain.txt?raw";

// The answer key with a build of the specification in plain language. No test calls a model.

// Two parts of the text, as the section call of the product can give them: the proposer, and the rest.
const CUT = plain.indexOf("A policy can take up to 10 properties");
const SECTIONS: SpecSection[] = [
  { id: "section-1", title: "The client", start: 0, end: CUT, text: plain.slice(0, CUT) },
  { id: "section-2", title: "The properties", start: CUT, end: plain.length, text: plain.slice(CUT) },
];
const FORM = plainForm(SECTIONS);
const BUILT: SectionReason[] = SECTIONS.map(({ id, title }) => ({ sectionId: id, title, state: "built" }));

const ownOf = (set: QuestionSet, ref: string) =>
  set.questionPages.flatMap((page) => page.questions).flatMap((question): (Question | TableColumn)[] => [question, ...question.columns]).find(({ formName }) => formName === `F${ref}`)!;
function remove(set: QuestionSet, ref: string): void {
  for (const page of set.questionPages) {
    page.questions = page.questions.filter(({ formName }) => formName !== `F${ref}`);
    for (const question of page.questions) question.columns = question.columns.filter(({ formName }) => formName !== `F${ref}`);
  }
}

// Wordings that a model can write from the plain text. None is the wording of the key.
const REWORDED: Record<string, string> = {
  Q1: "Proposer's legal name",
  Q2: "What type of entity is the proposer?",
  Q3: "Registered company number",
  Q4: "Address for letters",
  Q5: "Who is the main contact?",
  Q6: "Email address for policy correspondence",
  Q7: "Contact number",
  Q8: "Broker's name",
  Q9: "Broker's own reference",
  Q10: "When is cover to start?",
  Q11: "Term of the policy",
  Q12: "Has any insurer ever declined, cancelled or voided cover?",
  Q13: "Has anyone been convicted of a criminal offence or been insolvent?",
  Q14: "Any fraud in earlier insurance?",
  Q15: "Does the proposer own all the properties?",
  P1: "Full address of the risk",
  P2: "Post code",
  P3: "What is the property?",
  P4: "How is the property occupied?",
  P5: "Who are the tenants?",
  P6: "When was the property built?",
  P7: "How is the building constructed?",
  P8: "What share of the roof is flat?",
  P9: "Is the building listed?",
  P10: "Storeys",
  P11: "How many flats are there?",
  P12: "Is the property in good condition?",
  P13: "Are any building works in progress?",
  P14: "What are the works?",
  P15: "How much are the works worth?",
  P16: "Is the property empty?",
  P17: "How long will it be empty, in days?",
  P18: "Is it inspected every 7 days?",
  P19: "Are the services turned off?",
  P20: "How much should the buildings be insured for?",
  P21: "Contents amount",
  P22: "Rent to be insured",
  P23: "Has the property been valued by a professional in the last 5 years?",
  P24: "Is there an alarm?",
  P25: "What kind of alarm is it?",
  P26: "Is the minimum security there?",
  P27: "Has the property ever flooded?",
  P28: "Has there been any ground movement?",
  P29: "Any losses at this property?",
  P30: "Details of the claims at the property",
  C1: "Include buildings?",
  C2: "Include contents?",
  C3: "Property owners' liability",
  C4: "Employers' liability",
  C5: "Include loss of rent?",
  C6: "Terrorism",
  C7: "Legal expenses",
  C8: "Accidental damage",
  CL1: "Has the proposer made any claims?",
  CL2: "List of claims",
  CL3: "Total cost of claims",
  CL4: "How many claims have there been?",
  D1: "The answers are truthful",
  D2: "All properties are kept in good repair",
  D3: "All properties comply with the law",
  D4: "There are no hazardous activities",
  D5: "The sums are adequate",
  D6: "Cover may have exclusions",
};

function reworded(refs: readonly string[]): QuestionSet {
  const set = perfectBuild();
  for (const ref of refs) ownOf(set, ref).text = REWORDED[ref]!;
  return set;
}

describe("the answer key with a build of the plain specification", () => {
  it("gives a build with the wordings of the key the same score as for the first specification", () => {
    const first = scoreKey(perfectBuild(), PERFECT_REASONS);
    expect(first).not.toHaveProperty("unusable");
    expect(scoreKey(perfectBuild(), BUILT, FORM)).toEqual({ ...first, unusable: [] });
  });

  it("finds each requirement in other words, and leaves each one to check", () => {
    const refs = ANSWER_KEY.map(({ ref }) => ref);
    const score = scoreKey(reworded(refs), BUILT, FORM);
    expect(score.matches.filter(({ ref, built }) => !built.endsWith(`F${ref}`))).toEqual([]);
    expect(score.matches.map(({ ref }) => ref)).toEqual(refs);
    expect(score.matches.filter(({ by }) => by !== "to-check")).toEqual([]);
    expect(score.built.passed).toBe(0);
    expect(score.toCheck).toHaveLength(63);
    expect(score.invented).toEqual([]);
  });

  it.each(ANSWER_KEY.map(({ ref }) => ref))("never counts the reworded %s as built, and finds it alone", (ref) => {
    const score = scoreKey(reworded([ref]), BUILT, FORM);
    expect(score.toCheck.map((item) => item.ref)).toEqual([ref]);
    expect(score.built.passed).toBe(62);
    expect(score.invented).toEqual([]);
  });

  it("finds the cover for loss of rent by its name alone, as a real build has it", () => {
    const set = perfectBuild();
    ownOf(set, "C5").text = "Loss of rent";
    const score = scoreKey(set, BUILT, FORM);
    expect(score.toCheck.map(({ ref }) => ref)).toEqual(["C5"]);
    expect(score.invented).toEqual([]);
  });

  it("does not use the extra words for the first specification", () => {
    const score = scoreKey(reworded(["P24", "P16", "P28"]), PERFECT_REASONS);
    expect(score.missingWithoutReason.map(({ ref }) => ref)).toEqual(["P16", "P28"]);
  });

  it("counts a wording as built when the expert accepted it for this form", () => {
    const form = { ...FORM, accepted: { P16: ["Is the property empty?"] } };
    const score = scoreKey(reworded(["P16"]), BUILT, form);
    expect(score.built.passed).toBe(63);
    expect(score.matches.find(({ ref }) => ref === "P16")?.by).toBe("accepted");
    expect(scoreKey(reworded(["P16"]), PERFECT_REASONS).built.passed).toBe(62);
  });

  it("does not take a question that another part of the text supports for a missing requirement", () => {
    const set = perfectBuild();
    remove(set, "P12");
    set.questionPages[0]!.questions.push(newQuestion({ formName: "Derelict", text: "Is the property derelict or in a poor condition?", controlType: "YesNo", required: true, options: [] }));
    const score = scoreKey(set, BUILT, FORM);
    expect(score.missingWithoutReason.map(({ ref }) => ref)).toEqual(["P12"]);
    expect(score.supported.map(({ name }) => name)).toEqual(["Derelict"]);
  });
});

describe("what the build says about a missing question of the plain specification", () => {
  const without = (...refs: string[]) => {
    const set = perfectBuild();
    for (const ref of refs) remove(set, ref);
    return set;
  };
  const statementsOf = (reasons: SectionReason[], ...refs: string[]) => {
    const { missingWithReason, missingWithoutReason } = scoreKey(without(...refs), reasons, FORM);
    return { said: Object.fromEntries(missingWithReason.map(({ ref, statement }) => [ref, statement])), silent: missingWithoutReason.map(({ ref }) => ref) };
  };
  const [client, properties] = BUILT as [SectionReason, SectionReason];

  it("is silent when no section says a thing", () => {
    expect(statementsOf(BUILT, "Q12", "P28")).toEqual({ said: {}, silent: ["Q12", "P28"] });
  });

  it("gives the sentence that names the question", () => {
    const reason = "Everything else is built. Is the history of subsidence for the whole site?";
    expect(statementsOf([client, { ...properties, reason }], "P28")).toEqual({ said: { P28: "Is the history of subsidence for the whole site?" }, silent: [] });
  });

  it("says that the reason of the section does not name the question, and uses the section that holds its words", () => {
    const reasons = [{ ...client, reason: "One part is not clear." }, properties];
    expect(statementsOf(reasons, "Q12", "P28")).toEqual({ said: { Q12: 'The reason does not name the question: "One part is not clear."' }, silent: ["P28"] });
  });

  it("gives the sentence of another section only when its own section has no reason", () => {
    const other = "Is the history of subsidence for the whole site?";
    expect(statementsOf([{ ...client, reason: other }, properties], "P28")).toEqual({ said: { P28: `To check, another section says: "${other}"` }, silent: [] });
    expect(statementsOf([{ ...client, reason: other }, { ...properties, reason: "One part is not clear." }], "P28").said).toEqual({ P28: 'The reason does not name the question: "One part is not clear."' });
  });

  it("says when the plan left out the section", () => {
    const reasons = [{ ...client, state: "not-used", reason: "It is an introduction." }, properties];
    expect(statementsOf(reasons, "Q12").said).toEqual({ Q12: 'The plan left out the section "The client" with this reason: "It is an introduction."' });
  });

  it("does not take a failed call or a rule that uses the answer for a reason", () => {
    expect(statementsOf([{ ...client, state: "failed", reason: "call-failed" }, properties], "Q12")).toEqual({ said: {}, silent: ["Q12"] });
    expect(statementsOf([client, { ...properties, reason: "The referral for a history of subsidence is not built." }], "P28").said.P28).toMatch(/^The reason does not name the question/);
  });

  it("gives the line of the view for a condition that the build left out", () => {
    const item = ANSWER_KEY.find(({ ref }) => ref === "P11")!;
    const line = '"Number of units" always shows. The specification can hide it: "Blocks and HMOs"';
    expect(conditionAsked(item, [client, { ...properties, leftOut: ['"Alarm type" always shows. The specification can hide it: "the number of units"', line] }])).toBe(line);
  });

  it("takes the question that the view names for a failed section, and only that one", () => {
    const failed = { ...properties, state: "failed", reason: "not-applied", asked: ["Does the property have a history of subsidence?"] };
    expect(statementsOf([client, failed], "Q12", "P28")).toEqual({ said: { P28: 'The section "The properties" failed (not-applied), and the view names its question "Does the property have a history of subsidence?".' }, silent: ["Q12"] });
  });
});

describe("loadE4 with a specification", () => {
  it("gives the first specification by default, and each form of the plain one by name", () => {
    const text = (spec?: Parameters<typeof loadE4>[0]) => loadE4(spec).sections.map((section) => section.text).join("");
    expect(loadE4("tables")).toEqual(loadE4());
    expect(loadE4().sections).toHaveLength(41);
    expect(text("plain")).toBe(plain);
    expect(text("plain-pdf")).toMatch(/^Page 1\n/);
    expect(text("plain-pdf").replace(/\s+/g, " ")).toContain(PLAIN_QUOTES.D6);
  });
});
