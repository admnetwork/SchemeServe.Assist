// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKING_FRAMES, WorkingLine } from "./WorkingLine";

// The line that shows that Assist is working: a glyph that moves, the status text, and the time since the start.

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WorkingLine", () => {
  it("shows the status text in a polite live region", () => {
    stubMotion(false);
    render(<WorkingLine text="Reading the facts of the submission with the model." />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Reading the facts of the submission with the model.");
  });

  it("moves the glyph through the frames", () => {
    stubMotion(false);
    const { container } = render(<WorkingLine text="Working" />);
    const glyph = () => container.querySelector(".working-line__glyph")?.textContent;
    const first = glyph();
    expect(WORKING_FRAMES).toContain(first);
    act(() => vi.advanceTimersByTime(130));
    expect(glyph()).not.toBe(first);
  });

  it("counts the seconds since the start, and keeps the count when the text changes", () => {
    stubMotion(false);
    const { container, rerender } = render(<WorkingLine text="Step one" />);
    const time = () => container.querySelector(".working-line__time")?.textContent;
    expect(time()).toBe("0 s");
    act(() => vi.advanceTimersByTime(3000));
    expect(time()).toBe("3 s");
    rerender(<WorkingLine text="Step two" />);
    act(() => vi.advanceTimersByTime(62000));
    expect(time()).toBe("1 min 5 s");
  });

  it("keeps the glyph still and has no shimmer when the person asks for reduced motion", () => {
    stubMotion(true);
    const { container } = render(<WorkingLine text="Working" />);
    const first = container.querySelector(".working-line__glyph")?.textContent;
    act(() => vi.advanceTimersByTime(1000));
    expect(container.querySelector(".working-line__glyph")?.textContent).toBe(first);
    expect(container.querySelector(".working-line--still")).not.toBeNull();
    expect(container.querySelector(".working-line__time")?.textContent).toBe("1 s");
  });

  it("hides the glyph and the time from a screen reader", () => {
    stubMotion(false);
    const { container } = render(<WorkingLine text="Working" />);
    expect(container.querySelector(".working-line__glyph")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".working-line__time")?.getAttribute("aria-hidden")).toBe("true");
  });
});
