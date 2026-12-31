import type { Locator, Page } from "@playwright/test";
import { SubjectBarActions } from "../../actions/workspace/subjectBar.actions";
import { escapeRegExp } from "../../helpers/mocks";

/** The subject bar and the scheme search of the workspace (src/ui/SubjectBar.tsx, src/ui/find/FindDialog.tsx). UI map. */
export class SubjectBar {
  readonly #actions: SubjectBarActions;

  constructor(readonly page: Page) {
    this.#actions = new SubjectBarActions(this);
  }

  get actions(): SubjectBarActions {
    return this.#actions;
  }

  userName(name: string): Locator {
    return this.page.getByText(name, { exact: true });
  }

  get openOrFind(): Locator {
    return this.page.getByRole("button", { name: "Open or find" });
  }

  get schemeSearch(): Locator {
    return this.page.getByLabel("Scheme name or id");
  }

  get savedVersion(): Locator {
    return this.page.getByRole("radio", { name: "Saved" });
  }

  get find(): Locator {
    return this.page.getByRole("button", { name: "Find", exact: true });
  }

  openResult(name: string, id: number): Locator {
    return this.page.getByRole("button", { name: `Open ${name}, id ${id}` });
  }

  get proposal(): Locator {
    return this.page.getByRole("region", { name: "Proposal" });
  }

  openedHeading(name: string): Locator {
    return this.proposal.getByRole("heading", { name: new RegExp(`^Proposal \\d+: Open ${escapeRegExp(name)}$`) });
  }

  get addSubmission(): Locator {
    return this.page.getByRole("button", { name: "Add a submission" });
  }
}
