import { useEffect, useState } from "react";

// A small button that copies one short text, such as the name of a lookup. The button says the result for two seconds, and
// a live region says it for a screen reader. A failure stays until the next press, because the person must then copy by hand.

const COPIED_MS = 2000;

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const copy = async () => {
    try {
      // navigator.clipboard is undefined on an insecure connection, and the call then throws.
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  };
  return (
    <>
      <button type="button" className="small-button" aria-label={`Copy ${what} ${text}`} onClick={() => void copy()}>
        {result === "copied" ? "Copied" : "Copy"}
      </button>
      <span role="status" className={result === "failed" ? undefined : "visually-hidden"}>
        {result === "copied" ? `Copied ${text}.` : result === "failed" ? " The browser did not copy it. Select the text and copy it." : ""}
      </span>
    </>
  );
}
