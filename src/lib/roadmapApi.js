// Talks to the roadmap store: public/api/roadmap.php in production, the dev-only
// /__roadmap Vite middleware (scripts/roadmap-dev-store.js) under `pnpm dev`. Both speak
// the same protocol. `fetchFn` is injectable for tests.

export const ROADMAP_ENDPOINT = import.meta.env?.DEV ? "/__roadmap" : "/api/roadmap.php";

const post = (action, body, fetchFn) =>
  fetchFn(`${ROADMAP_ENDPOINT}?action=${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });

// { items: Item[] | null, version, editor } or null when the store can't be reached or answers
// with something other than our JSON (a CDN error page, a PHP fatal). items is null until the
// live file has been created by a first save.
export async function getRoadmap(fetchFn = fetch) {
  try {
    const res = await fetchFn(ROADMAP_ENDPOINT, { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return null;
    const body = await res.json();
    if (body?.ok !== true || typeof body.version !== "string" || !body.version) return null;
    if (body.items !== null && !Array.isArray(body.items)) return null;
    return { items: body.items, version: body.version, editor: body.editor === true };
  } catch {
    return null;
  }
}

// { status: "ok", version } | { status: "conflict" } | { status: "unauthorized" } | { status: "error" }
export async function saveItems(items, baseVersion, fetchFn = fetch) {
  try {
    const res = await post("save", { items, baseVersion }, fetchFn);
    if (res.status === 409) return { status: "conflict" };
    if (res.status === 401) return { status: "unauthorized" };
    if (!res.ok) return { status: "error" };
    const body = await res.json();
    return body?.ok === true && body.version ? { status: "ok", version: body.version } : { status: "error" };
  } catch {
    return { status: "error" };
  }
}

// "ok" | "bad_password" | "rate_limited" | "error"
export async function login(password, fetchFn = fetch) {
  try {
    const res = await post("login", { password }, fetchFn);
    if (res.status === 401) return "bad_password";
    if (res.status === 429) return "rate_limited";
    if (!res.ok) return "error";
    // A 2xx that isn't our JSON (an empty page, a CDN placeholder) didn't log anyone in.
    const body = await res.json();
    return body?.ok === true ? "ok" : "error";
  } catch {
    return "error";
  }
}

export async function logout(fetchFn = fetch) {
  try {
    await post("logout", {}, fetchFn);
  } catch {
    // Nothing to do: the page turns editing off either way.
  }
}
