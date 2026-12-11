// When the production login form shows: at /next?edit or /roadmap?edit, and after a save was
// refused because the login expired (so "Log in again" always has a form next to it).
// Never under `pnpm dev`, where editing needs no login, and never while already editing.
export function showLoginForm({ dev, editable, wantsEdit, loggedOut }) {
  if (dev || editable) return false;
  return wantsEdit || loggedOut;
}
