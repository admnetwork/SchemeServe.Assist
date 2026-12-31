import type { SubjectBar } from "../../components/workspace/subjectBar";

/** The UI verbs of the subject bar. */
export class SubjectBarActions {
  constructor(private readonly bar: SubjectBar) {}

  async waitForUser(name: string): Promise<void> {
    await this.bar.userName(name).waitFor();
  }

  async openScheme(name: string, id: number): Promise<void> {
    await this.bar.openOrFind.click();
    await this.bar.schemeSearch.fill(name);
    await this.bar.savedVersion.check();
    await this.bar.find.click();
    await this.bar.openResult(name, id).click();
    await this.bar.openedHeading(name).waitFor();
  }

  async addSubmission(): Promise<void> {
    await this.bar.addSubmission.click();
  }
}
