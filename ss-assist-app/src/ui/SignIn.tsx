import { useState, type FormEvent } from "react";
import { signIn, type FetchLike, type OwnSession, type SignInFailure } from "../client/auth";
import type { EnvironmentName } from "../client/environments";
import { EnvChoiceTag } from "./EnvTag";

const CHOICES: readonly EnvironmentName[] = ["dev", "labs", "beta", "live"];

export const FAILURE_TEXT: Record<SignInFailure, string> = {
  "invalid-account-id": "Enter the account id as a whole number.",
  "unknown-environment": "Choose an environment.",
  "bad-credentials": "The user name, password, or account id is not correct.",
  "extra-step": "This account needs a further sign-in step, such as a second factor. Assist cannot do that step yet.",
  network: "Assist could not connect to SchemeServe. Check your network and try again.",
  unexpected: "SchemeServe sent an answer that Assist cannot read. Try again.",
};

// Only digits make an account id. Any other text gives NaN, and signIn refuses NaN with no call.
function parseAccountId(text: string): number {
  const trimmed = text.trim();
  return /^[0-9]+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

type SignInProps = {
  fetch?: FetchLike;
  // A note to show above the form, for example after a session ended.
  notice?: string;
  onSignedIn(session: OwnSession): void;
};

// The own-login panel, artboard B01. It shows only in local dev mode.
// The password lives in this component state until submit. Submit empties it.
export function SignIn({ fetch, notice, onSignedIn }: SignInProps) {
  const [environment, setEnvironment] = useState<EnvironmentName>("dev");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SignInFailure | undefined>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input = { environment, username, password, accountId: parseAccountId(accountId) };
    setPassword("");
    setFailure(undefined);
    setBusy(true);
    const result = await signIn(input, { fetch });
    setBusy(false);
    if (result.ok) onSignedIn(result.session);
    else setFailure(result.kind);
  }

  return (
    <div className="sign-in">
      <form className="card sign-in__panel" onSubmit={submit}>
        <h1 className="sign-in__title">Sign in</h1>
        {notice && <p className="notice">{notice}</p>}
        <div className="field">
          <span className="field__label" id="environment-label">
            Environment
          </span>
          <div className="env-choice" role="group" aria-labelledby="environment-label">
            {CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                className="env-choice__option"
                aria-pressed={choice === environment}
                onClick={() => setEnvironment(choice)}
              >
                <EnvChoiceTag environment={choice} />
              </button>
            ))}
          </div>
          {environment === "live" && (
            <span className="field__hint">Live is read only. Assist can read and answer there, not write.</span>
          )}
        </div>
        <label className="field">
          <span className="field__label">User name</span>
          <input
            className="input"
            type="text"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Account id</span>
          <input
            className="input mono"
            type="text"
            inputMode="numeric"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        </label>
        {failure && (
          <p className="error" role="alert">
            {FAILURE_TEXT[failure]}
          </p>
        )}
        <div>
          <button type="submit" className="primary-button" disabled={busy}>
            Sign in to {environment}
          </button>
        </div>
      </form>
    </div>
  );
}
