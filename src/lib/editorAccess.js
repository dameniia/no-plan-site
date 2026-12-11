// When the production login form shows: at /next?edit or /roadmap?edit, and after a save was
// refused because the login expired (so "Log in again" always has a form next to it).
// Never under `pnpm dev`, where editing needs no login, and never while already editing.
export function showLoginForm({ dev, editable, wantsEdit, loggedOut }) {
  if (dev || editable) return false;
  return wantsEdit || loggedOut;
}

// What to tell the person once a login was accepted and the list re-read: "" when the server
// now treats this browser as the editor, otherwise why editing didn't turn on.
export function afterLoginMessage({ reached, editor }) {
  if (!reached) return "Couldn't reach the server. Try again.";
  if (!editor) return "Logged in, but this browser didn't keep the login. Allow cookies for no-plan.app and try again.";
  return "";
}
