(() => {
  if (typeof console === "undefined") return;
  const GUARD_KEY = Symbol.for("grexie.console.sanitized");
  if (console[GUARD_KEY]) return;

  const MAX_DEPTH = 6;
  const SAFE_QUERY_PARAMS = new Set([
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
  const SENSITIVE_KEY_RE =
    /^(?:pass(?:word|wd)?|secret|token|api[-_]?key|private[-_]?key|spend[-_]?key|view[-_]?key|mnemonic|seed|cipher(?:text)?|pairing|auth(?:orization)?|cookie|set[-_]cookie|email|phone|address|wallet|recipient|owner[-_]?tag|claim[-_]?token|gist[-_]?url|ssn|credit[-_]?card|card[-_]?number)$/i;

  function redactSegment(seg) {
    if (!seg) return seg;
    let decoded = seg;
    try {
      decoded = decodeURIComponent(seg);
    } catch (_) {}
    if (/^forts[123]:[A-Za-z0-9_-]+$/i.test(decoded)) return "[redacted]";
    if (/^fort1[a-z0-9]{20,}$/i.test(decoded)) return "[redacted]";
    if (/^0x[0-9a-fA-F]{16,}$/.test(decoded)) return "[redacted]";
    if (/^[0-9a-fA-F]{64}$/.test(decoded)) return "[redacted]";
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/i.test(decoded)) {
      return "[redacted]";
    }
    if (/^(?:ph[a-z]_[A-Za-z0-9_-]{16,}|wc:.+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.test(decoded)) {
      return "[redacted]";
    }
    return seg;
  }

  function sanitizeInlineUrl(raw) {
    try {
      const u = new URL(raw);
      u.username = "";
      u.password = "";
      u.hash = "";
      const cleanPath = u.pathname
        .split("/")
        .map(redactSegment)
        .join("/");
      const kept = [];
      for (const [k, v] of u.searchParams.entries()) {
        if (SAFE_QUERY_PARAMS.has(k)) {
          kept.push(`${encodeURIComponent(k)}=${encodeURIComponent(scrubString(v))}`);
        } else {
          kept.push(`${encodeURIComponent(k)}=[redacted]`);
        }
      }
      const search = kept.length ? `?${kept.join("&")}` : "";
      return `${u.protocol}//${u.host}${cleanPath}${search}`;
    } catch (_) {
      return raw
        .replace(/((?:https?|wss?):\/\/)([^/\s@]+)@/gi, "$1[redacted]@")
        .replace(/#[^\s)]*/g, "");
    }
  }

  function scrubString(str) {
    if (typeof str !== "string" || !str) return str;
    let out = str.replace(/(?:https?|wss?):\/\/[^\s"'<>)\]]+/gi, (m) => sanitizeInlineUrl(m));
    out = out
      .replace(/forts[123]:[A-Za-z0-9_-]{16,}/g, "[redacted]")
      .replace(/\bfort1[a-z0-9]{20,}\b/gi, "[redacted]")
      .replace(/\b0x[0-9a-fA-F]{16,}\b/g, "[redacted]")
      .replace(/\b[0-9a-fA-F]{64}\b/g, "[redacted]")
      .replace(/wc:[^\s"'<>]+/g, "[redacted]")
      .replace(/\bph[a-z]_[A-Za-z0-9_-]{16,}\b/g, "[redacted]")
      .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted]")
      .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted]")
      .replace(/\b(?:\d{4}[ -]){2,3}\d{1,4}\b|\b(?:4\d{12}(?:\d{3})?|5[1-5]\d{14}|3[47]\d{13}|6(?:011|5\d{2})\d{12})\b/g, "[redacted]")
      .replace(/(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g, "[redacted]")
      .replace(/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, "[redacted]")
      .replace(/\b(?:[0-9a-fA-F]{1,4}:){3,}[0-9a-fA-F:]{1,}\b/g, "[redacted]");
    return out;
  }

  function sanitizeArg(val, depth, seen) {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") return scrubString(val);
    if (typeof val !== "object") return val;
    if (depth >= MAX_DEPTH) return "[max-depth]";
    if (seen.has(val)) return "[circular]";
    seen.add(val);

    const isErrorLike =
      val instanceof Error ||
      Object.prototype.toString.call(val) === "[object Error]" ||
      (typeof val.message === "string" && (typeof val.stack === "string" || typeof val.name === "string"));

    if (isErrorLike) {
      const cleanErr = {
        name: typeof val.name === "string" ? val.name : "Error",
        message: scrubString(String(val.message || "")),
      };
      if (typeof val.stack === "string") {
        cleanErr.stack = scrubString(val.stack);
      }
      if (val.cause !== undefined) {
        cleanErr.cause = sanitizeArg(val.cause, depth + 1, seen);
      }
      for (const k of Object.keys(val)) {
        if (k === "name" || k === "message" || k === "stack" || k === "cause") continue;
        cleanErr[k] = SENSITIVE_KEY_RE.test(k) ? "[redacted]" : sanitizeArg(val[k], depth + 1, seen);
      }
      return cleanErr;
    }

    if (Array.isArray(val)) {
      return val.map((item) => sanitizeArg(item, depth + 1, seen));
    }

    const out = {};
    for (const k of Object.keys(val)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[redacted]" : sanitizeArg(val[k], depth + 1, seen);
    }
    return out;
  }

  for (const method of ["log", "info", "debug", "warn", "error"]) {
    const orig = console[method];
    if (typeof orig !== "function") continue;
    console[method] = (...args) => {
      const seen = new WeakSet();
      const cleaned = args.map((a) => sanitizeArg(a, 0, seen));
      return orig.apply(console, cleaned);
    };
  }
  console[GUARD_KEY] = true;

  if (typeof globalThis !== "undefined") {
    globalThis.__grexieConsoleSanitizer = Object.freeze({
      sanitize: (v) => sanitizeArg(v, 0, new WeakSet()),
      redactText: scrubString,
    });
  }
})();
