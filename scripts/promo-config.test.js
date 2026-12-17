import { test } from "node:test";
import assert from "node:assert/strict";
import { configBody, newSalt } from "./promo-config.js";

test("configBody holds the key, salt and safe defaults", () => {
  const salt = "s".repeat(64);
  const body = configBody({ apiKey: "sk-ant-x", salt });
  assert.ok(body.startsWith("<?php return ["));
  assert.ok(body.includes("'enabled' => false"));
  assert.ok(body.includes("'daily_budget_usd' => 3.30"));
  assert.ok(body.includes("'per_address_daily_calls' => 150"));
  assert.ok(body.includes("'api_key' => 'sk-ant-x'"));
  assert.ok(body.includes(`'salt' => '${salt}'`));
});

test("configBody escapes quotes and backslashes in the key", () => {
  const body = configBody({ apiKey: "a'b\\c", salt: "s".repeat(64) });
  assert.ok(body.includes("'api_key' => 'a\\'b\\\\c'"));
});

test("newSalt is 64 hex chars and unique", () => {
  const a = newSalt();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, newSalt());
});
