// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { fillTokens, textsOf } from "../../../test/fill-document";
import { loadE4 } from "../../../eval/e4/build";
import { perfectBuild } from "../../../eval/e4/perfect-build";
import { documentDefaults, NO_CHOICES, reviewDocuments, type ReviewChoices } from "../../domain/build/documents/review";
import { sampleAnswers } from "../../domain/build/documents/sample";
import { writeDocument } from "../../domain/build/documents/write";
import { column, question } from "../../../test/question-set-builder";
import { CONTROL_TYPES } from "../../domain/question-set/control-types";
import { DocumentPreview } from "./DocumentPreview";

// The preview and the file must have the same texts in the same order. The helper fills the tokens of the file on its own, as SchemeServe
// does, so a fault of the preview cannot hide.

afterEach(cleanup);

const keyed = () => {
  const set = perfectBuild();
  for (const one of set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Prop")!.columns) one.key = one.formName === "FP1";
  return set;
};

const CHANGED: ReviewChoices = {
  items: {},
  documents: {
    statement: { ...NO_CHOICES.documents.statement, title: "Facts <and> [figures]", off: { "Referral notes#1": false }, texts: { "The insurer relies on this information, and incorrect or incomplete information can affect the cover.": "Line 1\nLine 2" } },
    schedule: { ...NO_CHOICES.documents.schedule, labels: { "Broker#1": "Your broker" }, off: { "Limits#1": true, "Premium#1/commission": false } },
  },
};

const everyType = () => {
  const set = keyed();
  const first = set.questionPages[0]!;
  first.questions = [
    ...CONTROL_TYPES.filter((type) => type !== "MultiPage" && type !== "TableControl").map((type, index) => question(`Every${index}`, type)),
    { ...question("Tab", "TableControl"), columns: [column("One", "One", "Text"), { ...column("Two", "Two", "Text"), excludeOnDocuments: true }] },
  ];
  return set;
};

it.each([
  ["the defaults", keyed(), NO_CHOICES],
  ["the changes of a person", keyed(), CHANGED],
  ["each type of question", everyType(), NO_CHOICES],
] as const)("shows the text of the file: %s", (_, set, choices) => {
  const { documents } = reviewDocuments(documentDefaults(set, loadE4().sections), choices);
  for (const { layout } of Object.values(documents)) {
    const { container } = render(<DocumentPreview layout={layout} set={set} />);
    const shown = textsOf(container.querySelector(".document-preview__page")!);
    expect(shown.length).toBeGreaterThan(30);
    expect(shown).toEqual(textsOf(fillTokens(writeDocument(layout), sampleAnswers(set), set)));
    cleanup();
  }
});

it("has the mark of made-up answers, two properties, and no token", () => {
  const set = keyed();
  const { layout } = reviewDocuments(documentDefaults(set, loadE4().sections), NO_CHOICES).documents.statement;
  const { container } = render(<DocumentPreview layout={layout} set={set} />);
  expect(container.textContent).toContain("Made-up answers");
  expect(container.textContent).toMatch(/1.*2/);
  expect(container.textContent).not.toMatch(/##|\[|_Value/);
});
