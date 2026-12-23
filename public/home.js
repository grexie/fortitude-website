"use strict";

// Old bookmarks keep working. Only forward known section IDs, never query data.
const legacy = new Set("top principles privacy lab panel-unlinkable btn-sim-transfers tx-a-onchain tx-b-onchain unlink-invariants panel-anon-call btn-mode-ephemeral btn-mode-scoped anon-wallet-view anon-contract-view panel-int-gate btn-wasm-good btn-wasm-float btn-wasm-unbounded wasm-sample-label wasm-sample-code wasm-verdict-badge wasm-verdict-detail faucet faucet-net-status faucet-asset faucet-target faucet-verify faucet-code faucet-copy faucet-reset faucet-gist btn-faucet-drip faucet-output pipeline hardware hardening crypto architecture btn-copy-wit wit-code roadmap".split(" "));
function engineeringBookmark() {
  if (legacy.has(location.hash.slice(1))) location.replace("/engineering/" + location.hash);
}
engineeringBookmark();
window.addEventListener("hashchange", engineeringBookmark);

const root = document.documentElement;
const menu = document.querySelector("#menu");
const links = document.querySelector("#links");
menu.hidden = false;
root.classList.add("enhanced");
function expand(open) {
  menu.setAttribute("aria-expanded", String(open));
  links.classList.toggle("open", open);
}
menu.addEventListener("click", () => expand(!links.classList.contains("open")));
links.addEventListener("click", () => expand(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && links.classList.contains("open")) {
    expand(false);
    menu.focus();
  }
});
document.addEventListener("click", event => {
  if (!menu.contains(event.target) && !links.contains(event.target)) expand(false);
});

const motion = document.querySelector("#motion");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
function animate(enabled) {
  root.classList.toggle("playing", enabled);
  motion.title = enabled ? "Pause animations" : "Play animations";
  motion.setAttribute("aria-label", motion.title);
}
animate(!reduce.matches);
reduce.addEventListener("change", () => animate(!reduce.matches));
motion.hidden = false;
motion.addEventListener("click", () => animate(!root.classList.contains("playing")));

const views = document.querySelectorAll("[data-view]");
const example = document.querySelector(".example");
const description = document.querySelector("#description");
const walletText = description.textContent;
document.querySelector(".switch").hidden = false;
for (const button of views) {
  button.addEventListener("click", () => {
    for (const view of views) view.setAttribute("aria-pressed", String(view === button));
    example.dataset.face = button.dataset.view;
    description.textContent = button.dataset.view === "wallet" ? walletText :
      "The public sees a completed payment. Both addresses and the amount are hidden.";
  });
}
