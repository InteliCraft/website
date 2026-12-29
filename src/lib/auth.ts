export interface User {
  login: string;
  avatar_url: string;
  name: string;
  bio: string;
}
export const jsonHeaders = { "Content-Type": "application/json" };
const menu = document.querySelector<HTMLDetailsElement>("#user")!;
const error = document.querySelector<HTMLElement>("#auth-error")!;
const loginLinks = document.querySelectorAll<HTMLAnchorElement>("[data-login]");
for (const link of loginLinks)
  link.href = "/api/auth/github/login?return_to=" + encodeURIComponent(location.href);
function warn(message: string) {
  error.textContent = message;
  error.hidden = false;
}
export function signedOut() {
  menu.hidden = true;
  for (const link of loginLinks) link.hidden = false;
}
export const account = fetch("/api/me", { credentials: "include" })
  .then(async (r) => {
    if (r.status === 401) return null;
    if (!r.ok) throw Error();
    const user: User = await r.json();
    menu.querySelector<HTMLImageElement>("[data-avatar]")!.src = user.avatar_url;
    menu.querySelector("[data-login-name]")!.textContent = user.login;
    for (const link of loginLinks) link.hidden = true;
    menu.hidden = false;
    return user;
  })
  .catch(() => {
    warn("Account service unavailable. Try again later.");
    return null;
  });
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target as Node)) menu.open = false;
});
document.addEventListener("keydown", (e) => {
  if (menu.open && e.key === "Escape") {
    menu.open = false;
    menu.querySelector("summary")!.focus();
  }
});
document.querySelector("#logout")!.addEventListener("click", async () => {
  const r = await fetch("/api/auth/logout", { method: "POST", headers: jsonHeaders }).catch(
    () => null,
  );
  if (r?.ok || r?.status === 401) location.reload();
  else warn("Could not sign out. Please try again.");
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
