// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { TARGET_CHOICE_TEXT, TargetChoice, type TargetChoiceProps } from "./TargetChoice";

// Slice 10 Task 4: the choice of the target of an import. "A new scheme" is slice 7. "An existing scheme" finds a
// scheme of the target by name or id, and reads it. Synthetic data only.

afterEach(() => cleanup());

function renderChoice(props: Partial<TargetChoiceProps> = {}) {
  const all: TargetChoiceProps = {
    environment: "dev",
    mode: "new",
    onMode: vi.fn(),
    search: { status: "idle" },
    onFind: vi.fn(),
    onPick: vi.fn(),
    read: undefined,
    onReadAgain: vi.fn(),
    ...props,
  };
  render(<TargetChoice {...all} />);
  return all;
}

describe("TargetChoice", () => {
  it("offers a new scheme and an existing scheme, with a new scheme chosen first", () => {
    const props = renderChoice();
    expect((screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.newScheme }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
    expect(props.onMode).toHaveBeenCalledWith("existing");
    expect(screen.queryByLabelText(TARGET_CHOICE_TEXT.field)).toBeNull();
  });

  it("finds a scheme by name or id, and reads the scheme that the person picks", () => {
    const props = renderChoice({ mode: "existing", search: { status: "done", items: [{ schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" }], full: false } });
    fireEvent.change(screen.getByLabelText(TARGET_CHOICE_TEXT.field), { target: { value: "Synth" } });
    fireEvent.click(screen.getByRole("button", { name: TARGET_CHOICE_TEXT.find }));
    expect(props.onFind).toHaveBeenCalledWith("Synth");
    fireEvent.click(screen.getByRole("button", { name: TARGET_CHOICE_TEXT.pick("Synth Home Dev", TARGET_SCHEME_ID) }));
    expect(props.onPick).toHaveBeenCalledWith(TARGET_SCHEME_ID);
  });

  it("shows what Assist read of the target scheme", () => {
    renderChoice({ mode: "existing", read: { status: "ready", schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME } });
    expect(screen.getByText(TARGET_CHOICE_TEXT.summary(TARGET_SCHEME))).toBeTruthy();
  });

  it("says when the scheme has no published question set", () => {
    renderChoice({ mode: "existing", read: { status: "ready", schemeId: TARGET_SCHEME_ID, target: { ...TARGET_SCHEME, published: null } } });
    expect(screen.getByText(TARGET_CHOICE_TEXT.noPublished)).toBeTruthy();
  });

  it("shows a failed read with Read again", () => {
    const props = renderChoice({ mode: "existing", read: { status: "failed", schemeId: TARGET_SCHEME_ID, reason: "Assist could not read the rules.", gone: false } });
    expect(screen.getByRole("alert").textContent).toContain("Assist could not read the rules.");
    fireEvent.click(screen.getByRole("button", { name: TARGET_CHOICE_TEXT.readAgain }));
    expect(props.onReadAgain).toHaveBeenCalled();
  });

  it("fixes the choice to the scheme that the import map names", () => {
    renderChoice({ mode: "existing", fixedId: TARGET_SCHEME_ID });
    expect((screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.newScheme }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(TARGET_CHOICE_TEXT.fixed(TARGET_SCHEME_ID, "dev"))).toBeTruthy();
    expect(screen.queryByLabelText(TARGET_CHOICE_TEXT.field)).toBeNull();
  });
});
