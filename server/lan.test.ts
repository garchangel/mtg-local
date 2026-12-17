import { test } from "node:test";
import assert from "node:assert/strict";
import { isLoopback, keyMatches, lanOrigins, sameSite, validHostKey } from "./lan.ts";

test("isLoopback accepts v4, v6 and mapped loopback only", () => {
  for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isLoopback(a), true, a);
  for (const a of ["192.168.1.5", "::ffff:192.168.1.5", undefined]) assert.equal(isLoopback(a), false, String(a));
});

test("keyMatches reads hostKey from a cookie header", () => {
  assert.equal(keyMatches("a=1; hostKey=abc", "abc"), true);
  assert.equal(keyMatches("hostKey=abd", "abc"), false);
  assert.equal(keyMatches("hostKey=ab", "abc"), false);
  assert.equal(keyMatches(undefined, "abc"), false);
  assert.equal(keyMatches("hostKey=", ""), false);
});

test("lanOrigins lists external IPv4 only", () => {
  const ifaces = { lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }], en0: [
    { address: "192.168.1.5", family: "IPv4", internal: false }, { address: "fe80::1", family: "IPv6", internal: false }] };
  assert.deepEqual(lanOrigins(5174, ifaces as never), ["http://192.168.1.5:5174"]);
});

test("a host key must survive a URL and a cookie unencoded", () => {
  for (const k of ["abc", "game-night_2", "Zx9"]) assert.equal(validHostKey(k), true, k);
  for (const k of ["game night", "a=b", "a;b", "a&b", "a+b", ""]) assert.equal(validHostKey(k), false, k);
});

test("sameSite refuses other websites and DNS rebinding", () => {
  const allowed = ["http://commander.localhost:5174", "http://192.168.1.5:5174"];
  assert.equal(sameSite({ host: "commander.localhost:5174" }, allowed), true, "same-origin GET has no Origin");
  assert.equal(sameSite({ host: "commander.localhost:5174", origin: "http://commander.localhost:5174" }, allowed), true);
  assert.equal(sameSite({ host: "192.168.1.5:5174", origin: "http://192.168.1.5:5174" }, allowed), true, "LAN guest");
  assert.equal(sameSite({ host: "commander.localhost:5174", origin: "https://evil.example" }, allowed), false, "cross-site call");
  assert.equal(sameSite({ host: "evil.example:5174" }, allowed), false, "rebound DNS name");
  assert.equal(sameSite({ host: undefined }, allowed), false, "no Host");
});
