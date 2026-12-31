// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { fillTokens, textsOf } from "../../../test/fill-document";
import { propertyOwners } from "../../../test/property-owners-spec";
import { perfectBuild } from "../../../test/property-owners-build";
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
    question("Tab", "TableControl", [column("One"), { ...column("Two"), excludeOnDocuments: true }]),
  ];
  return set;
};

it.each([
  ["the defaults", keyed(), NO_CHOICES],
  ["the changes of a person", keyed(), CHANGED],
  ["each type of question", everyType(), NO_CHOICES],
] as const)("shows the text of the file: %s", (_, set, choices) => {
  const { documents } = reviewDocuments(documentDefaults(set, propertyOwners().sections), choices);
  for (const { layout } of Object.values(documents)) {
    const { container } = render(<DocumentPreview layout={layout} set={set} />);
    for (const [view, recordType] of [["A new policy", "Policy"], ["On an adjustment", "Adjustment"]] as const) {
      fireEvent.click(within(container).getByRole("button", { name: view }));
      const shown = textsOf(container.querySelector(".document-preview__page")!.cloneNode(true) as HTMLElement);
      expect(shown.length).toBeGreaterThan(30);
      expect(shown).toEqual(textsOf(fillTokens(writeDocument(layout), sampleAnswers(set), set, recordType)));
    }
    cleanup();
  }
});

it("has the mark of made-up answers, two properties, and no token", () => {
  const set = keyed();
  const { layout } = reviewDocuments(documentDefaults(set, propertyOwners().sections), NO_CHOICES).documents.statement;
  const { container } = render(<DocumentPreview layout={layout} set={set} />);
  expect(container.textContent).toContain("Made-up answers");
  expect(container.textContent).toMatch(/1.*2/);
  expect(container.textContent).not.toMatch(/##|\[|_Value/);
});

it("marks each part that prints on an adjustment only", () => {
  const set = keyed();
  const { layout } = reviewDocuments(documentDefaults(set, propertyOwners().sections), NO_CHOICES).documents.schedule;
  const { container } = render(<DocumentPreview layout={layout} set={set} />);
  expect(container.textContent).not.toMatch(/Date of this change|change in premium/);
  fireEvent.click(within(container).getByRole("button", { name: "On an adjustment" }));
  const marks = [...container.querySelectorAll("[data-mark]")];
  expect(marks.map(({ textContent }) => textContent)).toEqual(["Only on an adjustment", "Only on an adjustment"]);
  expect(marks.map(({ parentElement }) => parentElement!.textContent)).toEqual([expect.stringContaining("Date of this change"), expect.stringContaining("change in premium")]);
});
