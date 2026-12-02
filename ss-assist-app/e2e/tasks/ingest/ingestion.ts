import type { Page, Request } from "@playwright/test";
import { FactsReview } from "../../components/ingest/factsReview";
import { SubmissionDrop } from "../../components/ingest/submissionDrop";
import { SignIn } from "../../components/signIn/signIn";
import { SubjectBar } from "../../components/workspace/subjectBar";
import { signInData } from "../../data/signIn";
import type { CorpusEntry } from "../../helpers/corpusEntry";
import type { CallCounts } from "../../recorder/server";

export const ACT_ROUTE = "/apps/assist/api/act";

// What one drop gives. transcript is the submission of the extract-facts request: the exact text that the model gets
// (Nic, 2026-12-02). The UI shows the submission only after the review opens.
export type IngestionRun = { transcript: string };

// What the wait for the review gives in the live tier: whether the review opened, and the last call counts of the
// recorder. The run stops at the first failed model call, because the run is then incomplete.
export type SettledRun = { reviewOpen: boolean; calls: CallCounts };

// The wait of the live tier. quietMs: the time with no change of the counts after the review opened, so that the Clef calls
// that start after the review opens have started. pollMs: the time between two reads of the counts.
export type SettleOptions = { status: () => Promise<CallCounts>; timeoutMs: number; quietMs?: number; pollMs?: number };

const QUIET_MS = 5_000;
const POLL_MS = 1_000;

function sameCounts(a: CallCounts, b: CallCounts): boolean {
  return a.attempts === b.attempts && a.recorded === b.recorded && a.failed === b.failed;
}

// Each call that started has ended: it was recorded, or it failed.
function ended(calls: CallCounts): boolean {
  return calls.attempts === calls.recorded + calls.failed;
}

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
        await this.submissionDrop.actions.chooseFile(entry.submissionPath);
        const body = extractFactsBody(await request);
        if (body === null) throw new Error("The captured request is not an extract-facts request.");
        return { transcript: body.submission };
      })(),
    );
  }

  // The live tier: waits until the review is open and each model call has ended, with no new call for quietMs. It
  // stops early when a model call failed, and at timeoutMs. It never fails on its own: the spec judges the result.
  async waitForSettledReview(options: SettleOptions): Promise<SettledRun> {
    const quietMs = options.quietMs ?? QUIET_MS;
    const pollMs = options.pollMs ?? POLL_MS;
    return this.stopOnFailure(
      (async () => {
        const deadline = Date.now() + options.timeoutMs;
        let calls = await options.status();
        let quietSince = Date.now();
        let reviewOpen = false;
        for (;;) {
          const open = await this.factsReview.actions.isOpen();
          // The quiet time starts again when the review opens.
          if (open && !reviewOpen) quietSince = Date.now();
          reviewOpen = open;
          if (ended(calls) && calls.failed > 0) break;
          if (reviewOpen && ended(calls) && Date.now() - quietSince >= quietMs) break;
          if (Date.now() >= deadline) break;
          await pause(pollMs);
          const next = await options.status();
          if (!sameCounts(next, calls)) quietSince = Date.now();
          calls = next;
        }
        return { reviewOpen, calls };
      })(),
    );
  }

  // The copy of the review as text, with its data block (src/ui/ingest/review-text.ts).
  async copyReview(): Promise<string> {
    return this.stopOnFailure(this.factsReview.actions.copyAsText());
  }
}
