import { test } from "node:test";
import assert from "node:assert/strict";
import { imageUrl } from "./api";

test("imageUrl asks for the back face of a double-faced card showing that side", () => {
  const id = "09c8c150-a0d8-4254-9169-7697e9c540da";
  assert.equal(imageUrl(id, "normal"), `/api/img/${id}/normal`);
  assert.equal(imageUrl(id, "large", true), `/api/img/${id}/large/1`);
});
