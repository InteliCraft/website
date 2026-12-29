import { account, jsonHeaders, signedOut } from "./auth";
import { api } from "./catalog";

export async function rating(id: string, refresh: () => Promise<void>) {
  if (!(await account)) return;
  const rate = document.querySelector<HTMLElement>("#rate")!;
  const feedback = document.querySelector("#feedback")!;
  const remove = document.querySelector<HTMLButtonElement>("#remove-rating")!;
  const radios = [...rate.querySelectorAll("input")];
  const messages: Record<number, string> = {
    401: "Your session expired. Sign in again.",
    403: "Your GitHub account is too new to rate plugins.",
    404: "This plugin is no longer available.",
    429: "Too many requests. Try again later.",
  };
  const fail = (status: number) => {
    feedback.textContent = messages[status] || "Ratings unavailable. Please try again.";
    if (status === 401) {
      signedOut();
      rate.hidden = true;
    }
  };
  const me = await fetch(api + "/v1/me", { credentials: "include" }).catch(() => null);
  if (!me?.ok) {
    fail(me?.status || 0);
    return;
  }
  let saved = (await me.json()).ratings[id] || 0;
  function display() {
    for (const radio of radios) radio.checked = Number(radio.value) === saved;
    remove.hidden = !saved;
  }
  display();
  rate.hidden = false;
  let pending = false;
  async function save(stars: number) {
    if (pending) {
      display();
      return;
    }
    pending = true;
    remove.disabled = true;
    feedback.textContent = "Saving…";
    const r = await fetch(api + "/v1/plugins/" + id + "/rating", {
      method: stars ? "PUT" : "DELETE",
      credentials: "include",
      headers: jsonHeaders,
      body: stars ? JSON.stringify({ stars }) : undefined,
    }).catch(() => null);
    if (!r?.ok) fail(r?.status || 0);
    else {
      saved = stars;
      feedback.textContent = stars ? "Rating saved." : "Rating removed.";
      if (!stars) radios[0].focus();
      void refresh();
    }
    pending = false;
    remove.disabled = false;
    display();
  }
  for (const radio of radios) radio.addEventListener("change", () => save(Number(radio.value)));
  remove.addEventListener("click", () => save(0));
}
