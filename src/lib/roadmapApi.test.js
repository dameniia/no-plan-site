import test from "node:test";
import assert from "node:assert/strict";
import { getRoadmap, saveItems, login, logout, ROADMAP_ENDPOINT } from "./roadmapApi.js";

const json = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const item = { id: "a", title: "Thing", status: "planned", updated: "2026-01-01" };

test("endpoint outside Vite is the production API", () => {
  assert.equal(ROADMAP_ENDPOINT, "/api/roadmap.php");
});

test("getRoadmap returns items, version and editor", async () => {
  const r = await getRoadmap(json({ ok: true, items: [item], version: "v1", editor: true }));
  assert.deepEqual(r, { items: [item], version: "v1", editor: true });
});

test("getRoadmap keeps null items", async () => {
  const r = await getRoadmap(json({ ok: true, items: null, version: "none", editor: false }));
  assert.deepEqual(r, { items: null, version: "none", editor: false });
});

test("getRoadmap returns null on HTML", async () => {
  assert.equal(await getRoadmap(async () => new Response("<html>", { status: 200 })), null);
});

test("getRoadmap returns null on a non-2xx or a network failure", async () => {
  assert.equal(await getRoadmap(json({ ok: false, error: "read_failed" }, 500)), null);
  assert.equal(await getRoadmap(async () => { throw new TypeError("offline"); }), null);
});

test("saveItems posts to ?action=save with items and baseVersion", async () => {
  let seen;
  const r = await saveItems([item], "v1", async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ ok: true, version: "v2" }));
  });
  assert.deepEqual(r, { status: "ok", version: "v2" });
  assert.ok(seen.url.endsWith("?action=save"));
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(seen.init.body), { items: [item], baseVersion: "v1" });
});

test("saveItems maps 409 to conflict", async () => {
  assert.deepEqual(await saveItems([], "v1", json({ ok: false, error: "conflict" }, 409)), { status: "conflict" });
});

test("saveItems maps 401 to unauthorized", async () => {
  assert.deepEqual(await saveItems([], "v1", json({ ok: false, error: "unauthorized" }, 401)), { status: "unauthorized" });
});

test("saveItems maps network failure to error", async () => {
  assert.deepEqual(await saveItems([], "v1", async () => { throw new TypeError("offline"); }), { status: "error", code: "network" });
  assert.deepEqual(await saveItems([], "v1", json({ ok: false }, 500)), { status: "error", code: "unknown" });
});

test("saveItems passes the server's error code and details on", async () => {
  assert.deepEqual(
    await saveItems([], "v1", json({ ok: false, error: "invalid_roadmap", details: ["a: title is empty"] }, 422)),
    { status: "error", code: "invalid_roadmap", details: ["a: title is empty"] },
  );
  assert.deepEqual(await saveItems([], "v1", json({ ok: false, error: "not_configured" }, 503)), { status: "error", code: "not_configured" });
});

test("getRoadmap adds a cache-buster so a CDN can't serve a stored answer", async () => {
  let url;
  await getRoadmap(async (u) => { url = u; return new Response("{}"); });
  assert.match(url, /^\/api\/roadmap\.php\?t=\d+$/);
});

test("login maps 200, 401, 503 and failures", async () => {
  assert.equal(await login("pw", json({ ok: true })), "ok");
  assert.equal(await login("pw", json({ ok: false, error: "bad_password" }, 401)), "bad_password");
  assert.equal(await login("pw", json({ ok: false, error: "not_configured" }, 503)), "not_configured");
  assert.equal(await login("pw", async () => { throw new TypeError("offline"); }), "error");
});

test("login posts the password to ?action=login", async () => {
  let seen;
  await login("pw", async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ ok: true }));
  });
  assert.ok(seen.url.endsWith("?action=login"));
  assert.deepEqual(JSON.parse(seen.init.body), { password: "pw" });
});

test("logout posts to ?action=logout and never throws", async () => {
  let url;
  await logout(async (u) => { url = u; return new Response("{}"); });
  assert.ok(url.endsWith("?action=logout"));
  await logout(async () => { throw new TypeError("offline"); });
});

test("login treats a 200 without ok: true as an error", async () => {
  assert.equal(await login("pw", async () => new Response("", { status: 200 })), "error");
  assert.equal(await login("pw", json({ ok: false })), "error");
});
