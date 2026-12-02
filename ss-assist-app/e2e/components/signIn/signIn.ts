import type { Locator, Page } from "@playwright/test";
import { SignInActions } from "../../actions/signIn/signIn.actions";

/** The own-login panel of Assist (src/ui/SignIn.tsx). It shows only in local dev mode. UI map: locators only. */
export class SignIn {
  readonly #actions: SignInActions;

  constructor(readonly page: Page) {
    this.#actions = new SignInActions(this);
  }

  get actions(): SignInActions {
    return this.#actions;
  }

  get panel(): Locator {
    return this.page.getByRole("heading", { name: "Sign in" });
  }

  environment(name: string): Locator {
    return this.page.getByRole("radio", { name: new RegExp(`^${name}$`, "i") });
  }

  get username(): Locator {
    return this.page.getByLabel("User name");
  }

  get password(): Locator {
    return this.page.getByLabel("Password");
  }

  get accountId(): Locator {
    return this.page.getByLabel("Account id");
  }

  submit(environment: string): Locator {
    return this.page.getByRole("button", { name: `Sign in to ${environment}` });
  }
}
