import { normalizeHost } from "./hosts.js";

/**
 * Build the exact cookies.remove() details for a matched cookie, preserving
 * partition identity (firstPartyDomain/partitionKey) and store (container).
 */
export function cookieToRemoveDetails(cookie) {
  if (!cookie || typeof cookie.name !== "string" || typeof cookie.domain !== "string") {
    throw new Error("cookieToRemoveDetails: invalid cookie");
  }
  const host = normalizeHost(cookie.domain);
  if (!host) throw new Error("cookieToRemoveDetails: empty host");
  const scheme = cookie.secure ? "https" : "http";
  const rawPath = typeof cookie.path === "string" && cookie.path.length > 0 ? cookie.path : "/";
  const path = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const hostPart = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;

  const details = {
    url: `${scheme}://${hostPart}${path}`,
    name: cookie.name,
    firstPartyDomain: cookie.firstPartyDomain ?? "",
  };
  if (typeof cookie.storeId === "string" && cookie.storeId.length > 0) {
    details.storeId = cookie.storeId;
  }
  if (cookie.partitionKey !== undefined && cookie.partitionKey !== null) {
    details.partitionKey = cookie.partitionKey;
  }
  return details;
}

/**
 * Identity key used for queue dedupe and fight counters.
 */
export function cookieIdentityKey(cookie) {
  return [
    normalizeHost(cookie.domain),
    cookie.name,
    cookie.storeId ?? "default",
    cookie.firstPartyDomain ?? "",
    cookie.partitionKey ? JSON.stringify(cookie.partitionKey) : "",
  ].join("|");
}
