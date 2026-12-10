import { test } from "node:test";
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { serveClient } from "./static.ts";

function fakeRes(): ServerResponse & { sent: boolean } {
  const res = { sent: false, writeHead: () => res, end: () => { res.sent = true; } };
  return res as unknown as ServerResponse & { sent: boolean };
}

test("serveClient refuses paths outside dist/", async () => {
  for (const p of ["../package.json", "/../package.json", "/%2E%2E/package.json", "..%2F..%2Fpackage.json"]) {
    const res = fakeRes();
    assert.equal(await serveClient(p, res), false, p);
    assert.equal(res.sent, false, p);
  }
});

test("serveClient returns false on malformed percent-encoding", async () => {
  assert.equal(await serveClient("/%E0", fakeRes()), false);
});
