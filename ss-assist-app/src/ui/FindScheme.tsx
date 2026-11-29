import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createApiClient, type ApiFailureKind } from "../client/api";
import type { FetchLike } from "../client/auth";
import { findSchemes, schemeIdOf, type QuestionSetVersion, type SchemeListItem } from "../client/schemes";
import { StaleSessionError, type Session } from "../client/session";
import { WorkingLine } from "./parts/WorkingLine";

// The choice that the panel gives to its owner. Task 3 reads the scheme and the question set from it.
export type SchemeChoice = { schemeId: number; name: string; version: QuestionSetVersion };

export const VERSIONS: readonly { value: QuestionSetVersion; label: string }[] = [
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
  readFailed: "Assist could not read the schemes.",
  noName: "No name",
} as const;

// A 403 on one scheme: CheckAccessAsync throws ForbidException (SchemeServe.BaseApi/Controllers/LoggedInUserController.cs:35-37),
// which has status Forbidden (SchemeServe.Libs/SchemeServe.Core.Common/Exceptions/StatusCodeExceptions.cs:64-66).
// SchemesController.cs:74 calls it for GET /schemes/{id}.
function failureText(kind: ApiFailureKind, status: number | undefined, id: number | undefined): string {
  if (kind === "http" && status === 403 && id !== undefined) return `You do not have access to scheme ${id}.`;
  switch (kind) {
    case "network":
      return "Assist could not connect to SchemeServe.";
    case "http":
      return `SchemeServe returned an error (status ${status ?? "unknown"}).`;
    case "bad-json":
      return "SchemeServe sent an answer that Assist cannot read.";
    case "session-ended":
    case "signed-out":
      return TEXT.ended;
    default:
      return TEXT.readFailed;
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
    // A new search while one runs is allowed. The latest search wins.
    const request = ++latest.current;
    const id = schemeIdOf(text);
    setSearch({ kind: "finding" });
    let next: Search;
    try {
      const result = await findSchemes(api, text);
      if (request !== latest.current) return;
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) onSessionEnded?.();
      next = result.ok
        ? { kind: "done", items: result.data.items, full: result.data.full }
        : { kind: "failed", message: failureText(result.kind, result.status, id) };
    } catch (error) {
      if (request !== latest.current) return;
      // A stale answer belongs to a session that is already gone. Its data is dropped,
      // but the panel gets a final state, so it never stays on "Finding schemes".
      next = { kind: "failed", message: error instanceof StaleSessionError ? TEXT.ended : TEXT.readFailed };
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
        <button type="submit" className="primary-button">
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
        {search.kind === "finding" && <WorkingLine text={TEXT.finding} live={false} />}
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
                aria-label={item.name ? `Open ${item.name}, id ${item.schemeId}` : `Open scheme ${item.schemeId}`}
                onClick={() => onOpen({ schemeId: item.schemeId, name: item.name, version })}
              >
                <span className={item.name ? "find-scheme__name" : "find-scheme__name message__muted"}>{item.name || TEXT.noName}</span>
                <span className="mono find-scheme__id">{item.schemeId}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
