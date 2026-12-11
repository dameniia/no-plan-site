// Makes the editor password hash and session key for roadmap-config.php (see CLAUDE.md).
// Run: pnpm roadmap:hash, then paste the printed file into
// domains/no-plan.app/roadmap-config.php on the server (outside public_html, never in git).
//
// Hash format, checked by public/api/roadmap.php with hash_pbkdf2:
//   pbkdf2$sha256$<iterations>$<salt hex>$<32-byte key hex>
import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const DEFAULT_ITERATIONS = 600_000;
const KEY_BYTES = 32;
const MIN_PASSWORD = 12;

export function hashPassword(password, { salt = randomBytes(16), iterations = DEFAULT_ITERATIONS } = {}) {
  const key = pbkdf2Sync(password, salt, iterations, KEY_BYTES, "sha256");
  return `pbkdf2$sha256$${iterations}$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored).split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2" || parts[1] !== "sha256") return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 1) return false;
  const expected = Buffer.from(parts[4], "hex");
  if (expected.length !== KEY_BYTES) return false;
  const actual = pbkdf2Sync(password, Buffer.from(parts[3], "hex"), iterations, KEY_BYTES, "sha256");
  return timingSafeEqual(actual, expected);
}

export function newSessionKey() {
  return randomBytes(32).toString("hex");
}

export function configBody(passwordHash, sessionKey) {
  return `<?php return ['password_hash' => '${passwordHash}', 'session_key' => '${sessionKey}'];\n`;
}

// One readline for every question (a second one would miss piped input); typed text isn't echoed.
function hiddenPrompt() {
  const rl = createInterface({ input: stdin, output: stdout, terminal: Boolean(stdin.isTTY) });
  let muted = false;
  rl._writeToOutput = (s) => {
    if (!muted) stdout.write(s);
  };
  const lines = rl[Symbol.asyncIterator]();
  return {
    async ask(question) {
      stdout.write(question);
      muted = true;
      const { value, done } = await lines.next();
      muted = false;
      stdout.write("\n");
      return done ? "" : value;
    },
    close: () => rl.close(),
  };
}

async function main() {
  const prompt = hiddenPrompt();
  const password = await prompt.ask("Editor password: ");
  const again = password.length >= MIN_PASSWORD ? await prompt.ask("Again: ") : "";
  prompt.close();
  if (password.length < MIN_PASSWORD) {
    console.error(`Use at least ${MIN_PASSWORD} characters.`);
    process.exit(1);
  }
  if (again !== password) {
    console.error("The passwords don't match.");
    process.exit(1);
  }
  stdout.write("\nPaste this into domains/no-plan.app/roadmap-config.php:\n\n");
  stdout.write(configBody(hashPassword(password), newSessionKey()));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
