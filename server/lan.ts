// LAN mode (LAN=1): the server listens on every interface, and clients other than this machine
// must carry the shared host key in a cookie. Off by default. See docs/adr/0013.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { networkInterfaces } from "node:os";

export const LAN = process.env.LAN === "1";
/** Letters, digits, - and _ only: the key goes into a URL and a cookie as is. */
export function validHostKey(key: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(key);
}

export const HOST_KEY = process.env.HOST_KEY || randomBytes(16).toString("base64url");
if (LAN && !validHostKey(HOST_KEY)) throw new Error("HOST_KEY may use only letters, digits, - and _");
export const KEY_COOKIE = "hostKey";

export function isLoopback(addr: string | undefined): boolean {
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

/** True when the Cookie header holds `hostKey` equal to `key`. */
export function keyMatches(cookieHeader: string | undefined, key: string): boolean {
  const found = cookieHeader?.split(";").map((c) => c.trim().split("=")).find(([k]) => k === KEY_COOKIE)?.[1];
  if (!found || !key) return false;
  const a = Buffer.from(found);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** `http://<ip>:<port>` for each external IPv4 interface. */
export function lanOrigins(port: number, ifaces: ReturnType<typeof networkInterfaces>): string[] {
  return Object.values(ifaces).flatMap((list) => list ?? [])
    .filter((i) => i.family === "IPv4" && !i.internal)
    .map((i) => `http://${i.address}:${port}`);
}

/** Outside LAN mode every request passes here (the server is loopback-only anyway). */
export function lanAllowed(req: IncomingMessage): boolean {
  return !LAN || isLoopback(req.socket.remoteAddress) || keyMatches(req.headers.cookie, HOST_KEY);
}

/**
 * Blocks other websites. Host must name an allowed origin's host: that stops DNS rebinding, since a
 * same-origin GET carries no Origin. Origin, when sent, must be allowed: browsers attach it to cross-site
 * calls, and some (a text/plain POST) skip the CORS preflight, so binding to loopback alone is not enough.
 */
export function sameSite(headers: { host?: string | undefined; origin?: string | undefined }, origins: string[]): boolean {
  const hosts = origins.flatMap((o) => (URL.canParse(o) ? [new URL(o).host] : []));
  return hosts.includes(headers.host ?? "") && (headers.origin === undefined || origins.includes(headers.origin));
}
