import test from "node:test";
import assert from "node:assert/strict";
import { showLoginForm, afterLoginMessage } from "./editorAccess.js";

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

test("afterLoginMessage is empty when the server now says editor", () => {
  assert.equal(afterLoginMessage({ reached: true, editor: true }), "");
});

test("afterLoginMessage explains a login the browser didn't keep", () => {
  assert.match(afterLoginMessage({ reached: true, editor: false }), /didn't keep the login/);
});

test("afterLoginMessage reports an unreachable server", () => {
  assert.equal(afterLoginMessage({ reached: false, editor: false }), "Couldn't reach the server. Try again.");
});
