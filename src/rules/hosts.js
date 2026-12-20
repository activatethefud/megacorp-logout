// Hostname helpers. All host matching is suffix matching on dot boundaries.

export function normalizeHost(host) {
  if (typeof host !== "string") return "";
  let h = host.trim().toLowerCase();
  if (h.startsWith(".")) h = h.slice(1);
  if (h.endsWith(".")) h = h.slice(0, -1);
  return h;
}

export function isValidHostSuffix(suffix) {
  if (typeof suffix !== "string") return false;
  if (suffix.length === 0 || suffix.length > 253) return false;
  if (suffix.startsWith(".") || suffix.endsWith(".") || suffix.includes("..")) return false;
  if (suffix !== suffix.toLowerCase()) return false;
  // At least two labels; no scheme, path, port, wildcard or whitespace.
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/.test(suffix)) {
    return false;
  }
  return true;
}

/**
 * Does `host` equal `suffix` or end with `.` + `suffix`?
 * Both inputs are normalized.
 */
export function hostMatchesSuffix(host, suffix) {
  const h = normalizeHost(host);
  const s = normalizeHost(suffix);
  if (!h || !s) return false;
  return h === s || h.endsWith(`.${s}`);
}

export function hostMatchesAny(host, suffixes) {
  if (!Array.isArray(suffixes)) return false;
  for (const suffix of suffixes) {
    if (hostMatchesSuffix(host, suffix)) return true;
  }
  return false;
}

export function hostOfUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return normalizeHost(parsed.hostname);
  } catch {
    return "";
  }
}

/** Normalize a user-entered site (URL, host, .suffix) to a host suffix. */
export function normalizeSiteInput(input) {
  let value = String(input ?? "").trim().toLowerCase();
  if (!value) return "";
  if (value.includes("://")) return hostOfUrl(value);
  value = value.replace(/^\./, "");
  if (value.includes("/")) value = value.split("/")[0];
  if (value.includes(":")) value = value.split(":")[0];
  return normalizeHost(value);
}
