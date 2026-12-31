// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModelProgress, PHASE_TEXT, quietCallsText, SETTLE_MS, SILENT_MS, type OpenCall } from "../../jobs/usage/model-progress";
import partsCss from "../parts.css?raw";
import { WorkingLine } from "./WorkingLine";

// Slice 11 Task 38: what the model does in each act call that is open, and how the working line says it.

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTime(ms);
// The Worker sends a line with no phase every 15 s, also when the model sends nothing.
function passWithLines(ms: number, ...calls: OpenCall[]) {
  for (let time = 0; time < ms; time += 15_000) {
    pass(15_000);
    for (const call of calls) call.sign();
  }
  pass(SETTLE_MS);
}

describe("the progress of one model call", () => {
  function setup() {
    const progress = createModelProgress();
    const call = progress.begin();
    const phase = () => (pass(SETTLE_MS), progress.get().phase);
    return { progress, call, phase };
  }

  it("knows no phase before the first sign, also after a long time, so an old Worker and Clef show none", () => {
    const { progress, call } = setup();
    pass(10 * SILENT_MS);
    expect(progress.get()).toEqual({ atWork: 1 });
    call.sign();
    passWithLines(10 * SILENT_MS, call);
    expect(progress.get()).toEqual({ atWork: 1 });
    call.end();
    expect(progress.get()).toEqual({ atWork: 0 });
    pass(SETTLE_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows waiting, thinking, and writing, each at once", () => {
    const { progress, call, phase } = setup();
    for (const next of ["waiting", "thinking", "writing"] as const) {
      call.sign(next);
      expect(phase()).toBe(next);
    }
    call.end();
    expect(progress.get()).toEqual({ atWork: 0 });
  });

  it("waits for the start of the model with no time limit, while the lines of the Worker come", () => {
    const { progress, call } = setup();
    call.sign("waiting");
    passWithLines(10 * SILENT_MS, call);
    expect(progress.get().phase).toBe("waiting");
  });

  it("says that the model gave no sign, and shows the next sign at once", () => {
    const { progress, call, phase } = setup();
    call.sign("thinking");
    passWithLines(30_000, call);
    expect(progress.get().phase).toBe("thinking");
    passWithLines(15_000, call);
    expect(progress.get().phase).toBe("silent");
    call.sign("thinking");
    expect(phase()).toBe("thinking");
  });

  it.each(["waiting", "thinking", undefined] as const)("says that the server gave no sign when no line comes, after the phase %s", (last) => {
    const { progress, call, phase } = setup();
    call.sign(last);
    pass(SILENT_MS - 1);
    expect(progress.get().phase).toBe(last);
    pass(1);
    expect(phase()).toBe("no-server");
    call.sign();
    expect(phase()).not.toBe("no-server");
  });
});

describe("the progress of calls at the same time", () => {
  function setup(count: number) {
    const progress = createModelProgress();
    const calls = Array.from({ length: count }, () => progress.begin());
    const now = () => (pass(SETTLE_MS), progress.get());
    return { progress, calls, now };
  }

  it("waits until one call sent a part, and then has one steady phase", () => {
    const { progress, calls, now } = setup(3);
    for (const call of calls) call.sign("waiting");
    expect(now()).toEqual({ atWork: 3, phase: "waiting" });
    calls[0]!.sign("thinking");
    expect(now()).toEqual({ atWork: 3, phase: "working" });
    const told = vi.fn();
    progress.subscribe(told);
    // 3 minutes in which each call changes its phase, and in which a call takes the place of a call that ended.
    for (let time = 0; time < 180; time += 5) {
      const place = (time / 5) % 3;
      if (time % 25 === 0) {
        calls[place]!.end();
        calls[place] = progress.begin();
      }
      calls.forEach((call, index) => call.sign((time / 5 + index) % 2 === 0 ? "thinking" : "writing"));
      pass(5000);
    }
    expect(told).not.toHaveBeenCalled();
    calls[1]!.end();
    calls[2]!.end();
    calls[0]!.sign("writing");
    expect(now()).toEqual({ atWork: 1, phase: "writing" });
  });

  it("counts the calls with no sign, and uses the text of one call when all are silent", () => {
    const { calls, now } = setup(3);
    const [one, two, three] = calls as [OpenCall, OpenCall, OpenCall];
    for (const call of calls) call.sign("thinking");
    const quiet = (...busy: OpenCall[]) => {
      for (let time = 0; time < SILENT_MS; time += 5000) {
        pass(5000);
        for (const call of calls) call.sign();
        for (const call of busy) call.sign("thinking");
      }
      return now();
    };
    expect(quiet(two, three)).toEqual({ atWork: 3, phase: "partly-silent", quiet: 1 });
    expect(quiet(three)).toEqual({ atWork: 3, phase: "partly-silent", quiet: 2 });
    expect(quiet()).toEqual({ atWork: 3, phase: "silent" });
    one.sign("writing");
    two.sign("thinking");
    three.sign("thinking");
    expect(now()).toEqual({ atWork: 3, phase: "working" });
  });

  it("does not hide a call with no line behind the others, and names the server when no call has a line", () => {
    const { calls, now } = setup(2);
    for (const call of calls) call.sign("waiting");
    passWithLines(SILENT_MS, calls[1]!);
    expect(now()).toEqual({ atWork: 2, phase: "partly-silent", quiet: 1 });
    pass(SILENT_MS);
    expect(now()).toEqual({ atWork: 2, phase: "no-server" });
  });
});

describe("the working line with a progress", () => {
  const settle = () => act(() => void pass(SETTLE_MS));
  const status = () => screen.getByRole("status").textContent;

  it("adds the phase after the step, and the region has no clock", () => {
    const progress = createModelProgress();
    render(<WorkingLine text="Assist builds section 3 of 6" progress={progress} />);
    expect(status()).toBe("Assist builds section 3 of 6");
    const call = progress.begin();
    call.sign("thinking");
    settle();
    expect(status()).toBe(`Assist builds section 3 of 6. ${PHASE_TEXT.thinking}`);
    call.end();
    settle();
    expect(status()).toBe("Assist builds section 3 of 6");
  });

  it("goes from one step to the next in one change, and never to the old step with no phase", async () => {
    const progress = createModelProgress();
    const { rerender } = render(<WorkingLine text="Section 3." progress={progress} />);
    const first = progress.begin();
    first.sign("writing");
    settle();
    const texts: (string | null)[] = [];
    const observer = new MutationObserver(() => texts.push(status()));
    observer.observe(screen.getByRole("status"), { characterData: true, childList: true, subtree: true });
    await act(async () => first.end());
    rerender(<WorkingLine text="Section 4." progress={progress} />);
    await act(async () => progress.begin().sign("waiting"));
    settle();
    await act(async () => {});
    expect(texts).toEqual(["Section 4.", `Section 4. ${PHASE_TEXT.waiting}`]);
    observer.disconnect();
  });

  it("keeps a line of its own for the phase, so a change of the phase moves nothing below", () => {
    const progress = createModelProgress();
    const { container } = render(<WorkingLine text="Assist makes the page plan." progress={progress} phaseBelow />);
    const phase = () => container.querySelector(".working-line__phase");
    // The line is there before the first phase, and its height does not depend on its text.
    expect(phase()?.textContent).toBe("");
    const call = progress.begin();
    call.sign("writing");
    settle();
    expect(phase()?.textContent).toBe(PHASE_TEXT.writing);
    expect(status()).toBe(`Assist makes the page plan. ${PHASE_TEXT.writing}`);
    call.end();
    settle();
    expect(phase()?.textContent).toBe("");
    const css = /\n\.working-line__phase \{([^}]*)\}/.exec(partsCss)?.[1];
    expect(css).toMatch(/display: block/);
    expect(css).toMatch(/min-height: 1lh/);
  });

  it("counts the calls at work, and the calls with no sign", () => {
    const progress = createModelProgress();
    render(<WorkingLine text={(atWork) => `Mapping the facts: 3 of 5 units done${atWork}.`} progress={progress} />);
    const calls = [progress.begin(), progress.begin(), progress.begin()] as const;
    for (const call of calls) call.sign("thinking");
    settle();
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done, 3 at work. ${PHASE_TEXT.working}`);
    act(() => passWithLines(30_000, ...calls));
    calls[0].sign("thinking");
    act(() => passWithLines(15_000, ...calls));
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done, 3 at work. ${quietCallsText(2)} You can wait.`);
    calls[2].end();
    settle();
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done, 2 at work. ${quietCallsText(1)} You can wait.`);
    calls[1].end();
    settle();
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done. ${PHASE_TEXT.thinking}`);
  });

  it("has the words of a silence", () => {
    expect([PHASE_TEXT.silent, PHASE_TEXT["no-server"], quietCallsText(1), quietCallsText(2)]).toEqual([
      "The model gave no sign for some time.",
      "Assist got no sign from its server for some time.",
      "One call gave no sign for some time.",
      "2 calls gave no sign for some time.",
    ]);
  });

  it.each([
    [undefined, "You can wait."],
    ["only", "You can wait, or press Stop."],
    ["keeps", "You can wait, or press Stop and keep the complete parts."],
  ] as const)("says after a silence what the person can do, with stop %s", (stop, words) => {
    const progress = createModelProgress();
    render(<WorkingLine text="Assist works." progress={progress} stop={stop} />);
    const call = progress.begin();
    call.sign("thinking");
    act(() => passWithLines(SILENT_MS + SETTLE_MS, call));
    expect(status()).toBe(`Assist works. ${PHASE_TEXT.silent} ${words}`);
    act(() => pass(SILENT_MS));
    expect(status()).toBe(`Assist works. ${PHASE_TEXT["no-server"]} ${words}`);
    call.sign("writing");
    settle();
    expect(status()).toBe(`Assist works. ${PHASE_TEXT.writing}`);
  });
});
