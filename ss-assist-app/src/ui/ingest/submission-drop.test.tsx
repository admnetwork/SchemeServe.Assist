// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { syntheticDocx, syntheticPdf, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { expectSteadyMark } from "../../../test/drag";
import { CONVERT_MAX_BYTES } from "../../domain/ingest/submission";
import type { ConvertResult } from "../../jobs/submission/convert-file";
import { DROP_TEXT, SubmissionDrop } from "./SubmissionDrop";
import { CONVERT_REFUSAL } from "../../jobs/submission/drop-words";

// Slice 5 Task 18: the drop offers PDF and DOCX. It sends the file to convert, and the converted text becomes the
// submission under the original name. Synthetic files only.

afterEach(cleanup);

function setup(convert: (file: File, kind: "pdf" | "docx") => Promise<ConvertResult>) {
  const onSubmission = vi.fn();
  const view = render(<SubmissionDrop schemeName="Synthetic scheme" onSubmission={onSubmission} convert={convert} />);
  const input = screen.getByLabelText("Submission file") as HTMLInputElement;
  const choose = (file: File) => fireEvent.change(input, { target: { files: [file] } });
  return { onSubmission, input, choose, view };
}

function held() {
  let finish: (result: ConvertResult) => void = () => undefined;
  const convert = vi.fn(() => new Promise<ConvertResult>((resolve) => (finish = resolve)));
  return { convert, finish: (result: ConvertResult) => finish(result) };
}

