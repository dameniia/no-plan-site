import test from "node:test";
import assert from "node:assert/strict";
import { saveErrorMessage, loginErrorMessage } from "./roadmapMessages.js";

test("saveErrorMessage blames the connection only for network failures", () => {
  assert.equal(saveErrorMessage({ code: "network" }), "Couldn't save. Check your connection and try again.");
});

test("saveErrorMessage names a missing server config", () => {
  assert.match(saveErrorMessage({ code: "not_configured" }), /roadmap-config\.php/);
});

test("saveErrorMessage shows the first validation detail", () => {
  assert.equal(
    saveErrorMessage({ code: "invalid_roadmap", details: ["a: title is empty", "b: x"] }),
    "The server refused the list: a: title is empty",
  );
});

test("saveErrorMessage covers too_large and anything else", () => {
  assert.equal(saveErrorMessage({ code: "too_large" }), "The roadmap is too large to save.");
  assert.equal(saveErrorMessage({ code: "unknown" }), "Couldn't save: the server answered with an error. Try again.");
});

test("loginErrorMessage maps each login result", () => {
  assert.equal(loginErrorMessage("bad_password"), "Wrong password.");
  assert.match(loginErrorMessage("not_configured"), /roadmap-config\.php/);
  assert.equal(loginErrorMessage("error"), "Couldn't reach the server. Try again.");
});
