import type { VisionMark } from "../../domain/ingest/page-vision";

// The marks of a fact whose quote is on a page that the vision model read (slice 5 Task 18c, Nic's decision 3 of
// 2026-11-28): "Read from an image", and "Not checked" for a page with no text layer, which code could not check. A
// fact on a page that code read shows no mark.

export const VISION_MARK_TEXT = {
  fromImage: "Read from an image",
  notChecked: "Not checked",
  title: (page: number) => `The vision model read page ${page} from an image.`,
  notCheckedTitle: "The page has no text layer, so Assist could not check the reply of the vision model.",
} as const;

export function VisionMarks({ mark }: { mark: VisionMark | undefined }) {
  if (mark === undefined) return null;
  return (
    <>
      <span className="vision-mark" title={VISION_MARK_TEXT.title(mark.page)}>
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
