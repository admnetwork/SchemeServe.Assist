import type { FactsReview } from "../../components/ingest/factsReview";

/** The UI verbs of the facts review. */
export class FactsReviewActions {
  constructor(private readonly review: FactsReview) {}

  async isOpen(): Promise<boolean> {
    return this.review.copyAsText.isVisible();
  }

  // Copies the review as text, and gives the text from the clipboard. The project grants the clipboard permissions.
  async copyAsText(): Promise<string> {
    await this.review.copyAsText.click();
    await this.review.copyStatus.getByText("Copied the review as text.").waitFor();
    return this.review.page.evaluate(() => navigator.clipboard.readText());
  }
}
