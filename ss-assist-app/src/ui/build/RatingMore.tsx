import type { ReactNode } from "react";

// A long note of the rating editor behind a control (BU14 of slice 19). The browser keeps it open or closed, and it stays in the page.
export const More = ({ label, children }: { label: string; children: ReactNode }) => (
  <details className="rating-more">
    <summary>{label}</summary>
    <div className="compare__note">{children}</div>
  </details>
);