describe("SubmissionDrop with PDF and DOCX", () => {
  it("keeps its mark while the person drags over the elements in it", () => {
    setup(vi.fn());
    expectSteadyMark(screen.getByRole("group", { name: "Submission drop" }));
  });

  it("offers PDF and DOCX in the file picker and in the kinds line", () => {
    const { input } = setup(vi.fn());
    for (const accepted of [".pdf", ".docx", "application/pdf"]) expect(input.accept).toContain(accepted);
    expect(screen.getByText(DROP_TEXT.kinds)).toBeTruthy();
    expect(DROP_TEXT.kinds).toContain("PDF");
    expect(DROP_TEXT.kinds).toContain("DOCX");
    expect(DROP_TEXT.kinds).not.toContain("later phase");
  });

  it("shows one line about the files, and folds the full text", () => {
    setup(vi.fn());
    expect(screen.getByText(DROP_TEXT.kindsShort).closest("details")).toBeNull();
    expect(screen.getByText(DROP_TEXT.kinds).closest("details")!.open).toBe(false);
    expect(screen.getByText(DROP_TEXT.kindsMore).tagName).toBe("SUMMARY");
  });

  it("gives the reason in the button that is off", () => {
    const reason = "Open an On Cover case first.";
    render(<SubmissionDrop schemeName="Synthetic scheme" onSubmission={vi.fn()} adjustment={{ offered: false, reason }} />);
    const button = screen.getByRole("button", { name: "Adjustment" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBe(within(button).getByText(reason).id);
  });

  it("converts a PDF and gives the text under the original name", async () => {
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: true, text: SYNTHETIC_LINE }));
    const { onSubmission, choose } = setup(convert);
    const file = new File([syntheticPdf()], "broker.pdf", { type: "application/pdf" });
    choose(file);
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    // Slice 14 Task 10: convert and the submission get the same job, with the sizes of the original.
    const job = { jobId: expect.stringMatching(/^[0-9a-f-]{36}$/), browserInputKind: "pdf", browserInputBytes: file.size, browserInputFiles: 1 };
    expect(convert).toHaveBeenCalledWith(file, "pdf", job);
    // The original file goes with the submission, for the attach (Nic, 2026-11-27).
    expect(onSubmission).toHaveBeenCalledWith({ name: "broker.pdf", kind: "pdf", text: SYNTHETIC_LINE, characters: SYNTHETIC_LINE.length, original: file }, "model", "new-business", {
      ...job,
      browserInputChars: SYNTHETIC_LINE.length,
    });
    expect(onSubmission.mock.calls[0]![3].jobId).toBe((convert.mock.calls[0] as unknown[] as [File, string, { jobId: string }])[2].jobId);
    expect(onSubmission.mock.calls[0]![0].original).toBe(file);
  });

  it("keeps the pages that Assist could not read with the submission (slice 5 Task 18b)", async () => {
    const unread = [{ page: 2, reason: "no-text" as const, detail: "The page has no text layer." }];
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: true, text: SYNTHETIC_LINE, unread }));
    const { onSubmission, choose } = setup(convert);
    const file = new File([syntheticPdf()], "broker.pdf", { type: "application/pdf" });
    choose(file);
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    expect(onSubmission.mock.calls[0]![0].unreadPages).toEqual(unread);
  });

  it("converts a DOCX", async () => {
    const convert = vi.fn(async (_file: File, _kind: "pdf" | "docx"): Promise<ConvertResult> => ({ ok: true, text: SYNTHETIC_LINE }));
    const { onSubmission, choose } = setup(convert);
    choose(new File([syntheticDocx()], "broker.docx"));
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    expect(convert.mock.calls[0]![1]).toBe("docx");
    expect(onSubmission.mock.calls[0]![0].kind).toBe("docx");
  });

  it("says that it converts the file while the Worker works", async () => {
    let finish: (result: ConvertResult) => void = () => undefined;
    const convert = vi.fn(() => new Promise<ConvertResult>((resolve) => (finish = resolve)));
    const { choose } = setup(convert);
    choose(new File([syntheticPdf()], "broker.pdf"));
    expect(await screen.findByText(DROP_TEXT.converting)).toBeTruthy();
    finish({ ok: false, reason: "failed" });
    await waitFor(() => expect(screen.queryByText(DROP_TEXT.converting)).toBeNull());
  });

  it("disables the file choice, Paste text, and Use this text while a conversion runs", async () => {
    const { convert, finish } = held();
    const { choose } = setup(convert);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    choose(new File([syntheticPdf()], "broker.pdf"));
    expect((await screen.findByText(DROP_TEXT.converting)).closest(".working-line--small")).not.toBeNull();
    for (const name of ["Choose a file", "Paste text", "Use this text"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    finish({ ok: false, reason: "failed" });
    await waitFor(() => expect((screen.getByRole("button", { name: "Use this text" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByRole("button", { name: "Choose a file" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("drops a result that comes after a scheme change", async () => {
    const { convert, finish } = held();
    const onSubmission = vi.fn();
    const view = render(<SubmissionDrop schemeName="Synthetic scheme" onSubmission={onSubmission} convert={convert} />);
    fireEvent.change(screen.getByLabelText("Submission file"), { target: { files: [new File([syntheticPdf()], "broker.pdf")] } });
    await screen.findByText(DROP_TEXT.converting);
    view.rerender(<SubmissionDrop schemeName="Another synthetic scheme" onSubmission={onSubmission} convert={convert} />);
    finish({ ok: true, text: SYNTHETIC_LINE });
    await waitFor(() => expect(screen.queryByText(DROP_TEXT.converting)).toBeNull());
    expect(onSubmission).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // Slice 14 Task 12: the job of the drop still ends, with the pages that the conversion gave.
  it.each<[string, ConvertResult, string]>([
    ["not-confirmed", { ok: true, text: SYNTHETIC_LINE, pages: 3 }, "a good result"],
    ["failed", { ok: false, reason: "failed" }, "a failed conversion"],
  ])("ends the job as %s after a scheme change", async (outcome, result, _name) => {
    const { convert, finish } = held();
    const job = { jobId: "5d3c2a90-7b1e-4f6a-8c55-0e9a41b7d302" };
    const jobs = { open: vi.fn(() => job), update: vi.fn(), endIfCalled: vi.fn() };
    const drop = (name: string) => <SubmissionDrop schemeName={name} onSubmission={vi.fn()} convert={convert} jobs={jobs} />;
    const view = render(drop("Synthetic scheme"));
    fireEvent.change(screen.getByLabelText("Submission file"), { target: { files: [new File([syntheticPdf()], "one.pdf")] } });
    view.rerender(drop("Another synthetic scheme"));
    expect(jobs.endIfCalled).not.toHaveBeenCalled();
    finish(result);
    const ended = result.ok ? { ...job, browserInputPages: 3 } : job;
    await waitFor(() => expect(jobs.endIfCalled.mock.calls).toEqual([[ended, outcome]]));
    expect(jobs.update.mock.calls).toEqual([[ended]]);
  });

  it("drops a result that comes after the drop closes", async () => {
    const { convert, finish } = held();
    const { onSubmission, choose, view } = setup(convert);
    choose(new File([syntheticPdf()], "broker.pdf"));
    await screen.findByText(DROP_TEXT.converting);
    view.unmount();
    finish({ ok: true, text: SYNTHETIC_LINE });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onSubmission).not.toHaveBeenCalled();
  });

  it("names the body limit in MiB, as the limit is 10 MiB", () => {
    expect(CONVERT_REFUSAL["too-large"]).toBe("The file is larger than 10 MiB.");
  });

  it("shows a fixed not-allowed text for 403, apart from the session-ended text", () => {
    expect(CONVERT_REFUSAL.forbidden).toBe("You are not allowed to convert files in Assist.");
    expect(CONVERT_REFUSAL.forbidden).not.toBe(CONVERT_REFUSAL["session-ended"]);
  });

  for (const reason of ["not-convertible", "too-long", "too-large", "kind", "failed", "session-ended", "forbidden", "reader-unavailable"] as const) {
    it(`shows fixed text for the refusal ${reason}`, async () => {
      const { onSubmission, choose } = setup(async () => ({ ok: false, reason }));
      choose(new File([syntheticPdf()], "broker.pdf"));
      expect((await screen.findByRole("alert")).textContent).toBe(CONVERT_REFUSAL[reason]);
      expect(onSubmission).not.toHaveBeenCalled();
    });
  }

  it("refuses an empty converted text", async () => {
    const { onSubmission, choose } = setup(async () => ({ ok: true, text: "  " }));
    choose(new File([syntheticPdf()], "broker.pdf"));
    expect((await screen.findByRole("alert")).textContent).toBe("The submission has no text.");
    expect(onSubmission).not.toHaveBeenCalled();
  });

  it("refuses a file over the body limit with no call", async () => {
    const convert = vi.fn();
    const { choose } = setup(convert);
    choose(new File([new Uint8Array(CONVERT_MAX_BYTES + 1)], "broker.pdf"));
    expect((await screen.findByRole("alert")).textContent).toBe(CONVERT_REFUSAL["too-large"]);
    expect(convert).not.toHaveBeenCalled();
  });

  it("still refuses another kind", async () => {
    const convert = vi.fn();
    const { choose } = setup(convert);
    choose(new File(["x"], "broker.doc"));
    expect((await screen.findByRole("alert")).textContent).toContain("Assist cannot read this kind of file.");
    expect(convert).not.toHaveBeenCalled();
  });
});

// Slice 5 Task 18f: the drop takes several files in one action, and an email.
describe("SubmissionDrop with a bundle of files", () => {
  it("offers several files, .eml, and .msg in the file picker", () => {
    const { input } = setup(vi.fn());
    expect(input.multiple).toBe(true);
    for (const accepted of [".eml", ".msg", ".pdf", ".txt"]) expect(input.accept).toContain(accepted);
    expect(DROP_TEXT.kinds).toContain(".eml");
    expect(DROP_TEXT.kinds).toContain(".msg");
  });

  it("gives one bundle submission for several files, in the order of the bundle", async () => {
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: true, text: SYNTHETIC_LINE }));
    const { onSubmission, input } = setup(convert);
    const files = [new File(["Notes text"], "notes.txt"), new File([syntheticPdf()], "broker.pdf")];
    fireEvent.change(input, { target: { files } });
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    const submission = onSubmission.mock.calls[0]![0];
    expect(submission.kind).toBe("bundle");
    expect(submission.text).toBe(`File 1: notes.txt\nNotes text\n\nFile 2: broker.pdf\n${SYNTHETIC_LINE}`);
    expect(onSubmission.mock.calls[0]![1]).toBe("model");
  });

  it("shows the refusal of a bundle", async () => {
    const { onSubmission, input } = setup(vi.fn());
    fireEvent.change(input, { target: { files: [new File(["x"], "a.png"), new File(["y"], "b.png")] } });
    expect((await screen.findByRole("alert")).textContent).toBe("Assist could not read any of the files.");
    expect(onSubmission).not.toHaveBeenCalled();
  });
});

