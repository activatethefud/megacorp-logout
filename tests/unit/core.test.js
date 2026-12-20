import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createCore } from "../../src/background/core.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const providersDb = JSON.parse(readFileSync(resolve(root, "src/data/providers.json"), "utf8"));

function normalize(host) {
  return String(host).toLowerCase().replace(/^\./, "").replace(/\.$/, "");
}

function makeCookie(overrides = {}) {
  return {
    name: "SID",
    value: "SECRET-COOKIE-VALUE",
    domain: ".google.com",
    path: "/",
    secure: true,
    httpOnly: true,
    storeId: "default",
    firstPartyDomain: "",
    ...overrides,
  };
}

function cookieKey(c) {
  return [
    normalize(c.domain),
    c.name,
    c.path ?? "/",
    c.storeId ?? "default",
    c.firstPartyDomain ?? "",
  ].join("|");
}

function createFakeApi(initialCookies = []) {
  const local = {};
  const session = {};
  const cookies = new Map();
  for (const cookie of initialCookies) cookies.set(cookieKey(cookie), { ...cookie });
  const stores = new Set(["default", ...initialCookies.map((c) => c.storeId ?? "default")]);
  const listeners = { changed: [] };

  const api = {
    runtime: {
      getURL: (path) => `moz-extension://test/${path}`,
      getManifest: () => ({ version: "0.1.0-test" }),
      sendMessage: async () => undefined,
    },
    storage: {
      local: {
        get: async (keys) => {
          const result = {};
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            if (key in local) result[key] = structuredClone(local[key]);
          }
          return result;
        },
        set: async (values) => {
          for (const [key, value] of Object.entries(values)) local[key] = structuredClone(value);
        },
      },
      session: {
        get: async (key) => (key in session ? { [key]: structuredClone(session[key]) } : {}),
        set: async (values) => {
          for (const [key, value] of Object.entries(values)) session[key] = structuredClone(value);
        },
      },
    },
    cookies: {
      getAllCookieStores: async () => [...stores].map((id) => ({ id, tabIds: [] })),
      getAll: async (query = {}) => {
        const storeFilter = query.storeId ?? "default";
        const hasFirstPartyNull = query.firstPartyDomain === null;
        const out = [];
        for (const cookie of cookies.values()) {
          const storeId = cookie.storeId ?? "default";
          if (storeFilter && storeId !== storeFilter && !(query.storeId === undefined && storeId === "default")) {
            if (storeFilter) continue;
          }
          if (!hasFirstPartyNull && (cookie.firstPartyDomain ?? "") !== "") continue;
          out.push({ ...cookie });
        }
        return out;
      },
      remove: async (details) => {
        const host = normalize(new URL(details.url).hostname);
        for (const [key, cookie] of cookies.entries()) {
          if (
            normalize(cookie.domain) === host &&
            cookie.name === details.name &&
            (cookie.path ?? "/") === new URL(details.url).pathname &&
            (cookie.storeId ?? "default") === (details.storeId ?? "default") &&
            (cookie.firstPartyDomain ?? "") === (details.firstPartyDomain ?? "")
          ) {
            cookies.delete(key);
            return details;
          }
        }
        return null;
      },
      onChanged: {
        addListener: (fn) => listeners.changed.push(fn),
      },
    },
    alarms: {
      clear: async () => {},
      create: async () => {},
      onAlarm: { addListener: () => {} },
    },
    action: {
      setBadgeText: async () => {},
      setBadgeBackgroundColor: async () => {},
    },
  };

  return {
    api,
    local,
    cookies,
    addCookie(cookie) {
      stores.add(cookie.storeId ?? "default");
      cookies.set(cookieKey(cookie), { ...cookie });
      return cookie;
    },
    emitChange(cookie, removed = false) {
      for (const listener of listeners.changed) listener({ removed, cookie: { ...cookie } });
    },
  };
}

async function pollUntil(fn, { timeoutMs = 1000, intervalMs = 10 } = {}) {
  const start = Date.now();
  for (;;) {
    if (await fn()) return true;
    if (Date.now() - start > timeoutMs) return false;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

async function setup(initialCookies = []) {
  const fake = createFakeApi(initialCookies);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /^moz-extension:\/\/test\/src\/data\/providers\.json$/);
    return { ok: true, status: 200, json: async () => structuredClone(providersDb) };
  };
  const core = createCore(fake.api);
  try {
    await core.whenReady();
  } finally {
    globalThis.fetch = originalFetch;
  }
  // fetch is only called during loadAll; restore a local stub for any later calls
  globalThis.fetch = originalFetch;
  return { fake, core };
}

test("onCookieChanged removes matched auth cookie and logs metadata only", async () => {
  const { fake, core } = await setup();
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  const gone = await pollUntil(() => !fake.cookies.has(cookieKey(cookie)));
  assert.equal(gone, true);

  const logResult = await core.handleMessage({ type: "getLog", limit: 10 });
  assert.equal(logResult.ok, true);
  const entry = logResult.entries.find((e) => e.action === "removed" && e.cookieName === "SID");
  assert.ok(entry);
  assert.equal(entry.providerId, "google");
  assert.equal(entry.ruleId, "google.auth.session");
  assert.ok(!JSON.stringify(logResult.entries).includes("SECRET-COOKIE-VALUE"));
});

