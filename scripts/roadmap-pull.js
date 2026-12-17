// Copies the live roadmap (edited at no-plan.app/next?edit) into src/data/roadmap.json, the
// snapshot that is built into the pages for crawlers and as the fallback before live data loads.
// Run: pnpm roadmap:pull, then review the diff and commit. Leaves the file alone on any error.
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { validateRoadmap } from "../src/lib/roadmap.js";

const LIVE_URL = "https://no-plan.app/api/roadmap.php";
const FILE = new URL("../src/data/roadmap.json", import.meta.url);

export function toFileText(body) {
  if (body?.ok !== true) throw new Error(`The API answered with an error: ${body?.error ?? "unknown"}`);
  if (body.items === null) throw new Error("No live roadmap yet: nothing has been saved on the site.");
  const data = { items: body.items };
  const errors = validateRoadmap(data);
  if (errors.length > 0) throw new Error(`The live roadmap is invalid:\n${errors.join("\n")}`);
  return JSON.stringify(data, null, 2) + "\n";
}

async function main() {
  const res = await fetch(`${LIVE_URL}?x=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${LIVE_URL} answered ${res.status}`);
  const text = toFileText(await res.json());
  await writeFile(FILE, text);
  console.log(`Wrote ${JSON.parse(text).items.length} items to src/data/roadmap.json. Review the diff, then commit.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
