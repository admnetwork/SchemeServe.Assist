import type { SignIn } from "../../components/signIn/signIn";

export type Credentials = { environment: string; username: string; password: string; accountId: number };

/** The UI verbs of the own-login panel. */
export class SignInActions {
  constructor(private readonly signIn: SignIn) {}

  async open(): Promise<void> {
    await this.signIn.page.goto("/apps/assist/");
    await this.signIn.panel.waitFor();
  }

  async signInWith(credentials: Credentials): Promise<void> {
    await this.signIn.environment(credentials.environment).click();
    await this.signIn.username.fill(credentials.username);
    await this.signIn.password.fill(credentials.password);
    await this.signIn.accountId.fill(String(credentials.accountId));
    await this.signIn.submit(credentials.environment).click();
  }
}