test("removed events are ignored and unmatched cookies stay", async () => {
  const { fake, core } = await setup();
  const cookie = fake.addCookie(makeCookie({ name: "random-cookie", domain: "example.com", secure: false }));
  core.onCookieChanged({ removed: false, cookie });
  core.onCookieChanged({ removed: true, cookie: makeCookie() });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fake.cookies.has(cookieKey(cookie)), true);
});

test("functional cookies are kept, aggressive mode removes them", async () => {
  const { fake, core } = await setup();
  const socs = fake.addCookie(makeCookie({ name: "SOCS", domain: ".google.com" }));
  core.onCookieChanged({ removed: false, cookie: socs });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(socs)), true);

  await core.handleMessage({ type: "setAggressive", value: true });
  core.onCookieChanged({ removed: false, cookie: socs });
  assert.equal(await pollUntil(() => !fake.cookies.has(cookieKey(socs))), true);
});

test("disabled provider cookies are kept", async () => {
  const { fake, core } = await setup();
  await core.handleMessage({ type: "setProviderEnabled", providerId: "google", enabled: false });
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(cookie)), true);
});

test("anyHost pixel cookie on neutral site is removed", async () => {
  const { fake, core } = await setup();
  const fb = fake.addCookie(
    makeCookie({ name: "_fbp", domain: "shop.example", secure: false, httpOnly: false }),
  );
  core.onCookieChanged({ removed: false, cookie: fb });
  assert.equal(await pollUntil(() => !fake.cookies.has(cookieKey(fb))), true);
});

test("temp allow keeps cookies until revoked, then removes on next event", async () => {
  const { fake, core } = await setup();
  await core.handleMessage({ type: "addTempAllow", providerId: "google", minutes: 15 });
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(cookie)), true);

  await core.handleMessage({ type: "revokeTempAllow", providerId: "google" });
  core.onCookieChanged({ removed: false, cookie });
  assert.equal(await pollUntil(() => !fake.cookies.has(cookieKey(cookie))), true);
});

test("permanent provider allow and site allow keep cookies", async () => {
  const { fake, core } = await setup();
  await core.handleMessage({ type: "setProviderAllowed", providerId: "google", allowed: true });
  const a = fake.addCookie(makeCookie({ name: "SID" }));
  core.onCookieChanged({ removed: false, cookie: a });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(a)), true);
  await core.handleMessage({ type: "setProviderAllowed", providerId: "google", allowed: false });

  await core.handleMessage({ type: "addSiteAllow", site: "https://WWW.Google.com/x" });
  const state = await core.handleMessage({ type: "getState", url: "https://www.google.com/" });
  assert.deepEqual(state.allow.sites, ["www.google.com"]);

  const b = fake.addCookie(makeCookie({ name: "HSID", domain: ".www.google.com" }));
  core.onCookieChanged({ removed: false, cookie: b });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(b)), true);

  await core.handleMessage({ type: "removeSiteAllow", site: "www.google.com" });
  core.onCookieChanged({ removed: false, cookie: b });
  assert.equal(await pollUntil(() => !fake.cookies.has(cookieKey(b))), true);
});

test("switch off stops all scanning; does not remove or sweep", async () => {
  const { fake, core } = await setup();
  const off = await core.handleMessage({ type: "setKillSwitch", value: true });
  assert.equal(off.ok, true);
  assert.equal(off.summary, null);

  // Watcher does not even look at the cookie while off.
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fake.cookies.has(cookieKey(cookie)), true);

  // Sweeps are skipped without enumerating cookies.
  let getAllCalls = 0;
  const originalGetAll = fake.api.cookies.getAll;
  fake.api.cookies.getAll = async (...args) => {
    getAllCalls += 1;
    return originalGetAll(...args);
  };
  const summary = await core.sweep("manual");
  fake.api.cookies.getAll = originalGetAll;
  assert.equal(summary.paused, true);
  assert.equal(summary.scanned, 0);
  assert.equal(summary.removed, 0);
  assert.equal(getAllCalls, 0);
  assert.equal(fake.cookies.has(cookieKey(cookie)), true);
});

test("switch back on resumes scanning and immediately sweeps what appeared while off", async () => {
  const { fake, core } = await setup();
  await core.handleMessage({ type: "setKillSwitch", value: true });
  const whileOff = fake.addCookie(makeCookie());
  const unrelated = fake.addCookie(makeCookie({ name: "keep-me", domain: "example.com", secure: false }));
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(fake.cookies.has(cookieKey(whileOff)), true);

  const on = await core.handleMessage({ type: "setKillSwitch", value: false });
  assert.equal(on.ok, true);
  assert.equal(on.summary.paused, undefined);
  assert.equal(on.summary.reason, "resume");
  assert.equal(on.summary.removed, 1);
  assert.equal(fake.cookies.has(cookieKey(whileOff)), false);
  assert.equal(fake.cookies.has(cookieKey(unrelated)), true);

  // Normal watcher behaviour is back.
  const after = fake.addCookie(makeCookie({ name: "HSID" }));
  core.onCookieChanged({ removed: false, cookie: after });
  assert.equal(await pollUntil(() => !fake.cookies.has(cookieKey(after))), true);
});

