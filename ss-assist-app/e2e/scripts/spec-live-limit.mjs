// The limit of one start-to-end run in minutes. The launcher, the Playwright config, and the run read it here.
export const DEFAULT_LIMIT_MINUTES = 60;
const MOST_MINUTES = 1440;

export function limitMinutesOf(env) {
  const text = env.ASSIST_E2E_SPEC_LIMIT_MINUTES;
  if (text === undefined || text === "") return DEFAULT_LIMIT_MINUTES;
  const minutes = Number(text);
  if (!/^\d+$/.test(text) || minutes < 1 || minutes > MOST_MINUTES) throw new Error(`ASSIST_E2E_SPEC_LIMIT_MINUTES must be a whole number of minutes from 1 to ${MOST_MINUTES}.`);
  return minutes;
}
