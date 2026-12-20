import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultSettings,
  normalizeSettings,
  withEnabledProviders,
  defaultEnabledMap,
  SWEEP_MIN_MINUTES,
  SWEEP_MAX_MINUTES,
} from "../../src/rules/settings.js";

const providers = [
  { id: "google", name: "Google", preset: "core", defaultEnabled: true, hosts: ["google.com"], cookies: [], storage: {} },
  { id: "meta", name: "Meta", preset: "extended", defaultEnabled: false, hosts: ["facebook.com"], cookies: [], storage: {} },
];
const NOW = 1_700_000_000_000;

test("default settings follow provider defaults", () => {
  const s = defaultSettings(providers);
  assert.equal(s.killSwitch, false);
  assert.equal(s.aggressive, false);
  assert.equal(s.sweepIntervalMinutes, 5);
  assert.equal(s.onboarded, false);
  assert.deepEqual(s.enabledProviders, { google: true, meta: false });
  assert.deepEqual(defaultEnabledMap(providers), { google: true, meta: false });
  assert.deepEqual(s.allow, { providers: [], sites: [], tempProviders: {} });
});

test("normalizeSettings repairs missing and junk values", () => {
  const s = normalizeSettings(null, providers, NOW);
  assert.deepEqual(s.enabledProviders, { google: true, meta: false });

  const junk = normalizeSettings(
    {
      killSwitch: "yes",
      aggressive: 1,
      sweepIntervalMinutes: "abc",
      enabledProviders: { google: false, meta: true, unknown: true },
      allow: { providers: ["google", "google", "nope"], sites: ["https://www.Example.com/x", "bad host", "example.com:80"], tempProviders: { google: NOW - 1, meta: NOW + 5000, nope: NOW + 1 } },
      containerMode: { enabled: true },
    },
    providers,
    NOW,
  );
  assert.equal(junk.killSwitch, false);
  assert.equal(junk.aggressive, false);
  assert.equal(junk.sweepIntervalMinutes, 5);
  assert.deepEqual(junk.enabledProviders, { google: false, meta: true });
  assert.deepEqual(junk.allow.providers, ["google"]);
  assert.deepEqual(junk.allow.sites, ["www.example.com", "example.com"]);
  assert.deepEqual(junk.allow.tempProviders, { meta: NOW + 5000 });
  assert.deepEqual(junk.containerMode, { enabled: false, cookieStoreId: null });
});

test("sweep interval is clamped", () => {
  assert.equal(normalizeSettings({ sweepIntervalMinutes: 0 }, providers, NOW).sweepIntervalMinutes, SWEEP_MIN_MINUTES);
  assert.equal(normalizeSettings({ sweepIntervalMinutes: 999 }, providers, NOW).sweepIntervalMinutes, SWEEP_MAX_MINUTES);
  assert.equal(normalizeSettings({ sweepIntervalMinutes: 15 }, providers, NOW).sweepIntervalMinutes, 15);
});

test("normalize preserves valid container mode", () => {
  const s = normalizeSettings(
    { containerMode: { enabled: true, cookieStoreId: "firefox-container-2" } },
    providers,
    NOW,
  );
  assert.deepEqual(s.containerMode, { enabled: true, cookieStoreId: "firefox-container-2" });
});

test("withEnabledProviders merges provider map and renormalizes", () => {
  const s = defaultSettings(providers);
  const next = withEnabledProviders(s, { meta: true }, providers, NOW);
  assert.deepEqual(next.enabledProviders, { google: true, meta: true });
  assert.equal(s.enabledProviders.meta, false);
});
