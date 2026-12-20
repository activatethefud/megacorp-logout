import { compilePatterns } from "./patterns.js";
import { isValidHostSuffix, normalizeHost } from "./hosts.js";

const KINDS = new Set(["auth", "tracker", "functional"]);
const SCOPES = new Set(["provider", "anyHost"]);
const PRESETS = new Set(["core", "extended", "optional"]);
const PROVIDER_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const RULE_ID_RE = /^[a-z0-9][a-z0-9.-]*$/;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validateHostList(value, label, errors, { required }) {
  if (value === undefined && !required) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${label} must be a non-empty array of host suffixes`);
    return [];
  }
  const out = [];
  for (const raw of value) {
    const host = normalizeHost(raw);
    if (!isValidHostSuffix(host)) {
      errors.push(`${label} has invalid host suffix: ${JSON.stringify(raw)}`);
      continue;
    }
    out.push(host);
  }
  return [...new Set(out)];
}

function validateRule(raw, providerId, seenRuleIds) {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errors: [`${providerId}: rule must be an object`] };
  }
  const label = `${providerId}:${raw.id ?? "?"}`;
  if (!isNonEmptyString(raw.id) || !RULE_ID_RE.test(raw.id)) {
    errors.push(`${label}: invalid rule id`);
  } else if (seenRuleIds.has(raw.id)) {
    errors.push(`${label}: duplicate rule id`);
  }
  const kind = raw.kind;
  if (!KINDS.has(kind)) errors.push(`${label}: invalid kind ${JSON.stringify(kind)}`);

  const scope = raw.scope ?? "provider";
  if (!SCOPES.has(scope)) errors.push(`${label}: invalid scope ${JSON.stringify(raw.scope)}`);

  let compiled = null;
  try {
    compiled = compilePatterns(raw.names);
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
  }

  const hosts = validateHostList(raw.hosts, `${label} hosts`, errors, { required: false });
  const domains = validateHostList(raw.domains, `${label} domains`, errors, { required: false });

  if (raw.note !== undefined && typeof raw.note !== "string") {
    errors.push(`${label}: note must be a string`);
  }
  if (scope === "provider" && hosts && hosts.length === 0) {
    errors.push(`${label}: provider-scoped rule has no usable hosts`);
  }
  if (errors.length > 0) return { errors };

  return {
    errors: [],
    rule: {
      id: raw.id,
      kind,
      scope,
      names: [...raw.names],
      patterns: compiled,
      hosts,
      domains,
      note: raw.note ?? "",
    },
  };
}

/**
 * Validate a providers.json document.
 * Invalid providers are skipped (with errors recorded); valid ones are returned
 * in normalized form ready for the engine.
 */
export function validateProviders(data) {
  const errors = [];
  const providers = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { providers, errors: ["providers document must be an object"], schemaVersion: null };
  }
  if (data.schemaVersion !== 1) {
    errors.push(`unsupported schemaVersion: ${JSON.stringify(data.schemaVersion)}`);
    return { providers, errors, schemaVersion: data.schemaVersion ?? null };
  }
  if (!Array.isArray(data.providers) || data.providers.length === 0) {
    errors.push("providers must be a non-empty array");
    return { providers, errors, schemaVersion: 1 };
  }

  const seenProviderIds = new Set();
  const seenRuleIds = new Set();

  for (const raw of data.providers) {
    const pErrors = [];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      errors.push("provider entry must be an object");
      continue;
    }
    const pid = raw.id;
    const label = typeof pid === "string" && pid ? pid : "?";
    if (!isNonEmptyString(pid) || !PROVIDER_ID_RE.test(pid)) {
      pErrors.push(`${label}: invalid provider id`);
    } else if (seenProviderIds.has(pid)) {
      pErrors.push(`${label}: duplicate provider id`);
    }
    if (!isNonEmptyString(raw.name)) pErrors.push(`${label}: missing name`);
    if (!PRESETS.has(raw.preset)) pErrors.push(`${label}: invalid preset ${JSON.stringify(raw.preset)}`);
    if (typeof raw.defaultEnabled !== "boolean") pErrors.push(`${label}: defaultEnabled must be boolean`);

    const hosts = validateHostList(raw.hosts, `${label} hosts`, pErrors, { required: true });

    const rules = [];
    if (!Array.isArray(raw.cookies) || raw.cookies.length === 0) {
      pErrors.push(`${label}: cookies must be a non-empty array`);
    } else {
      for (const rawRule of raw.cookies) {
        const result = validateRule(rawRule, label, seenRuleIds);
        if (result.errors.length > 0) {
          pErrors.push(...result.errors);
        } else {
          rules.push(result.rule);
          seenRuleIds.add(result.rule.id);
        }
      }
      // Provider-scoped rules with no host override need provider hosts.
      for (const rule of rules) {
        if (rule.scope === "provider" && rule.hosts === undefined) {
          if (!hosts || hosts.length === 0) {
            pErrors.push(`${label}: rule ${rule.id} has no provider hosts to match`);
          }
        }
      }
    }

    let storage = { origins: [], localStorageKeys: [], indexedDB: false };
    if (raw.storage !== undefined) {
      if (!raw.storage || typeof raw.storage !== "object" || Array.isArray(raw.storage)) {
        pErrors.push(`${label}: storage must be an object`);
      } else {
        const origins = validateHostList(raw.storage.origins ?? [], `${label} storage.origins`, pErrors, {
          required: false,
        });
        const localStorageKeys = raw.storage.localStorageKeys ?? [];
        if (!Array.isArray(localStorageKeys) || localStorageKeys.some((k) => typeof k !== "string")) {
          pErrors.push(`${label}: storage.localStorageKeys must be a string array`);
        }
        if (raw.storage.indexedDB !== undefined && typeof raw.storage.indexedDB !== "boolean") {
          pErrors.push(`${label}: storage.indexedDB must be boolean`);
        }
        storage = {
          origins: origins ?? [],
          localStorageKeys: Array.isArray(localStorageKeys) ? localStorageKeys : [],
          indexedDB: raw.storage.indexedDB === true,
        };
      }
    }

    if (pErrors.length > 0) {
      errors.push(...pErrors);
      continue;
    }

    seenProviderIds.add(pid);
    providers.push({
      id: pid,
      name: raw.name,
      preset: raw.preset,
      defaultEnabled: raw.defaultEnabled,
      hosts,
      cookies: rules,
      storage,
    });
  }

  return { providers, errors, schemaVersion: 1 };
}
