import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { CONVERT_REFUSAL } from "../submission/drop-words";
import type { SpecReadRefusal } from "./spec-read";

// The words of the build panel (slice 11 Tasks 7 and 22).

export const BUILD_TEXT = {
  title: "Build from a source: no proposal open",
  dropTitle: "Drop an Acturis workbook or a written specification here",
  other: "Load another source file",
  dropMore: "What Assist does with the file",
  dropLead:
    "Assist reads a workbook in this browser and sends nothing. For a specification, the model gets the section titles, then the text of each section, and then the whole text with the questions of the build. When the specification has no heading, the model first gets the whole text, to find the sections. It gets each of these only after you start the step. A DOCX goes to the Assist Worker, which gives its text. When Assist cannot read a page of a PDF, the model can read a picture of the page. Nothing is stored, and nothing is written to SchemeServe.",
  choose: "Choose a workbook",
  chooseSpec: "Choose a specification",
  kinds: "An Acturis data-capture workbook (.xlsx), or a written specification (.txt, .md, .docx, or .pdf).",
  reading: "Reading the workbook",
  readingSpec: "Reading the specification",
  readTitle: "What the workbook holds",
  product: "Product",
  rows: "Rows",
  complete: "Every row of both sheets is in a unit, a failed row, or the blank rows.",
  notComplete: "The row counts do not agree with the rows of the sheets. Assist found these problems:",
  parts: "Parts",
  failed: "Rows that Assist cannot read",
  noFailed: "None. Assist read every row.",
  notOnCover: "Not on the cover",
  noType: "No type",
  back: "Back to the build",
  backNote: "The build and your choices stay in this page while the import shows.",
  stopped: "Assist has a fault: the last change stopped the build. The view shows the build before that change.",
  stoppedDefaults: "Assist has a fault: the build of this workbook stopped.",
  undo: "Set the last change back",
  firstOnly: "Assist read only the first file.",
  unreadable: "The browser could not read the file.",
  kept: "The build in this view did not change.",
  staleBundle: "The build changed after you opened this import, so Assist closed the old bundle. Go back to the build, and import it again.",
  notRead: "Assist reads the source file only. It reads no environment.",
} as const;

export const SPEC_REFUSAL: Readonly<Record<SpecReadRefusal, string>> = {
  ...CONVERT_REFUSAL,
  "not-convertible": "Assist could not get text from the file. A file of scanned pages has no text.",
  "too-long": `The specification has more than ${SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB")} characters. Split it into smaller files.`,
  failed: "The file conversion failed. Try again, or save the specification as a .txt file.",
  empty: "The file has no text.",
};
