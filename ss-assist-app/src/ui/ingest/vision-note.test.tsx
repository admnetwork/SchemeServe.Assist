// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { syntheticPdf } from "../../../test/convert-fixtures";
import { unreadBlock, type UnreadPage } from "../../domain/ingest/pdf-layout";
import { submissionSource, submissionSources, type Submission } from "../../domain/ingest/submission";
import type { ConvertResult } from "../../jobs/submission/convert-file";
import type { PageRead } from "../../jobs/submission/page-vision-run";
import { DROP_TEXT, SubmissionDrop } from "./SubmissionDrop";
import { CONVERT_REFUSAL } from "../../jobs/submission/drop-words";
import { UnreadPagesNote } from "./UnreadPagesNote";
import { VISION_NOTE_TEXT } from "../../jobs/submission/vision-words";
import { VISION_MARK_TEXT, VisionMarks } from "./VisionMarks";

// Slice 5 Task 18c (Nic's decisions of 2026-11-28): the note of the pages not read shows the progress of each page that
// goes to the vision model. The source row names the pages that the vision model read. A PDF with no page read goes to
// the vision model when the drop maps with the model. Synthetic data only.

afterEach(cleanup);

const NO_TEXT: UnreadPage = { page: 2, reason: "no-text", detail: "The page has no text layer." };
const SHIFT: UnreadPage = { page: 3, reason: "column-shift", detail: "The page has a tick box or a column header that the layout would move to another column." };
const OWN_LINE: UnreadPage = { page: 4, reason: "box-own-line", detail: "The page has a tick box on a line with no text." };

const read = (page: UnreadPage, status: PageRead["status"], failure: PageRead["failure"] = null, extra: Partial<PageRead> = {}): PageRead => ({
  page: page.page,
  detail: page.detail,
  status,
  failure,
  ...extra,
});

