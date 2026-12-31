// The banner above the proposal. Only a read-only session shows the read only kind. That is the own login on live, and
// the own login exists only in local dev (slice 13 spec, "Writes on live").
export type BannerKind = "read-only" | "stop" | "unknown-outcome" | "warning" | "all-done";

const DEFAULT_MESSAGE: Partial<Record<BannerKind, string>> = {
  "read-only": "Local dev does not write to live, so Assist cannot apply a change here.",
};

// isLive is false in a parent that is a live region already, so that a screen reader reads the text one time.
export function Banner({ kind, message, isLive = true }: { kind: BannerKind; message?: string; isLive?: boolean }) {
  // A stop and an unknown outcome need the person's attention now. The other kinds are status.
  const role = !isLive ? undefined : kind === "stop" || kind === "unknown-outcome" ? "alert" : "status";
  const text = message ?? DEFAULT_MESSAGE[kind] ?? "";
  // The first sentence is the title. A text of one sentence is the title only.
  const [, title = text, rest] = /^(.+?[.?!])\s+(.+)$/s.exec(text) ?? [];
  return (
    <div role={role} className={`banner banner--${kind}`}>
      {rest === undefined ? (
        <strong className="banner__title">{title}</strong>
      ) : (
        <>
          <strong className="banner__title">{title}</strong> <span className="banner__text">{rest}</span>
        </>
      )}
    </div>
  );
}
