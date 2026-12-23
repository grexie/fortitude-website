(() => {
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
        { kem_ct_bytes: 1088, ephemeral_tag: "0x" + randHex(4), ciphertext_bytes: 144, mac: "0x" + randHex(8) + "..." },
        { kem_ct_bytes: 1088, ephemeral_tag: "0x" + randHex(4), ciphertext_bytes: 144, mac: "0x" + randHex(8) + "..." },
      ],
      witness_proof: "Plonky3 KoalaBear + Poseidon2 FRI ZK-STARK (~54 KB leaf, 120-bit PQ, zero trusted setup)",
      sender_address: null,
      recipient_address: null,
      plaintext_amount: null,
    });

    const a = mkTx();
    const b = mkTx();
    document.getElementById("tx-a-onchain").textContent = JSON.stringify(a, null, 2);
    document.getElementById("tx-b-onchain").textContent = JSON.stringify(b, null, 2);
    document.getElementById("unlink-invariants").textContent =
      "✓ Zero shared identifiers · Identical 144B ciphertext & 2-output shape · encrypted_notes_hash bound against relayer malleability · Distinct ML-KEM-768 encapsulations";
  }
  document.getElementById("btn-sim-transfers")?.addEventListener("click", renderTransfers);
  renderTransfers();

  // Tab 2: Anonymous Contract Call Inspector
  const staticScopedTag = "0x" + randHex(32);
  function renderAnonCall(mode) {
    const isEphemeral = mode === "ephemeral";
    document.getElementById("btn-mode-ephemeral").classList.toggle("active-toggle", isEphemeral);
    document.getElementById("btn-mode-scoped").classList.toggle("active-toggle", !isEphemeral);

    document.getElementById("anon-wallet-view").textContent = JSON.stringify(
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

    document.getElementById("anon-contract-view").textContent = JSON.stringify(
      {
        "block-height()": 10482,
        "block-timestamp()": 1766102400300,
        "caller-tag()": isEphemeral ? "0x" + randHex(32) : staticScopedTag,
        "attached-value-commitment()": "0x" + randHex(32),
        "disclosed-value-le()": null,
        "gas-remaining()": 1941280,
        "emit-shielded-output(...)": "host-sealed · FIPS 203 deterministic · balance-checked",
        "real_user_address": "<UNAVAILABLE BY DESIGN>",
      },
      null,
      2
    );
  }
  document.getElementById("btn-mode-ephemeral")?.addEventListener("click", () => renderAnonCall("ephemeral"));
  document.getElementById("btn-mode-scoped")?.addEventListener("click", () => renderAnonCall("scoped"));
  renderAnonCall("ephemeral");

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

✓ Bytecode size: 64 bytes <= 64 KiB (Protocol V8 binary .solid/.wasm cap)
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
    const s = wasmSamples[key];
    ["good", "float", "unbounded"].forEach((k) => {
      document.getElementById(`btn-wasm-${k}`)?.classList.toggle("active-toggle", k === key);
    });
    document.getElementById("wasm-sample-label").textContent = s.label;
    document.getElementById("wasm-sample-code").textContent = s.code;
    document.getElementById("wasm-verdict-detail").textContent = s.detail;
    const badge = document.getElementById("wasm-verdict-badge");
    badge.textContent = s.ok ? "ACCEPTED" : "REJECTED";
    badge.className = s.ok ? "badge-ok" : "badge-reject";
  }
  document.getElementById("btn-wasm-good")?.addEventListener("click", () => renderWasmSample("good"));
  document.getElementById("btn-wasm-float")?.addEventListener("click", () => renderWasmSample("float"));
  document.getElementById("btn-wasm-unbounded")?.addEventListener("click", () => renderWasmSample("unbounded"));
  renderWasmSample("good");

  // WIT Viewer (synced with Fortitude v0.1.1)
  const witSpecs = {
    contract: `package fort:contract@0.1.0;

/// Fortitude (FORT) deterministic integer-only smart contract world.
world contract {
    import solid:chain-state/kv@0.1.0;
    import solid:crypto-pq/primitives@0.1.0;
    import solid:chain-ctx/context@0.1.0;

    export execute: func(payload: list<u8>) -> result<list<u8>, string>;
}`,
    ctx: `package solid:chain-ctx@0.1.0;

/// Privacy-preserving consensus context — never exposes user addresses.
interface context {
    block-height: func() -> u64;
    block-timestamp: func() -> u64;
    caller-tag: func() -> list<u8>;
    contract-address: func() -> list<u8>;
    attached-value-commitment: func() -> list<u8>;
    disclosed-value-le: func() -> option<list<u8>>;
    gas-remaining: func() -> u64;

    /// Host-enforced, deterministic FIPS 203, balance-checked shielded payout (v0.1.1).
    emit-shielded-output: func(
        recipient-ek: list<u8>,
        spend-pk: list<u8>,
        value-le: list<u8>,
        memo: list<u8>,
    ) -> result<list<u8>, string>;
}`,
    state: `package solid:chain-state@0.1.0;

/// Transactional Merkleized KV storage scoped per contract address
/// with runtime AccessScope enforcement during parallel waves.
interface kv {
    get: func(key: list<u8>) -> option<list<u8>>;
    set: func(key: list<u8>, value: list<u8>);
    delete: func(key: list<u8>);
}`,
    pq: `package solid:crypto-pq@0.1.0;

/// Host-accelerated, size-capped, fuel-metered NIST Post-Quantum primitives.
interface primitives {
    sha3256: func(data: list<u8>) -> list<u8>;
    blake3: func(data: list<u8>) -> list<u8>;
    mldsa65-verify: func(pubkey: list<u8>, msg: list<u8>, sig: list<u8>) -> bool;
    mldsa87-verify: func(pubkey: list<u8>, msg: list<u8>, sig: list<u8>) -> bool;
    slh-dsa-verify: func(pubkey: list<u8>, msg: list<u8>, sig: list<u8>) -> bool;
    verify-note-commitment: func(
        commitment: list<u8>,
        value-le: list<u8>,
        stealth-pk-hash: list<u8>,
        asset-id: list<u8>,
        blinding: list<u8>,
    ) -> bool;
}`,
  };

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
    el.textContent = witSpecs[key];
    const url = witFiles[key];
    if (url && typeof fetch === "function") {
      fetch(url, { credentials: "omit", redirect: "error" })
        .then((r) => (r.ok ? r.text() : null))
        .then((text) => {
          if (text) {
            witCache[key] = text;
            const active = document.querySelector(".wit-pill.active");
            if (active && active.dataset.wit === key) el.textContent = text;
          }
        })
        .catch(() => {});
    }
  }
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

  // Live Testnet Faucet & Network Identity Verification (rpc.testnet.fortitude.grexie.com, Chain 4314 V8 KoalaBear Shielded-Only)
  const TESTNET_RPC = "https://rpc.testnet.fortitude.grexie.com";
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
  let pending;
  function clearCode() {
    pending = undefined;
    step.hidden = true;
    gistField.value = "";
    code.textContent = "";
    faucetBtnEl.textContent = "Get verification code";
    targetField.placeholder = assetField.value === "FORT_SHIELDED" ? "forts1:… shielded payment address" : "64-character tag32";
  }
  for (const el of [assetField, targetField]) el.addEventListener("input", clearCode);
  document.getElementById("faucet-reset").addEventListener("click", clearCode);
  document.getElementById("faucet-copy").addEventListener("click", async () => {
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
    if (native ? !/^forts1:[A-Za-z0-9_-]{1622}$/.test(target) :
        asset !== "FRC20" || !/^[0-9a-fA-F]{64}$/.test(target)) {
      faucetOutEl.textContent = native ? "Enter the full forts1: shielded payment address from your wallet." :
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
        faucetOutEl.textContent = [400,403].includes(resp.status) && typeof data.error === "string" ?
          data.error.slice(0, 300) : `Faucet unavailable (HTTP ${resp.status}). Check the result before trying again.`;
        return;
      }
      if (verifying) {
        clearCode();
        if (!data.ok || data.asset !== asset ||
            data.amount !== (native ? "500000000000000000" : "10000000000000000000") ||
            !/^(?:0x)?[a-f0-9]{64}$/i.test(data.tx_hash)) throw new Error();
        faucetOutEl.textContent = "Submitted to the testnet. Check finality in your wallet. You may delete the gist.\n" + data.tx_hash;
      } else {
        if (!/^fortitude-4314-[0-9a-f]{32}$/.test(data.code) || !/^[0-9a-f]{112}$/.test(data.claim_token) ||
            data.expires_in !== 600) throw new Error();
        pending = {asset, target, expires: Date.now() + 600000, token: data.claim_token};
        code.textContent = data.code;
        step.hidden = false;
        faucetBtnEl.textContent = "Verify and claim " + (native ? "0.5 FORT" : "10 tFRC20");
        faucetOutEl.textContent = "Code ready. Complete the claim within ten minutes in this tab.";
      }
    } catch {
      faucetOutEl.textContent = verifying ? "Claim status unknown. Check your wallet before trying again." :
        "Could not issue a verification code. No transfer requested.";
    } finally {
      assetField.disabled = targetField.disabled = gistField.disabled = reset.disabled = false;
      if (!limited) faucetBtnEl.disabled = false;
    }
  });
})();
