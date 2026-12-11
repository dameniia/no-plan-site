import test from "node:test";
import assert from "node:assert/strict";
import { pickBuild } from "./roadmap.js";

test("pickBuild keeps a requested build the list has", () => {
  assert.equal(pickBuild("1.1", ["1.0", "1.1"]), "1.1");
});

test("pickBuild ignores a build the list doesn't have (yet)", () => {
  assert.equal(pickBuild("1.1", ["1.0"]), "");
  assert.equal(pickBuild("", ["1.0"]), "");
});
