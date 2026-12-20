import { buildEngine } from "../rules/engine.js";
import { decide, isProviderEnabled, tempAllowRemainingMs } from "../rules/decision.js";
import { cookieToRemoveDetails, cookieIdentityKey } from "../rules/identity.js";
import { appendLogEntry, pruneLog, makeLogEntry, LOG_CAP_DEFAULT } from "../rules/log.js";
import {
  normalizeSettings,
  SETTINGS_KEY,
  LOG_KEY,
  COUNTERS_KEY,
} from "../rules/settings.js";
import { createActionQueue } from "../rules/queue.js";
import {
  hostMatchesSuffix,
  hostOfUrl,
  isValidHostSuffix,
  normalizeHost,
  normalizeSiteInput,
} from "../rules/hosts.js";
import {
  loadProviderDatabase,
  readLocal,
  writeLocal,
  readSession,
  writeSession,
} from "./store.js";

const ALARM_NAME = "megacorp-logout-sweep";
const FIGHT_WINDOW_MS = 60_000;
const FIGHT_THRESHOLD = 5;
const TEMP_ALLOW_DEFAULT_MINUTES = 15;
const EMPTY_COUNTERS = () => ({ since: Date.now(), total: 0, byProvider: {}, byHost: {} });

function newCounters(previous) {
  if (
    previous &&
    typeof previous === "object" &&
    typeof previous.since === "number" &&
    typeof previous.total === "number" &&
    previous.byProvider &&
    typeof previous.byProvider === "object" &&
    previous.byHost &&
    typeof previous.byHost === "object"
  ) {
    return previous;
  }
  return EMPTY_COUNTERS();
}

