// Random ids made in the browser. crypto.randomUUID exists only on secure pages (https, localhost), and LAN
// guests open the host over plain http; crypto.getRandomValues works everywhere.

/** 32 hex characters (128 random bits). */
export function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
