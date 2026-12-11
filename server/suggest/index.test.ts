import { test } from "node:test";
import assert from "node:assert/strict";
import { edhrecSlug } from "./index.ts";

test("EDHREC slugs drop accents, punctuation and back faces", () => {
  assert.equal(edhrecSlug("Sméagol, Helpful Guide"), "smeagol-helpful-guide");
  assert.equal(edhrecSlug("Atraxa, Praetors' Voice"), "atraxa-praetors-voice");
  assert.equal(edhrecSlug("Esika, God of the Tree // The Prismatic Bridge"), "esika-god-of-the-tree");
});
