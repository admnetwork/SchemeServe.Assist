import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { signIn, type FetchLike, type OwnSession, type SignInFailure } from "../client/auth";
import type { EnvironmentName } from "../client/environments";
import { isReadOnly } from "../client/session";
import { EnvChoiceTag } from "./EnvTag";

const CHOICES: readonly EnvironmentName[] = ["dev", "labs", "beta", "live"];

export const FAILURE_TEXT: Record<SignInFailure, string> = {
  "invalid-account-id": "Enter the account id as a whole number.",
  "unknown-environment": "Choose an environment.",
  "bad-credentials": "The user name, password, or account id is not correct.",
  "extra-step": "This account needs a further sign-in step, such as a second factor. Assist cannot do that step yet.",
  "limited-token": "Your SchemeServe sign-in is limited. Set up two-factor sign-in in SchemeServe, then sign in here again.",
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
  // This panel makes an own session only.
  const readOnly = isReadOnly("own", environment);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SignInFailure | undefined>();
  const passwordRef = useRef<HTMLInputElement>(null);
  const choiceRefs = useRef<Partial<Record<EnvironmentName, HTMLButtonElement | null>>>({});

  // Radio group keys: the arrow keys move the choice and the focus, and wrap at each end.
  function moveChoice(event: KeyboardEvent<HTMLButtonElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = CHOICES[(CHOICES.indexOf(environment) + step + CHOICES.length) % CHOICES.length];
    setEnvironment(next);
    choiceRefs.current[next]?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input = { environment, username, password, accountId: parseAccountId(accountId) };
    setPassword("");
    setFailure(undefined);
    setBusy(true);
    const result = await signIn(input, { fetch });
    setBusy(false);
    if (result.ok) {
      onSignedIn(result.session);
      return;
    }
    setFailure(result.kind);
    // Keep the focus in the form, on the field that the person must type again.
    passwordRef.current?.focus();
  }

  return (
    <div className="sign-in">
      <form className="card sign-in__panel" onSubmit={submit} data-clarity-mask="true">
        <h1 className="sign-in__title">Sign in</h1>
        {notice && <p className="notice">{notice}</p>}
        <div className="field">
          <span className="field__label" id="environment-label">
            Environment
          </span>
          <div
            className="env-choice"
            role="radiogroup"
            aria-labelledby="environment-label"
            aria-describedby={readOnly ? "live-note" : undefined}
          >
            {CHOICES.map((choice) => (
              <button
                key={choice}
                ref={(element) => {
                  choiceRefs.current[choice] = element;
                }}
                type="button"
                role="radio"
                className="env-choice__option"
                aria-checked={choice === environment}
                tabIndex={choice === environment ? 0 : -1}
                onClick={() => setEnvironment(choice)}
                onKeyDown={moveChoice}
              >
                <EnvChoiceTag environment={choice} />
              </button>
            ))}
          </div>
          {readOnly && (
            <span className="field__hint" id="live-note">
              Live is read only. Assist can read and answer there, not write.
            </span>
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
            ref={passwordRef}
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
            autoComplete="off"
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
