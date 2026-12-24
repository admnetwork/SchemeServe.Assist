// A rate limit binding for tests. It counts each key, as the platform does, and refuses a key over the limit.
export function fakeLimiter(limit = 30) {
  const counts = new Map<string, number>();
  return {
    counts,
    limit: async ({ key }: { key: string }) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= limit };
    },
  };
}
