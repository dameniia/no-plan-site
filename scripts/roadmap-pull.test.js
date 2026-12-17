import test from "node:test";
import assert from "node:assert/strict";
import { toFileText } from "./roadmap-pull.js";

const item = { id: "a", title: "Thing", note: "", status: "planned", updated: "2026-01-01" };

test("toFileText writes 2-space JSON ending in a newline", () => {
  const text = toFileText({ ok: true, items: [item], version: "v", editor: false });
  assert.equal(text, JSON.stringify({ items: [item] }, null, 2) + "\n");
});

test("toFileText refuses when there is no live roadmap yet", () => {
  assert.throws(() => toFileText({ ok: true, items: null, version: "none" }), /No live roadmap yet/);
});

test("toFileText refuses an invalid list with the validation detail", () => {
  assert.throws(() => toFileText({ ok: true, items: [{ ...item, status: "done" }] }), /unknown status "done"/);
});

test("toFileText refuses an error response", () => {
  assert.throws(() => toFileText({ ok: false, error: "read_failed" }), /read_failed/);
});
