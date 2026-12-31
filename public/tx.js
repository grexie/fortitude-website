(function () {
  "use strict";

  const RPC = "https://rpc.testnet-maranaia.fortitude.grexie.com";
  const form = document.getElementById("tx-form");
  const input = document.getElementById("tx-input");
  const badge = document.getElementById("tx-status-badge");
  const message = document.getElementById("tx-message");
  const details = document.getElementById("tx-details");
  const execBadge = document.getElementById("tx-exec-badge");
  const kindPill = document.getElementById("tx-kind-pill");
  const summaryList = document.getElementById("tx-summary-list");
  const cryptoList = document.getElementById("tx-crypto-list");
  const rawLinks = document.getElementById("tx-raw-links");
  const eventsCard = document.getElementById("tx-events-card");
  const eventsCount = document.getElementById("tx-events-count");
  const eventsList = document.getElementById("tx-events-list");

  function normalizeHash(raw) {
    if (!raw) return null;
    const cleaned = String(raw).trim().replace(/^0x/i, "").toLowerCase();
    return /^[0-9a-f]{64}$/.test(cleaned) ? cleaned : null;
  }

  function toHex(val) {
    if (typeof val === "string") return val.replace(/^0x/i, "").toLowerCase();
    if (Array.isArray(val)) {
      return val.map((b) => Number(b).toString(16).padStart(2, "0")).join("");
    }
    return "";
  }

  function formatFort(baseUnits) {
    if (baseUnits === null || baseUnits === undefined) return "0 FORT";
    try {
      const n = BigInt(String(baseUnits));
      const whole = n / 1000000000000000000n;
      const frac = (n % 1000000000000000000n).toString().padStart(18, "0").replace(/0+$/, "");
      return frac ? `${whole}.${frac} FORT (${n} base)` : `${whole} FORT (${n} base)`;
    } catch {
      return String(baseUnits);
    }
  }

  function addRow(listEl, label, value) {
    const li = document.createElement("li");
    li.className = "ph-no-capture";
    li.setAttribute("data-pii", "true");
    const code = document.createElement("code");
    code.textContent = label;
    const span = document.createElement("span");
    span.textContent = value;
    li.appendChild(code);
    li.appendChild(span);
    listEl.appendChild(li);
  }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function extractHashFromLocation() {
    const m = window.location.pathname.match(/^\/tx\/(?:0x)?([0-9a-fA-F]{64})\/?$/);
    if (m) return m[1].toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return normalizeHash(params.get("hash"));
  }

  async function fetchJson(url) {
    const opts = { cache: "no-store", credentials: "omit", redirect: "error" };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      opts.signal = AbortSignal.timeout(10000);
    }
    const resp = await fetch(url, opts);
    if (resp.status === 404) return { ok: false, status: 404, data: null };
    const data = await resp.json().catch(() => null);
    return { ok: resp.ok, status: resp.status, data };
  }

  async function loadTx(hash) {
    input.value = hash;
    badge.textContent = "LOADING…";
    badge.className = "badge-pending";
    message.textContent = `Querying ${RPC} for ${hash}…`;
    details.hidden = true;
    eventsCard.hidden = true;
    clearChildren(summaryList);
    clearChildren(cryptoList);
    clearChildren(rawLinks);
    clearChildren(eventsList);

    try {
      const [statusRes, txRes, rcptRes] = await Promise.all([
        fetchJson(`${RPC}/tx-status/${hash}`),
        fetchJson(`${RPC}/tx/${hash}`),
        fetchJson(`${RPC}/receipt/${hash}`),
      ]);

      if (!statusRes.ok && !txRes.ok && !rcptRes.ok) {
        badge.textContent = statusRes.status === 404 ? "NOT FOUND" : `HTTP ${statusRes.status}`;
        badge.className = "badge-reject";
        message.textContent =
          statusRes.status === 404
            ? `Transaction ${hash} was not found on Chain 4314 Testnet.`
            : `RPC query failed (HTTP ${statusRes.status}).`;
        return;
      }

      const statusData = statusRes.data || {};
      const receipt = rcptRes.data || statusData.receipt || null;
      const tx = txRes.data || null;
      const txState = String(statusData.status || (receipt ? "finalized" : "unknown"));
      const height = (receipt && receipt.block_height) || (tx && tx.block_height) || null;

      let certLabel = "Not checked";
      if (Number.isInteger(height)) {
        let certRes = await fetchJson(`${RPC}/finality/${height}`);
        let exactCert = true;
        if (!certRes.ok || !certRes.data) {
          certRes = await fetchJson(`${RPC}/finality/at/${height}`);
          exactCert = Boolean(certRes.ok && certRes.data && certRes.data.height === height);
        }
        if (certRes.ok && certRes.data) {
          const att = Array.isArray(certRes.data.attestations)
            ? certRes.data.attestations.length
            : Array.isArray(certRes.data.signatures)
            ? certRes.data.signatures.length
            : null;
          const sigTxt = att ? `${att} ML-DSA-65 validator signatures` : "ML-DSA-65 quorum";
          certLabel = exactCert
            ? `Certified (${sigTxt})`
            : `Certified via checkpoint #${certRes.data.height} (${sigTxt})`;
        } else {
          certLabel = "No certificate at height";
        }
      }

      const isFinalized = txState === "finalized";
      badge.textContent = isFinalized ? "FINALIZED (CHAIN 4314)" : txState.toUpperCase();
      badge.className = isFinalized ? "badge-ok" : "badge-pending";
      message.textContent = `Showing live Chain 4314 Testnet record for ${hash}.`;

      if (receipt) {
        const ok = Boolean(receipt.success);
        execBadge.textContent = `${ok ? "SUCCESS" : "REVERTED"}${receipt.status ? `: ${receipt.status}` : ""}`.trim();
        execBadge.className = ok ? "badge-ok" : "badge-reject";
      } else {
        execBadge.textContent = txState.toUpperCase();
        execBadge.className = "badge-pending";
      }

      addRow(summaryList, "Tx Hash", hash);
      if (height !== null) addRow(summaryList, "Block Height", `#${height}`);
      if (tx && tx.block_hash) addRow(summaryList, "Block Hash", toHex(tx.block_hash));
      if (receipt && Number.isInteger(receipt.tx_index)) {
        addRow(summaryList, "Tx Index", String(receipt.tx_index));
      }
      addRow(summaryList, "Finality Certificate", certLabel);
      if (receipt) {
        addRow(summaryList, "Fuel Consumed", Number(receipt.fuel_consumed || 0).toLocaleString("en-US"));
        addRow(summaryList, "Gas Paid", formatFort(receipt.gas_paid));
        addRow(summaryList, "Base Fee Burned", formatFort(receipt.base_fee_burned));
        addRow(summaryList, "Priority Tip", formatFort(receipt.priority_tip));
        if (receipt.deployed_contract) {
          addRow(summaryList, "Deployed Contract", String(receipt.deployed_contract));
        }
        if (!receipt.success && receipt.status) {
          addRow(summaryList, "Revert / Error Status", String(receipt.status));
        }
        if (receipt.output) {
          const outHex = toHex(receipt.output);
          if (outHex) addRow(summaryList, "Return Output", `0x${outHex}`);
        }
      }

      const txLink = document.createElement("a");
      txLink.href = `${RPC}/tx/${hash}`;
      txLink.target = "_blank";
      txLink.rel = "noopener noreferrer";
      txLink.className = "meta-link";
      txLink.textContent = "Raw /tx JSON";
      const sep = document.createTextNode(", ");
      const rcptLink = document.createElement("a");
      rcptLink.href = `${RPC}/receipt/${hash}`;
      rcptLink.target = "_blank";
      rcptLink.rel = "noopener noreferrer";
      rcptLink.className = "meta-link";
      rcptLink.textContent = "Raw /receipt JSON";
      rawLinks.appendChild(txLink);
      rawLinks.appendChild(sep);
      rawLinks.appendChild(rcptLink);

      const shielded = tx && tx.body && tx.body.kind && tx.body.kind.Shielded;
      if (shielded) {
        const isDeploy = Boolean(shielded.deploy_salt);
        const target = shielded.target_contract ? String(shielded.target_contract) : null;
        kindPill.textContent = isDeploy
          ? "Shielded Contract Deploy"
          : target && !/^fort1q{50,}/.test(target)
          ? "Shielded Contract Call"
          : "Shielded Native Transfer";
        addRow(cryptoList, "Chain ID", String(tx.body.chain_id || 4314));
        if (target) addRow(cryptoList, "Target Contract", target);
        if (shielded.anchor_root) addRow(cryptoList, "Note Tree Anchor", toHex(shielded.anchor_root));
        if (Array.isArray(shielded.nullifiers)) {
          shielded.nullifiers.forEach((nf, i) => addRow(cryptoList, `Nullifier #${i}`, toHex(nf)));
        }
        if (Array.isArray(shielded.output_commitments)) {
          shielded.output_commitments.forEach((cm, i) => addRow(cryptoList, `Note Commitment #${i}`, toHex(cm)));
        }
        if (shielded.deploy_salt) addRow(cryptoList, "Deploy Salt", toHex(shielded.deploy_salt));
        if (Array.isArray(shielded.encrypted_notes)) {
          const algs = [...new Set(shielded.encrypted_notes.map((n) => {
            const raw = n && n.kem_alg;
            if (raw === 2 || raw === "MlKem1024" || raw === "ML-KEM-1024") return "ML-KEM-1024";
            if (raw === 1 || raw === "MlKem768" || raw === "ML-KEM-768") return "ML-KEM-768";
            if (raw !== undefined && raw !== null) return `KEM(${String(raw)})`;
            const ctLen = Array.isArray(n && n.kem_ciphertext) ? n.kem_ciphertext.length : 0;
            return ctLen === 1568 ? "ML-KEM-1024" : ctLen === 1088 ? "ML-KEM-768" : "ML-KEM-1024";
          }))];
          const algLabel = algs.length > 0 ? algs.join(" / ") : "ML-KEM-1024";
          addRow(cryptoList, "Encrypted Outputs", `${shielded.encrypted_notes.length} ${algLabel} shielded notes`);
        }
        if (shielded.payload) {
          const payloadBytes = Array.isArray(shielded.payload)
            ? shielded.payload.length
            : typeof shielded.payload === "string"
            ? toHex(shielded.payload).length / 2
            : 0;
          if (payloadBytes > 0) {
            addRow(cryptoList, "Payload Size", `${payloadBytes.toLocaleString("en-US")} bytes`);
          }
        }
      } else {
        kindPill.textContent = "Receipt Only";
        addRow(cryptoList, "Transaction Body", "Unavailable or pruned from node cache");
      }

      const events = receipt && Array.isArray(receipt.events) ? receipt.events : [];
      if (events.length > 0) {
        eventsCount.textContent = `${events.length} event${events.length === 1 ? "" : "s"}`;
        events.forEach((ev, idx) => {
          const hex = toHex(ev);
          addRow(eventsList, `Event #${idx} (${hex.length / 2} B)`, hex ? `0x${hex}` : "(empty)");
        });
        eventsCard.hidden = false;
      }

      details.hidden = false;
    } catch (err) {
      console.error("[fortitude:tx] lookup failed", {
        method: "tx_lookup",
        status: err && err.status,
        reason: err && err.message ? err.message : "rpc_unreachable",
      });
      badge.textContent = "RPC ERROR";
      badge.className = "badge-reject";
      message.textContent = `Could not reach Chain 4314 RPC: ${err && err.message ? err.message : String(err)}`;
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const h = normalizeHash(input.value);
    if (!h) {
      badge.textContent = "INVALID HASH";
      badge.className = "badge-reject";
      message.textContent = "Enter a valid 64-character hexadecimal transaction hash.";
      return;
    }
    const targetUrl = `/tx/${h}`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({ hash: h }, "", targetUrl);
    }
    loadTx(h);
  });

  window.addEventListener("popstate", () => {
    const h = extractHashFromLocation();
    if (h) loadTx(h);
  });

  const initial = extractHashFromLocation();
  if (initial) {
    loadTx(initial);
  }
})();
