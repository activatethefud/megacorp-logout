import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildEngine } from "../../src/rules/engine.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const db = JSON.parse(readFileSync(resolve(root, "src/data/providers.json"), "utf8"));

function cookie(name, domain) {
  return { name, domain };
}

test("google session cookie on google.com matches google auth rule", () => {
  const engine = buildEngine(db);
  const match = engine.match(cookie("SID", ".google.com"));
  assert.equal(match.providerId, "google");
  assert.equal(match.ruleId, "google.auth.session");
  assert.equal(match.kind, "auth");
});

test("secure google cookies on youtube host match auth", () => {
  const engine = buildEngine(db);
  const match = engine.match(cookie("__Secure-1PSIDTS", "youtube.com"));
  assert.equal(match.ruleId, "google.auth.session");
});

test("anyHost pixel cookie matches on an unrelated site", () => {
  const engine = buildEngine(db);
  const meta = engine.match(cookie("_fbp", "shop.example"));
  assert.equal(meta.providerId, "meta");
  assert.equal(meta.ruleId, "meta.tracker.pixels");
  assert.equal(meta.kind, "tracker");

  const google = engine.match(cookie("_gcl_au", "shop.example"));
  assert.equal(google.providerId, "google");
  assert.equal(google.ruleId, "google.tracker.pixels");

  const ms = engine.match(cookie("_uetvid", "shop.example"));
  assert.equal(ms.providerId, "microsoft");
});

test("provider-scoped trackers do not match unrelated hosts", () => {
  const engine = buildEngine(db);
  assert.equal(engine.match(cookie("NID", "example.com")), null);
  assert.equal(engine.match(cookie("IDE", "example.com")), null);
  assert.equal(engine.match(cookie("IDE", "doubleclick.net")).providerId, "google");
});

test("functional cookies match with kind functional", () => {
  const engine = buildEngine(db);
  const socs = engine.match(cookie("SOCS", "google.com"));
  assert.equal(socs.kind, "functional");
  assert.equal(socs.providerId, "google");
});

test("no match for unknown or boundary-lookalike hosts", () => {
  const engine = buildEngine(db);
  assert.equal(engine.match(cookie("SID", "notgoogle.com")), null);
  assert.equal(engine.match(cookie("SID", "google.com.evil.test")), null);
  assert.equal(engine.match(cookie("random", "example.com")), null);
  assert.equal(engine.match(cookie("sessionid", "example.com")), null);
  assert.equal(engine.match(cookie("c_user", "neutral.test")), null);
  assert.equal(engine.match(null), null);
});

test("match results are cached and cache can be cleared", () => {
  const engine = buildEngine(db);
  const a = engine.match(cookie("SID", "google.com"));
  const b = engine.match(cookie("SID", "google.com"));
  assert.equal(a, b);
  engine.clearCache();
  const c = engine.match(cookie("SID", "google.com"));
  assert.notEqual(a, c);
  assert.equal(c.ruleId, a.ruleId);
});

test("providersForHost finds owning providers for popup display", () => {
  const engine = buildEngine(db);
  const google = engine.providersForHost("mail.google.com").map((p) => p.providerId);
  assert.ok(google.includes("google"));
  const neutral = engine.providersForHost("example.com");
  assert.deepEqual(neutral, []);
  assert.deepEqual(engine.providersForHost(""), []);
});

test("empty provider document yields an inert engine with errors", () => {
  const engine = buildEngine({ schemaVersion: 1, providers: [] });
  assert.equal(engine.providerCount, 0);
  assert.ok(engine.errors.length > 0);
  assert.equal(engine.match(cookie("SID", "google.com")), null);
});
