import { normalizeHost, normalizeSiteInput, isValidHostSuffix } from "./hosts.js";

export const SETTINGS_KEY = "settings";
export const LOG_KEY = "log";
export const COUNTERS_KEY = "counters";

export const SWEEP_MIN_MINUTES = 1;
export const SWEEP_MAX_MINUTES = 60;

export function defaultEnabledMap(providers) {
  const map = {};
  for (const provider of providers) {
    map[provider.id] = provider.defaultEnabled === true;
  }
  return map;
}

export function defaultSettings(providers) {
  return {
    killSwitch: false,
    aggressive: false,
    sweepIntervalMinutes: 5,
    onboarded: false,
    enabledProviders: defaultEnabledMap(providers),
    allow: {
      providers: [],
      sites: [],
      tempProviders: {},
    },
    containerMode: {
      enabled: false,
      cookieStoreId: null,
    },
  };
}

/**
 * Normalize/repair persisted settings against the current provider list.
 */
export function normalizeSettings(saved, providers, now = Date.now()) {
  const defaults = defaultSettings(providers);
  const input = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const knownProviderIds = new Set(providers.map((p) => p.id));

  const enabledProviders = {};
  for (const provider of providers) {
    const value = input.enabledProviders?.[provider.id];
    enabledProviders[provider.id] = typeof value === "boolean" ? value : provider.defaultEnabled === true;
  }

  let interval = Number(input.sweepIntervalMinutes);
  if (!Number.isFinite(interval)) interval = defaults.sweepIntervalMinutes;
  interval = Math.round(interval);
  interval = Math.min(SWEEP_MAX_MINUTES, Math.max(SWEEP_MIN_MINUTES, interval));

  const allow = input.allow && typeof input.allow === "object" ? input.allow : {};
  const allowedProviders = Array.isArray(allow.providers)
    ? [...new Set(allow.providers.filter((id) => knownProviderIds.has(id)))]
    : [];

  const sites = [];
  if (Array.isArray(allow.sites)) {
    for (const raw of allow.sites) {
      const site = normalizeSiteInput(raw);
      if (isValidHostSuffix(site) && !sites.includes(site)) sites.push(site);
    }
  }

  const tempProviders = {};
  if (allow.tempProviders && typeof allow.tempProviders === "object") {
    for (const [id, expiry] of Object.entries(allow.tempProviders)) {
      if (!knownProviderIds.has(id)) continue;
      if (typeof expiry === "number" && Number.isFinite(expiry) && expiry > now) {
        tempProviders[id] = expiry;
      }
    }
  }

  const container = input.containerMode && typeof input.containerMode === "object" ? input.containerMode : {};
  const cookieStoreId =
    typeof container.cookieStoreId === "string" && container.cookieStoreId.length > 0
      ? container.cookieStoreId
      : null;

  return {
    killSwitch: input.killSwitch === true,
    aggressive: input.aggressive === true,
    sweepIntervalMinutes: interval,
    onboarded: input.onboarded === true,
    enabledProviders,
    allow: {
      providers: allowedProviders,
      sites,
      tempProviders,
    },
    containerMode: {
      enabled: container.enabled === true && cookieStoreId !== null,
      cookieStoreId,
    },
  };
}

/** Apply a provider-id → boolean map, preserving the rest of settings. */
export function withEnabledProviders(settings, map, providers, now = Date.now()) {
  const merged = { ...settings, enabledProviders: { ...settings.enabledProviders, ...map } };
  return normalizeSettings(merged, providers, now);
}

export function hostAllowedBySiteList(host, sites) {
  const h = normalizeHost(host);
  if (!h || !Array.isArray(sites)) return false;
  for (const site of sites) {
    if (h === site || h.endsWith(`.${site}`)) return true;
  }
  return false;
}
