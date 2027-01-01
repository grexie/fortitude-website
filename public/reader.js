// The document, anchors and source link also work without JavaScript.
const menus = [...document.querySelectorAll(".reader aside details")];
const compact = matchMedia("(max-width: 840px)");
for (const menu of menus) {
  menu.open = !compact.matches;
  compact.addEventListener("change", () => { menu.open = !compact.matches; });
  menu.addEventListener("click", (event) => {
    if (compact.matches && event.target.closest("a")) menu.open = false;
  });
}
const links = [...document.querySelectorAll("aside details:not(.guide-nav) nav a")];
const headings = links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))));
const bar = document.querySelector(".progress");
let current, pending = false;
function update() {
  pending = false;
  const max = document.documentElement.scrollHeight - innerHeight;
  const fraction = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
  if (bar) bar.style.transform = "scaleX(" + fraction + ")";
  let i = headings.length - 1;
  if (fraction < 0.999) {
    while (i > 0 && (!headings[i] || headings[i].getBoundingClientRect().top > 115)) i--;
  }
  if (links[i] !== current) {
    current?.removeAttribute("aria-current");
    current = links[i];
    current?.setAttribute("aria-current", "location");
  }
}
function schedule() {
  if (!pending) requestAnimationFrame(update);
  pending = true;
}
addEventListener("scroll", schedule, { passive: true });
addEventListener("resize", schedule);
for (const code of document.querySelectorAll("article pre > code")) {
  const pre = code.parentElement;
  const listing = document.createElement("div");
  listing.className = "listing";
  const tools = document.createElement("div");
  tools.className = "tools";
  const text = code.textContent.replace(/\n$/, "");
  const isAddress = /^forts[123]:[a-zA-Z0-9_-]+$/.test(text);
  if (isAddress) pre.classList.add("address");
  tools.textContent = isAddress ? "Shielded address" : code.className.replace(/^language-/, "") || "Code";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy";
  copy.setAttribute("aria-live", "polite");
  let timer;
  copy.addEventListener("click", async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      copy.textContent = "Selected";
    }
    timer = setTimeout(() => { copy.textContent = "Copy"; }, 2200);
  });
  tools.append(copy);
  pre.before(listing);
  listing.append(tools, pre);
}
update();

// Keep the original header associations. At phone widths display each row as
// a labelled group so the full meaning stays visible without sideways panning.
for (const table of document.querySelectorAll("article table")) {
  if (!table.tHead || !table.tHead.rows.length) continue;
  const labels = [...table.tHead.rows[0].cells].map(cell => cell.textContent.trim());
  for (const row of table.tBodies[0]?.rows || []) {
    for (const cell of row.cells) {
      const label = document.createElement("span");
      label.setAttribute("aria-hidden", "true");
      label.className = "cell-label";
      label.textContent = labels[cell.cellIndex];
      cell.prepend(label);
    }
  }
  table.classList.add("stackable");
}

// Open Grexie Support in a fresh chat scoped to the current page for `[contact]` / replaced email triggers.
// Uses a distinct flag from `posthog.js` (`__fortPosthogSupportWired` / `__fortOutboundClickWired`) so
// `reader.js` never blocks analytics wiring, while `event.__grexieSupportHandled` prevents double-opening (`DOCS-004`).
if (!window.__fortReaderContactWired) {
  window.__fortReaderContactWired = true;
  document.addEventListener("click", (event) => {
    const trigger =
      event.target && typeof event.target.closest === "function"
        ? event.target.closest('[data-grexie-support-action="new-chat"]')
        : null;
    if (!trigger) return;
    if (typeof event.preventDefault === "function") event.preventDefault();
    if (event.__grexieSupportHandled) return;
    event.__grexieSupportHandled = true;
    const api = window.GrexieSupport;
    if (api && typeof api.openNewChat === "function") {
      api.openNewChat();
    } else if (api && typeof api.newChat === "function") {
      api.newChat();
    } else {
      window.open("https://hello.grexie.com", "_blank", "noopener,noreferrer");
    }
  });
}
