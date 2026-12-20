import test from "node:test";
import assert from "node:assert/strict";
import { decide, isProviderEnabled, tempAllowRemainingMs } from "../../src/rules/decision.js";
import { defaultSettings, normalizeSettings } from "../../src/rules/settings.js";

const providers = [
  { id: "google", name: "Google", preset: "core", defaultEnabled: true, hosts: ["google.com"], cookies: [], storage: {} },
  { id: "meta", name: "Meta", preset: "extended", defaultEnabled: false, hosts: ["facebook.com"], cookies: [], storage: {} },
];

const NOW = 1_700_000_000_000;

function settingsWith(overrides = {}) {
  const base = normalizeSettings(defaultSettings(providers), providers, NOW);
  const { allow = {}, ...rest } = overrides;
  return {
    ...base,
    ...rest,
    allow: { ...base.allow, ...allow },
  };
}

const authMatch = { providerId: "google", kind: "auth", ruleId: "google.auth.session" };
const functionalMatch = { providerId: "google", kind: "functional", ruleId: "google.functional.consent" };

function run(settings, match = authMatch, extra = {}) {
  return decide({
    match,
    cookieDomain: "www.google.com",
    storeId: "default",
    settings,
    now: NOW,
    ...extra,
  });
}

test("baseline enabled provider removes matched auth and tracker cookies", () => {
  assert.equal(run(settingsWith()).action, "remove");
  const tracker = { providerId: "google", kind: "tracker", ruleId: "google.tracker.google" };
  assert.equal(run(settingsWith(), tracker).action, "remove");
});

test("kill switch keeps everything", () => {
  const result = run(settingsWith({ killSwitch: true }));
  assert.equal(result.action, "keep");
  assert.equal(result.reason, "kill-switch");
});

test("disabled provider keeps its cookies", () => {
  const settings = settingsWith({ enabledProviders: { google: false, meta: true } });
  const result = run(settings);
  assert.equal(result.action, "keep");
  assert.equal(result.reason, "provider-disabled");
});

test("provider default disabled stays disabled unless explicitly enabled", () => {
  const fresh = defaultSettings(providers);
  assert.equal(isProviderEnabled(fresh, "google"), true);
  assert.equal(isProviderEnabled(fresh, "meta"), false);
});

test("functional cookies are kept unless aggressive mode", () => {
  const kept = run(settingsWith(), functionalMatch);
  assert.equal(kept.action, "keep");
  assert.equal(kept.reason, "functional");

  const removed = run(settingsWith({ aggressive: true }), functionalMatch);
  assert.equal(removed.action, "remove");
});

test("permanent provider allow keeps, kill switch still wins (both keep)", () => {
  const settings = settingsWith({ allow: { providers: ["google"] } });
  const result = run(settings);
  assert.equal(result.action, "keep");
  assert.equal(result.reason, "provider-allowed");
  assert.equal(run({ ...settings, killSwitch: true }).reason, "kill-switch");
});

test("temporary allow applies before expiry and expires at deadline", () => {
  const settings = settingsWith({ allow: { tempProviders: { google: NOW + 60_000 } } });
  assert.equal(tempAllowRemainingMs(settings, "google", NOW), 60_000);
  assert.equal(run(settings).reason, "provider-temp-allowed");

  const atExpiry = decide({
    match: authMatch,
    cookieDomain: "google.com",
    storeId: "default",
    settings,
    now: NOW + 60_000,
  });
  assert.equal(atExpiry.action, "remove");
});

test("temporary allow only affects its provider", () => {
  const settings = settingsWith({ allow: { tempProviders: { meta: NOW + 60_000 } } });
  assert.equal(run(settings).action, "remove");
  assert.equal(tempAllowRemainingMs(settings, "meta", NOW), 60_000);
});

test("site allow matches cookie host on dot boundary", () => {
  const settings = settingsWith({ allow: { sites: ["google.com"] } });
  assert.equal(run(settings).reason, "site-allowed");
  const other = decide({
    match: authMatch,
    cookieDomain: "notgoogle.com",
    storeId: "default",
    settings,
    now: NOW,
  });
  assert.equal(other.action, "remove");
});

test("container exception applies only to the configured store", () => {
  const settings = settingsWith({
    containerMode: { enabled: true, cookieStoreId: "firefox-container-1" },
  });
  const inside = decide({
    match: authMatch,
    cookieDomain: "google.com",
    storeId: "firefox-container-1",
    settings,
    now: NOW,
  });
  assert.equal(inside.action, "keep");
  assert.equal(inside.reason, "container-allowed");
  const outside = decide({
    match: authMatch,
    cookieDomain: "google.com",
    storeId: "default",
    settings,
    now: NOW,
  });
  assert.equal(outside.action, "remove");
});

test("container exception disabled when no container id configured", () => {
  const settings = settingsWith({ containerMode: { enabled: true, cookieStoreId: null } });
  assert.equal(run(settings).action, "remove");
});

test("no match never removes", () => {
  const result = decide({
    match: null,
    cookieDomain: "google.com",
    storeId: "default",
    settings: settingsWith(),
    now: NOW,
  });
  assert.equal(result.action, "keep");
  assert.equal(result.reason, "no-rule");
});

test("decision ordering: kill switch > disabled > functional > allows > container > remove", () => {
  const all = settingsWith({
    killSwitch: true,
    aggressive: false,
    enabledProviders: { google: false, meta: false },
    allow: {
      providers: ["google"],
      sites: ["google.com"],
      tempProviders: { google: NOW + 1000 },
    },
    containerMode: { enabled: true, cookieStoreId: "default" },
  });
  assert.equal(run(all).reason, "kill-switch");
  assert.equal(run({ ...all, killSwitch: false }).reason, "provider-disabled");
  assert.equal(
    run({ ...all, killSwitch: false, enabledProviders: { google: true } }, functionalMatch).reason,
    "functional",
  );
  assert.equal(
    run({ ...all, killSwitch: false, enabledProviders: { google: true }, aggressive: true }).reason,
    "provider-allowed",
  );
  assert.equal(
    run({
      ...all,
      killSwitch: false,
      enabledProviders: { google: true },
      aggressive: true,
      allow: { providers: [], sites: ["google.com"], tempProviders: { google: NOW + 1000 } },
    }).reason,
    "provider-temp-allowed",
  );
  assert.equal(
    run({
      ...all,
      killSwitch: false,
      enabledProviders: { google: true },
      aggressive: true,
      allow: { providers: [], sites: ["google.com"], tempProviders: {} },
    }).reason,
    "site-allowed",
  );
  assert.equal(
    run({
      ...all,
      killSwitch: false,
      enabledProviders: { google: true },
      aggressive: true,
      allow: { providers: [], sites: [], tempProviders: {} },
    }).reason,
    "container-allowed",
  );
  assert.equal(
    run({
      ...all,
      killSwitch: false,
      enabledProviders: { google: true },
      aggressive: true,
      allow: { providers: [], sites: [], tempProviders: {} },
      containerMode: { enabled: false, cookieStoreId: null },
    }).action,
    "remove",
  );
});
