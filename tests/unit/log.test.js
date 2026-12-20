import test from "node:test";
import assert from "node:assert/strict";
import { appendLogEntry, pruneLog, makeLogEntry, LOG_CAP_DEFAULT } from "../../src/rules/log.js";

test("appendLogEntry keeps the newest entries up to cap", () => {
  let log = [];
  for (let i = 0; i < 5; i += 1) log = appendLogEntry(log, { n: i }, 3);
  assert.deepEqual(log.map((e) => e.n), [2, 3, 4]);
  assert.equal(log.length, 3);
});

test("appendLogEntry treats missing or invalid log as empty", () => {
  const a = appendLogEntry(undefined, { n: 1 });
  assert.equal(a.length, 1);
  const b = appendLogEntry("nope", { n: 1 }, -5);
  assert.equal(b.length, 1);
  assert.equal(LOG_CAP_DEFAULT, 500);
});

test("pruneLog trims to cap and handles non-arrays", () => {
  assert.deepEqual(pruneLog([1, 2, 3], 2), [2, 3]);
  assert.deepEqual(pruneLog(["a", "b"], 5), ["a", "b"]);
  assert.deepEqual(pruneLog(null, 5), []);
});

test("makeLogEntry records only metadata fields (no cookie value field)", () => {
  const entry = makeLogEntry({
    id: "1",
    ts: 123,
    action: "removed",
    providerId: "google",
    ruleId: "google.auth.session",
    kind: "auth",
    host: "google.com",
    cookieName: "SID",
    firstPartyDomain: "",
    storeId: "default",
    reason: "watch",
    // Anything extra passed must not be copied.
    value: "SECRET-SENTINEL",
  });
  assert.deepEqual(Object.keys(entry).sort(), [
    "action",
    "cookieName",
    "firstPartyDomain",
    "host",
    "id",
    "kind",
    "providerId",
    "reason",
    "ruleId",
    "storeId",
    "ts",
  ]);
  assert.equal("value" in entry, false);
  assert.ok(!JSON.stringify(entry).includes("SECRET-SENTINEL"));
});

test("makeLogEntry fills defaults for optional fields", () => {
  const entry = makeLogEntry({ id: "1", ts: 1, action: "sweep" });
  assert.equal(entry.providerId, null);
  assert.equal(entry.cookieName, null);
  assert.equal(entry.reason, "");
});
