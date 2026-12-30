// The last value of each key, in the order of those last entries. A Map keeps the place of the first entry of a key.
export function lastOfEach<T>(entries: readonly (readonly [string, T])[]): T[] {
  const last = new Map(entries.map(([key], index) => [key, index]));
  return entries.flatMap(([key, value], index) => (last.get(key) === index ? [value] : []));
}
