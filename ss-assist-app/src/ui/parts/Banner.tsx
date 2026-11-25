// The banner above the proposal. Slice 0 uses only the read only kind.
export type BannerKind = "read-only" | "stop" | "unknown-outcome" | "all-done";

const DEFAULT_MESSAGE: Partial<Record<BannerKind, string>> = {
  "read-only": "Changes cannot be applied on live. This environment is read only.",
};

export function Banner({ kind, message }: { kind: BannerKind; message?: string }) {
  // A stop and an unknown outcome need the person's attention now. The other kinds are status.
  const role = kind === "stop" || kind === "unknown-outcome" ? "alert" : "status";
  return (
    <div role={role} className={`banner banner--${kind}`}>
      {message ?? DEFAULT_MESSAGE[kind] ?? ""}
    </div>
  );
}
