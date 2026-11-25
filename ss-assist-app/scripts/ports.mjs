// Read a local dev port from an environment variable.
// Return the default when the variable is not set. Accept only a decimal integer from 1 to 65535.
// Throw for any other value, so that the dev servers never start on a port that nobody asked for.
export function parsePort(value, fallback, name) {
  if (value === undefined) return fallback;
  const port = /^[0-9]+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer from 1 to 65535.`);
  }
  return port;
}