test("sweep removes matched cookies in every store and partition, leaves unrelated", async () => {
  const matchedDefault = makeCookie({ name: "SID" });
  const matchedContainer = makeCookie({
    name: "__Secure-1PSID",
    storeId: "firefox-container-1",
  });
  const partitioned = makeCookie({
    name: "SID",
    firstPartyDomain: "neutral.test",
  });
  const functional = makeCookie({ name: "SOCS" });
  const unrelated = makeCookie({ name: "keep-me", domain: "example.com", secure: false });
  const { fake, core } = await setup([matchedDefault, matchedContainer, partitioned, functional, unrelated]);

  const summary = await core.sweep("startup");
  assert.equal(summary.scanned, 5);
  assert.equal(summary.removed, 3);
  assert.equal(fake.cookies.has(cookieKey(matchedDefault)), false);
  assert.equal(fake.cookies.has(cookieKey(matchedContainer)), false);
  assert.equal(fake.cookies.has(cookieKey(partitioned)), false);
  assert.equal(fake.cookies.has(cookieKey(functional)), true);
  assert.equal(fake.cookies.has(cookieKey(unrelated)), true);
});

test("killSession removes matched cookies even when provider is allowed", async () => {
  const { fake, core } = await setup();
  await core.handleMessage({ type: "setProviderAllowed", providerId: "google", allowed: true });
  const allowed = fake.addCookie(makeCookie({ name: "SID" }));
  const disabledProvider = fake.addCookie(makeCookie({ name: "c_user", domain: ".facebook.com" }));
  await core.handleMessage({ type: "setProviderEnabled", providerId: "meta", enabled: false });

  const result = await core.handleMessage({ type: "killSession" });
  assert.equal(result.ok, true);
  assert.equal(fake.cookies.has(cookieKey(allowed)), false);
  // Disabled provider is not targeted by killSession.
  assert.equal(fake.cookies.has(cookieKey(disabledProvider)), true);
});

test("getState reports providers, counters, site context and allows", async () => {
  const { fake, core } = await setup();
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  await pollUntil(() => !fake.cookies.has(cookieKey(cookie)));

  await core.handleMessage({ type: "addTempAllow", providerId: "meta", minutes: 10 });
  const state = await core.handleMessage({ type: "getState", url: "https://mail.google.com/inbox" });

  assert.equal(state.site.host, "mail.google.com");
  assert.ok(state.site.providers.some((p) => p.providerId === "google"));
  assert.equal(state.counters.total, 1);
  assert.equal(state.counters.byProvider.google, 1);

  const google = state.providers.find((p) => p.id === "google");
  const meta = state.providers.find((p) => p.id === "meta");
  assert.equal(google.enabled, true);
  assert.equal(google.removedCount, 1);
  assert.equal(meta.tempAllowMs > 0, true);
  assert.equal(state.allow.tempProviders.length, 1);
  assert.equal(state.allow.tempProviders[0].providerId, "meta");
});

test("completeOnboarding sets selected providers, marks onboarded and sweeps", async () => {
  const planted = makeCookie({ name: "SID" });
  const { fake, core } = await setup([planted]);
  const result = await core.handleMessage({
    type: "completeOnboarding",
    providerIds: ["google"],
  });
  assert.equal(result.ok, true);
  assert.equal(result.summary.removed, 1);
  assert.equal(fake.cookies.has(cookieKey(planted)), false);

  const state = await core.handleMessage({ type: "getState", url: "" });
  assert.equal(state.settings.onboarded, true);
  assert.equal(state.providers.find((p) => p.id === "meta").enabled, false);
  assert.equal(state.providers.find((p) => p.id === "google").enabled, true);
});

test("clearLog empties log and unknown message returns error", async () => {
  const { fake, core } = await setup();
  const cookie = fake.addCookie(makeCookie());
  core.onCookieChanged({ removed: false, cookie });
  await pollUntil(() => !fake.cookies.has(cookieKey(cookie)));

  await core.handleMessage({ type: "clearLog" });
  const log = await core.handleMessage({ type: "getLog", limit: 10 });
  assert.equal(log.entries.length, 0);

  const unknown = await core.handleMessage({ type: "nope" });
  assert.equal(unknown.ok, false);
});

test("re-set loop logs a fighting entry once the threshold is reached", async () => {
  const { fake, core } = await setup();
  for (let i = 0; i < 5; i += 1) {
    const cookie = fake.addCookie(makeCookie());
    core.onCookieChanged({ removed: false, cookie });
    await pollUntil(() => !fake.cookies.has(cookieKey(cookie)));
  }
  const log = await core.handleMessage({ type: "getLog", limit: 50 });
  assert.ok(log.entries.some((e) => e.action === "fighting" && e.cookieName === "SID"));
});
