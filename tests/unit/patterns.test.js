import test from "node:test";
import assert from "node:assert/strict";
import { compilePattern, compilePatterns, matchName } from "../../src/rules/patterns.js";

test("exact patterns match only the exact name", () => {
  const p = compilePattern("SID");
  assert.equal(p.match("SID"), true);
  assert.equal(p.match("sid"), false);
  assert.equal(p.match("SIDCC"), false);
});

test("glob patterns are anchored and literal-escaped", () => {
  const p = compilePattern("__Secure-*PSID*");
  assert.equal(p.match("__Secure-1PSID"), true);
  assert.equal(p.match("__Secure-3PSIDTS"), true);
  assert.equal(p.match("__Secure-PSID"), true);
  assert.equal(p.match("x__Secure-1PSID"), false);
  assert.equal(p.match("__Secure-1PSID-x"), true);
  assert.equal(p.match("__Secure-1PAPISID"), false);

  const g2 = compilePattern("_gcl_*");
  assert.equal(g2.match("_gcl_au"), true);
  assert.equal(g2.match("_gcl_aw"), true);
  assert.equal(g2.match("_gclx"), false);

  const dotted = compilePattern("a.b*");
  assert.equal(dotted.match("a.bc"), true);
  assert.equal(dotted.match("axbc"), false);
});

test("regex patterns are anchored full-match", () => {
  const p = compilePattern("re:__Host-.*");
  assert.equal(p.match("__Host-GAPS"), true);
  assert.equal(p.match("x__Host-GAPS"), false);

  const partial = compilePattern("re:SID");
  assert.equal(partial.match("SID"), true);
  assert.equal(partial.match("SIDCC"), false);
});

test("invalid patterns throw", () => {
  assert.throws(() => compilePattern(""));
  assert.throws(() => compilePattern(null));
  assert.throws(() => compilePattern("re:"));
  assert.throws(() => compilePattern("re:(["));
  assert.throws(() => compilePatterns([]));
  assert.throws(() => compilePatterns("SID"));
});

test("matchName returns the first matching pattern", () => {
  const compiled = compilePatterns(["A", "re:B+", "C*"]);
  assert.equal(matchName("A", compiled).source, "A");
  assert.equal(matchName("BBB", compiled).source, "re:B+");
  assert.equal(matchName("Cxyz", compiled).source, "C*");
  assert.equal(matchName("nope", compiled), null);
  assert.equal(matchName(123, compiled), null);
});
