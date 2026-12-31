const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

// The time of a message, in the person's local time, as "09:02".
export const clockTime = (): string => CLOCK.format(new Date());