export function createCore(api) {
  const state = {
    engine: null,
    settings: null,
    log: [],
    logSeq: 0,
    logFlushTimer: null,
    counters: EMPTY_COUNTERS(),
    countersFlushTimer: null,
    fighting: new Map(), // identityKey -> {times: number[], logged: boolean}
    sweepRunning: null,
    alarmPeriod: null,
    ready: null,
  };

  // ---------------------------------------------------------------- helpers

  function providerList() {
    return state.engine?.providers ?? [];
  }

  function now() {
    return Date.now();
  }

  function broadcast() {
    try {
      const result = api.runtime.sendMessage({ type: "stateChanged" });
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch {
      // no receivers is normal
    }
  }

  function scheduleLogFlush() {
    if (state.logFlushTimer !== null) return;
    state.logFlushTimer = setTimeout(() => {
      state.logFlushTimer = null;
      void flushLog();
    }, 50);
  }

  async function flushLog() {
    if (state.logFlushTimer !== null) {
      clearTimeout(state.logFlushTimer);
      state.logFlushTimer = null;
    }
    state.log = pruneLog(state.log, LOG_CAP_DEFAULT);
    await writeLocal(api, { [LOG_KEY]: state.log });
  }

  function scheduleCountersFlush() {
    if (state.countersFlushTimer !== null) return;
    state.countersFlushTimer = setTimeout(() => {
      state.countersFlushTimer = null;
      void writeSession(api, { [COUNTERS_KEY]: state.counters });
    }, 250);
  }

  function addLog(fields) {
    const entry = makeLogEntry({
      id: `${now()}-${++state.logSeq}`,
      ts: now(),
      ...fields,
    });
    state.log = appendLogEntry(state.log, entry, LOG_CAP_DEFAULT);
    scheduleLogFlush();
    return entry;
  }

  async function saveSettings() {
    await writeLocal(api, { [SETTINGS_KEY]: state.settings });
  }

  async function updateSettings(mutator, { persist = true } = {}) {
    const current = structuredClone(state.settings);
    const next = mutator(current);
    const normalized = normalizeSettings(next, providerList(), now());
    state.settings = normalized;
    if (persist) await saveSettings();
    await armAlarm();
    await updateBadge();
    broadcast();
    return normalized;
  }

  async function armAlarm() {
    if (!api.alarms) return;
    const period = state.settings?.sweepIntervalMinutes ?? 5;
    if (state.alarmPeriod === period) return;
    try {
      await api.alarms.clear(ALARM_NAME);
      await api.alarms.create(ALARM_NAME, { periodInMinutes: period, delayInMinutes: period });
      state.alarmPeriod = period;
    } catch (err) {
      console.warn("alarm setup failed", err);
    }
  }

  async function updateBadge() {
    if (!api.action) return;
    try {
      const current = now();
      let nearest = Infinity;
      for (const expiry of Object.values(state.settings?.allow?.tempProviders ?? {})) {
        if (typeof expiry === "number" && expiry > current && expiry - current < nearest) {
          nearest = expiry - current;
        }
      }
      let text = "";
      let color = null;
      if (state.settings?.killSwitch === true) {
        text = "OFF";
        color = "#64748b";
      } else if (nearest !== Infinity) {
        const minutes = Math.max(1, Math.ceil(nearest / 60_000));
        text = `${minutes}m`;
        color = "#b45309";
      } else if (state.fighting.size > 0) {
        text = "!";
        color = "#b91c1c";
      }
      await api.action.setBadgeText({ text });
      if (color) await api.action.setBadgeBackgroundColor({ color });
    } catch (err) {
      console.warn("badge update failed", err);
    }
  }

  // ------------------------------------------------------------ cookie removal

  async function removeCookieNow(cookie) {
    let details;
    try {
      details = cookieToRemoveDetails(cookie);
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err) };
    }
    const attempts = [details];
    if (details.partitionKey !== undefined) {
      const { partitionKey, ...withoutPartition } = details;
      attempts.push(withoutPartition);
    }
    if (details.firstPartyDomain !== "") {
      attempts.push({ ...details, firstPartyDomain: "" });
      if (details.partitionKey !== undefined) {
        const { partitionKey, ...rest } = details;
        attempts.push({ ...rest, firstPartyDomain: "" });
      }
    }
    let lastError = null;
    for (const attempt of attempts) {
      try {
        await api.cookies.remove(attempt);
        return { ok: true };
      } catch (err) {
        lastError = err;
      }
    }
    return { ok: false, error: String(lastError?.message ?? lastError) };
  }

  function bumpCounters(providerId, host) {
    state.counters.total += 1;
    state.counters.byProvider[providerId] = (state.counters.byProvider[providerId] ?? 0) + 1;
    if (host) state.counters.byHost[host] = (state.counters.byHost[host] ?? 0) + 1;
    scheduleCountersFlush();
  }

  function registerFight(cookie, match) {
    if (!match || match.kind === "functional") return false;
    const key = cookieIdentityKey(cookie);
    const t = now();
    const entry = state.fighting.get(key) ?? { times: [], logged: false };
    entry.times = entry.times.filter((ts) => t - ts <= FIGHT_WINDOW_MS);
    entry.times.push(t);
    if (entry.times.length >= FIGHT_THRESHOLD && !entry.logged) {
      entry.logged = true;
      addLog({
        action: "fighting",
        providerId: match.providerId,
        ruleId: match.ruleId,
        kind: match.kind,
        host: normalizeHost(cookie.domain),
        cookieName: cookie.name,
        firstPartyDomain: cookie.firstPartyDomain ?? "",
        storeId: cookie.storeId ?? null,
        reason: "re-set threshold reached",
      });
    }
    state.fighting.set(key, entry);
    return entry.times.length >= FIGHT_THRESHOLD;
  }

  async function performRemoval(cookie, match, reason) {
    const result = await removeCookieNow(cookie);
    const host = normalizeHost(cookie.domain);
    if (result.ok) {
      addLog({
        action: "removed",
        providerId: match.providerId,
        ruleId: match.ruleId,
        kind: match.kind,
        host,
        cookieName: cookie.name,
        firstPartyDomain: cookie.firstPartyDomain ?? "",
        storeId: cookie.storeId ?? null,
        reason,
      });
      bumpCounters(match.providerId, host);
    } else {
      addLog({
        action: "failed",
        providerId: match.providerId,
        ruleId: match.ruleId,
        kind: match.kind,
        host,
        cookieName: cookie.name,
        firstPartyDomain: cookie.firstPartyDomain ?? "",
        storeId: cookie.storeId ?? null,
        reason: result.error ?? "remove failed",
      });
    }
    return result.ok;
  }

  const queue = createActionQueue({
    handler: async (payload) => {
      // Protection was switched off after this task was queued: drop it.
      if (state.settings?.killSwitch === true) return;
      await performRemoval(payload.cookie, payload.match, payload.reason ?? "watch");
    },
    concurrency: 4,
    maxPending: 200,
    onError: (err, payload, key) => {
      console.warn("removal task failed", key, err);
    },
  });

  /** Called for every non-removed cookie change event. Decision is synchronous. */
  function onCookieChanged(change) {
    if (!change || change.removed === true) return;
    // Scanning is off: do nothing at all until the switch is turned back on.
    if (state.settings?.killSwitch === true) return;
    const cookie = change.cookie;
    if (!cookie) return;
    const match = state.engine?.match(cookie);
    if (!match) return;
    const decision = decide({
      match,
      cookieDomain: cookie.domain,
      storeId: cookie.storeId,
      settings: state.settings,
      now: now(),
    });
    if (decision.action !== "remove") return;

    const fighting = registerFight(cookie, match);
    if (fighting) void updateBadge();
    queue.enqueue(cookieIdentityKey(cookie), { cookie, match, reason: "watch" });
  }

  // -------------------------------------------------------------------- sweep

  async function getAllCookies() {
    const stores = (await api.cookies.getAllCookieStores?.()) ?? [{ id: "default" }];
    const cookies = [];
    const seen = new Set();
    for (const store of stores) {
      const storeId = store?.id ?? "default";
      let batch = null;
      for (const query of [
        { storeId, firstPartyDomain: null },
        { storeId },
        {},
      ]) {
        try {
          batch = await api.cookies.getAll(query);
          if (Array.isArray(batch)) break;
        } catch {
          batch = null;
        }
      }
      if (!Array.isArray(batch)) continue;
      for (const cookie of batch) {
        const key = cookieIdentityKey(cookie);
        if (seen.has(key)) continue;
        seen.add(key);
        cookies.push(cookie);
      }
    }
    return cookies;
  }

  async function pruneExpiredTempAllows() {
    const expired = [];
    const t = now();
    for (const [id, expiry] of Object.entries(state.settings.allow.tempProviders)) {
      if (typeof expiry !== "number" || expiry <= t) expired.push(id);
    }
    if (expired.length === 0) return;
    await updateSettings((current) => {
      for (const id of expired) delete current.allow.tempProviders[id];
      return current;
    });
  }

  async function runSweep(reason) {
    // Scanning is off: do not enumerate cookies at all.
    if (state.settings?.killSwitch === true) {
      await pruneExpiredTempAllows();
      return { reason, paused: true, scanned: 0, matched: 0, removed: 0, failed: 0, skipped: 0 };
    }
    const cookies = await getAllCookies();
    let matched = 0;
    let removed = 0;
    let failed = 0;
    let skipped = 0;
    for (const cookie of cookies) {
      const match = state.engine.match(cookie);
      if (!match) continue;
      matched += 1;
      const decision = decide({
        match,
        cookieDomain: cookie.domain,
        storeId: cookie.storeId,
        settings: state.settings,
        now: now(),
      });
      if (decision.action !== "remove") {
        skipped += 1;
        continue;
      }
      if (await performRemoval(cookie, match, reason)) removed += 1;
      else failed += 1;
    }
    await pruneExpiredTempAllows();
    await flushLog();
    const summary = { reason, scanned: cookies.length, matched, removed, failed, skipped };
    return summary;
  }

  function sweep(reason = "sweep") {
    if (state.sweepRunning) return state.sweepRunning;
    state.sweepRunning = runSweep(reason).finally(() => {
      state.sweepRunning = null;
    });
    return state.sweepRunning;
  }

  async function killSession() {
    const cookies = await getAllCookies();
    let removed = 0;
    let failed = 0;
    for (const cookie of cookies) {
      const match = state.engine.match(cookie);
      if (!match) continue;
      if (match.kind === "functional" && state.settings.aggressive !== true) continue;
      if (!isProviderEnabled(state.settings, match.providerId)) continue;
      if (await performRemoval(cookie, match, "kill-session")) removed += 1;
      else failed += 1;
    }
    await flushLog();
    return { removed, failed };
  }

  // ------------------------------------------------------------------ state

  async function buildState(url) {
    const t = now();
    const settings = state.settings;
    const providers = providerList().map((provider) => {
      const tempExpiry = settings.allow.tempProviders[provider.id] ?? 0;
      return {
        id: provider.id,
        name: provider.name,
        preset: provider.preset,
        defaultEnabled: provider.defaultEnabled,
        enabled: settings.enabledProviders[provider.id] === true,
        allowed: settings.allow.providers.includes(provider.id),
        tempAllowMs: Math.max(0, tempExpiry - t),
        hosts: provider.hosts,
        ruleCounts: {
          auth: provider.cookies.filter((r) => r.kind === "auth").length,
          tracker: provider.cookies.filter((r) => r.kind === "tracker").length,
          functional: provider.cookies.filter((r) => r.kind === "functional").length,
        },
        removedCount: state.counters.byProvider[provider.id] ?? 0,
      };
    });

    const host = hostOfUrl(url);
    let site = { host: "", providers: [], removedOnHost: 0, recent: [] };
    if (host) {
      const siteProviders = state.engine.providersForHost(host);
      const recent = state.log
        .filter((entry) => {
          if (!entry.host) return false;
          return hostMatchesSuffix(entry.host, host) || hostMatchesSuffix(host, entry.host);
        })
        .slice(-8)
        .reverse();
      site = {
        host,
        providers: siteProviders,
        removedOnHost: state.counters.byHost[host] ?? 0,
        recent,
      };
    }

    const activeTemp = Object.entries(settings.allow.tempProviders)
      .filter(([, expiry]) => expiry > t)
      .map(([id, expiry]) => ({ providerId: id, expiry, remainingMs: expiry - t }));

    return {
      version: api.runtime.getManifest?.().version ?? "0.0.0",
      settings: {
        killSwitch: settings.killSwitch,
        aggressive: settings.aggressive,
        sweepIntervalMinutes: settings.sweepIntervalMinutes,
        onboarded: settings.onboarded,
      },
      allow: {
        providers: [...settings.allow.providers],
        sites: [...settings.allow.sites],
        tempProviders: activeTemp,
      },
      containerMode: { ...settings.containerMode },
      providers,
      counters: { since: state.counters.since, total: state.counters.total, byProvider: { ...state.counters.byProvider } },
      fightingCount: state.fighting.size,
      site,
      engineErrors: state.engine.errors,
      logCount: state.log.length,
    };
  }

  async function getLog(limit = 200) {
    await flushLog();
    const max = Math.max(1, Math.min(2000, Number(limit) || 200));
    return state.log.slice(-max).reverse();
  }

  async function clearLog() {
    state.log = [];
    await flushLog();
    broadcast();
  }

  // ------------------------------------------------------------------- init

  async function loadAll() {
    let data;
    try {
      data = await loadProviderDatabase(api);
    } catch (err) {
      console.error("could not load provider database", err);
      data = { schemaVersion: 1, providers: [] };
    }
    state.engine = buildEngine(data);
    if (state.engine.errors.length > 0) {
      console.warn("provider database warnings:", state.engine.errors);
    }

    const stored = await readLocal(api, [SETTINGS_KEY, LOG_KEY]);
    state.settings = normalizeSettings(stored[SETTINGS_KEY], state.engine.providers, now());
    state.log = pruneLog(Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : [], LOG_CAP_DEFAULT);
    state.counters = newCounters(await readSession(api, COUNTERS_KEY));

    await saveSettings();
    await armAlarm();
    await updateBadge();
    console.info(`MegaCorp Logout ready: ${state.engine.providerCount} providers, ${state.log.length} log entries`);
  }

  function ensureReady() {
    if (!state.ready) state.ready = loadAll();
    return state.ready;
  }

  // ----------------------------------------------------------- message API

  async function handleMessage(message, sender) {
    await ensureReady();
    const msg = message && typeof message === "object" ? message : {};
    switch (msg.type) {
      case "getState":
        await flushLog();
        return buildState(typeof msg.url === "string" ? msg.url : "");

      case "sweepNow":
        return { ok: true, summary: await sweep("manual") };

      case "killSession":
        return { ok: true, summary: await killSession() };

      case "setProviderEnabled": {
        if (!msg.providerId || typeof msg.enabled !== "boolean") return { ok: false, error: "bad request" };
        const settings = await updateSettings((current) => {
          current.enabledProviders[msg.providerId] = msg.enabled;
          return current;
        });
        return { ok: true, settings: { enabledProviders: settings.enabledProviders } };
      }

      case "setProviderAllowed": {
        if (!msg.providerId || typeof msg.allowed !== "boolean") return { ok: false, error: "bad request" };
        await updateSettings((current) => {
          const set = new Set(current.allow.providers);
          if (msg.allowed) set.add(msg.providerId);
          else set.delete(msg.providerId);
          current.allow.providers = [...set];
          return current;
        });
        return { ok: true };
      }

      case "addTempAllow": {
        if (!msg.providerId) return { ok: false, error: "bad request" };
        const minutes = Math.min(240, Math.max(1, Number(msg.minutes) || TEMP_ALLOW_DEFAULT_MINUTES));
        const expiry = now() + minutes * 60_000;
        await updateSettings((current) => {
          current.allow.tempProviders[msg.providerId] = expiry;
          return current;
        });
        return { ok: true, expiry };
      }

      case "revokeTempAllow": {
        if (!msg.providerId) return { ok: false, error: "bad request" };
        await updateSettings((current) => {
          delete current.allow.tempProviders[msg.providerId];
          return current;
        });
        return { ok: true };
      }

      case "addSiteAllow": {
        const site = normalizeSiteInput(msg.site);
        if (!isValidHostSuffix(site)) return { ok: false, error: "Enter a valid host, e.g. example.com" };
        await updateSettings((current) => {
          if (!current.allow.sites.includes(site)) current.allow.sites.push(site);
          return current;
        });
        return { ok: true, site };
      }

      case "removeSiteAllow": {
        const site = normalizeSiteInput(msg.site);
        await updateSettings((current) => {
          current.allow.sites = current.allow.sites.filter((s) => s !== site);
          return current;
        });
        return { ok: true };
      }

      case "setKillSwitch": {
        const wasPaused = state.settings.killSwitch === true;
        const willPause = msg.value === true;
        if (willPause && !wasPaused) queue.clearPending();
        await updateSettings((current) => {
          current.killSwitch = willPause;
          return current;
        });
        let summary = null;
        if (!willPause && wasPaused) {
          // Back to normal operations: catch anything that appeared while off.
          summary = await sweep("resume");
        }
        return { ok: true, summary };
      }

      case "setAggressive": {
        await updateSettings((current) => {
          current.aggressive = msg.value === true;
          return current;
        });
        return { ok: true };
      }

      case "setSweepInterval": {
        const minutes = Math.round(Number(msg.minutes));
        if (!Number.isFinite(minutes)) return { ok: false, error: "bad interval" };
        await updateSettings((current) => {
          current.sweepIntervalMinutes = minutes;
          return current;
        });
        return { ok: true };
      }

      case "completeOnboarding": {
        const selected = new Set(Array.isArray(msg.providerIds) ? msg.providerIds : []);
        await updateSettings((current) => {
          const map = {};
          for (const provider of providerList()) map[provider.id] = selected.has(provider.id);
          current.enabledProviders = map;
          current.onboarded = true;
          return current;
        });
        const summary = await sweep("onboarding");
        return { ok: true, summary };
      }

      case "getLog":
        return { ok: true, entries: await getLog(msg.limit) };

      case "clearLog":
        await clearLog();
        return { ok: true };

      default:
        return { ok: false, error: `unknown message: ${msg.type}` };
    }
  }

  return {
    whenReady: ensureReady,
    getState: () => state,
    onCookieChanged,
    sweep,
    killSession,
    handleMessage,
    armAlarm,
    updateBadge,
    pruneExpiredTempAllows,
  };
}
