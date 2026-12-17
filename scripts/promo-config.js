// Prints the server-side config file for the free-Claude promo relay (public/api/claude.php).
// Usage: ANTHROPIC_PROMO_KEY=sk-ant-... pnpm promo:config
// The key comes from the environment, never an argument, so it stays out of shell history.
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

export function newSalt() {
  return randomBytes(32).toString("hex");
}

const phpString = (s) => `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export function configBody({ apiKey, salt }) {
  return `<?php return [
    'enabled' => false,
    'api_key' => ${phpString(apiKey)},
    'salt' => ${phpString(salt)},
    'daily_budget_usd' => 3.30,
    'per_address_daily_calls' => 150,
];
`;
}

function main() {
  const apiKey = process.env.ANTHROPIC_PROMO_KEY;
  if (!apiKey) {
    console.error("Set ANTHROPIC_PROMO_KEY (a dedicated Anthropic key with a monthly spend limit) and run again.");
    process.exit(1);
  }
  process.stdout.write(configBody({ apiKey, salt: newSalt() }));
  console.error(
    "\nPaste the above into domains/no-plan.app/promo-config.php (outside public_html).\n" +
      "'enabled' starts false: the relay answers 503 promo_paused until you set it to true.",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
