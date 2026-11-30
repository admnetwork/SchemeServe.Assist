// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FactView } from "../../domain/ingest/review";
import { FactRow } from "./FactRow";

// Task 9m, sub-task 4: a quote that code finds at more than one place shows the count. "Show in the submission" opens
// the first place. Synthetic data only.

afterEach(cleanup);

function fact(overrides: Partial<FactView> = {}): FactView {
  return {
    id: "fact-1",
    label: "Any claims",
    excerpt: "No",
    quote: { start: 0, end: 2, line: 3 },
    formName: "Any_Claims",
    questionText: "Any claims in the last 5 years?",
    value: "No",
    conversion: null,
    changedByYou: false,
    ...overrides,
  };
}

function renderRow(view: FactView) {
  render(<FactRow fact={view} selected={false} onSelect={vi.fn()} />);
  return within(screen.getByRole("group", { name: `Fact ${view.label}` }));
}

describe("FactRow: a quote found at more than one place", () => {
  it("shows the count of places beside the line of the first place", () => {
    const row = renderRow(fact({ places: 4 }));
    expect(row.getByText("Found at 4 places")).toBeTruthy();
    expect(row.getByText("line 3")).toBeTruthy();
  });

  it("shows no count for a quote at one place", () => {
    const row = renderRow(fact());
    expect(row.queryByText(/Found at/)).toBeNull();
  });
});

// Task 9q, sub-task 2: two facts that give one question the same answer. Each row names the other fact.
describe("FactRow: another fact gives the same answer", () => {
  it("names each other fact", () => {
    const row = renderRow(fact({ sameAnswer: ["Claims history", "Declaration"] }));
    expect(row.getByText("Same answer from: Claims history, Declaration")).toBeTruthy();
  });

  it("shows no note when no other fact gives the answer", () => {
    const row = renderRow(fact());
    expect(row.queryByText(/Same answer from/)).toBeNull();
  });
});

// Task 9r, sub-task 4: a gate Yes from a sum insured whose amount goes to no question shows a note that does not block.
describe("FactRow: the amount of a sum insured goes to no question", () => {
  it("shows the note", () => {
    const row = renderRow(fact({ noAmountQuestion: true }));
    expect(row.getByText("The amount of this fact goes to no question.")).toBeTruthy();
  });

  it("shows no note on another row", () => {
    const row = renderRow(fact());
    expect(row.queryByText("The amount of this fact goes to no question.")).toBeNull();
  });
});

// Task 18f: in a bundle, the line stays global to the transcript, and the file name shows beside it.
describe("FactRow: a quote in a bundle of files", () => {
  it("shows the line and the name of its file", () => {
    const row = renderRow(fact({ quote: { start: 0, end: 2, line: 12, file: "broker-email.eml" } }));
    expect(row.getByText("line 12 of broker-email.eml")).toBeTruthy();
  });
});
