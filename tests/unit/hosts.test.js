import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeHost,
  isValidHostSuffix,
  hostMatchesSuffix,
  hostMatchesAny,
  hostOfUrl,
  normalizeSiteInput,
} from "../../src/rules/hosts.js";

test("normalizeHost strips dots and lowercases", () => {
  assert.equal(normalizeHost(".Google.COM"), "google.com");
  assert.equal(normalizeHost("google.com."), "google.com");
  assert.equal(normalizeHost(""), "");
  assert.equal(normalizeHost(undefined), "");
});

test("isValidHostSuffix accepts valid hostnames and rejects bad ones", () => {
  assert.equal(isValidHostSuffix("google.com"), true);
  assert.equal(isValidHostSuffix("accounts.google.co.uk"), true);
  assert.equal(isValidHostSuffix("localhost"), false);
  assert.equal(isValidHostSuffix(".google.com"), false);
  assert.equal(isValidHostSuffix("google.com."), false);
  assert.equal(isValidHostSuffix("Google.com"), false);
  assert.equal(isValidHostSuffix("google..com"), false);
  assert.equal(isValidHostSuffix("https://google.com"), false);
  assert.equal(isValidHostSuffix("google.com/path"), false);
  assert.equal(isValidHostSuffix("*.google.com"), false);
  assert.equal(isValidHostSuffix(""), false);
});

test("hostMatchesSuffix matches only on dot boundaries", () => {
  assert.equal(hostMatchesSuffix("google.com", "google.com"), true);
  assert.equal(hostMatchesSuffix("www.google.com", "google.com"), true);
  assert.equal(hostMatchesSuffix("accounts.google.com", "google.com"), true);
  assert.equal(hostMatchesSuffix("notgoogle.com", "google.com"), false);
  assert.equal(hostMatchesSuffix("google.com.evil.test", "google.com"), false);
  assert.equal(hostMatchesSuffix(".google.com", "google.com"), true);
  assert.equal(hostMatchesSuffix("", "google.com"), false);
});

test("hostMatchesAny checks multiple suffixes", () => {
  assert.equal(hostMatchesAny("accounts.google.com", ["bing.com", "google.com"]), true);
  assert.equal(hostMatchesAny("example.com", ["google.com", "bing.com"]), false);
  assert.equal(hostMatchesAny("example.com", []), false);
  assert.equal(hostMatchesAny("example.com", null), false);
});

test("hostOfUrl only accepts http(s)", () => {
  assert.equal(hostOfUrl("https://www.google.com/search?q=x"), "www.google.com");
  assert.equal(hostOfUrl("http://EXAMPLE.com:8080/"), "example.com");
  assert.equal(hostOfUrl("about:config"), "");
  assert.equal(hostOfUrl("moz-extension://abc/page.html"), "");
  assert.equal(hostOfUrl("not a url"), "");
});

test("normalizeSiteInput accepts urls, hosts, ports and dots", () => {
  assert.equal(normalizeSiteInput("https://www.Example.com/path?q=1"), "www.example.com");
  assert.equal(normalizeSiteInput(".example.com"), "example.com");
  assert.equal(normalizeSiteInput("example.com:8080"), "example.com");
  assert.equal(normalizeSiteInput("  Example.COM  "), "example.com");
  assert.equal(normalizeSiteInput(""), "");
});
