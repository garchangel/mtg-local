import { test } from "node:test";
import assert from "node:assert/strict";
import { newToken } from "./token";

test("a token works on a plain-http page, where browsers leave out crypto.randomUUID", () => {
  const c = globalThis.crypto as { randomUUID?: unknown };
  const saved = c.randomUUID;
  Object.defineProperty(c, "randomUUID", { value: undefined, configurable: true });
  try {
    const a = newToken();
    assert.match(a, /^[0-9a-f]{32}$/);
    assert.notEqual(a, newToken());
  } finally {
    Object.defineProperty(c, "randomUUID", { value: saved, configurable: true });
  }
});
