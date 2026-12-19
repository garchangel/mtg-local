import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearLive, linkType, nodeOk, openCommand, sha256Ok } from "./platform.mjs";

test("nodeOk needs 22.13 or newer", () => {
  assert.equal(nodeOk("22.13.0"), true);
  assert.equal(nodeOk("22.12.9"), false);
  assert.equal(nodeOk("23.0.0"), true);
  assert.equal(nodeOk("24.1.0"), true);
});

test("openCommand per system", () => {
  assert.deepEqual(openCommand("win32", "http://x", () => false), { cmd: "cmd", args: ["/c", "start", "", "http://x"] });
  assert.deepEqual(openCommand("darwin", "http://x", () => false), { cmd: "open", args: ["http://x"] });
  assert.equal(openCommand("linux", "http://x", () => false), null);
  assert.equal(openCommand("linux", "http://x", (c) => c === "xdg-open")?.cmd, "xdg-open");
  assert.equal(openCommand("linux", "http://x", () => true)?.cmd, "wslview");
});

test("linkType: junctions on Windows need no admin rights", () => {
  assert.equal(linkType("win32"), "junction");
  assert.equal(linkType("darwin"), "dir");
});

test("sha256Ok compares against a shasum line", () => {
  const sum = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  x.tar.gz\n";
  assert.equal(sha256Ok(Buffer.from("abc"), sum), true);
  assert.equal(sha256Ok(Buffer.from("abc"), sum.replace("ba78", "ba79")), false);
  assert.equal(sha256Ok(Buffer.from("abc"), ""), false);
});

test("clearLive removes the live copy but never what its links point at", () => {
  const dir = mkdtempSync(join(tmpdir(), "live-"));
  const data = join(dir, "data");
  mkdirSync(data);
  writeFileSync(join(data, "app.sqlite"), "decks");
  const live = join(dir, ".live");
  mkdirSync(live);
  symlinkSync(data, join(live, "data"), linkType(process.platform));
  writeFileSync(join(live, "index.html"), "x");
  clearLive(live);
  assert.equal(existsSync(live), false);
  assert.equal(existsSync(join(data, "app.sqlite")), true);
});
