// The same cases run against validate_roadmap() in public/api/roadmap.php via `pnpm check:php`,
// so the browser, the dev store and the live API accept and refuse the same lists.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateRoadmap } from "./roadmap.js";

const cases = JSON.parse(await readFile(new URL("./fixtures/roadmap-validation.json", import.meta.url), "utf8"));

for (const c of cases) {
  test(`validateRoadmap fixture: ${c.name}`, () => {
    assert.deepEqual(validateRoadmap({ items: c.items }), c.errors);
  });
}
