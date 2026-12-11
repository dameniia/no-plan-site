import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, newSessionKey, configBody } from "./roadmap-hash.js";

test("hashPassword produces the documented format", () => {
  const h = hashPassword("secret", { salt: Buffer.alloc(16, 1), iterations: 1000 });
  assert.match(h, /^pbkdf2\$sha256\$1000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
});

test("verifyPassword accepts the right password and rejects others", () => {
  const h = hashPassword("secret", { iterations: 1000 });
  assert.equal(verifyPassword("secret", h), true);
  assert.equal(verifyPassword("Secret", h), false);
  assert.equal(verifyPassword("secret", "garbage"), false);
});

test("known vector matches PHP hash_pbkdf2 parameters", () => {
  // php -r 'echo hash_pbkdf2("sha256","secret",hex2bin(str_repeat("01",16)),1000,64);'
  const h = hashPassword("secret", { salt: Buffer.alloc(16, 1), iterations: 1000 });
  assert.equal(h.split("$")[4], "b3b47371a14cd2002d72420cd9619439a7a66861360664c4b423b9e079581f53");
});

test("newSessionKey is 64 hex chars and differs each call", () => {
  assert.match(newSessionKey(), /^[0-9a-f]{64}$/);
  assert.notEqual(newSessionKey(), newSessionKey());
});

test("configBody is a PHP file returning the hash and key", () => {
  assert.equal(
    configBody("pbkdf2$sha256$1$aa$bb", "k".repeat(64)),
    `<?php return ['password_hash' => 'pbkdf2$sha256$1$aa$bb', 'session_key' => '${"k".repeat(64)}'];\n`,
  );
});
