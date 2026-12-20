import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateProviders } from "../../src/rules/schema.js";
import { buildEngine } from "../../src/rules/engine.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const raw = JSON.parse(readFileSync(resolve(root, "src/data/providers.json"), "utf8"));

// Any cookie name allowed to be matched on arbitrary hosts (scope: "anyHost").
// Adding a name here is a deliberate, reviewed change: a broad name would
// remove unrelated sites' cookies. Keep the list in sync with the DB lint test.
const ANY_HOST_NAME_ALLOWLIST = new Set([
  "_ga",
  "_gid",
  "_gat",
  "_gac_*",
  "_gcl_au",
  "_gcl_aw",
  "_gcl_dc",
  "__gads",
  "__gpi",
  "_uetvid",
  "_uetsid",
  "_uetmsclkid",
  "_clck",
  "_clsk",
  "_fbp",
  "_fbc",
  "_ttp",
  "li_fat_id",
]);

test("shipped provider database passes schema validation", () => {
  const { errors, providers } = validateProviders(raw);
  assert.deepEqual(errors, []);
  assert.ok(providers.length > 0);
});

test("core providers exist and cover auth, tracker and functional", () => {
  const engine = buildEngine(raw);
  for (const id of ["google", "microsoft", "meta"]) {
    const provider = engine.byId.get(id);
    assert.ok(provider, `missing provider ${id}`);
    assert.equal(provider.preset, "core");
    assert.equal(provider.defaultEnabled, true);
    const kinds = new Set();
    for (const rule of provider.cookies) {
      for (const kind of Array.isArray(rule.kind) ? rule.kind : [rule.kind]) kinds.add(kind);
    }
    assert.ok(kinds.has("auth"), `${id} has auth rules`);
    assert.ok(kinds.has("tracker"), `${id} has tracker rules`);
    assert.ok(kinds.has("functional"), `${id} has functional rules`);
    assert.ok(provider.cookies.some((r) => r.kind === "auth"), `${id} auth`);
  }
});

test("every anyHost name is in the reviewed allowlist", () => {
  const { providers } = validateProviders(raw);
  const found = [];
  for (const provider of providers) {
    for (const rule of provider.cookies) {
      if (rule.scope === "anyHost") {
        for (const name of rule.names) found.push({ provider: provider.id, name });
      }
    }
  }
  assert.ok(found.length > 0);
  for (const { provider, name } of found) {
    assert.ok(
      ANY_HOST_NAME_ALLOWLIST.has(name),
      `${provider}: anyHost cookie name ${name} must be in the reviewed allowlist`,
    );
  }
  for (const name of ANY_HOST_NAME_ALLOWLIST) {
    assert.ok(
      found.some((entry) => entry.name === name),
      `allowlist name ${name} is not used by any rule; remove it`,
    );
  }
});

test("no cookie name is classified as both auth and functional for the same provider", () => {
  const { providers } = validateProviders(raw);
  for (const provider of providers) {
    const byName = new Map();
    for (const rule of provider.cookies) {
      if (rule.kind === "tracker") continue;
      for (const name of rule.names) {
        if (name.startsWith("re:")) continue;
        const existing = byName.get(name);
        if (existing && existing !== rule.kind) {
          assert.fail(`${provider.id}: cookie ${name} classified as both ${existing} and ${rule.kind}`);
        }
        byName.set(name, rule.kind);
      }
    }
  }
});

test("provider and rule ids are unique across the database", () => {
  const { providers } = validateProviders(raw);
  const providerIds = new Set();
  const ruleIds = new Set();
  for (const provider of providers) {
    assert.equal(providerIds.has(provider.id), false);
    providerIds.add(provider.id);
    for (const rule of provider.cookies) {
      assert.equal(ruleIds.has(rule.id), false, `duplicate rule ${rule.id}`);
      ruleIds.add(rule.id);
      assert.ok(rule.id.startsWith(`${provider.id}.`) || rule.id.startsWith(provider.id));
    }
  }
});

test("captures expected flag: extended providers are disabled by default", () => {
  const { providers } = validateProviders(raw);
  for (const provider of providers) {
    if (provider.preset === "extended") {
      assert.equal(provider.defaultEnabled, false, `${provider.id} should be opt-in`);
    }
  }
});

test("known third-party pixel cookies are classified as tracker anyHost", () => {
  const engine = buildEngine(raw);
  const cases = [
    ["_fbp", "meta"],
    ["_fbc", "meta"],
    ["_gcl_au", "google"],
    ["_ga", "google"],
    ["_uetvid", "microsoft"],
    ["_clck", "microsoft"],
    ["_ttp", "tiktok"],
    ["li_fat_id", "linkedin"],
  ];
  for (const [name, providerId] of cases) {
    const match = engine.match({ name, domain: "publisher.example" });
    assert.ok(match, `expected anyHost match for ${name}`);
    assert.equal(match.providerId, providerId, `${name} provider`);
    assert.equal(match.kind, "tracker", `${name} kind`);
  }
});

test("lookalike cookie names on neutral hosts do not match anyHost rules", () => {
  const engine = buildEngine(raw);
  for (const name of ["sid", "SID", "sessionid", "session", "csrftoken", "token_v2", "ga", "_ga_X", "uid"]) {
    const match = engine.match({ name, domain: "unrelated.example" });
    assert.equal(match, null, `name ${name} must not match on neutral host`);
  }
});

test("all provider hosts are valid host suffixes", () => {
  const { providers } = validateProviders(raw);
  for (const provider of providers) {
    for (const host of provider.hosts) {
      assert.match(host, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    }
  }
});
