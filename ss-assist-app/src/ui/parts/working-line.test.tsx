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

  it("has a small size for a tight place, with the same glyph and time", () => {
    stubMotion(false);
    const { container } = render(<WorkingLine text="Reading." size="small" />);
    const line = container.querySelector(".working-line");
    expect(line?.classList.contains("working-line--small")).toBe(true);
    expect(container.querySelector(".working-line__glyph")).not.toBeNull();
    expect(container.querySelector(".working-line__time")?.textContent).toBe("0 s");
    expect(screen.getByRole("status").textContent).toBe("Reading.");
  });

  it("has no small class at the default size", () => {
    stubMotion(false);
    const { container } = render(<WorkingLine text="Working" />);
    expect(container.querySelector(".working-line--small")).toBeNull();
  });

  it("counts from startedAt, so a new element keeps the time of the work", () => {
    stubMotion(false);
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
    const startedAt = Date.now() - 42_000;
    const first = render(<WorkingLine text="Working" startedAt={startedAt} />);
    expect(first.container.querySelector(".working-line__time")?.textContent).toBe("42 s");
    first.unmount();
    act(() => vi.advanceTimersByTime(23_000));
    const second = render(<WorkingLine text="Working" startedAt={startedAt} />);
    const time = () => second.container.querySelector(".working-line__time")?.textContent;
    expect(time()).toBe("1 min 5 s");
    act(() => vi.advanceTimersByTime(1000));
    expect(time()).toBe("1 min 6 s");
  });

  it("is no live region when live is false, for a place inside a live region or a place with none", () => {
    stubMotion(false);
    const { container } = render(<WorkingLine text="Checking" live={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelector("[aria-live]")).toBeNull();
    expect(container.querySelector(".working-line__text")?.textContent).toBe("Checking");
  });

  it("renders as a span inside phrasing content, and adds the class of the place", () => {
    stubMotion(false);
    const { container } = render(
      <h1>
        <WorkingLine text="Working on your message" as="span" className="extra-place" live={false} />
      </h1>,
    );
    const line = container.querySelector(".working-line");
    expect(line?.tagName).toBe("SPAN");
    expect(line?.classList.contains("extra-place")).toBe(true);
    expect(screen.getByRole("heading").textContent).toContain("Working on your message");
  });
});
