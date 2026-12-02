import type { Page, Request } from "@playwright/test";
import { SubmissionDrop } from "../../components/ingest/submissionDrop";
import { SignIn } from "../../components/signIn/signIn";
import { SubjectBar } from "../../components/workspace/subjectBar";
import { signInData } from "../../data/signIn";
import type { CorpusEntry } from "../../helpers/corpus";

export const ACT_ROUTE = "/apps/assist/api/act";

// What one run of an ingestion gives. transcript is the submission of the extract-facts request: the exact text that
// the model gets (Nic, 2026-12-02). The UI shows the submission only after the review opens.
export type IngestionRun = { transcript: string };

function extractFactsBody(request: Request): { task: string; submission: string } | null {
  if (request.method() !== "POST" || new URL(request.url()).pathname !== ACT_ROUTE) return null;
  const body = request.postDataJSON() as unknown;
  if (typeof body !== "object" || body === null) return null;
  const { task, submission } = body as Record<string, unknown>;
  return task === "extract-facts" && typeof submission === "string" ? { task, submission } : null;
}

/** The ingestion workflow: sign in, open the scheme of an entry, and drop its submission. */
export class Ingestion {
  readonly signIn: SignIn;
  readonly subjectBar: SubjectBar;
  readonly submissionDrop: SubmissionDrop;

  // failure rejects with the report of the strict mocks at the first unmocked call, so a run stops with the URL.
  constructor(
    readonly page: Page,
    private readonly failure: Promise<never>,
  ) {
    this.signIn = new SignIn(page);
    this.subjectBar = new SubjectBar(page);
    this.submissionDrop = new SubmissionDrop(page);
  }

  async openScheme(entry: CorpusEntry): Promise<void> {
    await this.signIn.actions.open();
    await this.signIn.actions.signInWith(signInData);
    await this.subjectBar.actions.waitForUser(signInData.displayName);
    await this.subjectBar.actions.openScheme(entry.schemeName, entry.schemeId);
    await this.subjectBar.actions.addSubmission();
    await this.submissionDrop.actions.waitForOpen();
  }

  async dropSubmission(entry: CorpusEntry): Promise<IngestionRun> {
    const steps = (async (): Promise<IngestionRun> => {
      await this.openScheme(entry);
      const request = this.page.waitForRequest((candidate) => extractFactsBody(candidate) !== null);
      await this.submissionDrop.actions.chooseFile(entry.submissionPath);
      return { transcript: extractFactsBody(await request)!.submission };
    })();
    return Promise.race([steps, this.failure]);
  }
}
