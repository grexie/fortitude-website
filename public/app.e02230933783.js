(() => {
  // Forward legacy single-page /engineering/#section bookmarks to their dedicated subpage.
  const LEGACY_ENG_ROUTES = {
    privacy: "/engineering/privacy/#privacy",
    lab: "/engineering/privacy/#lab",
    "panel-unlinkable": "/engineering/privacy/#lab",
    "panel-anon-call": "/engineering/privacy/#lab",
    "panel-int-gate": "/engineering/privacy/#lab",
    crypto: "/engineering/privacy/#crypto",
    faucet: "/engineering/faucet/#faucet",
    "faucet-net-status": "/engineering/faucet/#faucet",
    "faucet-asset": "/engineering/faucet/#faucet",
    "faucet-target": "/engineering/faucet/#faucet",
    "faucet-output": "/engineering/faucet/#faucet",
    standards: "/engineering/standards/#standards",
    pipeline: "/engineering/benchmarks/#pipeline",
    hardware: "/engineering/benchmarks/#hardware",
    benchmarks: "/engineering/benchmarks/#hardware",
    hardening: "/engineering/architecture/#hardening",
    architecture: "/engineering/architecture/#architecture",
    roadmap: "/engineering/architecture/#roadmap",
  };
  if (
    typeof location !== "undefined" &&
    (location.pathname === "/engineering" ||
      location.pathname === "/engineering/" ||
      location.pathname === "/engineering/index.html") &&
    location.hash &&
    Object.prototype.hasOwnProperty.call(LEGACY_ENG_ROUTES, location.hash.slice(1))
  ) {
    location.replace(LEGACY_ENG_ROUTES[location.hash.slice(1)]);
    return;
  }

  function randHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Smooth scroll-reveal observer for Apple-style slide transitions
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -32px 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  // Tabs
  document.querySelectorAll(".wb-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".wb-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".wb-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      const panel = document.getElementById(`panel-${btn.dataset.tab}`);
      if (panel) panel.classList.add("active");
    });
  });

  // Tab 1: Unlinkable Transfers Simulator
  function renderTransfers() {
    const anchor = randHex(16) + "...";
    const mkTx = () => ({
      anchor_root: anchor,
      nullifiers: ["0x" + randHex(16) + "..."],
      output_commitments: [
        "0x" + randHex(16) + "...",
        "0x" + randHex(16) + "...",
      ],
      encrypted_notes_hash: "0x" + randHex(16) + "... (bound in proof)",
      encrypted_notes: [
        { kem_alg: 2, kem_ct_bytes: 1568, ephemeral_tag: "0x" + randHex(4), ciphertext_bytes: 144, mac: "0x" + randHex(8) + "..." },
        { kem_alg: 2, kem_ct_bytes: 1568, ephemeral_tag: "0x" + randHex(4), ciphertext_bytes: 144, mac: "0x" + randHex(8) + "..." },
      ],
      witness_proof: "Plonky3 KoalaBear + Poseidon2 FRI ZK-STARK (v0.9.0 V17: 110.92 bits proven Johnson LDR / 114.97 bits conjectured single-leaf at q=54; 100.39b proven / 104.75b conjectured Batch1024 union sum via in-circuit batch_pow + ood_pow + lookup_pow, zero trusted setup)",
      sender_address: null,
      recipient_address: null,
      plaintext_amount: null,
    });

    const a = mkTx();
    const b = mkTx();
    const txA = document.getElementById("tx-a-onchain");
    const txB = document.getElementById("tx-b-onchain");
    const inv = document.getElementById("unlink-invariants");
    if (!txA || !txB || !inv) return;
    txA.textContent = JSON.stringify(a, null, 2);
    txB.textContent = JSON.stringify(b, null, 2);
    inv.textContent =
      "✓ Zero shared identifiers; identical 144B ciphertext & 2-output shape; encrypted_notes_hash bound against relayer malleability; distinct FIP-118 ML-KEM-1024 encapsulations";
  }
  if (document.getElementById("tx-a-onchain")) {
    document.getElementById("btn-sim-transfers")?.addEventListener("click", renderTransfers);
    renderTransfers();
  }

  // Tab 2: Anonymous Contract Call Inspector
  const staticScopedTag = "0x" + randHex(32);
  function renderAnonCall(mode) {
    const walletEl = document.getElementById("anon-wallet-view");
    const contractEl = document.getElementById("anon-contract-view");
    if (!walletEl || !contractEl) return;
    const isEphemeral = mode === "ephemeral";
    document.getElementById("btn-mode-ephemeral")?.classList.toggle("active-toggle", isEphemeral);
    document.getElementById("btn-mode-scoped")?.classList.toggle("active-toggle", !isEphemeral);

    walletEl.textContent = JSON.stringify(
      {
        persistent_display_id: "fort1q8x9k4v2m... (private, never sent)",
        spend_key: "<32-byte local secret, zeroized on drop>",
        private_balance: "50,000,000,000 base units",
        attached_fort_value: "1,500,000 base units (hidden)",
        tag_mode: isEphemeral
          ? "ephemeral: Poseidon2-16(spend_key, contract, fresh_salt)"
          : "scoped: Poseidon2-16(spend_key, contract)",
      },
      null,
      2
    );

    contractEl.textContent = JSON.stringify(
      {
        "block-height()": 10482,
        "block-timestamp()": 1766102400300,
        "caller-tag()": isEphemeral ? "0x" + randHex(32) : staticScopedTag,
        "attached-value-commitment()": "0x" + randHex(32),
        "disclosed-value-le()": null,
        "gas-remaining()": 1941280,
        "custody.emitSealedOutput(...) / emit-shielded-output(...)": "CSPRNG off-chain-sealed (recommended, forc >= 0.8.7) or host-sealed balance-checked payout",
        "real_user_address": "<UNAVAILABLE BY DESIGN>",
      },
      null,
      2
    );
  }
  if (document.getElementById("anon-wallet-view")) {
    document.getElementById("btn-mode-ephemeral")?.addEventListener("click", () => renderAnonCall("ephemeral"));
    document.getElementById("btn-mode-scoped")?.addEventListener("click", () => renderAnonCall("scoped"));
    renderAnonCall("ephemeral");
  }

  // Tab 3: Integer-Only Validation Gate
  const wasmSamples = {
    good: {
      label: "Bounded integer counter",
      ok: true,
      code: `(module
  (memory (export "memory") 1 64)
  (func (export "execute") (param i64 i64) (result i64)
    local.get 0
    local.get 1
    i64.add))`,
      detail: `solid_core::validate_chain_wasm(...) -> Ok(())

✓ Bytecode size: 64 bytes <= 64 KiB (Protocol V8–V16 binary .solid/.wasm cap)
✓ Memory bounds: 1..64 pages (4 MiB <= 16 MiB)
✓ Operator allow-list: strict integer-only (i32/i64), zero floats
✓ Proposals: threads=false, simd=false, relaxed_simd=false, gc=false
✓ Precompiled once to .cwasm & cached in semaphore-pooled slot`,
    },
    float: {
      label: "Non-deterministic f64 opcode",
      ok: false,
      code: `(module
  (memory (export "memory") 1 2)
  (func (export "bad_interest") (param f64) (result f64)
    local.get 0
    f64.const 1.05
    f64.mul
    f64.sqrt))`,
      detail: `solid_core::validate_chain_wasm(...) -> Err(SolidError::ChainValidation)

✗ REJECTED by strict integer-only allow-list:
  "floating-point type f64 is forbidden in integer-only chain mode (function param)"
  "operator F64Sqrt is not in the integer-only chain mode allow-list"

→ Contract never reaches consensus or .cwasm cache.`,
    },
    unbounded: {
      label: "Unbounded linear memory",
      ok: false,
      code: `(module
  ;; Missing maximum page limit!
  (memory (export "memory") 1)
  (func (export "run")
    nop))`,
      detail: `solid_core::validate_chain_wasm(...) -> Err(SolidError::ChainValidation)

✗ REJECTED at deployment gate:
  "unbounded linear memory (missing maximum) is forbidden in chain mode"

→ Compile contracts with bounded memory (e.g. --max-memory=4194304).`,
    },
  };

  function renderWasmSample(key) {
    const labelEl = document.getElementById("wasm-sample-label");
    const codeEl = document.getElementById("wasm-sample-code");
    const detailEl = document.getElementById("wasm-verdict-detail");
    const badge = document.getElementById("wasm-verdict-badge");
    if (!labelEl || !codeEl || !detailEl || !badge) return;
    const s = wasmSamples[key];
    ["good", "float", "unbounded"].forEach((k) => {
      document.getElementById(`btn-wasm-${k}`)?.classList.toggle("active-toggle", k === key);
    });
    labelEl.textContent = s.label;
    codeEl.textContent = s.code;
    detailEl.textContent = s.detail;
    badge.textContent = s.ok ? "ACCEPTED" : "REJECTED";
    badge.className = s.ok ? "badge-ok" : "badge-reject";
  }
  if (document.getElementById("wasm-sample-code")) {
    document.getElementById("btn-wasm-good")?.addEventListener("click", () => renderWasmSample("good"));
    document.getElementById("btn-wasm-float")?.addEventListener("click", () => renderWasmSample("float"));
    document.getElementById("btn-wasm-unbounded")?.addEventListener("click", () => renderWasmSample("unbounded"));
    renderWasmSample("good");
  }

  // WIT Viewer (loads live canonical /wit/*.wit files synced from grexie/fort)
  const witFiles = {
    contract: "/wit/contract.wit",
    ctx: "/wit/chain-ctx.wit",
    state: "/wit/chain-state.wit",
    pq: "/wit/crypto-pq.wit",
  };
  const witCache = {};

  function showWit(key) {
    document.querySelectorAll(".wit-pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.wit === key);
    });
    const el = document.getElementById("wit-code");
    if (!el) return;
    if (witCache[key]) {
      el.textContent = witCache[key];
      return;
    }
    const url = witFiles[key];
    if (!url || typeof fetch !== "function") {
      el.textContent = "Unable to load WIT specification.";
      return;
    }
    el.textContent = `Loading ${url}…`;
    fetch(url, { credentials: "omit", redirect: "error" })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => {
        witCache[key] = text;
        const active = document.querySelector(".wit-pill.active");
        if (active && active.dataset.wit === key) el.textContent = text;
      })
      .catch((err) => {
        console.error("[fortitude:wit] fetch failed", {
          key,
          url,
          reason: err && err.message ? err.message : "fetch_failed",
        });
        const active = document.querySelector(".wit-pill.active");
        if (active && active.dataset.wit === key) {
          el.textContent = `Failed to load ${url}. Reload to retry.`;
        }
      });
  }
  if (document.getElementById("wit-code")) {
    document.querySelectorAll(".wit-pill").forEach((p) => {
      p.addEventListener("click", () => showWit(p.dataset.wit));
    });
    showWit("contract");

    document.getElementById("btn-copy-wit")?.addEventListener("click", async (e) => {
      const text = document.getElementById("wit-code").textContent;
      try {
        await navigator.clipboard.writeText(text);
        e.target.textContent = "Copied";
        setTimeout(() => (e.target.textContent = "Copy"), 1500);
      } catch {}
    });
  }

  // Live Testnet Faucet & Network Identity Verification (rpc.testnet-maranaia.fortitude.grexie.com, Chain 4314 V8 KoalaBear Shielded-Only)
  const TESTNET_RPC = "https://rpc.testnet-maranaia.fortitude.grexie.com";
  const EXPECTED_CHAIN_ID = 4314;
  const MIN_SHIELDED_PROTOCOL_VERSION = 8;
  const faucetStatusEl = document.getElementById("faucet-net-status");
  const faucetOutEl = document.getElementById("faucet-output");
  const faucetBtnEl = document.getElementById("btn-faucet-drip");

  let cooldownTimer;
  function cooldown(...responses) {
    const wait = Math.max(1, ...responses.filter(resp => resp.status === 429).map(resp => {
      const raw = (resp.headers?.get?.("Retry-After") || "").trim();
      if (/^\d+$/.test(raw)) {
        const seconds = Number(raw);
        return Number.isSafeInteger(seconds) ? seconds : 86402;
      }
      const date = Date.parse(raw);
      return Number.isFinite(date) ? Math.ceil((date - Date.now()) / 1000) : 1;
    }));
    clearTimeout(cooldownTimer);
    faucetBtnEl.disabled = true;
    faucetStatusEl.textContent = "RATE LIMITED";
    faucetStatusEl.className = "badge-pending";
    if (faucetOutEl) faucetOutEl.textContent = `RPC rate limit reached. Wait ${wait} second${wait === 1 ? "" : "s"} before trying again. No automatic claim will be sent.`;
    // Recheck identity only. Never resubmit the claim. Very long cooldowns
    // require an explicit reload instead of overflowing the browser timer.
    if (wait <= 86401) cooldownTimer = setTimeout(verifyTestnetFaucetStatus, wait * 1000);
  }

  async function verifyTestnetFaucetStatus() {
    if (!faucetStatusEl || !faucetBtnEl) return;
    faucetStatusEl.textContent = "CHECKING RPC…";
    faucetStatusEl.className = "badge-pending";
    if (faucetBtnEl) faucetBtnEl.disabled = true;
    try {
      const [statusResp, infoResp] = await Promise.all([
        fetch(`${TESTNET_RPC}/status`, { cache: "no-store", credentials: "omit", redirect: "error" }),
        fetch(`${TESTNET_RPC}/faucet/info`, { cache: "no-store", credentials: "omit", redirect: "error" }),
      ]);
      if (statusResp.status === 429 || infoResp.status === 429) {
        cooldown(statusResp, infoResp);
        return;
      }
      if (!statusResp.ok) {
        throw new Error(`/status returned HTTP ${statusResp.status}`);
      }
      if (!infoResp.ok) {
        throw new Error(`/faucet/info returned HTTP ${infoResp.status}`);
      }
      const status = await statusResp.json();
      const info = await infoResp.json();
      const chainOk = status.chain_id === EXPECTED_CHAIN_ID && info.chain_id === EXPECTED_CHAIN_ID;
      const shieldedOk =
        Number(status.protocol_version) >= MIN_SHIELDED_PROTOCOL_VERSION &&
        status.shielded_only === true;
      if (!chainOk || !shieldedOk || !info.enabled || info.verification !== "github-gist-v1") {
        throw new Error(
          `Network mismatch: got chain=${status.chain_id}/${info.chain_id} v=${status.protocol_version} shielded_only=${status.shielded_only} enabled=${info.enabled}`
        );
      }
      if (info.github_account_cooldown_seconds !== 86400 ||
          info.fort_drip_amount !== "500000000000000000" ||
          info.frc20_drip_amount !== "10000000000000000000") {
        throw new Error("The writer has not confirmed the daily limits. Try again later.");
      }
      const certLabel = Number.isInteger(status.certificates_count)
        ? ` · ${status.certificates_count} certs`
        : "";
      faucetStatusEl.textContent = `LIVE · Chain ${status.chain_id} · V${status.protocol_version} Shielded · #${status.finalized_height}${certLabel}`;
      faucetStatusEl.className = "badge-ok";
      if (faucetBtnEl) faucetBtnEl.disabled = false;
    } catch (err) {
      console.error("[fortitude:faucet] status check failed", {
        reason: err && err.message ? err.message : "unavailable",
      });
      faucetStatusEl.textContent = "UNAVAILABLE";
      faucetStatusEl.className = "badge-reject";
      if (faucetBtnEl) faucetBtnEl.disabled = true;
      if (faucetOutEl) {
        faucetOutEl.textContent = `Testnet RPC / faucet unavailable: ${err && err.message ? err.message : String(err)}`;
      }
    }
  }
  const assetField = document.getElementById("faucet-asset");
  const targetField = document.getElementById("faucet-target");
  const gistField = document.getElementById("faucet-gist");
  const step = document.getElementById("faucet-verify");
  const code = document.getElementById("faucet-code");
  const resetBtn = document.getElementById("faucet-reset");
  const copyBtn = document.getElementById("faucet-copy");
  if (!faucetStatusEl || !faucetOutEl || !faucetBtnEl || !assetField || !targetField || !gistField || !step || !code || !resetBtn || !copyBtn) {
    return;
  }
  let pending;
  function clearCode() {
    pending = undefined;
    step.hidden = true;
    gistField.value = "";
    code.textContent = "";
    faucetBtnEl.textContent = "Get verification code";
    targetField.placeholder = assetField.value === "FORT_SHIELDED" ? "forts3:… shielded payment address (ML-KEM-1024)" : "64-character tag32";
  }
  for (const el of [assetField, targetField]) el.addEventListener("input", clearCode);
  resetBtn.addEventListener("click", clearCode);
  copyBtn.addEventListener("click", async () => {
    if (!pending) return;
    try {
      await navigator.clipboard.writeText(code.textContent);
      faucetOutEl.textContent = "Code copied. Paste it into the file content. Leave the filename blank or use fortitude.txt.";
    } catch { faucetOutEl.textContent = "Select and copy the verification code manually."; }
  });
  clearCode();
  verifyTestnetFaucetStatus();

  faucetBtnEl.addEventListener("click", async () => {
    if (faucetBtnEl.disabled) return;
    const asset = assetField.value;
    const target = (targetField.value || "").trim();
    const native = asset === "FORT_SHIELDED";
    const validShielded = /^forts3:[A-Za-z0-9_-]{2140}$/.test(target);
    if (native ? !validShielded :
        asset !== "FRC20" || !/^[0-9a-fA-F]{64}$/.test(target)) {
      faucetOutEl.textContent = native ? "Enter the full 2,147-char FIP-118 ML-KEM-1024 forts3: shielded payment address from your wallet (legacy forts2:/forts1: addresses are rejected on Protocol V16+)." :
        "Enter your 64-character hexadecimal tFRC20 holder tag.";
      return;
    }
    if (pending && (pending.asset !== asset || pending.target !== target || Date.now() >= pending.expires)) {
      clearCode();
      faucetOutEl.textContent = "Code expired or recipient changed. Request a new code.";
      return;
    }
    const verifying = Boolean(pending);
    const proof = verifying ? {claim_token: pending.token, gist_url: (gistField.value || "").trim().replace(/\/+$/, "")} : {issue_code:true};
    if (verifying && !/^https:\/\/gist\.github\.com\/[A-Za-z0-9-]{1,39}\/[0-9a-fA-F]{5,40}$/.test(proof.gist_url)) {
      faucetOutEl.textContent = "Enter the full gist URL, including your GitHub username.";
      return;
    }
    const body = { asset, ...(native ? { address: target } : {owner_tag_hex: target}), ...proof };
    faucetBtnEl.disabled = true;
    const reset = document.getElementById("faucet-reset");
    assetField.disabled = targetField.disabled = gistField.disabled = reset.disabled = true;
    faucetOutEl.textContent = verifying ? "Verifying your gist and requesting the transfer…" : "Preparing your code…";
    let limited = false;
    try {
      const resp = await fetch(`${TESTNET_RPC}/faucet`, {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      if (resp.status === 429) {
        limited = true;
        cooldown(resp);
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        console.error("[fortitude:faucet] request rejected", {
          action: verifying ? "claim" : "issue_code",
          asset,
          status: resp.status,
        });
        faucetOutEl.textContent = [400,403].includes(resp.status) && typeof data.error === "string" ?
          data.error.slice(0, 300) : `Faucet unavailable (HTTP ${resp.status}). Check the result before trying again.`;
        return;
      }
      if (verifying) {
        clearCode();
        if (!data.ok || data.asset !== asset ||
            data.amount !== (native ? "500000000000000000" : "10000000000000000000") ||
            !/^(?:0x)?[a-f0-9]{64}$/i.test(data.tx_hash)) throw new Error("Unexpected faucet claim response");
        faucetOutEl.textContent = "Submitted to the testnet. Check finality in your wallet. You may delete the gist.\n" + data.tx_hash;
      } else {
        if (!/^fortitude-4314-[0-9a-f]{32}$/.test(data.code) || !/^[0-9a-f]{112}$/.test(data.claim_token) ||
            data.expires_in !== 600) throw new Error("Unexpected faucet challenge response");
        pending = {asset, target, expires: Date.now() + 600000, token: data.claim_token};
        code.textContent = data.code;
        step.hidden = false;
        faucetBtnEl.textContent = "Verify and claim " + (native ? "0.5 FORT" : "10 tFRC20");
        faucetOutEl.textContent = "Code ready. Complete the claim within ten minutes in this tab.";
      }
    } catch (err) {
      console.error("[fortitude:faucet] action failed", {
        action: verifying ? "claim" : "issue_code",
        asset,
        reason: err && err.message ? err.message : "request_failed",
      });
      faucetOutEl.textContent = verifying ? "Claim status unknown. Check your wallet before trying again." :
        "Could not issue a verification code. No transfer requested.";
    } finally {
      assetField.disabled = targetField.disabled = gistField.disabled = reset.disabled = false;
      if (!limited) faucetBtnEl.disabled = false;
    }
  });
})();
