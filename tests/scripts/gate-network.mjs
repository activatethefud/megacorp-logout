// Static gates (G1/G2/G3/G7 subset). Run: node tests/scripts/gate-network.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const failures = [];

function fail(message) {
  failures.push(message);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const srcFiles = walk(resolve(root, "src"));
const rel = (file) => relative(root, file);

// --- G1: no network APIs / remote URLs in extension source -----------------
const forbiddenTokens = [
  ["XMLHttpRequest", /XMLHttpRequest/],
  ["WebSocket", /\bWebSocket\b/],
  ["sendBeacon", /sendBeacon/],
  ["EventSource", /\bEventSource\b/],
  ["eval", /\beval\s*\(/],
  ["new Function", /new\s+Function\s*\(/],
  ["importScripts", /importScripts/],
];

for (const file of srcFiles) {
  if (!/\.(js|mjs|html|json|css)$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  const name = rel(file);
  const code = name.endsWith(".js") || name.endsWith(".html") ? text.replace(/\/\/[^\n]*/g, "") : text;

  for (const [label, regex] of forbiddenTokens) {
    if (regex.test(code)) fail(`G1: forbidden API ${label} in ${name}`);
  }

  // Remote URLs: only the SVG namespace is tolerated (none currently used).
  const urlMatches = code.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [];
  for (const url of urlMatches) {
    if (url.startsWith("http://www.w3.org/")) continue;
    fail(`G1: remote URL in source: ${name}: ${url}`);
  }

  // fetch() is allowed only to load the packaged provider database.
  if (/\bfetch\s*\(/.test(code)) {
    const allowlisted =
      name === "src/background/store.js" &&
      /api\.runtime\.getURL\("src\/data\/providers\.json"\)/.test(code) &&
      !/https?:\/\//.test(code);
    if (!allowlisted) fail(`G1: fetch() outside the packaged-DB loader (${name})`);
  }
}

// --- G3: no inline scripts / inline handlers in HTML ------------------------
for (const file of srcFiles.filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(file, "utf8");
  const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
  for (const tag of scripts) {
    if (!/\bsrc\s*=/.test(tag)) fail(`G3: inline script in ${rel(file)}`);
  }
  const handlers = html.match(/\son[a-z]+\s*=/gi) ?? [];
  for (const handler of handlers) fail(`G3: inline event handler in ${rel(file)}: ${handler.trim()}`);
}

// --- G2: manifest snapshot --------------------------------------------------
const manifest = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
const expectedPermissions = ["cookies", "storage", "alarms", "activeTab"];
const actualPermissions = [...(manifest.permissions ?? [])].sort();
if (JSON.stringify(actualPermissions) !== JSON.stringify([...expectedPermissions].sort())) {
  fail(`G2: permission set changed: ${JSON.stringify(actualPermissions)}`);
}
if (manifest.host_permissions || manifest.optional_permissions || manifest.optional_host_permissions) {
  fail("G2: unexpected host/optional permissions in M1 manifest");
}
if (manifest.manifest_version !== 3) fail("G2: manifest_version must be 3");
if (!manifest.background?.scripts || manifest.background?.service_worker) {
  fail("G2: background must be an MV3 event page with scripts (not service_worker) in Firefox");
}
if (!manifest.browser_specific_settings?.gecko?.id) fail("G2: missing gecko id");
if (manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required?.join() !== "none") {
  fail("G2: data_collection_permissions must declare none");
}

// Manifest references must exist on disk.
function checkPath(p) {
  const full = resolve(root, p);
  try {
    statSync(full);
  } catch {
    fail(`G2: manifest references missing file: ${p}`);
  }
}
for (const icon of Object.values(manifest.icons ?? {})) checkPath(icon);
for (const icon of Object.values(manifest.action?.default_icon ?? {})) checkPath(icon);
checkPath(manifest.action?.default_popup ?? "");
checkPath(manifest.options_ui?.page ?? "");
for (const script of manifest.background?.scripts ?? []) checkPath(script);

// --- G7: packaging hygiene --------------------------------------------------
if (manifest.version !== JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version) {
  fail("G7: manifest.json and package.json versions differ");
}

if (failures.length > 0) {
  console.error(`static gates failed (${failures.length}):`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(`static gates passed (${srcFiles.length} files checked)`);
