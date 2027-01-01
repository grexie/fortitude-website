(() => {
  const ALLOWED_QUERY_PARAMS = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "ref",
    "network",
    "tab",
    "page",
  ]);

  const URL_KEYS = new Set([
    "$current_url",
    "$initial_current_url",
    "$session_entry_url",
    "$referrer",
    "$initial_referrer",
    "$session_entry_referrer",
    "$pathname",
    "$session_entry_pathname",
    "$prev_pageview_pathname",
    "$prev_pageview_url",
    "$prev_pageview_last_url",
    "$last_url",
    "url",
    "referrer",
    "pathname",
  ]);

  const PRESERVED_SYSTEM_KEYS = new Set([
    "$lib",
    "$lib_version",
    "$browser",
    "$browser_version",
    "$os",
    "$os_version",
    "$raw_user_agent",
    "$session_id",
    "$window_id",
    "$device_id",
    "distinct_id",
    "$insert_id",
    "$host",
    "$session_entry_host",
  ]);

  function redactPathSegment(seg) {
    if (!seg) return seg;
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch (_) {}
    if (/^forts[123]:[A-Za-z0-9_-]+$/i.test(decoded)) return "[redacted-address]";
    if (/^fort1[a-z0-9]{20,}$/i.test(decoded)) return "[redacted-address]";
    if (/^0x[0-9a-fA-F]{16,}$/.test(decoded)) return "[redacted-hex]";
    if (/^[0-9a-fA-F]{64}$/.test(decoded)) return "[redacted-hash]";
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/i.test(decoded)) {
      return "[redacted-uuid]";
    }
    if (/^(?:ph[a-z]_[A-Za-z0-9_-]{20,}|wc:.+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.test(decoded)) {
      return "[redacted]";
    }
    return seg;
  }

  function scrubText(str) {
    if (typeof str !== "string" || !str) return str;
    return str
      .replace(/forts[123]:[A-Za-z0-9_-]{20,}/g, "[redacted-address]")
      .replace(/\bfort1[a-z0-9]{20,}\b/gi, "[redacted-address]")
      .replace(/\b0x[0-9a-fA-F]{32,}\b/g, "[redacted-hex]")
      .replace(/wc:[^\s"'<>]+/g, "[redacted-wc]")
      .replace(/\bph[a-z]_[A-Za-z0-9_-]{20,}\b/g, "[redacted-token]")
      .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[redacted-jwt]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[redacted-ip]")
      .replace(/\b(?:[0-9a-fA-F]{1,4}:){3,}[0-9a-fA-F:]{1,}\b/g, "[redacted-ip]");
  }

  function sanitizePathAndQuery(rawPath, rawSearch) {
    const cleanPath = String(rawPath || "/")
      .split("/")
      .map(redactPathSegment)
      .join("/");
    if (!rawSearch) return cleanPath;
    const kept = [];
    const params = new URLSearchParams(rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch);
    for (const [k, v] of params.entries()) {
      if (ALLOWED_QUERY_PARAMS.has(k)) {
        kept.push(`${encodeURIComponent(k)}=${encodeURIComponent(scrubText(v))}`);
      }
    }
    return kept.length ? `${cleanPath}?${kept.join("&")}` : cleanPath;
  }

  function sanitizeUrlString(raw) {
    if (typeof raw !== "string" || !raw) return raw;
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const u = new URL(trimmed);
        u.hash = "";
        const pq = sanitizePathAndQuery(u.pathname, u.search);
        return `${u.origin}${pq}`;
      } catch (_) {
        return scrubText(trimmed.split("#")[0].split("?")[0]);
      }
    }
    if (trimmed.startsWith("/")) {
      const noHash = trimmed.split("#")[0];
      const qIdx = noHash.indexOf("?");
      const p = qIdx >= 0 ? noHash.slice(0, qIdx) : noHash;
      const q = qIdx >= 0 ? noHash.slice(qIdx) : "";
      return sanitizePathAndQuery(p, q);
    }
    return scrubText(trimmed);
  }

  let configuredProjectToken = "";

  function sanitizeValue(val, key, seen) {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") {
      if (key && URL_KEYS.has(key)) return scrubText(sanitizeUrlString(val));
      if (/^https?:\/\//i.test(val) || val.startsWith("/")) {
        return scrubText(sanitizeUrlString(val));
      }
      return scrubText(val);
    }
    if (typeof val !== "object") return val;
    if (seen.has(val)) return undefined;
    seen.add(val);
    if (Array.isArray(val)) {
      return val.map((item) => sanitizeValue(item, key, seen));
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (key === "properties" && k === "token" && typeof v === "string" && configuredProjectToken && v === configuredProjectToken) {
        out[k] = v;
        continue;
      }
      if (key === "properties" && PRESERVED_SYSTEM_KEYS.has(k) && typeof v === "string") {
        out[k] = v;
        continue;
      }
      if (key === "$elements" && (k === "$el_text" || k === "text" || k.startsWith("attr__"))) {
        continue;
      }
      if ((key === "$set" || key === "$set_once") && /^\$?(?:email|name|phone|address|wallet|spend_pk)$/i.test(k)) {
        continue;
      }
      out[k] = sanitizeValue(v, k, seen);
    }
    return out;
  }

  function beforeSend(event) {
    if (!event || typeof event !== "object") return event;
    const seen = new WeakSet();
    const cleaned = { ...event };
    if (cleaned.properties && typeof cleaned.properties === "object") {
      cleaned.properties = sanitizeValue(cleaned.properties, "properties", seen);
    }
    if (cleaned.$set && typeof cleaned.$set === "object") {
      cleaned.$set = sanitizeValue(cleaned.$set, "$set", seen);
    }
    if (cleaned.$set_once && typeof cleaned.$set_once === "object") {
      cleaned.$set_once = sanitizeValue(cleaned.$set_once, "$set_once", seen);
    }
    return cleaned;
  }

  function redactSensitiveText(text) {
    return typeof text === "string" ? scrubText(text) : text;
  }

  function sanitizeReplayAttribute(name, value) {
    if (value === null || value === undefined) return value;
    const str = String(value);
    const attr = String(name || "");
    if (/^(?:href|src|action|formaction)$/i.test(attr)) {
      return sanitizeUrlString(str);
    }
    if (/(?:secret|token|key|auth|pass|wallet|address|email|phone|qr|signature|sig|mnemonic|seed|cipher|pii)/i.test(attr)) {
      return "[redacted]";
    }
    return scrubText(str);
  }

  function sanitizeCapturedNetworkRequest(data) {
    if (!data || typeof data !== "object") return data;
    const out = { ...data };
    delete out.requestHeaders;
    delete out.responseHeaders;
    delete out.requestBody;
    delete out.responseBody;
    for (const urlField of ["name", "url", "initiator", "documentURL"]) {
      if (typeof out[urlField] === "string") {
        out[urlField] = sanitizeUrlString(out[urlField]);
      }
    }
    return out;
  }

  let analyticsConfigured = false;
  let posthogReady = false;
  let pendingReplayOptIn = false;
  const pendingEvents = [];
  const pendingSuperProps = [];
  let lastSupportOpenAt = 0;

  const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  const UTM_STORAGE_KEY = "fort_utm_params_v1";

  function readStoredUtms() {
    const out = {};
    try {
      const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(UTM_STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          for (const k of UTM_KEYS) {
            if (typeof parsed[k] === "string" && parsed[k].trim()) {
              out[k] = scrubText(parsed[k].trim()).slice(0, 128);
            }
          }
        }
      }
    } catch (_) {}
    try {
      const search = typeof window !== "undefined" && window.location ? window.location.search : "";
      if (search) {
        const params = new URLSearchParams(search);
        let changed = false;
        for (const k of UTM_KEYS) {
          const val = params.get(k);
          if (val && val.trim()) {
            out[k] = scrubText(val.trim()).slice(0, 128);
            changed = true;
          }
        }
        if (changed && typeof sessionStorage !== "undefined") {
          sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(out));
        }
      }
    } catch (_) {}
    return out;
  }

  function registerSuperProperties(props) {
    if (!props || typeof props !== "object") return;
    const clean = {};
    let hasAny = false;
    for (const [k, v] of Object.entries(props)) {
      if (typeof v === "string" && v.trim()) {
        clean[k] = scrubText(v.trim()).slice(0, 128);
        hasAny = true;
      }
    }
    if (!hasAny) return;
    const ph = typeof window !== "undefined" ? window.posthog : undefined;
    if (posthogReady && ph && typeof ph.register === "function") {
      try {
        ph.register(clean);
      } catch (_) {}
      return;
    }
    if (pendingSuperProps.length < 10) {
      pendingSuperProps.push(clean);
    }
  }

  function captureCustomEvent(eventName, properties, options) {
    if (!analyticsConfigured) return;
    const ph = typeof window !== "undefined" ? window.posthog : undefined;
    if (posthogReady && ph && typeof ph.capture === "function") {
      try {
        if (options) {
          ph.capture(eventName, properties || {}, options);
        } else {
          ph.capture(eventName, properties || {});
        }
      } catch (_) {}
      return;
    }
    if (pendingEvents.length < 40) {
      pendingEvents.push([eventName, properties || {}, options]);
    }
  }

  function captureSupportChatOpen(extraProps) {
    const now = Date.now();
    if (now - lastSupportOpenAt < 500) return;
    lastSupportOpenAt = now;
    const props = extraProps && typeof extraProps === "object" ? { ...extraProps } : {};
    try {
      const path =
        typeof window !== "undefined" && window.location && window.location.pathname
          ? window.location.pathname
          : "";
      if (!props.page && /^\/quickstart(?:\/|$)/i.test(path)) {
        props.page = "quickstart";
      }
    } catch (_) {}
    captureCustomEvent("support_chat_open", props);
  }

  function classifyOutboundTarget(rawHref) {
    if (typeof rawHref !== "string") return null;
    const trimmed = rawHref.trim();
    if (!trimmed || trimmed.startsWith("#") || /^(?:javascript|mailto|tel):/i.test(trimmed)) {
      return null;
    }
    const baseHref =
      typeof window !== "undefined" && window.location && window.location.href
        ? window.location.href
        : "https://fortitude.grexie.com/";
    let parsed;
    try {
      parsed = new URL(trimmed, baseHref);
    } catch (_) {
      return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = (parsed.hostname || "").toLowerCase();
    const currentHost =
      typeof window !== "undefined" && window.location && window.location.hostname
        ? window.location.hostname.toLowerCase()
        : "";
    if (host === "fortscan.grexie.com") return "fortscan";
    if (host === "honeypot.grexie.com") return "honeypot";
    if (host === "grants.fortitude.grexie.com") return "grants";
    if (host === "vesting.fortitude.grexie.com" && currentHost !== host) return "vesting";
    if (host === "github.com" || host === "gist.github.com" || host.endsWith(".github.com")) {
      return "github";
    }
    if (
      (host === "fortitude.grexie.com" || (currentHost && host === currentHost)) &&
      /^\/engineering\/faucet(?:\/|$)/i.test(parsed.pathname || "")
    ) {
      const currentPath =
        typeof window !== "undefined" && window.location && window.location.pathname
          ? window.location.pathname
          : "";
      if (!/^\/engineering\/faucet(?:\/|$)/i.test(currentPath)) {
        return "faucet";
      }
    }
    return null;
  }

  function isReplayDisabled() {
    try {
      if (
        typeof window !== "undefined" &&
        window.location &&
        typeof window.location.hostname === "string" &&
        window.location.hostname.toLowerCase().startsWith("vesting.")
      ) {
        return true;
      }
    } catch (_) {}
    try {
      if (
        typeof document !== "undefined" &&
        typeof document.querySelector === "function" &&
        document.querySelector('meta[name="posthog-disable-replay"][content="true"]')
      ) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  const replayDisabled = isReplayDisabled();

  function applyOptIn(ph) {
    if (replayDisabled) return;
    if (typeof ph.set_config === "function") {
      ph.set_config({ enable_recording_console_log: false });
    }
    if (typeof ph.startSessionRecording === "function") {
      ph.startSessionRecording({
        sampling: true,
        linked_flag: true,
        url_trigger: true,
        event_trigger: true,
      });
    }
  }

  const supportReplayBridge = Object.freeze({
    optInSessionReplay() {
      if (replayDisabled || !analyticsConfigured) {
        return { supported: false, active: false, sessionId: null, replayUrl: null };
      }
      pendingReplayOptIn = true;
      const ph = typeof window !== "undefined" ? window.posthog : undefined;
      if (!posthogReady || !ph || typeof ph.startSessionRecording !== "function") {
        return { supported: true, active: true, sessionId: null, replayUrl: null };
      }
      applyOptIn(ph);
      const active =
        typeof ph.sessionRecordingStarted === "function" ? Boolean(ph.sessionRecordingStarted()) : true;
      const sessionId =
        typeof ph.get_session_id === "function" ? (ph.get_session_id() ?? null) : null;
      const replayUrl =
        typeof ph.get_session_replay_url === "function"
          ? (ph.get_session_replay_url({ withTimestamp: false }) ?? null)
          : null;
      return { supported: true, active, sessionId, replayUrl };
    },
    optOutSessionReplay() {
      pendingReplayOptIn = false;
      const ph = typeof window !== "undefined" ? window.posthog : undefined;
      if (ph && typeof ph.set_config === "function") {
        ph.set_config({ enable_recording_console_log: false });
      }
      if (ph && typeof ph.stopSessionRecording === "function") {
        ph.stopSessionRecording();
      }
    },
    isSessionReplayActive() {
      if (replayDisabled || !analyticsConfigured) return false;
      const ph = typeof window !== "undefined" ? window.posthog : undefined;
      if (ph && typeof ph.sessionRecordingStarted === "function" && ph.sessionRecordingStarted()) {
        return true;
      }
      return pendingReplayOptIn;
    },
    getSessionId() {
      const ph = typeof window !== "undefined" ? window.posthog : undefined;
      return !replayDisabled && analyticsConfigured && posthogReady && ph && typeof ph.get_session_id === "function"
        ? (ph.get_session_id() ?? null)
        : null;
    },
    getReplayUrl() {
      const ph = typeof window !== "undefined" ? window.posthog : undefined;
      if (replayDisabled || !analyticsConfigured || !posthogReady || !ph) return null;
      if (typeof ph.get_session_replay_url === "function") {
        const url = ph.get_session_replay_url({ withTimestamp: true });
        if (url && /^https:\/\//i.test(url)) return url;
      }
      const sid = typeof ph.get_session_id === "function" ? ph.get_session_id() : null;
      return sid ? `posthog-session:${sid}` : null;
    },
  });

  const fortAnalyticsBridge = Object.freeze({
    capture(eventName, properties, options) {
      if (typeof eventName !== "string" || !eventName.trim()) return;
      captureCustomEvent(eventName.trim(), properties || {}, options);
    },
    getUtms() {
      return readStoredUtms();
    },
    registerUtms(extra) {
      const merged = { ...readStoredUtms(), ...(extra && typeof extra === "object" ? extra : {}) };
      registerSuperProperties(merged);
      return merged;
    },
  });

  if (typeof window !== "undefined") {
    if (!replayDisabled) {
      window.__grexieSupportReplay = supportReplayBridge;
    }
    window.__fortAnalytics = fortAnalyticsBridge;
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      if (!window.__fortPosthogSupportWired) {
        window.__fortPosthogSupportWired = true;
        document.addEventListener("click", (event) => {
          const trigger =
            event.target && typeof event.target.closest === "function"
              ? event.target.closest('[data-grexie-support-action="new-chat"]')
              : null;
          if (!trigger) return;
          if (typeof event.preventDefault === "function") event.preventDefault();
          const supportPage =
            typeof trigger.getAttribute === "function" ? trigger.getAttribute("data-support-page") : null;
          captureSupportChatOpen(supportPage ? { page: supportPage } : {});
          if (event.__grexieSupportHandled) return;
          event.__grexieSupportHandled = true;
          const api = window.GrexieSupport;
          if (api && typeof api.openNewChat === "function") {
            api.openNewChat();
          } else if (api && typeof api.newChat === "function") {
            api.newChat();
          } else if (typeof window.open === "function") {
            window.open("https://hello.grexie.com", "_blank", "noopener,noreferrer");
          }
        });
      }
      if (!window.__fortOutboundClickWired) {
        window.__fortOutboundClickWired = true;
        document.addEventListener("click", (event) => {
          const anchor =
            event.target && typeof event.target.closest === "function"
              ? event.target.closest("a[href]")
              : null;
          if (anchor && typeof anchor.getAttribute === "function") {
            const target = classifyOutboundTarget(anchor.getAttribute("href"));
            if (target) {
              captureCustomEvent("outbound_click", { target }, { transport: "sendBeacon" });
            }
          }
        });
      }
    }
    if (typeof window.addEventListener === "function" && !window.__fortSupportOpenWired) {
      window.__fortSupportOpenWired = true;
      window.addEventListener("grexie-support:open", () => {
        captureSupportChatOpen({});
      });
    }
  }

  if (typeof document === "undefined") return;
  if (replayDisabled) return;
  const tokenMeta = document.querySelector('meta[name="posthog-token"]');
  const hostMeta = document.querySelector('meta[name="posthog-host"]');
  const uiHostMeta = document.querySelector('meta[name="posthog-ui-host"]');
  const token = tokenMeta ? (tokenMeta.getAttribute("content") || "").trim() : "";
  const posthogHost = hostMeta ? (hostMeta.getAttribute("content") || "").trim().replace(/\/+$/, "") : "";
  const rawUiHost = uiHostMeta ? (uiHostMeta.getAttribute("content") || "").trim().replace(/\/+$/, "") : "";
  if (!token || !posthogHost) return;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(token)) return;
  if (!/^https:\/\/[^\s"'<>]+$/.test(posthogHost)) return;
  const posthogUiHost = /^https:\/\/[^\s"'<>]+$/.test(rawUiHost) ? rawUiHost : "";
  if (typeof window !== "undefined" && window.__fortPosthogLoaded) return;
  if (typeof window !== "undefined") window.__fortPosthogLoaded = true;
  configuredProjectToken = token;
  analyticsConfigured = true;

  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = `${posthogHost}/static/array.js`;
  script.addEventListener("load", () => {
    if (window.posthog && typeof window.posthog.init === "function") {
      const cfg = {
        api_host: posthogHost,
        defaults: "2026-08-30",
        disable_session_recording: true,
        disable_external_dependency_loading: true,
        disable_surveys: true,
        enable_recording_console_log: false,
        capture_performance: { web_vitals: true },
        person_profiles: "identified_only",
        mask_all_text: true,
        mask_all_element_attributes: true,
        mask_personal_data_properties: true,
        before_send: beforeSend,
        session_recording: {
          maskAllInputs: true,
          blockSelector: '.ph-no-capture, [data-ph-no-capture], [data-pii], input[type="file"], canvas[data-qr], [data-qr]',
          maskTextSelector: "*",
          recordConsoleLogs: false,
          recordHeaders: false,
          recordBody: false,
          recordCrossOriginIframes: false,
          maskCapturedNetworkRequestFn: (data) => sanitizeCapturedNetworkRequest(data),
          maskTextFn: (text) => redactSensitiveText(text),
          maskAttributeFn: (name, value) => sanitizeReplayAttribute(name, value),
        },
      };
      if (posthogUiHost) {
        cfg.ui_host = posthogUiHost;
      }
      window.posthog.init(token, cfg);
      posthogReady = true;
      const landingUtms = readStoredUtms();
      if (Object.keys(landingUtms).length > 0 && typeof window.posthog.register === "function") {
        try {
          window.posthog.register(landingUtms);
        } catch (_) {}
      }
      while (pendingSuperProps.length > 0) {
        registerSuperProperties(pendingSuperProps.shift());
      }
      while (pendingEvents.length > 0) {
        const [evName, evProps, evOpts] = pendingEvents.shift();
        captureCustomEvent(evName, evProps, evOpts);
      }
      if (pendingReplayOptIn) {
        applyOptIn(window.posthog);
      }
    }
  });
  (document.head || document.documentElement).appendChild(script);
})();
