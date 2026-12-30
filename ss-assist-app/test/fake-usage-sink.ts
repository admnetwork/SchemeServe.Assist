import type { UsageEvent } from "../src/domain/usage/event";
import type { UsageSink } from "../src/worker/usage/sink";

// A sink that records each event and sends nothing.
export type FakeUsageSink = UsageSink & { events: UsageEvent[] };

export function fakeUsageSink(): FakeUsageSink {
  const events: UsageEvent[] = [];
  return {
    events,
    deliver: async (event) => {
      events.push(event);
    },
  };
}
