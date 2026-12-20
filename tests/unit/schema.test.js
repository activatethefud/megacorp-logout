import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateProviders } from "../../src/rules/schema.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const db = JSON.parse(readFileSync(resolve(root, "src/data/providers.json"), "utf8"));

function clone() {
  return JSON.parse(JSON.stringify(db));
}

test("shipped providers.json validates cleanly", () => {
  const result = validateProviders(db);
  assert.deepEqual(result.errors, []);
  assert.equal(result.schemaVersion, 1);
  assert.ok(result.providers.length >= 3);
  for (const provider of result.providers) {
    assert.ok(provider.cookies.length > 0);
  }
});

test("invalid top-level documents are rejected", () => {
  assert.ok(validateProviders(null).errors.length > 0);
  assert.ok(validateProviders([]).errors.length > 0);
  assert.match(validateProviders({ ...db, schemaVersion: 2 }).errors[0], /schemaVersion/);
  assert.ok(validateProviders({ schemaVersion: 1, providers: [] }).errors.length > 0);
});

test("a broken provider is skipped without dropping the others", () => {
  const data = clone();
  data.providers.push({
    id: "broken",
    name: "Broken",
    preset: "core",
    defaultEnabled: true,
    hosts: ["broken.test"],
    cookies: [{ id: "broken.auth", kind: "auth", names: ["re:(["] }],
  });
  const result = validateProviders(data);
  assert.ok(result.errors.some((e) => e.includes("broken")));
  assert.equal(result.providers.some((p) => p.id === "broken"), false);
  assert.equal(result.providers.some((p) => p.id === "google"), true);
});

test("rule validation rejects bad kind, scope, names, hosts and duplicate ids", () => {
  const make = (rule) => {
    const data = clone();
    data.providers[0].cookies = [rule];
    const result = validateProviders(data);
    return { ...result, googlePresent: result.providers.some((p) => p.id === "google") };
  };
  assert.equal(make({ id: "x", kind: "weird", names: ["A"] }).googlePresent, false);
  assert.equal(make({ id: "x", kind: "auth", scope: "nope", names: ["A"] }).googlePresent, false);
  assert.equal(make({ id: "x", kind: "auth", names: [] }).googlePresent, false);
  assert.equal(make({ id: "x", kind: "auth", names: ["A"], hosts: [".bad..host"] }).googlePresent, false);
  assert.equal(make({ id: "x", kind: "auth", names: ["A"], domains: ["no scheme://"] }).googlePresent, false);
  assert.equal(make({ id: "BAD ID", kind: "auth", names: ["A"] }).googlePresent, false);
  assert.equal(make({ id: "x", kind: "auth", names: ["A"] }).googlePresent, true);
});

test("duplicate provider and rule ids are rejected", () => {
  const data = clone();
  data.providers.push(JSON.parse(JSON.stringify(data.providers[0])));
  const result = validateProviders(data);
  assert.ok(result.errors.some((e) => e.includes("duplicate provider id")));

  const data2 = clone();
  data2.providers[1].cookies[0].id = data2.providers[0].cookies[0].id;
  const result2 = validateProviders(data2);
  assert.ok(result2.errors.some((e) => e.includes("duplicate rule id")));
  assert.equal(result2.providers.some((p) => p.id === "microsoft"), false);
});

test("provider-scoped rules require hosts (own or provider-level)", () => {
  const data = clone();
  data.providers[0].cookies = [{ id: "g.x", kind: "auth", names: ["SID"], hosts: [] }];
  const result = validateProviders(data);
  assert.equal(result.providers.some((p) => p.id === "google"), false);
  assert.ok(result.errors.length > 0);
});

test("hosts are normalized to lowercase without dots", () => {
  const data = clone();
  data.providers[0].hosts = [".Google.COM", "google.com."];
  const result = validateProviders(data);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.providers[0].hosts, ["google.com"]);
});
