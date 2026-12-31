import { contentHash } from "../../change/content-hash";
import type { GivenItem } from "./reply";

// The id of a rating item. Each change of the person holds it, so it comes from the item only, and never from what else Assist read. If it
// did, a change could go to another item when a new group comes in.

const HASH = /-id[0-9a-f]{8}(?:-\d+)?$/;

// Lower case words with "-" between them. A name of SchemeServe comes from them, so they start with a letter.
function wordsOf(label: string): string {
  const words = label.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return (/^[a-z]/.test(words[0] ?? "") ? words : ["item", ...words]).join("-");
}

// The words of an id, for the names of the loadings in SchemeServe. prepareSet makes each name unique.
export const nameWords = (id: string): string => id.replace(HASH, "");

// A rating has one IPT rate. So the item keeps the change that the person made before Assist read it.
export const TAX_ID = "ipt";

// The ids of the items of one group. A unit belongs to one group, so two groups never give the same id.
// Two items of one unit with the same label, basis, cover, and questions differ in their cells, so the id then holds these too.
export function itemIds(items: readonly GivenItem[], groupId: string): string[] {
  const idOf = ({ label }: GivenItem, content: unknown) => `${wordsOf(label)}-id${contentHash(JSON.stringify(content)).slice(0, 8)}`;
  const short = items.map((item) => {
    const { basis, appliesTo, cover, factors, cells, alsoFrom } = item;
    const [unit = groupId] = [...cells.map(({ unitId }) => unitId), ...alsoFrom].sort();
    return basis === "tax" ? TAX_ID : idOf(item, [unit, basis, appliesTo, cover?.trim().toLowerCase() ?? null, factors.map(({ question }) => question)]);
  });
  const ids = items.map((item, index) => (short.filter((id) => id === short[index]).length === 1 ? short[index]! : idOf(item, [groupId, item])));
  // Only two equal items still have one id.
  return ids.map((id, index) => {
    const count = ids.slice(0, index).filter((other) => other === id).length;
    return count === 0 ? id : `${id}-${count + 1}`;
  });
}
