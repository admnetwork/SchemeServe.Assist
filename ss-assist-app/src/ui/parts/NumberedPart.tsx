import { useId, type ReactNode } from "react";

// One numbered part of a panel, such as "2 Action", as in artboards E12 to E16, A03, and A04. The import and the build use it.
export function NumberedPart({ n, title, subtitle, className, children }: { n: number; title: string; subtitle: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={className === undefined ? "import-part" : `import-part ${className}`} aria-labelledby={id}>
      <div className="import-part__head">
        <span className="part-number" aria-hidden="true">
          {n}
        </span>
        <h3 id={id} className="import-part__title">
          {title}
        </h3>
        <span className="import-part__subtitle">{subtitle}</span>
      </div>
      {children}
    </section>
  );
}