function lines(): string[] {
  return within(screen.getByRole("list", { name: "Pages not read" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent ?? "");
}

describe("UnreadPagesNote with the vision model", () => {
  it("shows that each page waits or that the vision model reads it, and that the mapping waits", () => {
    render(<UnreadPagesNote pages={[NO_TEXT, SHIFT]} reads={[read(NO_TEXT, "reading"), read(SHIFT, "waiting")]} />);
    expect(lines()).toEqual([
      "Page 2: The page has no text layer. The vision model reads an image of the page.",
      "Page 3: The page has a tick box or a column header that the layout would move to another column. The page waits for the vision model.",
    ]);
    expect(screen.getByText(VISION_NOTE_TEXT.reading(2))).toBeTruthy();
  });

  it("shows a page read, a page read and not checked, and a page still not read with the reason", () => {
    render(
      <UnreadPagesNote
        pages={[OWN_LINE]}
        reads={[read(NO_TEXT, "unchecked", null, { unchecked: "no-text" }), read(SHIFT, "read"), read(OWN_LINE, "not-read", "box-check", { missing: 1, wrong: 0 })]}
      />,
    );
    expect(lines()).toEqual([
      "Page 2: read by the vision model from an image. Assist could not check it, because the page has no text layer.",
      "Page 3: read by the vision model from an image. Assist checked the word, the state, and the order of each tick box of the text layer. It cannot see a box drawn as a shape.",
      "Page 4: The page has a tick box on a line with no text. The vision model did not read it: the reply has no box mark for 1 option word of the text layer.",
    ]);
    expect(screen.getByRole("alert").textContent).toBe(VISION_NOTE_TEXT.done(1, 2));
  });

  it("says that the vision model read every page", () => {
    render(<UnreadPagesNote pages={[]} reads={[read(NO_TEXT, "unchecked", null, { unchecked: "no-text" }), read(SHIFT, "read")]} />);
    expect(screen.getByText(VISION_NOTE_TEXT.done(0, 2))).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // Nic's decision of 2026-11-28: the note says exactly what code checked.
  it.each([
    ["no-option", "Page 3: read by the vision model from an image. Assist could not check it, because the text layer gives no tick box with an option word."],
    [
      "partial",
      "Page 3: read by the vision model from an image. Assist checked the option words that it found, but not every tick box, because the text layer does not give the state or the option of each box.",
    ],
  ] as const)("says what code checked on a page with a text layer that it could not check in full: %s", (unchecked, text) => {
    render(<UnreadPagesNote pages={[]} reads={[read(SHIFT, "unchecked", null, { unchecked })]} />);
    expect(lines()).toEqual([text]);
  });

  it.each([
    [{ missing: 0, wrong: 2 }, "the reply gives another box state than the text layer for 2 option words."],
    [{ missing: 1, wrong: 1 }, "the reply has no box mark for 1 option word, and gives another box state than the text layer for 1 option word."],
    [{ missing: 0, wrong: 0, extra: 1 }, "the reply has a box mark for 1 option word more than the text layer."],
    [{ missing: 0, wrong: 0, order: true }, "the reply gives the option words in another order than the text layer."],
  ])("gives the counts of a failed box check", (counts, text) => {
    render(<UnreadPagesNote pages={[OWN_LINE]} reads={[read(OWN_LINE, "not-read", "box-check", counts)]} />);
    expect(lines()).toEqual([`Page 4: ${OWN_LINE.detail} The vision model did not read it: ${text}`]);
  });

  it.each([
    ["render", "Assist could not make an image of the page."],
    ["image-too-large", "The image of the page is too large to send."],
    ["failed", "The model call failed."],
    ["rate-limited", "The model has too many requests now."],
    ["unreadable", "The reply of the vision model is not readable."],
    ["too-long", "Its text would take the submission past the character limit."],
    ["session-ended", "Your session ended."],
    ["forbidden", "Assist is not allowed to send the page."],
  ] as const)("gives fixed text for the failure %s", (failure, text) => {
    render(<UnreadPagesNote pages={[OWN_LINE]} reads={[read(OWN_LINE, "not-read", failure)]} />);
    expect(lines()).toEqual([`Page 4: ${OWN_LINE.detail} The vision model did not read it: ${text.charAt(0).toLowerCase()}${text.slice(1)}`]);
  });

  it("keeps the note of Task 18b with no vision run", () => {
    render(<UnreadPagesNote pages={[OWN_LINE]} />);
    expect(lines()).toEqual([`Page 4: ${OWN_LINE.detail}`]);
  });
});

// Task 18g: in a bundle, each line names the file and the page.
describe("UnreadPagesNote for the PDF files of a bundle", () => {
  it("names the file of each page, and the PDF files in the lead", () => {
    render(
      <UnreadPagesNote
        pages={undefined}
        reads={[
          read(NO_TEXT, "unchecked", null, { unchecked: "no-text", file: "claims-statement.pdf" }),
          read(NO_TEXT, "not-read", "failed", { file: "proposal.pdf" }),
          read(OWN_LINE, "not-read", "file-header", { file: "proposal.pdf" }),
        ]}
      />,
    );
    expect(lines()).toEqual([
      "claims-statement.pdf page 2: read by the vision model from an image. Assist could not check it, because the page has no text layer.",
      `proposal.pdf page 2: ${NO_TEXT.detail} The vision model did not read it: the model call failed.`,
      `proposal.pdf page 4: ${OWN_LINE.detail} The vision model did not read it: its text holds a line that looks like the header of a file of the bundle.`,
    ]);
    expect(screen.getByRole("alert").textContent).toBe(VISION_NOTE_TEXT.done(2, 1, true));
    expect(VISION_NOTE_TEXT.done(2, 1, true)).toContain("2 pages of the PDF files");
  });

  it("says that the vision model reads the pages of the PDF files", () => {
    render(<UnreadPagesNote pages={undefined} reads={[read(NO_TEXT, "reading", null, { file: "claims-statement.pdf" })]} />);
    expect(screen.getByText(VISION_NOTE_TEXT.reading(1, true))).toBeTruthy();
    expect(VISION_NOTE_TEXT.reading(1, true)).toContain("1 page of the PDF files");
    expect(lines()).toEqual([`claims-statement.pdf page 2: ${NO_TEXT.detail} The vision model reads an image of the page.`]);
  });
});

describe("the source row of a PDF of a bundle read in part by the vision model", () => {
  it("names the pages that the vision model read, the pages not checked, and the pages not read", () => {
    const submission: Submission = {
      name: "Bundle of 1 file",
      kind: "bundle",
      text: "x",
      characters: 1,
      files: [
        {
          name: "claims-statement.pdf",
          kind: "pdf",
          characters: 1,
          number: 1,
          unreadPages: [OWN_LINE],
          visionPages: [{ page: 2, start: 0, end: 1, checked: false, file: "claims-statement.pdf" }],
        },
      ],
    };
    expect(submissionSources(submission, "dev", "2026-11-30T10:00:00Z")[1]!.note).toBe(
      "File 1. Converted from PDF. Read by the vision model from an image: 2. Not checked against a text layer: 2. Page not read: 4.",
    );
  });
});

describe("VisionMarks", () => {
  it("names the file of the page in a bundle", () => {
    render(<VisionMarks mark={{ page: 2, checked: true, file: "claims-statement.pdf" }} />);
    expect(screen.getByText(VISION_MARK_TEXT.fromImage).getAttribute("title")).toBe("The vision model read claims-statement.pdf page 2 from an image.");
  });

  it("keeps the title of a single PDF", () => {
    render(<VisionMarks mark={{ page: 2, checked: true }} />);
    expect(screen.getByText(VISION_MARK_TEXT.fromImage).getAttribute("title")).toBe("The vision model read page 2 from an image.");
  });
});

describe("the source row of a PDF read in part by the vision model", () => {
  it("names the pages that the vision model read, the pages not checked, and the pages not read", () => {
    const submission: Submission = {
      name: "broker.pdf",
      kind: "pdf",
      text: "x",
      characters: 1,
      unreadPages: [OWN_LINE],
      visionPages: [
        { page: 2, start: 0, end: 1, checked: false },
        { page: 3, start: 1, end: 1, checked: true },
      ],
    };
    expect(submissionSource(submission, "dev", "2026-11-28T10:00:00Z").note).toBe(
      "Converted from PDF. Read by the vision model from an image: 2, 3. Not checked against a text layer: 2. Page not read: 4.",
    );
  });
});

describe("SubmissionDrop with a PDF that has no page read", () => {
  const unread = [NO_TEXT, OWN_LINE];

  function setup() {
    const onSubmission = vi.fn();
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: false, reason: "not-convertible", unread }));
    render(<SubmissionDrop schemeName="Synthetic scheme" onSubmission={onSubmission} convert={convert} />);
    return onSubmission;
  }

  it("takes the PDF for the model, with the block of each page not read as its text, so that the vision model reads the pages", async () => {
    const onSubmission = setup();
    fireEvent.change(screen.getByLabelText("Submission file"), { target: { files: [new File([syntheticPdf()], "broker.pdf")] } });
    await waitFor(() => expect(onSubmission).toHaveBeenCalledTimes(1));
    const submission = onSubmission.mock.calls[0]![0] as Submission;
    expect(submission.text).toBe(unread.map(unreadBlock).join("\n\n"));
    expect(submission.unreadPages).toEqual(unread);
    expect(submission.kind).toBe("pdf");
    expect(onSubmission.mock.calls[0]![1]).toBe("model");
    // Slice 14 Task 10: with no page read, the job counts each page of the refusal.
    expect(onSubmission.mock.calls[0]![3]).toMatchObject({ browserInputKind: "pdf", browserInputPages: unread.length, browserInputFiles: 1 });
  });

  it("refuses the PDF by hand, as before", async () => {
    const onSubmission = setup();
    fireEvent.click(screen.getByLabelText("Answer the required questions by hand"));
    fireEvent.change(screen.getByLabelText("Submission file"), { target: { files: [new File([syntheticPdf()], "broker.pdf")] } });
    await screen.findByText(CONVERT_REFUSAL["not-convertible"]);
    expect(onSubmission).not.toHaveBeenCalled();
  });

  it("says in the kinds line that an image of a page not read goes to the vision model", () => {
    expect(DROP_TEXT.kinds).toContain("An image of each page that Assist cannot read goes to the vision model");
  });
});
