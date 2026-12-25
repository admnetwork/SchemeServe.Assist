import readsText from "../../test/chat-reads.ts?raw";
import setText from "../../test/fixtures/question-sets/valid.json?raw";
import type { E7Case } from "./cases";
import schemeText from "./scheme.ts?raw";

// What a reply of E7 depends on. A saved reply counts only while this is the same (slice 13 Task 18).

// The date of a run is fixed, so that each run measures the same request.
export const TODAY = "2026-12-24";
// The made-up scheme and the answers of the page, as the text of their files. A change of a comment counts too, which is safe.
export const SCHEME_TEXT = [schemeText, readsText, setText].join("\n");

// A short hash of a text (cyrb53). It finds a change, and it is no protection.
export function hashOf(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    high = Math.imul(high ^ code, 2_654_435_761);
    low = Math.imul(low ^ code, 1_597_334_677);
  }
  high = Math.imul(high ^ (high >>> 16), 2_246_822_507) ^ Math.imul(low ^ (low >>> 13), 3_266_489_909);
  low = Math.imul(low ^ (low >>> 16), 2_246_822_507) ^ Math.imul(high ^ (high >>> 13), 3_266_489_909);
  return (4_294_967_296 * (2_097_151 & low) + (high >>> 0)).toString(16);
}

// The fingerprint of a case: each part that goes to the model, the date, and the scheme. The checks are not in it, so that a new
// rule of the scorer can score the saved replies again.
export function inputOf({ id, says, before, draft, proposals, open, share, data, hides, fault, log }: E7Case, today = TODAY, scheme = SCHEME_TEXT): string {
  return hashOf(JSON.stringify([id, says, before, draft, proposals, open, share, data, hides, fault, log, today, hashOf(scheme)]));
}

// True when a request body holds a real value, also with spaces, hyphens, or line breaks in it. A short number has only the plain
// comparison, because two ids beside each other can give it.
const plainOf = (text: string) => text.replace(/\\[nrt]/g, " ").toLowerCase();
const tight = (text: string) => plainOf(text).replace(/[\s\u00ad\u200b\u2010-\u2015-]+/g, "");
export function isLeak(body: string, value: string): boolean {
  return plainOf(body).includes(value.toLowerCase()) || (value.length > 4 && tight(body).includes(tight(value)));
}
