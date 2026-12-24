// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModelProgress, PHASE_HOLD_MS, PHASE_TEXT, SETTLE_MS, SILENT_MS, type ModelProgress } from "./model-progress";
import { WorkingLine } from "./WorkingLine";

// Slice 11 Task 38: what the model does in each act call that is open, and how the working line says it.

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTime(ms);

describe("the progress of the model calls", () => {
  it("knows no phase before the first sign, also after a long time, so an old Worker and Clef show none", () => {
    const progress = createModelProgress();
    const call = progress.begin();
    pass(10 * SILENT_MS);
    expect(progress.get()).toEqual({ atWork: 1 });
    call.end();
    expect(progress.get()).toEqual({ atWork: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes from thinking to writing, and drops the phase at once when no call is open", () => {
    const progress = createModelProgress();
    const call = progress.begin();
    call.sign("thinking");
    pass(PHASE_HOLD_MS);
    expect(progress.get().phase).toBe("thinking");
    call.sign("writing");
    pass(SETTLE_MS);
    expect(progress.get().phase).toBe("writing");
    call.end();
    expect(progress.get()).toEqual({ atWork: 0 });
    const next = progress.begin();
    pass(SETTLE_MS);
    expect(progress.get()).toEqual({ atWork: 1 });
    next.end();
  });

  it("says that there is no sign after the limit, and thinks again at the next sign", () => {
    const progress = createModelProgress();
    const call = progress.begin();
    call.sign("thinking");
    pass(SILENT_MS - 1);
    expect(progress.get().phase).toBe("thinking");
    pass(SETTLE_MS);
    expect(progress.get().phase).toBe("silent");
    pass(PHASE_HOLD_MS);
    call.sign("thinking");
    pass(SETTLE_MS);
    expect(progress.get().phase).toBe("thinking");
    call.end();
  });

  it("writes when one of its calls writes, and does not change back and forth", () => {
    const progress = createModelProgress();
    const phases: (string | undefined)[] = [];
    progress.subscribe(() => phases.push(progress.get().phase));
    const calls = [progress.begin(), progress.begin(), progress.begin()] as const;
    for (const call of calls) call.sign("thinking");
    pass(PHASE_HOLD_MS + SETTLE_MS);
    // Two calls end after a short answer, one just after the other. The third one thinks.
    calls[0].sign("writing");
    pass(SETTLE_MS);
    calls[0].end();
    pass(1000);
    calls[1].sign("writing");
    pass(1000);
    calls[1].end();
    pass(PHASE_HOLD_MS);
    expect(phases.filter((phase, index) => phase !== phases[index - 1])).toEqual(["thinking", "writing", "thinking"]);
    calls[2].end();
  });

  it("waits for the start of the model with no time limit, and shows the first part at once", () => {
    const progress = createModelProgress();
    const call = progress.begin();
    call.sign("waiting");
    pass(10 * SILENT_MS);
    expect(progress.get()).toEqual({ atWork: 1, phase: "waiting" });
    call.sign("waiting");
    pass(SETTLE_MS);
    call.sign("thinking");
    pass(SETTLE_MS);
    expect(progress.get().phase).toBe("thinking");
    call.end();
  });

  it("puts writing before thinking, and thinking before waiting, with calls at the same time", () => {
    const progress = createModelProgress();
    const [waits, thinks, writes] = [progress.begin(), progress.begin(), progress.begin()];
    const settled = () => (pass(PHASE_HOLD_MS + SETTLE_MS), progress.get());
    waits.sign("waiting");
    expect(settled()).toEqual({ atWork: 3, phase: "waiting" });
    thinks.sign("thinking");
    expect(settled().phase).toBe("thinking");
    writes.sign("writing");
    expect(settled().phase).toBe("writing");
    writes.end();
    expect(settled().phase).toBe("thinking");
    thinks.end();
    expect(settled()).toEqual({ atWork: 1, phase: "waiting" });
    waits.end();
  });

  it("does not take one silent call for the silence of all", () => {
    const progress = createModelProgress();
    const [quiet, busy] = [progress.begin(), progress.begin()];
    quiet.sign("writing");
    for (let time = 0; time <= SILENT_MS; time += 5000) {
      busy.sign("thinking");
      pass(5000);
    }
    expect(progress.get().phase).toBe("thinking");
    quiet.end();
    busy.end();
  });

  it("tells nobody of a sign that changes nothing, and of a call that takes the place of another", () => {
    const progress = createModelProgress();
    const first = progress.begin();
    const second = progress.begin();
    first.sign("thinking");
    pass(SETTLE_MS);
    const told = vi.fn();
    progress.subscribe(told);
    for (let index = 0; index < 5; index += 1) {
      first.sign("thinking");
      pass(5000);
    }
    second.end();
    const third = progress.begin();
    pass(SETTLE_MS);
    expect(told).not.toHaveBeenCalled();
    first.end();
    third.end();
  });
});

describe("the working line with a progress", () => {
  const change = (progress: ModelProgress, run: () => void) => act(() => (run(), pass(SETTLE_MS), void progress.get()));

  it("adds the phase after the step, and the region has no clock", () => {
    const progress = createModelProgress();
    render(<WorkingLine text="Assist builds section 3 of 6" progress={progress} />);
    const status = () => screen.getByRole("status").textContent;
    expect(status()).toBe("Assist builds section 3 of 6");
    const call = progress.begin();
    change(progress, () => call.sign("thinking"));
    expect(status()).toBe(`Assist builds section 3 of 6. ${PHASE_TEXT.thinking}`);
    act(() => pass(PHASE_HOLD_MS));
    change(progress, () => call.sign("writing"));
    expect(status()).toBe(`Assist builds section 3 of 6. ${PHASE_TEXT.writing}`);
    act(() => pass(SILENT_MS));
    expect(status()).toBe(`Assist builds section 3 of 6. ${PHASE_TEXT.silent}`);
    act(() => call.end());
    expect(status()).toBe("Assist builds section 3 of 6");
  });

  it("counts the calls at work only when there are more than one", () => {
    const progress = createModelProgress();
    render(<WorkingLine text={(atWork) => `Mapping the facts: 3 of 5 units done${atWork}.`} progress={progress} />);
    const status = () => screen.getByRole("status").textContent;
    const calls = [progress.begin(), progress.begin()] as const;
    change(progress, () => calls[0].sign("thinking"));
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done, 2 at work. ${PHASE_TEXT.thinking}`);
    change(progress, () => calls[1].end());
    expect(status()).toBe(`Mapping the facts: 3 of 5 units done. ${PHASE_TEXT.thinking}`);
    act(() => calls[0].end());
  });
});
