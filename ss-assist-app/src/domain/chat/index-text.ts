// The pages of a large result (slice 13 Task 13). A tool gives an index or a list of rows in pages, and it never cuts an item.
// Each note says which items the page has, of how many.

// The most characters of the items of one page, as JSON. A result stays in the history, and each later model call of the
// conversation sends it again. 40,000 characters is about 13,000 tokens at 3 bytes for a token. So 12 pages of one turn
// use about 160,000 tokens of the window of 1,048,576 (MODEL_WINDOW_TOKENS in src/worker/routes/act.ts).
export const PAGE_CHARS = 40_000;

export type Page<T> = Readonly<{
  items: readonly T[];
  // The places of the first and the last item in the whole list, from 1. With no item, to is 0.
  from: number;
  to: number;
  total: number;
  // True when the page has the whole list.
  complete: boolean;
  note: string;
}>;

// "1 rule", "2 rules". Each noun of the tools takes an "s", apart from a noun with a plural of its own.
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

// The page that starts at the item from of a list with total items. items starts at that item, and can be a part of the
// rest. A page has one item at least, so an item that is larger than a page comes as a whole.
export function cutPage<T>(items: readonly T[], from: number, total: number, one: string, many = `${one}s`): Page<T> {
  if (total === 0) return { items: [], from: 1, to: 0, total, complete: true, note: `The list is empty: 0 ${many}.` };
  let count = 0;
  // The two brackets of the list.
  let size = 2;
  for (const item of items) {
    size += JSON.stringify(item).length + 1;
    if (count > 0 && size > PAGE_CHARS) break;
    count += 1;
  }
  const to = from + count - 1;
  const page = { items: items.slice(0, count), from, to, total };
  if (from === 1 && to === total) return { ...page, complete: true, note: `This is the whole list: ${counted(total, one, many)}.` };
  // The model said "I read all 1,013 rules" after it jumped over some of them (E7, 2026-12-24). So the note of a last page
  // names what comes before it.
  const rest =
    to === total
      ? `, which is the end of the list. This page does not have ${many} 1 to ${from - 1}. Say that you read all ${total} only if your other pages have each of them, with no gap.`
      : `. For more, call the tool again with from ${to + 1}. If you jump over ${many}, say how many you did not read.`;
  return { ...page, complete: false, note: `This list is not complete. It has ${many} ${from} to ${to} of ${total}${rest}` };
}

// The page of a whole list, or undefined when from is after the end.
export function pageFrom<T>(list: readonly T[], from: number, one: string, many?: string): Page<T> | undefined {
  if (from > Math.max(list.length, 1)) return undefined;
  return cutPage(list.slice(from - 1), from, list.length, one, many);
}
