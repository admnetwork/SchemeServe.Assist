// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { syntheticDocx, syntheticPdf, SYNTHETIC_LINE } from "../../../test/convert-fixtures";
import { CONVERT_MAX_BYTES } from "../../domain/ingest/submission";
import type { ConvertResult } from "./convert-file";
import { CONVERT_REFUSAL, DROP_TEXT, SubmissionDrop } from "./SubmissionDrop";

// Slice 5 Task 18: the drop offers PDF and DOCX. It sends the file to convert, and the converted text becomes the
// submission under the original name. Synthetic files only.

afterEach(cleanup);

function setup(convert: (file: File, kind: "pdf" | "docx") => Promise<ConvertResult>) {
  const onSubmission = vi.fn();
  render(<SubmissionDrop schemeName="Synthetic scheme" onSubmission={onSubmission} convert={convert} />);
  const input = screen.getByLabelText("Submission file") as HTMLInputElement;
  const choose = (file: File) => fireEvent.change(input, { target: { files: [file] } });
  return { onSubmission, input, choose };
}

describe("SubmissionDrop with PDF and DOCX", () => {
  it("offers PDF and DOCX in the file picker and in the kinds line", () => {
    const { input } = setup(vi.fn());
    for (const accepted of [".pdf", ".docx", "application/pdf"]) expect(input.accept).toContain(accepted);
    expect(screen.getByText(DROP_TEXT.kinds)).toBeTruthy();
    expect(DROP_TEXT.kinds).toContain("PDF");
    expect(DROP_TEXT.kinds).toContain("DOCX");
    expect(DROP_TEXT.kinds).not.toContain("later phase");
  });

  it("converts a PDF and gives the text under the original name", async () => {
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: true, text: SYNTHETIC_LINE }));
    const { onSubmission, choose } = setup(convert);
    const file = new File([syntheticPdf()], "broker.pdf", { type: "application/pdf" });
    choose(file);
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    expect(convert).toHaveBeenCalledWith(file, "pdf");
    expect(onSubmission).toHaveBeenCalledWith({ name: "broker.pdf", kind: "pdf", text: SYNTHETIC_LINE, characters: SYNTHETIC_LINE.length }, "model");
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

  for (const reason of ["not-convertible", "too-long", "too-large", "kind", "failed", "session-ended"] as const) {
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
