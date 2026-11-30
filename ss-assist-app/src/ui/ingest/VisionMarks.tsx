import type { VisionMark } from "../../domain/ingest/page-vision";

// The marks of a fact whose quote is on a page that the vision model read (slice 5 Task 18c, Nic's decision 3 of
// 2026-11-28): "Read from an image", and "Not checked" for a page where code could not check each tick box against the
// text layer, such as a page with no text layer. A fact on a page that code read shows no mark.

export const VISION_MARK_TEXT = {
  fromImage: "Read from an image",
  notChecked: "Not checked",
  // file names the PDF of a bundle that holds the page (Task 18g).
  title: (page: number, file?: string) => `The vision model read ${file === undefined ? "" : `${file} `}page ${page} from an image.`,
  notCheckedTitle: "Assist could not check each tick box of this page against the text layer.",
} as const;

export function VisionMarks({ mark }: { mark: VisionMark | undefined }) {
  if (mark === undefined) return null;
  return (
    <>
      <span className="vision-mark" title={VISION_MARK_TEXT.title(mark.page, mark.file)}>
        {VISION_MARK_TEXT.fromImage}
      </span>
      {!mark.checked && (
        <span className="vision-mark vision-mark--unchecked" title={VISION_MARK_TEXT.notCheckedTitle}>
          {VISION_MARK_TEXT.notChecked}
        </span>
      )}
    </>
  );
}
