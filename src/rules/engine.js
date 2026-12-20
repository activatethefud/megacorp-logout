import { normalizeHost, hostMatchesAny } from "./hosts.js";
import { matchName } from "./patterns.js";
import { validateProviders } from "./schema.js";

const CACHE_LIMIT = 1000;

/**
 * Build a rule engine from a providers document.
 * Matching is pure and synchronous once built.
 */
export function buildEngine(data) {
  const { providers, errors, schemaVersion } = validateProviders(data);
  const byId = new Map(providers.map((p) => [p.id, p]));
  const cache = new Map();

  function ruleMatchesCookie(provider, rule, host, name) {
    const pattern = matchName(name, rule.patterns);
    if (!pattern) return null;
    if (rule.scope === "anyHost") {
      if (Array.isArray(rule.domains) && rule.domains.length > 0) {
        if (!hostMatchesAny(host, rule.domains)) return null;
      }
      return pattern;
    }
    const effectiveHosts = rule.hosts ?? provider.hosts;
    if (!hostMatchesAny(host, effectiveHosts)) return null;
    return pattern;
  }

  /**
   * Find the best rule matching a cookie by its own host + name.
   * Prefers auth/tracker over functional if several match.
   * @returns {null | {providerId, providerName, ruleId, kind, scope, pattern}}
   */
  function match(cookie) {
    if (!cookie || typeof cookie.name !== "string" || typeof cookie.domain !== "string") return null;
    const host = normalizeHost(cookie.domain);
    if (!host) return null;
    const name = cookie.name;
    const cacheKey = `${host}\u0000${name}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined) return cached;

    let functionalMatch = null;
    let result = null;
    outer: for (const provider of providers) {
      for (const rule of provider.cookies) {
        const pattern = ruleMatchesCookie(provider, rule, host, name);
        if (!pattern) continue;
        const candidate = {
          providerId: provider.id,
          providerName: provider.name,
          ruleId: rule.id,
          kind: rule.kind,
          scope: rule.scope,
          pattern: pattern.source,
        };
        if (rule.kind !== "functional") {
          result = candidate;
          break outer;
        }
        if (!functionalMatch) functionalMatch = candidate;
      }
    }
    result = result ?? functionalMatch;

    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(cacheKey, result);
    return result;
  }

  /** Providers that own a given site host (for popup context). */
  function providersForHost(siteHost) {
    const host = normalizeHost(siteHost);
    if (!host) return [];
    const out = [];
    for (const provider of providers) {
      if (hostMatchesAny(host, provider.hosts)) {
        out.push({ providerId: provider.id, providerName: provider.name });
        continue;
      }
      // A provider may only target extra hosts on its rules (e.g. login hosts).
      const hasRuleHost = provider.cookies.some(
        (rule) => rule.scope === "provider" && rule.hosts && hostMatchesAny(host, rule.hosts),
      );
      if (hasRuleHost) out.push({ providerId: provider.id, providerName: provider.name });
    }
    return out;
  }

  function clearCache() {
    cache.clear();
  }

  return {
    providers,
    errors,
    schemaVersion,
    byId,
    match,
    providersForHost,
    clearCache,
    get providerCount() {
      return providers.length;
    },
  };
}
