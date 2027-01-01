(() => {
  const TESTNET_RPC = "https://rpc.testnet-maranaia.fortitude.grexie.com";
  const EXPECTED_CHAIN_ID = 4314;
  const MIN_SHIELDED_PROTOCOL_VERSION = 8;
  const TOTAL_STEPS = 8;
  const PROGRESS_STORAGE_KEY = "fort_quickstart_done_v1";
  const OAUTH_STORAGE_KEY = "fort_faucet_oauth_qs_v1";
  const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

  const startedAt = Date.now();
  const copiedBlocks = new Set();
  const doneSteps = new Set();
  const firedDoneSteps = new Set();

  function analytics() {
    return typeof window !== "undefined" ? window.__fortAnalytics : undefined;
  }

  function capture(eventName, props, opts) {
    const api = analytics();
    if (api && typeof api.capture === "function") {
      api.capture(eventName, props || {}, opts);
    }
  }

  function getUtms() {
    const api = analytics();
    if (api && typeof api.registerUtms === "function") {
      return api.registerUtms();
    }
    const out = {};
    try {
      const params = new URLSearchParams(window.location.search || "");
      for (const k of UTM_KEYS) {
        const v = params.get(k);
        if (v && v.trim()) out[k] = v.trim().slice(0, 128);
      }
    } catch (_) {}
    return out;
  }

  function getReferrerHost() {
    try {
      if (!document.referrer) return "";
      return new URL(document.referrer).hostname.toLowerCase();
    } catch (_) {
      return "";
    }
  }

  // Preserve incoming UTMs on internal links from /quickstart
  function applyUtmsToInternalLinks(utms) {
    const keys = Object.keys(utms);
    if (keys.length === 0) return;
    document.querySelectorAll("a[href]").forEach((anchor) => {
      const raw = anchor.getAttribute("href");
      if (!raw || raw.startsWith("#") || /^(?:mailto|javascript|tel):/i.test(raw)) return;
      try {
        const url = new URL(raw, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname.startsWith("/quickstart/") && /\.(?:for|mjs)$/i.test(url.pathname)) return;
        let changed = false;
        for (const k of keys) {
          if (!url.searchParams.has(k)) {
            url.searchParams.set(k, utms[k]);
            changed = true;
          }
        }
        if (changed) {
          anchor.setAttribute("href", url.pathname + url.search + url.hash);
        }
      } catch (_) {}
    });
  }

  const landingUtms = getUtms();
  applyUtmsToInternalLinks(landingUtms);
  capture("quickstart_view", {
    referrer_host: getReferrerHost(),
    ...landingUtms,
  });

  // Restore checked steps from session storage
  try {
    const saved = JSON.parse(sessionStorage.getItem(PROGRESS_STORAGE_KEY) || "[]");
    if (Array.isArray(saved)) {
      for (const s of saved) {
        const n = Number(s);
        if (Number.isInteger(n) && n >= 1 && n <= TOTAL_STEPS) {
          doneSteps.add(n);
          firedDoneSteps.add(n);
        }
      }
    }
  } catch (_) {}

  function persistProgress() {
    try {
      sessionStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(Array.from(doneSteps).sort((a, b) => a - b)));
    } catch (_) {}
  }

  function renderProgress() {
    const count = doneSteps.size;
    const pct = Math.round((count / TOTAL_STEPS) * 100);
    const sideProgress = document.getElementById("qs-sidebar-progress");
    const mobileCount = document.getElementById("qs-mobile-count");
    const mobileFill = document.getElementById("qs-mobile-fill");
    if (sideProgress) sideProgress.textContent = `${count} / ${TOTAL_STEPS}`;
    if (mobileCount) mobileCount.textContent = `${count} / ${TOTAL_STEPS} done`;
    if (mobileFill) mobileFill.style.width = `${pct}%`;

    for (let i = 1; i <= TOTAL_STEPS; i++) {
      const done = doneSteps.has(i);
      const card = document.getElementById(`step-${i}`);
      if (card) card.classList.toggle("is-done", done);
      const toggle = document.querySelector(`[data-step-toggle="${i}"]`);
      if (toggle) {
        toggle.setAttribute("aria-pressed", String(done));
        toggle.textContent = done ? "Done" : "Mark done";
      }
      const navItem = document.querySelector(`[data-nav-step="${i}"]`);
      if (navItem) navItem.classList.toggle("is-done", done);
      const box = document.querySelector(`[data-step-checkbox="${i}"]`);
      if (box && box.checked !== done) box.checked = done;
    }
  }

  function setStepDone(step, done) {
    if (!Number.isInteger(step) || step < 1 || step > TOTAL_STEPS) return;
    if (done) {
      doneSteps.add(step);
      if (!firedDoneSteps.has(step)) {
        firedDoneSteps.add(step);
        capture("quickstart_step_done", { step });
      }
    } else {
      doneSteps.delete(step);
    }
    persistProgress();
    renderProgress();
  }

  document.querySelectorAll("[data-step-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const step = Number(btn.getAttribute("data-step-toggle"));
      setStepDone(step, !doneSteps.has(step));
    });
  });

  document.querySelectorAll("[data-step-checkbox]").forEach((box) => {
    box.addEventListener("change", () => {
      const step = Number(box.getAttribute("data-step-checkbox"));
      setStepDone(step, Boolean(box.checked));
    });
  });

  renderProgress();

  // Platform tabs in Step 1
  const PLATFORM_INSTALL = {
    "linux-amd64": {
      label: "bash (Linux x86_64)",
      cmd: `mkdir -p fortitude-quickstart && cd fortitude-quickstart
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/fortitude-v0.9.3-linux-amd64.tar.gz
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/SHA256SUMS.txt
grep linux-amd64 SHA256SUMS.txt | sha256sum -c
tar xzf fortitude-v0.9.3-linux-amd64.tar.gz
export PATH="$PWD/fortitude-v0.9.3-linux-amd64:$PATH"
fort --version && forc --version`,
      expected: `fortitude-v0.9.3-linux-amd64.tar.gz: OK
fort 0.9.3
forc 0.9.3`,
    },
    "linux-arm64": {
      label: "bash (Linux arm64)",
      cmd: `mkdir -p fortitude-quickstart && cd fortitude-quickstart
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/fortitude-v0.9.3-linux-arm64.tar.gz
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/SHA256SUMS.txt
grep linux-arm64 SHA256SUMS.txt | sha256sum -c
tar xzf fortitude-v0.9.3-linux-arm64.tar.gz
export PATH="$PWD/fortitude-v0.9.3-linux-arm64:$PATH"
fort --version && forc --version`,
      expected: `fortitude-v0.9.3-linux-arm64.tar.gz: OK
fort 0.9.3
forc 0.9.3`,
    },
    "darwin-arm64": {
      label: "zsh (macOS Apple silicon)",
      cmd: `mkdir -p fortitude-quickstart && cd fortitude-quickstart
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/fortitude-v0.9.3-darwin-arm64.tar.gz
curl -LO https://github.com/grexie/fortitude/releases/download/v0.9.3/SHA256SUMS.txt
grep darwin-arm64 SHA256SUMS.txt | shasum -a 256 -c
tar xzf fortitude-v0.9.3-darwin-arm64.tar.gz
export PATH="$PWD/fortitude-v0.9.3-darwin-arm64:$PATH"
fort --version && forc --version`,
      expected: `fortitude-v0.9.3-darwin-arm64.tar.gz: OK
fort 0.9.3
forc 0.9.3`,
    },
  };

  function selectPlatform(key) {
    const spec = PLATFORM_INSTALL[key];
    if (!spec) return;
    document.querySelectorAll("[data-platform-tab]").forEach((tab) => {
      const active = tab.getAttribute("data-platform-tab") === key;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    const codeEl = document.getElementById("qs-install-code");
    const labelEl = document.getElementById("qs-install-label");
    const expectedEl = document.getElementById("qs-install-expected");
    if (codeEl) codeEl.textContent = spec.cmd;
    if (labelEl) labelEl.textContent = spec.label;
    if (expectedEl) expectedEl.textContent = spec.expected;
  }

  document.querySelectorAll("[data-platform-tab]").forEach((tab) => {
    tab.addEventListener("click", () => selectPlatform(tab.getAttribute("data-platform-tab")));
  });

  // Copy buttons on every code block
  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const codeEl = targetId ? document.getElementById(targetId) : null;
      if (!codeEl) return;
      const text = codeEl.textContent || "";
      const step = Number(btn.getAttribute("data-copy-step") || "0");
      const block = btn.getAttribute("data-copy-block") || "code";
      const isLast = btn.getAttribute("data-step-last") === "true";

      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
        btn.classList.add("is-copied");
        setTimeout(() => {
          btn.textContent = "Copy";
          btn.classList.remove("is-copied");
        }, 1600);
      } catch (_) {
        const range = document.createRange();
        range.selectNodeContents(codeEl);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }

      copiedBlocks.add(`${step}:${block}`);
      if (step >= 1 && step <= TOTAL_STEPS) {
        capture("quickstart_step_copy", { step, block });
        if (isLast) {
          setStepDone(step, true);
        }
      }
    });
  });

  // Download links tracking
  document.querySelectorAll("[data-download-file]").forEach((link) => {
    link.addEventListener("click", () => {
      const file = link.getAttribute("data-download-file");
      if (file) {
        capture("quickstart_download", { file }, { transport: "sendBeacon" });
      }
    });
  });

  // Quickstart outbound links tracking (fortscan, github, docs, faucet)
  document.querySelectorAll("[data-qs-outbound]").forEach((link) => {
    link.addEventListener("click", () => {
      const target = link.getAttribute("data-qs-outbound");
      if (target) {
        capture("quickstart_outbound_click", { target }, { transport: "sendBeacon" });
      }
    });
  });

  // Step 8: View on Fortscan & I deployed it
  const contractInput = document.getElementById("qs-contract-address");
  const fortscanBtn = document.getElementById("qs-view-fortscan");
  if (fortscanBtn) {
    fortscanBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      const raw = (contractInput && contractInput.value ? contractInput.value : "").trim();
      const dest = /^fort1[a-z0-9]{20,80}$/.test(raw)
        ? `https://fortscan.grexie.com/testnet-maranaia/contract/${raw}`
        : "https://fortscan.grexie.com/testnet-maranaia";
      capture("quickstart_outbound_click", { target: "fortscan" }, { transport: "sendBeacon" });
      window.open(dest, "_blank", "noopener,noreferrer");
    });
  }

  const completeBtn = document.getElementById("qs-btn-complete");
  const completeNote = document.getElementById("qs-complete-note");
  let completedOnce = false;
  if (completeBtn) {
    completeBtn.addEventListener("click", () => {
      setStepDone(8, true);
      if (!completedOnce) {
        completedOnce = true;
        const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        capture("quickstart_complete", {
          steps_copied: copiedBlocks.size,
          seconds_since_view: seconds,
        });
      }
      completeBtn.textContent = "Deployed on Maranaia";
      if (completeNote) {
        completeNote.hidden = false;
      }
    });
  }

  // Step 3: Inline GitHub OAuth login faucet
  const faucetPill = document.getElementById("qs-faucet-status");
  const faucetAddrInput = document.getElementById("qs-faucet-address");
  const faucetBtn = document.getElementById("qs-faucet-btn");
  const faucetOut = document.getElementById("qs-faucet-output");

  function randomStateHex() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function canonicalQuickstartRedirectUri() {
    return `${window.location.origin}/quickstart`;
  }

  function cleanOAuthParamsFromUrl() {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const k of ["code", "state", "error", "error_description"]) {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k);
          changed = true;
        }
      }
      if (changed && window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", url.pathname + url.search + "#step-3");
      }
    } catch (_) {}
  }

  let faucetConfig = null;

  async function submitOAuthClaim(code, targetAddress, redirectUri) {
    if (!faucetBtn || !faucetOut) return;
    faucetBtn.disabled = true;
    faucetOut.textContent = "Verifying your GitHub login and sending 0.5 test FORT...";
    try {
      const resp = await fetch(`${TESTNET_RPC}/faucet`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          asset: "FORT_SHIELDED",
          address: targetAddress,
          github_code: code,
          redirect_uri: redirectUri,
        }),
      });
      if (resp.status === 429) {
        const retry = (resp.headers.get("Retry-After") || "60").trim();
        faucetOut.textContent = `Faucet cooldown active. Retry in ${retry} seconds.`;
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        console.error("[fortitude:quickstart-faucet] claim rejected", { status: resp.status });
        faucetOut.textContent =
          [400, 403].includes(resp.status) && typeof data.error === "string"
            ? data.error.slice(0, 300)
            : `Faucet unavailable (HTTP ${resp.status}). Try again shortly.`;
        return;
      }
      if (!data.ok || !/^(?:0x)?[a-f0-9]{64}$/i.test(String(data.tx_hash || ""))) {
        throw new Error("Unexpected faucet response");
      }
      faucetOut.textContent = `Submitted 0.5 test FORT to Maranaia testnet.\ntx_hash: ${data.tx_hash}\nWait a few seconds, then run fort scan below.`;
      setStepDone(3, true);
    } catch (err) {
      console.error("[fortitude:quickstart-faucet] claim failed", {
        reason: err && err.message ? err.message : "request_failed",
      });
      faucetOut.textContent = "Claim status unknown. Run fort scan before retrying.";
    } finally {
      faucetBtn.disabled = false;
    }
  }

  async function initInlineFaucet() {
    if (!faucetPill || !faucetBtn || !faucetOut || !faucetAddrInput) return;

    const params = new URLSearchParams(window.location.search || "");
    const oauthCode = params.get("code");
    const oauthState = params.get("state");
    const oauthError = params.get("error");

    if (oauthError || oauthCode || oauthState) {
      cleanOAuthParamsFromUrl();
    }

    if (oauthError) {
      try {
        sessionStorage.removeItem(OAUTH_STORAGE_KEY);
      } catch (_) {}
      faucetOut.textContent = "GitHub sign-in was cancelled. No transfer requested.";
    }

    let pendingOAuth = null;
    if (oauthCode && !oauthState && !oauthError) {
      try {
        sessionStorage.removeItem(OAUTH_STORAGE_KEY);
      } catch (_) {}
      faucetOut.textContent = "GitHub login state was missing. Click the button to try again.";
    } else if (oauthCode && oauthState) {
      try {
        const raw = sessionStorage.getItem(OAUTH_STORAGE_KEY);
        sessionStorage.removeItem(OAUTH_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            parsed &&
            parsed.state === oauthState &&
            typeof parsed.target === "string" &&
            Date.now() - Number(parsed.ts || 0) < 600000
          ) {
            pendingOAuth = parsed;
            faucetAddrInput.value = parsed.target;
          } else {
            faucetOut.textContent = "GitHub login session expired or mismatched. Click the button to try again.";
          }
        }
      } catch (_) {
        faucetOut.textContent = "Could not restore your address after GitHub login. Paste it again and retry.";
      }
    }

    try {
      const [statusResp, infoResp] = await Promise.all([
        fetch(`${TESTNET_RPC}/status`, { cache: "no-store", credentials: "omit", redirect: "error" }),
        fetch(`${TESTNET_RPC}/faucet/info`, { cache: "no-store", credentials: "omit", redirect: "error" }),
      ]);
      if (!statusResp.ok || !infoResp.ok) {
        throw new Error(`RPC HTTP ${statusResp.status}/${infoResp.status}`);
      }
      const status = await statusResp.json();
      const info = await infoResp.json();
      const chainOk = status.chain_id === EXPECTED_CHAIN_ID && info.chain_id === EXPECTED_CHAIN_ID;
      const shieldedOk =
        Number(status.protocol_version) >= MIN_SHIELDED_PROTOCOL_VERSION &&
        status.shielded_only === true;
      if (!chainOk || !shieldedOk || !info.enabled) {
        throw new Error("Faucet unavailable on this network");
      }

      faucetConfig = info;
      faucetPill.textContent = `LIVE - Chain ${status.chain_id} - V${status.protocol_version} - #${status.finalized_height}`;
      faucetPill.classList.add("is-ok");

      if (info.verification === "github-oauth-v1" && typeof info.github_oauth_client_id === "string" && info.github_oauth_client_id) {
        faucetBtn.disabled = false;
        faucetBtn.textContent = "Sign in with GitHub and claim 0.5 FORT";
        if (pendingOAuth) {
          await submitOAuthClaim(oauthCode, pendingOAuth.target, pendingOAuth.redirectUri || canonicalQuickstartRedirectUri());
        }
      } else {
        faucetBtn.disabled = false;
        faucetBtn.textContent = "Open Testnet Faucet";
      }
    } catch (err) {
      console.error("[fortitude:quickstart-faucet] status check failed", {
        reason: err && err.message ? err.message : "unavailable",
      });
      faucetPill.textContent = "UNAVAILABLE";
      faucetPill.classList.add("is-err");
      faucetBtn.disabled = true;
      faucetOut.textContent = "Testnet faucet RPC is currently unavailable. Retry shortly or open /engineering/faucet/.";
    }
  }

  if (faucetBtn && faucetAddrInput && faucetOut) {
    faucetBtn.addEventListener("click", () => {
      if (faucetBtn.disabled || !faucetConfig) return;
      if (faucetConfig.verification !== "github-oauth-v1" || !faucetConfig.github_oauth_client_id) {
        capture("quickstart_outbound_click", { target: "faucet" }, { transport: "sendBeacon" });
        window.location.href = "/engineering/faucet/";
        return;
      }
      const target = (faucetAddrInput.value || "").trim();
      if (!/^forts3:[A-Za-z0-9_-]{2140}$/.test(target)) {
        faucetOut.textContent = "Paste your full 2,147-character forts3: shielded receiving address from step 2.";
        return;
      }
      let parsedAuthUrl;
      try {
        parsedAuthUrl = new URL(faucetConfig.github_oauth_authorize_url || "https://github.com/login/oauth/authorize");
      } catch (_) {
        faucetOut.textContent = "Invalid GitHub OAuth authorize URL from faucet RPC.";
        return;
      }
      if (
        parsedAuthUrl.origin !== "https://github.com" ||
        parsedAuthUrl.pathname !== "/login/oauth/authorize" ||
        parsedAuthUrl.username ||
        parsedAuthUrl.password
      ) {
        faucetOut.textContent = "Refused untrusted GitHub OAuth redirect URL from faucet RPC.";
        return;
      }
      const state = randomStateHex();
      const redirectUri = canonicalQuickstartRedirectUri();
      try {
        sessionStorage.setItem(
          OAUTH_STORAGE_KEY,
          JSON.stringify({
            asset: "FORT_SHIELDED",
            target,
            state,
            redirectUri,
            ts: Date.now(),
          })
        );
      } catch (_) {
        faucetOut.textContent = "Session storage is required for GitHub sign-in. Enable storage or use /engineering/faucet/.";
        return;
      }
      const authUrl = new URL("https://github.com/login/oauth/authorize");
      authUrl.searchParams.set("client_id", faucetConfig.github_oauth_client_id);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("state", state);
      faucetBtn.disabled = true;
      faucetOut.textContent = "Redirecting to GitHub to verify your account...";
      window.location.assign(authUrl.toString());
    });
  }

  initInlineFaucet();
})();
