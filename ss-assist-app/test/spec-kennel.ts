import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "../src/domain/build/spec-build";
import { specChecklist, type Checklist } from "../src/domain/build/spec-checklist";
import { specSections, type SpecSection } from "../src/domain/build/spec-sections";
import type { Question, TableColumn } from "../src/domain/question-set/types";
import { addPage, addQuestion } from "./spec-build";

// A synthetic specification of a kennel and its build, for the tests of the correction of a build (slice 11 Task 33).

export type Condition = { show: string[]; question: string; test: string; answers: string[] };
export type Reply = { operations?: object[]; conditions?: Condition[]; notBuilt?: string | null };

export const rows = (...list: string[]) => `| Ref | Question | Answer type | Required | Notes |\n| --- | --- | --- | --- | --- |\n${list.map((row) => `| ${row} |`).join("\n")}\n`;
export const q = (formName: string, text: string, controlType = "Text", fields: object = {}) => addQuestion("PageKennel", formName, { text, controlType, required: true, ...fields });
export const list = (...values: string[]) => ({ options: values.map((value) => ({ key: value, value })) });
export const when = (question: string, answers: string[], ...show: string[]): Condition => ({ show, question, test: "is", answers });

export const sectionsOf = (...bodies: string[]): SpecSection[] => specSections(bodies.map((body, index) => `${index + 1}. Part\n${body}`).join(""));
export const checklistOf = (...bodies: string[]): Checklist => specChecklist(sectionsOf(...bodies));

// A build of one page with one section for each reply. The first reply also adds the page.
export function kennel(...replies: Reply[]): SpecBuild {
  const ids = replies.map((_, index) => `section-${index + 1}`);
  return replies.reduce<SpecBuild>((build, reply, index) => {
    const operations = reply.operations ?? [];
    const parsed = parseSectionReply({ conditions: [], notBuilt: null, ...reply, operations: index === 0 ? [addPage("PageKennel", "Kennel"), ...operations] : operations });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const next = recordSection(build, ids[index]!, { reply: parsed.reply });
    const state = next.pages[0]!.sections[index]!;
    if (state.state === "failed") throw new Error(JSON.stringify(state));
    return next;
  }, startBuild(newSchemeSet(), [{ title: "Kennel", sectionIds: ids }]));
}

// The question, or the column "<table>_<column>", of the set.
export function fieldOf({ set }: SpecBuild, name: string): Question | TableColumn | undefined {
  const questions = set.questionPages.flatMap((page) => page.questions);
  return questions.find(({ formName }) => formName === name) ?? questions.flatMap((question) => question.columns.filter(({ formName }) => `${question.formName}_${formName}` === name))[0];
}
export const pageNames = ({ set }: SpecBuild) => set.questionPages.find(({ questionPageId }) => questionPageId === "PageKennel")?.questions.map(({ formName }) => formName);
export const triggersOf = ({ set }: SpecBuild, name: string) => set.questionPages.flatMap((page) => page.questionTriggers).filter(({ targetQuestion }) => targetQuestion === name).map(({ rules }) => rules.map(({ testQuestionName, testValue }) => [testQuestionName, testValue]));

// A reply of the correction call.
export const correction = (fields: object) => ({ questions: [], remove: [], operations: [], conditions: [], alwaysShow: [], reasons: [], ...fields });
export const version = (name: string, text: string, controlType = "Text", ...options: string[]) => ({ name, text, controlType, options: list(...options).options });
