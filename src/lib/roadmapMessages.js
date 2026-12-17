// What the editor sees when a save or a login fails. Only a network failure blames the connection.

const NOT_CONFIGURED = "Editing isn't set up on the server yet: roadmap-config.php is missing (see pnpm roadmap:hash).";

export function saveErrorMessage({ code, details }) {
  switch (code) {
    case "network":
      return "Couldn't save. Check your connection and try again.";
    case "not_configured":
      return NOT_CONFIGURED;
    case "invalid_roadmap":
      return `The server refused the list: ${details?.[0] ?? "it isn't valid"}`;
    case "too_large":
      return "The roadmap is too large to save.";
    default:
      return "Couldn't save: the server answered with an error. Try again.";
  }
}

export function loginErrorMessage(result) {
  if (result === "bad_password") return "Wrong password.";
  if (result === "not_configured") return NOT_CONFIGURED;
  return "Couldn't reach the server. Try again.";
}
