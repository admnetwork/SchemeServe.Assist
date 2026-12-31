import { getQuoteOffReason, type OffFacts } from "../off";
import type { Ingest } from "../submission/useIngest";
import type { Loop } from "../useLoop";

type Options = { loop: Loop; ingest: Ingest; offFacts: OffFacts; closeFind: () => void; askFocus: () => void };

// "Get quote" after a good Publish (slice 13 Task 47). The form uses the open scheme, so the button shows only for it.
export function getQuoteAction({ loop, ingest, offFacts, closeFind, askFocus }: Options) {
  const offReason = getQuoteOffReason(offFacts);
  return {
    off: offReason !== undefined,
    offReason,
    open: () => {
      if (offReason !== undefined) return;
      closeFind();
      if (!loop.showIngest()) return;
      // The button goes away, so the focus goes to the title of the form.
      askFocus();
      ingest.startForm();
    },
  };
}
