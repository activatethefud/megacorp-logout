import { hostMatchesAny } from "./hosts.js";

export function isProviderEnabled(settings, providerId) {
  return settings?.enabledProviders?.[providerId] === true;
}

export function tempAllowRemainingMs(settings, providerId, now) {
  const expiry = settings?.allow?.tempProviders?.[providerId];
  if (typeof expiry !== "number" || !Number.isFinite(expiry)) return 0;
  return Math.max(0, expiry - now);
}

/**
 * Single source of truth for "should this matched cookie be removed?".
 *
 * @param {object} input
 * @param {{providerId: string, kind: string, ruleId: string}} input.match
 * @param {string} input.cookieDomain
 * @param {string} input.storeId
 * @param {object} input.settings normalized settings
 * @param {number} input.now epoch ms
 * @returns {{action: "remove"|"keep", reason: string, ruleId: string|null}}
 */
export function decide({ match, cookieDomain, storeId, settings, now }) {
  if (!match) return { action: "keep", reason: "no-rule", ruleId: null };

  if (settings?.killSwitch === true) {
    return { action: "keep", reason: "kill-switch", ruleId: match.ruleId };
  }
  if (!isProviderEnabled(settings, match.providerId)) {
    return { action: "keep", reason: "provider-disabled", ruleId: match.ruleId };
  }
  if (match.kind === "functional" && settings?.aggressive !== true) {
    return { action: "keep", reason: "functional", ruleId: match.ruleId };
  }
  if (settings?.allow?.providers?.includes(match.providerId)) {
    return { action: "keep", reason: "provider-allowed", ruleId: match.ruleId };
  }
  if (tempAllowRemainingMs(settings, match.providerId, now) > 0) {
    return { action: "keep", reason: "provider-temp-allowed", ruleId: match.ruleId };
  }
  if (hostMatchesAny(cookieDomain, settings?.allow?.sites ?? [])) {
    return { action: "keep", reason: "site-allowed", ruleId: match.ruleId };
  }
  const container = settings?.containerMode;
  if (container?.enabled === true && container.cookieStoreId && storeId === container.cookieStoreId) {
    return { action: "keep", reason: "container-allowed", ruleId: match.ruleId };
  }
  return { action: "remove", reason: "matched", ruleId: match.ruleId };
}
