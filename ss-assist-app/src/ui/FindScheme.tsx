import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createApiClient, type ApiFailureKind } from "../client/api";
import type { FetchLike } from "../client/auth";
import { findSchemes, type QuestionSetVersion, type SchemeListItem } from "../client/schemes";
import { StaleSessionError, type Session } from "../client/session";

// The choice that the panel gives to its owner. Task 3 reads the scheme and the question set from it.
export type SchemeChoice = { schemeId: number; name: string; version: QuestionSetVersion };

const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "published", label: "Published" },
];

const TEXT = {
  title: "Open or find a scheme",
  field: "Scheme name or id",
  hint: "Type part of the name, or the scheme id.",
  finding: "Finding schemes",
  none: "No scheme matches.",
  full: "Showing 100 of more. Type more of the name.",
  ended: "Your session has ended.",
} as const;

function failureText(kind: ApiFailureKind, status?: number): string {
  switch (kind) {
    case "network":
      return "Assist could not connect to SchemeServe.";
    case "http":
      return `SchemeServe returned an error (status ${status ?? "unknown"}).`;
    case "bad-json":
      return "SchemeServe sent an answer that Assist cannot read.";
    case "bad-path":
      return "Assist cannot search for this text. Remove the characters / \\ % and .. from it.";
    case "session-ended":
    case "signed-out":
      return TEXT.ended;
    default:
      return "Assist could not read the schemes.";
  }
}

// The search result lives in this component state only. Nothing writes it to browser storage.
type Search =
  | { kind: "idle" }
  | { kind: "finding" }
  | { kind: "done"; items: SchemeListItem[]; full: boolean }
  | { kind: "failed"; message: string };

export type FindSchemeProps = {
  session: Session;
  fetch: FetchLike;
  onOpen(choice: SchemeChoice): void;
  onClose(): void;
  // Called when SchemeServe ends the session during a search.
  onSessionEnded?: () => void;
};

export function FindScheme({ session, fetch, onOpen, onClose, onSessionEnded }: FindSchemeProps) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [text, setText] = useState("");
  const [version, setVersion] = useState<QuestionSetVersion>("saved");
  const [search, setSearch] = useState<Search>({ kind: "idle" });
  const input = useRef<HTMLInputElement>(null);
  // Only the answer to the last search shows. An earlier answer that arrives later is dropped.
  const latest = useRef(0);

  useEffect(() => {
    input.current?.focus();
    return () => {
      latest.current += 1;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim() === "") return;
    const request = ++latest.current;
    setSearch({ kind: "finding" });
    let next: Search;
    try {
      const result = await findSchemes(api, text);
      if (request !== latest.current) return;
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) onSessionEnded?.();
      next = result.ok
        ? { kind: "done", items: result.data.items, full: result.data.full }
        : { kind: "failed", message: failureText(result.kind, result.status) };
    } catch (error) {
      // A stale answer belongs to a session that is already gone. Drop it.
      if (error instanceof StaleSessionError || request !== latest.current) return;
      next = { kind: "failed", message: "Assist could not read the schemes." };
    }
    setSearch(next);
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onClose();
  }

  return (
    <section className="card find-scheme" aria-labelledby="find-scheme-title" onKeyDown={closeOnEscape}>
      <div className="find-scheme__head">
        <h2 className="find-scheme__title" id="find-scheme-title">
          {TEXT.title}
        </h2>
        <button type="button" className="small-button" onClick={onClose}>
          Close
        </button>
      </div>
      <form className="find-scheme__form" onSubmit={submit}>
        <div className="field find-scheme__field">
          <label className="field__label" htmlFor="find-scheme-text">
            {TEXT.field}
          </label>
          <input
            ref={input}
            id="find-scheme-text"
            className="input"
            type="search"
            autoComplete="off"
            aria-describedby="find-scheme-hint"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <span className="field__hint" id="find-scheme-hint">
            {TEXT.hint}
          </span>
        </div>
        <button type="submit" className="primary-button" disabled={search.kind === "finding"}>
          Find
        </button>
      </form>
      <fieldset className="find-scheme__versions">
        <legend className="field__label">Version</legend>
        {VERSIONS.map((choice) => (
          <label key={choice.value} className="find-scheme__version">
            <input
              type="radio"
              name="find-scheme-version"
              value={choice.value}
              checked={version === choice.value}
              onChange={() => setVersion(choice.value)}
            />
            {choice.label}
          </label>
        ))}
      </fieldset>
      <div aria-live="polite">
        {search.kind === "finding" && <p className="message__muted">{TEXT.finding}</p>}
        {search.kind === "done" && search.items.length === 0 && <p className="message__muted">{TEXT.none}</p>}
        {search.kind === "done" && search.full && <p className="notice find-scheme__more">{TEXT.full}</p>}
      </div>
      {search.kind === "failed" && (
        <p className="error" role="alert">
          {search.message}
        </p>
      )}
      {search.kind === "done" && search.items.length > 0 && (
        <ul className="find-scheme__results" aria-label="Schemes">
          {search.items.map((item) => (
            <li key={item.schemeId}>
              <button
                type="button"
                className="find-scheme__row"
                aria-label={`Open ${item.name}, id ${item.schemeId}`}
                onClick={() => onOpen({ schemeId: item.schemeId, name: item.name, version })}
              >
                <span className="find-scheme__name">{item.name}</span>
                <span className="mono find-scheme__id">{item.schemeId}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
