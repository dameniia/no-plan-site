import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { showLoginForm } from "../lib/editorAccess.js";

// Production-only way into editing: /next?edit or /roadmap?edit shows a password form;
// once logged in, a "Log out" button. The form also shows after a save is refused because
// the login expired. Nothing links here. Under `pnpm dev` editing is always on,
// so this renders nothing. The server checks every save; this is only the door.
export function EditorAccess({ editable, loggedOut = false, onLogin, onLogout }) {
  const [wantsEdit, setWantsEdit] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Read the query after mount so the pre-rendered HTML matches the first client render.
  useEffect(() => {
    setWantsEdit(new URLSearchParams(window.location.search).has("edit"));
  }, []);

  if (import.meta.env.DEV) return null;

  if (editable) {
    return (
      <div className="np-editor-access">
        <button type="button" className="np-editor-logout" onClick={onLogout}>
          Log out
        </button>
      </div>
    );
  }

  if (!showLoginForm({ dev: import.meta.env.DEV, editable, wantsEdit, loggedOut })) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const message = await onLogin(password);
    setBusy(false);
    setError(message);
    if (!message) setPassword("");
  };

  return (
    <form className="np-rm-form np-editor-login" onSubmit={handleSubmit}>
      <label className="np-rm-form-field">
        <span>Editor password</span>
        <input
          type="password"
          value={password}
          autoComplete="current-password"
          required
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <p className="np-rm-form-error" role="alert">
          {error}
        </p>
      )}
      <div className="np-rm-form-actions">
        <button type="submit" className="np-pill np-pill--solid" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </button>
      </div>
    </form>
  );
}

EditorAccess.propTypes = {
  editable: PropTypes.bool.isRequired,
  loggedOut: PropTypes.bool,
  onLogin: PropTypes.func.isRequired,
  onLogout: PropTypes.func.isRequired,
};
