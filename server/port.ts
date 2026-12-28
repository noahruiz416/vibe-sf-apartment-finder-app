/** Keep the development proxy and the local API on the same loopback port. */
export function apiPort(value: string | undefined) {
  if (!value?.trim()) return 8000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("VIBE_PORT must be a whole number between 1 and 65535.");
  }
  return port;
}
