import test from "node:test";
import assert from "node:assert/strict";
import { cookieToRemoveDetails, cookieIdentityKey } from "../../src/rules/identity.js";

test("reconstructs url from secure, domain and path", () => {
  const details = cookieToRemoveDetails({
    name: "SID",
    domain: ".google.com",
    path: "/",
    secure: true,
    storeId: "default",
    firstPartyDomain: "",
  });
  assert.deepEqual(details, {
    url: "https://google.com/",
    name: "SID",
    firstPartyDomain: "",
    storeId: "default",
  });
});

test("http for insecure cookies and nested paths preserved", () => {
  const details = cookieToRemoveDetails({
    name: "x",
    domain: "accounts.google.com",
    path: "/accounts/edit",
    secure: false,
  });
  assert.equal(details.url, "http://accounts.google.com/accounts/edit");
  assert.equal(details.name, "x");
  assert.equal(details.firstPartyDomain, "");
});

test("keeps container store and partition identity verbatim", () => {
  const details = cookieToRemoveDetails({
    name: "xs",
    domain: "facebook.com",
    path: "/",
    secure: true,
    storeId: "firefox-container-3",
    firstPartyDomain: "example.org",
    partitionKey: { topLevelSite: "https://example.org" },
  });
  assert.equal(details.storeId, "firefox-container-3");
  assert.equal(details.firstPartyDomain, "example.org");
  assert.deepEqual(details.partitionKey, { topLevelSite: "https://example.org" });
});

test("omits partitionKey when absent or null", () => {
  const a = cookieToRemoveDetails({ name: "a", domain: "google.com", path: "/", secure: true, partitionKey: null });
  assert.equal("partitionKey" in a, false);
  const b = cookieToRemoveDetails({ name: "a", domain: "google.com", path: "/", secure: true });
  assert.equal("partitionKey" in b, false);
});

test("handles missing path and paths without leading slash", () => {
  assert.equal(cookieToRemoveDetails({ name: "a", domain: "google.com", secure: true }).url, "https://google.com/");
  assert.equal(
    cookieToRemoveDetails({ name: "a", domain: "google.com", secure: true, path: "sub" }).url,
    "https://google.com/sub",
  );
});

test("throws on malformed cookie", () => {
  assert.throws(() => cookieToRemoveDetails(null));
  assert.throws(() => cookieToRemoveDetails({ name: "a" }));
  assert.throws(() => cookieToRemoveDetails({ name: "a", domain: "" }));
});

test("identity key separates partitions and stores", () => {
  const base = { name: "SID", domain: "google.com", storeId: "default", firstPartyDomain: "" };
  const a = cookieIdentityKey(base);
  const b = cookieIdentityKey({ ...base, firstPartyDomain: "example.com" });
  const c = cookieIdentityKey({ ...base, storeId: "firefox-container-1" });
  assert.notEqual(a, b);
  assert.notEqual(a, c);
  assert.notEqual(b, c);
  assert.equal(a, cookieIdentityKey({ ...base, domain: ".google.com" }));
});
