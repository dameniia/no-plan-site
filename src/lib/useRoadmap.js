import { useCallback, useEffect, useRef, useState } from "react";
import data from "../data/roadmap.json";
import { getRoadmap, saveItems, login as apiLogin, logout as apiLogout } from "./roadmapApi.js";
import { afterLoginMessage } from "./editorAccess.js";
import { addItem, updateItem, removeItem, moveItem, shipBuild } from "./roadmap.js";

const SAVE_ERROR = import.meta.env.DEV
  ? "Couldn't save: is pnpm dev running?"
  : "Couldn't save. Check your connection and try again.";
const CONFLICT_ERROR = "The roadmap changed somewhere else. It has been reloaded; redo your last change.";
const LOGGED_OUT_ERROR = "You're logged out. Log in again to keep editing.";
const LOGIN_ERRORS = {
  bad_password: "Wrong password.",
  rate_limited: "Too many attempts. Try again in 15 minutes.",
  error: "Couldn't reach the server. Try again.",
};

// Local date as YYYY-MM-DD, computed at action time.
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const sameItems = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Starts from the list bundled at build time (so the pre-rendered HTML hydrates cleanly),
// then loads the live list and whether this visitor may edit: always under `pnpm dev`,
// in production only with the editor cookie (log in at /next?edit).
export function useRoadmap() {
  const [editable, setEditable] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false); // a save was refused: login expired
  const editorRef = useRef(false); // what the last successful read said about this browser
  const [items, setItems] = useState(data.items);
  const [error, setError] = useState("");
  const itemsRef = useRef(items);
  const savedRef = useRef(data.items); // last list confirmed on disk
  const versionRef = useRef(null); // sha1 of the file savedRef came from
  const pendingRef = useRef(0); // saves queued or in flight
  const failedRef = useRef(false);
  const chain = useRef(Promise.resolve());

  // Runs inside the chain. Loads the file and, when it changed outside this page and no
  // local edit is queued on top of savedRef, replaces the page's list with it.
  // Returns "synced" (versionRef matches the file), "stale" (file differs, kept local edits) or "offline".
  const sync = useCallback(async () => {
    const disk = await getRoadmap();
    if (!disk) return "offline";
    editorRef.current = disk.editor;
    setEditable(disk.editor);
    // No live file yet: keep the bundled list; the first save creates the file.
    if (disk.items === null) {
      versionRef.current = disk.version;
      return "synced";
    }
    if (disk.version === versionRef.current) return "synced";
    if (sameItems(disk.items, savedRef.current)) {
      versionRef.current = disk.version;
      return "synced";
    }
    if (pendingRef.current > 0) return "stale";
    versionRef.current = disk.version;
    savedRef.current = disk.items;
    itemsRef.current = disk.items;
    setItems(disk.items);
    return "synced";
  }, []);

  const refresh = useCallback(() => {
    chain.current = chain.current.then(sync);
  }, [sync]);

  // Load the file on mount and whenever the window regains focus with nothing left to save.
  useEffect(() => {
    refresh();
    const onFocus = () => {
      if (pendingRef.current === 0) refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  // Invariant: after a failure, state equals the last list confirmed on disk
  // (savedRef) and queued saves are dropped. Saves run in order, each on top of
  // the file version the page last saw; a failed save restores savedRef and skips
  // every save queued behind it. A conflict (the file changed outside this page)
  // fails the same way, then reloads the file so savedRef/versionRef match disk.
  // The next user action clears the flag and saves normally from the restored list.
  const commit = useCallback(
    (next) => {
      failedRef.current = false;
      itemsRef.current = next;
      setItems(next);
      setError("");
      pendingRef.current += 1;
      chain.current = chain.current.then(async () => {
        try {
          if (failedRef.current) return;
          let result;
          if (versionRef.current === null && (await sync()) === "stale") result = { status: "conflict" };
          else result = await saveItems(next, versionRef.current);
          if (result.status === "ok") {
            savedRef.current = next;
            versionRef.current = result.version;
            return;
          }
          failedRef.current = true;
          itemsRef.current = savedRef.current;
          setItems(savedRef.current);
          if (result.status === "conflict") {
            setError(CONFLICT_ERROR);
            refresh();
          } else if (result.status === "unauthorized") {
            setEditable(false);
            setLoggedOut(true);
            setError(LOGGED_OUT_ERROR);
          } else {
            setError(SAVE_ERROR);
          }
        } finally {
          pendingRef.current -= 1;
        }
      });
    },
    [sync, refresh],
  );

  const run = useCallback(
    (transform) => {
      if (!editable) return undefined;
      const result = transform(itemsRef.current, today());
      // Transforms return either an array or {items, error}.
      const next = Array.isArray(result) ? result : result.items;
      if (!Array.isArray(result) && result.error) return result.error;
      if (next === itemsRef.current) return undefined;
      commit(next);
      return undefined;
    },
    [editable, commit],
  );

  const add = useCallback((fields) => run((list, t) => addItem(list, fields, t)), [run]);
  const update = useCallback((id, patch) => run((list, t) => updateItem(list, id, patch, t)), [run]);
  const remove = useCallback((id) => run((list) => removeItem(list, id)), [run]);
  const move = useCallback(
    (id, status, beforeId) => run((list, t) => moveItem(list, id, status, beforeId, t)),
    [run],
  );
  const ship = useCallback((version) => run((list, t) => shipBuild(list, version, t)), [run]);

  // Returns "" once the server treats this browser as the editor, or a message saying why not.
  const login = useCallback(
    async (password) => {
      const result = await apiLogin(password);
      if (result !== "ok") return LOGIN_ERRORS[result] ?? LOGIN_ERRORS.error;
      let reached = false;
      const reread = chain.current.then(async () => {
        reached = (await sync()) !== "offline";
      });
      chain.current = reread;
      await reread;
      const message = afterLoginMessage({ reached, editor: editorRef.current });
      if (!message) {
        setError("");
        setLoggedOut(false);
      }
      return message;
    },
    [sync],
  );

  const logout = useCallback(async () => {
    await apiLogout();
    setEditable(false);
  }, []);

  return { items, editable, loggedOut, error, add, update, remove, move, ship, login, logout };
}
