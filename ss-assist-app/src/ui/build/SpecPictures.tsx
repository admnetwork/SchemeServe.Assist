import { createContext, useContext, type ReactNode } from "react";
import { PAGE_LINES } from "../../domain/build/spec-quote";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { VisionPage } from "../../domain/ingest/page-vision";

// The mark of a text that the model read from a picture of a page (slice 11 Task 35, Part D). The picture is the record, and the text can be wrong.

export const PICTURE_TEXT = {
  title: "Pages that the model read from a picture",
  list: "Pages read from a picture",
  lead: "The text of these pages can have errors, and the build uses it. Compare it with the pages before you make the plan.",
  page: ({ page, checked }: Pick<VisionPage, "page" | "checked">) => `Page ${page}: ${checked ? "Assist checked the words and the states of its tick boxes. It did not check the other text." : "Assist could not check the text."}`,
  section: (pages: readonly number[]) => `The text of ${pages.length === 1 ? "page" : "pages"} ${pages.join(", ")} here comes from a picture that the model read. Compare it with the ${pages.length === 1 ? "page" : "pages"}.`,
} as const;

const PicturesContext = createContext<readonly VisionPage[]>([]);

export function SpecPicturesProvider({ pictures = [], children }: { pictures?: readonly VisionPage[]; children: ReactNode }) {
  return <PicturesContext.Provider value={pictures}>{children}</PicturesContext.Provider>;
}

export function PictureList({ pictures }: { pictures: readonly VisionPage[] }) {
  if (pictures.length === 0) return null;
  return (
    <>
      <h3 className="export-card__label">{PICTURE_TEXT.title}</h3>
      <p className="compare__note">{PICTURE_TEXT.lead}</p>
      <ul className="build-limits" aria-label={PICTURE_TEXT.list}>
        {pictures.map((picture) => (
          <li key={picture.page}>{PICTURE_TEXT.page(picture)}</li>
        ))}
      </ul>
    </>
  );
}

// A section that has only the line "Page N" of a picture has no text from it.
export function PictureNote({ section: { start, end, text } }: { section: SpecSection }) {
  const pages = useContext(PicturesContext)
    .filter((one) => /\S/.test(text.slice(Math.max(one.start - start, 0), Math.max(Math.min(one.end, end) - start, 0)).replace(PAGE_LINES, "")))
    .map(({ page }) => page);
  return pages.length === 0 ? null : <p className="compare__note">{PICTURE_TEXT.section(pages)}</p>;
}
