"use strict";

// Old bookmarks keep working. Only forward known section IDs, never query data.
const legacyRoutes = {
  top: "/engineering/#top",
  explore: "/engineering/#explore",
  principles: "/engineering/#principles",
  privacy: "/engineering/privacy/#privacy",
  lab: "/engineering/privacy/#lab",
  "panel-unlinkable": "/engineering/privacy/#lab",
  "btn-sim-transfers": "/engineering/privacy/#lab",
  "tx-a-onchain": "/engineering/privacy/#lab",
  "tx-b-onchain": "/engineering/privacy/#lab",
  "unlink-invariants": "/engineering/privacy/#lab",
  "panel-anon-call": "/engineering/privacy/#lab",
  "btn-mode-ephemeral": "/engineering/privacy/#lab",
  "btn-mode-scoped": "/engineering/privacy/#lab",
  "anon-wallet-view": "/engineering/privacy/#lab",
  "anon-contract-view": "/engineering/privacy/#lab",
  "panel-int-gate": "/engineering/privacy/#lab",
  "btn-wasm-good": "/engineering/privacy/#lab",
  "btn-wasm-float": "/engineering/privacy/#lab",
  "btn-wasm-unbounded": "/engineering/privacy/#lab",
  "wasm-sample-label": "/engineering/privacy/#lab",
  "wasm-sample-code": "/engineering/privacy/#lab",
  "wasm-verdict-badge": "/engineering/privacy/#lab",
  "wasm-verdict-detail": "/engineering/privacy/#lab",
  crypto: "/engineering/privacy/#crypto",
  faucet: "/engineering/faucet/#faucet",
  "faucet-net-status": "/engineering/faucet/#faucet",
  "faucet-asset": "/engineering/faucet/#faucet",
  "faucet-target": "/engineering/faucet/#faucet",
  "faucet-verify": "/engineering/faucet/#faucet",
  "faucet-code": "/engineering/faucet/#faucet",
  "faucet-copy": "/engineering/faucet/#faucet",
  "faucet-reset": "/engineering/faucet/#faucet",
  "faucet-gist": "/engineering/faucet/#faucet",
  "btn-faucet-drip": "/engineering/faucet/#faucet",
  "faucet-output": "/engineering/faucet/#faucet",
  standards: "/engineering/standards/#standards",
  pipeline: "/engineering/benchmarks/#pipeline",
  hardware: "/engineering/benchmarks/#hardware",
  hardening: "/engineering/architecture/#hardening",
  architecture: "/engineering/architecture/#architecture",
  "btn-copy-wit": "/engineering/architecture/#architecture",
  "wit-code": "/engineering/architecture/#architecture",
  roadmap: "/engineering/architecture/#roadmap",
};
function engineeringBookmark() {
  const key = location.hash.slice(1);
  if (Object.prototype.hasOwnProperty.call(legacyRoutes, key)) {
    location.replace(legacyRoutes[key]);
  }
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
