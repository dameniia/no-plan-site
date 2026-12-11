import test from "node:test";
import assert from "node:assert/strict";
import { showLoginForm } from "./editorAccess.js";

const base = { dev: false, editable: false, wantsEdit: false, loggedOut: false };

test("login form shows at ?edit in production", () => {
  assert.equal(showLoginForm({ ...base, wantsEdit: true }), true);
});

test("login form shows after being logged out mid-edit, even without ?edit", () => {
  assert.equal(showLoginForm({ ...base, loggedOut: true }), true);
});

test("login form hides when editing, in dev, or for ordinary visitors", () => {
  assert.equal(showLoginForm({ ...base, wantsEdit: true, editable: true }), false);
  assert.equal(showLoginForm({ ...base, wantsEdit: true, dev: true }), false);
  assert.equal(showLoginForm(base), false);
});
