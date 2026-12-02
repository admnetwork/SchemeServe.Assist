import type { SubmissionDrop } from "../../components/ingest/submissionDrop";

/** The UI verbs of the submission drop. The default read mode is the model mapping. */
export class SubmissionDropActions {
  constructor(private readonly drop: SubmissionDrop) {}

  async waitForOpen(): Promise<void> {
    await this.drop.heading.waitFor();
  }

  async chooseFile(path: string): Promise<void> {
    await this.drop.file.setInputFiles(path);
  }
}
