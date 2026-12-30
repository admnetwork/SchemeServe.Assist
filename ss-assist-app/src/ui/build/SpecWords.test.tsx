// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { checklistOf, kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { startCorrections, type CorrectionState } from "../../domain/build/spec-correct-loop";
import { CORRECTION_TEXT, SpecCorrection } from "./SpecCorrection";
import { NotUsed, SPEC_PLAN_TEXT } from "./SpecPlan";
import { SPEC_WORDS_TEXT, SpecWords, SpecWordsProvider } from "./SpecWords";

// From a question or a reason to its words in the specification (slice 11 Task 35, Part D). Synthetic values only.

afterEach(cleanup);

const BODY = rows("K1 | Kennel size | Dropdown | Yes | Small, big", "K2 | Licence number | Text | Conditional | Required where many dogs stay", "K3 | Is it heated? | Yes/No | Yes | ");
const sections = sectionsOf(BODY, "We also ask for the vet. A dog that bites is declined.\n");
const checklist = checklistOf(BODY);
const heated = q("HeatedYN", "Is it heated?", "YesNo");
const build = kennel({ operations: [q("Size", "Kennel size", "DropDown", list("Small", "big")), q("Licence", "Licence number"), heated, q("OwnYN", "Do you own it?", "YesNo")], conditions: [when("Size", ["big"], "Licence")] });
const inWords = (node: React.ReactNode) => render(<SpecWordsProvider sections={sections} checklist={checklist} build={build}>{node}</SpecWordsProvider>);
const button = (of: string) => screen.getByRole("button", { name: `Show ${SPEC_WORDS_TEXT.label} of ${of}` });
const marked = () => [...document.querySelectorAll("mark")].map(({ textContent }) => textContent);

it("opens the text of the section with the words marked, keeps the focus, and closes again", () => {
  inWords(<SpecWords target={{ sectionId: "section-1", about: ["Licence"] }} of="Licence number" />);
  expect(marked()).toEqual([]);
  const show = button("Licence number");
  show.focus();
  fireEvent.click(show);
  expect(marked()).toEqual(["K2 | Licence number"]);
  expect(document.activeElement).toBe(show);
  expect(show.getAttribute("aria-expanded")).toBe("true");
  // The box scrolls with the keyboard.
  const text = screen.getByRole("region", { name: SPEC_WORDS_TEXT.text(sections[0]!.title) });
  expect(text.tabIndex).toBe(0);
  expect(text.textContent).toBe(sections[0]!.text);
  fireEvent.click(show);
  expect(marked()).toEqual([]);
});

it("says when it does not find the words, and shows the whole section", () => {
  inWords(<SpecWords target={{ sectionId: "section-2", about: ["OwnYN"] }} of="Do you own it?" />);
  fireEvent.click(button("Do you own it?"));
  expect(screen.getByText(SPEC_WORDS_TEXT.notFound(sections[1]!.title))).toBeTruthy();
  expect(marked()).toEqual([]);
  expect(screen.getByRole("region").textContent).toBe(sections[1]!.text);
});

it("says when no section has the words", () => {
  inWords(<SpecWords target={{ quotes: ["the cat sleeps"] }} of="a sentence" />);
  fireEvent.click(button("a sentence"));
  expect(screen.getByText(SPEC_WORDS_TEXT.nowhere)).toBeTruthy();
});

it("says when the place is not certain", () => {
  inWords(<SpecWords target={{ sectionId: "section-2", about: ["the vet"] }} of="Vet" />);
  fireEvent.click(button("Vet"));
  expect(screen.getByText(SPEC_WORDS_TEXT.notCertain(sections[1]!.title))).toBeTruthy();
  expect(marked()).toEqual(["the vet"]);
});

it("has no button when the view has no specification", () => {
  render(<SpecWords target={{ about: ["Licence"] }} of="Licence number" />);
  expect(screen.queryByRole("button")).toBeNull();
});

function correction(change: Partial<CorrectionState> = {}) {
  inWords(<SpecCorrection corrections={{ ...startCorrections(build, checklist), ...change }} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={() => undefined} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />);
}

it("goes to the words from a part to decide, a part to compare, and a closed line", () => {
  correction();
  const decide = screen.getByRole("list", { name: CORRECTION_TEXT.decide });
  expect(within(decide).getAllByRole("button", { name: new RegExp(`^Show ${SPEC_WORDS_TEXT.label}`) }).length).toBe(within(decide).getAllByRole("listitem").length);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(CORRECTION_TEXT.compareLabel(2)) }));
  fireEvent.click(button("Licence number"));
  expect(marked()).toEqual(expect.arrayContaining(["K2 | Licence number", "Required where many dogs stay"]));
  fireEvent.click(button("Is it heated?"));
  expect(marked()).toContain("K3 | Is it heated?");
});

it("goes to the words from a fault", () => {
  const lost = kennel({ operations: [q("Size", "Kennel size", "DropDown", list("Small", "big"))] });
  render(
    <SpecWordsProvider sections={sections} checklist={checklist} build={lost}>
      <SpecCorrection corrections={startCorrections(lost, checklist)} sections={sections} off={false} canCorrectAgain={false} onCorrectAgain={() => undefined} canReadAgain={false} onReadAgain={() => undefined} onAddOptions={() => null} />
    </SpecWordsProvider>,
  );
  const faults = screen.getByRole("list", { name: CORRECTION_TEXT.open });
  fireEvent.click(within(faults).getAllByRole("button", { name: new RegExp(`^Show ${SPEC_WORDS_TEXT.label}`) })[0]!);
  expect(marked()).toEqual(["K2 | Licence number"]);
});

it("goes to the sentence of a question that Assist left out", () => {
  const plan = { pages: [{ title: "Kennel", sectionIds: ["section-1", "section-2"] }], notUsed: [] };
  inWords(<NotUsed plan={plan as never} sections={sections} asks={[]} noAsk={[{ sectionId: "section-2", questions: [{ text: "Does the dog bite?", sentence: "A dog that bites is declined." }] }]} built={new Set()} />);
  fireEvent.click(within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.noAskTitle })).getByRole("button"));
  expect(marked()).toEqual(["A dog that bites is declined"]);
});

it("scrolls the first mark to the centre when the words open", () => {
  const calls: [string, unknown][] = [];
  Element.prototype.scrollIntoView = function (options) {
    calls.push([this.tagName, options]);
  };
  try {
    inWords(<SpecWords target={{ sectionId: "section-1", about: ["Licence"] }} of="Licence number" />);
    fireEvent.click(button("Licence number"));
    expect(calls).toEqual([["MARK", { block: "center" }]]);
  } finally {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});
