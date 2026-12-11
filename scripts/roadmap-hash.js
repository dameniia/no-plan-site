// Makes the editor password and roadmap-config.php (see CLAUDE.md).
// Run: pnpm roadmap:hash. It prints a new random password (save it in your password manager)
// and the file to paste into domains/no-plan.app/roadmap-config.php on the server (outside
// public_html, never in git).
//
// The password is 24 random bytes, far too many to guess, so the server needs no failed-login
// limit and no slow hash: public/api/roadmap.php compares SHA-256 hashes.
// Hash format: sha256$<hex of SHA-256(password)>
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

export function hashPassword(password) {
  return `sha256$${createHash("sha256").update(password).digest("hex")}`;
}

export function verifyPassword(password, stored) {
  const expected = Buffer.from(String(stored));
  const actual = Buffer.from(hashPassword(password));
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function newPassword() {
  return randomBytes(24).toString("base64url");
}

export function newSessionKey() {
  return randomBytes(32).toString("hex");
}

export function configBody(passwordHash, sessionKey) {
  return `<?php return ['password_hash' => '${passwordHash}', 'session_key' => '${sessionKey}'];\n`;
}

function main() {
  const password = newPassword();
  console.log(`Editor password (save it in your password manager; it isn't stored anywhere else):

  ${password}

Paste this into domains/no-plan.app/roadmap-config.php (replacing the file logs every device out):

${configBody(hashPassword(password), newSessionKey())}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
