import type { Page, Request } from "@playwright/test";
import { FactsReview } from "../../components/ingest/factsReview";
import { SubmissionDrop } from "../../components/ingest/submissionDrop";
import { SignIn } from "../../components/signIn/signIn";
import { SubjectBar } from "../../components/workspace/subjectBar";
import { signInData } from "../../data/signIn";
import type { CorpusEntry } from "../../helpers/corpusEntry";
import { waitForQuietCalls, waitForRunEnd, type QuietOptions, type RunEnd, type WaitOptions } from "../../helpers/settle";

export const ACT_ROUTE = "/apps/assist/api/act";
export const CONVERT_ROUTE = "/apps/assist/api/convert";

// What one drop gives. transcript is the submission of the extract-facts request: the exact text that the model gets
// (Nic, 2026-12-02). The UI shows the submission only after the review opens.
export type IngestionRun = { transcript: string };

// The options of the wait of the live tier, without the review and the clock, which the task gives (helpers/settle.ts).
export type SettleOptions = Omit<WaitOptions, "reviewOpen" | "now" | "sleep">;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractFactsBody(request: Request): { task: string; submission: string } | null {
  if (request.method() !== "POST" || new URL(request.url()).pathname !== ACT_ROUTE) return null;
  const body = request.postDataJSON() as unknown;
  if (typeof body !== "object" || body === null) return null;
  const { task, submission } = body as Record<string, unknown>;
  return task === "extract-facts" && typeof submission === "string" ? { task, submission } : null;
}

/** The ingestion workflow: sign in and open the submission drop of the entry's scheme, then drop its submission. */
export class Ingestion {
  readonly signIn: SignIn;
  readonly subjectBar: SubjectBar;
  readonly submissionDrop: SubmissionDrop;
  readonly factsReview: FactsReview;

  // failure rejects with the report of the strict mocks at the first unmocked call, so each step stops with the URL.
  constructor(
    readonly page: Page,
    private readonly failure: Promise<never>,
  ) {
    this.signIn = new SignIn(page);
    this.subjectBar = new SubjectBar(page);
    this.submissionDrop = new SubmissionDrop(page);
    this.factsReview = new FactsReview(page);
  }

  private stopOnFailure<T>(steps: Promise<T>): Promise<T> {
    return Promise.race([steps, this.failure]);
  }

  async openDrop(entry: CorpusEntry): Promise<void> {
    await this.stopOnFailure(
      (async () => {
        await this.signIn.actions.open();
        await this.signIn.actions.signInWith(signInData);
        await this.subjectBar.actions.waitForUser(signInData.displayName);
        await this.subjectBar.actions.openScheme(entry.schemeName, entry.schemeId);
        await this.subjectBar.actions.addSubmission();
        await this.submissionDrop.actions.waitForOpen();
      })(),
    );
  }

  // Drops the submission of the entry in the open drop, and gives the transcript of the extract-facts request.
  async dropSubmission(entry: CorpusEntry): Promise<IngestionRun> {
    return this.stopOnFailure(
      (async () => {
        const request = this.page.waitForRequest((candidate) => extractFactsBody(candidate) !== null);
        // A Word file is converted first. After a failed conversion no extract-facts request comes, so the test stops here.
        const refused = this.page
          .waitForResponse((reply) => new URL(reply.url()).pathname === CONVERT_ROUTE && !reply.ok())
          .then((reply) => Promise.reject(new Error(`The conversion of the submission failed with HTTP ${reply.status()}. In the replay tier, its recording can be stale: see stale-recordings.txt.`)));
        refused.catch(() => {});
        request.catch(() => {});
        await this.submissionDrop.actions.chooseFile(entry.submissionPath);
        const body = extractFactsBody(await Promise.race([request, refused]));
        if (body === null) throw new Error("The captured request is not an extract-facts request.");
        return { transcript: body.submission };
      })(),
    );
  }

  // The live tier: waits for the end of the run with the review of this page and the real clock (helpers/settle.ts).
  async waitForRunEnd(options: SettleOptions): Promise<RunEnd> {
    return this.stopOnFailure(waitForRunEnd({ ...options, reviewOpen: () => this.factsReview.actions.isOpen(), now: () => Date.now(), sleep: pause }));
  }

  // The replay tier with no review to wait for: waits until each model call has ended and the counts stay the same.
  async waitForQuietCalls(options: Omit<QuietOptions, "now" | "sleep">): Promise<{ quiet: boolean }> {
    return waitForQuietCalls({ ...options, now: () => Date.now(), sleep: pause });
  }

  // The copy of the review as text, with its data block (src/jobs/submission/review-text.ts).
  async copyReview(): Promise<string> {
    return this.stopOnFailure(this.factsReview.actions.copyAsText());
  }
}
