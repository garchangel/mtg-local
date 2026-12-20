import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// PowerShell ignores case and runs a script's own function before a program of the same name: a helper called
// Winget that runs `winget install` calls itself until the call depth overflows (seen in 1.1.1).
test("install.ps1 defines no function named like a program it runs", () => {
  const src = readFileSync(new URL("install.ps1", import.meta.url), "utf8");
  const fns = [...src.matchAll(/^\s*function\s+([\w-]+)/gim)].map((m) => m[1].toLowerCase());
  for (const tool of ["winget", "git", "node", "ollama", "npm", "tar"]) assert.ok(!fns.includes(tool), `function ${tool} shadows the ${tool} program`);
});
