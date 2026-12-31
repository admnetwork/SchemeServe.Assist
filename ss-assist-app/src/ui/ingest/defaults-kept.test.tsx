// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { QuestionRow } from "../../domain/ingest/all-questions";
import { DefaultsKept } from "./DefaultsKept";

// The facts that no question got stand above the kept defaults, and Change goes to the question. Synthetic data only.
it("shows a fact that no question got, and opens the question that looks like its match", () => {
  const row = { name: "Period", values: { Period: "12 months" } } as unknown as QuestionRow;
  const item = { row, title: "Indemnity period", value: "12 months" };
  const onChange = vi.fn();
  render(<DefaultsKept pages={[{ pageId: "Risk", title: "Risk", items: [item] }]} leftovers={[{ factId: "f", quote: "Indemnity period (months) 24", matches: [item] }]} checked={false} onCheck={() => {}} onChange={onChange} />);
  const first = within(screen.getByRole("region", { name: "Look at these first" }));
  expect(first.getByText('The submission says "Indemnity period (months) 24". Indemnity period kept 12 months.')).toBeTruthy();
  fireEvent.click(first.getByRole("button", { name: /^Change Indemnity period/ }));
  expect(onChange).toHaveBeenCalledWith("Period");
});
