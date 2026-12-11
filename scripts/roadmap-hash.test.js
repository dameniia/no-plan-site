import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, newPassword, newSessionKey, configBody } from "./roadmap-hash.js";

test("hashPassword is sha256$<hex of the password's SHA-256>", () => {
  // php -r 'echo hash("sha256", "secret");'
  assert.equal(hashPassword("secret"), "sha256$2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b");
});

test("verifyPassword accepts the right password and rejects others", () => {
  const h = hashPassword("secret");
  assert.equal(verifyPassword("secret", h), true);
  assert.equal(verifyPassword("Secret", h), false);
  assert.equal(verifyPassword("secret", "garbage"), false);
});

test("newPassword is 32 URL-safe characters and differs each call", () => {
  assert.match(newPassword(), /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(newPassword(), newPassword());
});

test("newSessionKey is 64 hex chars and differs each call", () => {
  assert.match(newSessionKey(), /^[0-9a-f]{64}$/);
  assert.notEqual(newSessionKey(), newSessionKey());
});

test("configBody is a PHP file returning the hash and key", () => {
  assert.equal(
    configBody("sha256$aa", "k".repeat(64)),
    `<?php return ['password_hash' => 'sha256$aa', 'session_key' => '${"k".repeat(64)}'];\n`,
  );
});
