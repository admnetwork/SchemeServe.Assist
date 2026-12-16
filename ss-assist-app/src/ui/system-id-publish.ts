import type { PublishPlace } from "../domain/change/write-steps";
import type { Issue } from "../domain/proposal";

// The place of Publish in the write of a system id change, slice 15 Task 13. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 13. Spec: docs/specs/doing/slice-15-system-id-change.md,
// "Decisions" (row "In use") and "The write".
// The Disabled flag of the scheme record (schemeHidden in useOpenScheme.ts) gives the kind of scheme. Disabled false is a
// visible scheme: Publish runs in the write, directly after the set save. Disabled true is a hidden scheme: Publish stays
// a separate step, after the other steps, and the person can leave it out.
// When Assist did not read the flag, it does not guess. A guess of "hidden" leaves a visible scheme with mixed names for
// the whole write. A guess of "visible" publishes a hidden scheme with no choice for the person. So the change is blocked
// ("Block first", plan "Architecture decisions").

export const PUBLISH_KIND_IDS = {
  visible: "scheme-edit:system-id-publish:visible",
  hidden: "scheme-edit:system-id-publish:hidden",
  unknown: "scheme-edit:system-id-publish:unknown",
} as const;

export const PUBLISH_KIND_TEXT = {
  visibleTitle: "This scheme is visible: Publish runs in the write",
  visibleReason:
    "This scheme is visible, so quotes can use it during the write. Assist publishes directly after the set save, before the other steps. " +
    "Until the write finishes, a quote can fail, or a quote can rate with a mix of old and new system ids.",
  hiddenTitle: "This scheme is hidden: Publish is a separate step",
  hiddenReason:
    "This scheme is hidden, so Publish is not part of the write. Publish is the last step, after each other step is done. " +
    "You can leave out Publish and publish later.",
  unknownTitle: "Assist did not read if this scheme is visible",
  unknownReason:
    "On a visible scheme, Publish runs in the write. On a hidden scheme, Publish is a separate step. " +
    "Assist does not guess, so it cannot save this change. Open the scheme again, then send the request again.",
  // Why the person cannot leave out Publish on a visible scheme. The Confirm box shows it under Publish.
  required: "This scheme is visible. Assist publishes in the same write, so that quotes use the new system ids soon. You cannot leave out this step.",
  // When Publish runs on a hidden scheme with steps after the set save. The Confirm box shows it under Publish.
  separateOrder: "Assist publishes only after each other step is done. Leave out this step to publish later.",
} as const;

// The place of Publish for the Disabled flag. Undefined when Assist did not read the flag.
export function publishPlace(hidden: boolean | null | undefined): PublishPlace | undefined {
  if (hidden === false) return "in-write";
  if (hidden === true) return "separate";
  return undefined;
}

// The issue that says which kind the scheme is. It blocks only when Assist did not read the flag.
export function publishKindIssue(hidden: boolean | null | undefined): Issue {
  if (hidden === false) return { id: PUBLISH_KIND_IDS.visible, title: PUBLISH_KIND_TEXT.visibleTitle, reason: PUBLISH_KIND_TEXT.visibleReason, blocking: false };
  if (hidden === true) return { id: PUBLISH_KIND_IDS.hidden, title: PUBLISH_KIND_TEXT.hiddenTitle, reason: PUBLISH_KIND_TEXT.hiddenReason, blocking: false };
  return { id: PUBLISH_KIND_IDS.unknown, title: PUBLISH_KIND_TEXT.unknownTitle, reason: PUBLISH_KIND_TEXT.unknownReason, blocking: true };
}
