import type { Locator, Page } from "@playwright/test";
import { SubmissionDropActions } from "../../actions/ingest/submissionDrop.actions";

/** The submission drop of the ingestion column, artboard S01 (src/ui/ingest/SubmissionDrop.tsx). UI map. */
export class SubmissionDrop {
  readonly #actions: SubmissionDropActions;

  constructor(readonly page: Page) {
    this.#actions = new SubmissionDropActions(this);
  }

  get actions(): SubmissionDropActions {
    return this.#actions;
  }

  get heading(): Locator {
    return this.page.getByRole("heading", { name: "Quote from a submission: no proposal open" });
  }

  get zone(): Locator {
    return this.page.getByRole("group", { name: "Submission drop" });
  }

  get file(): Locator {
    return this.page.getByLabel("Submission file");
  }
}
