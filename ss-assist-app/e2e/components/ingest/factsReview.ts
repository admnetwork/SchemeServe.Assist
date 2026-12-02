import type { Locator, Page } from "@playwright/test";
import { FactsReviewActions } from "../../actions/ingest/factsReview.actions";

/** The facts review of the ingestion column (src/ui/ingest/FactsReview.tsx). UI map. */
export class FactsReview {
  readonly #actions: FactsReviewActions;

  constructor(readonly page: Page) {
    this.#actions = new FactsReviewActions(this);
  }

  get actions(): FactsReviewActions {
    return this.#actions;
  }

  get copyAsText(): Locator {
    return this.page.getByRole("button", { name: "Copy the review as text" });
  }

  get copyStatus(): Locator {
    return this.page.getByRole("status", { name: "Copy of the review" });
  }
}
