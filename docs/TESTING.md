# TESTING — test plan

The product's claim is a safety claim ("these cookies are gone and nothing else
was touched"), so tests are the deliverable's backbone. This document is the
concrete plan: what is tested at which level, how the real-Firefox harness
works, the case catalog, the gates per milestone, and the manual checklist.

Ground rules:

- **Zero runtime deps; dev tools only** (`geckodriver` binary, optional
  `certutil` from NSS, `web-ext`). Tests use Node's built-in runner and
  built-in `fetch`/`WebSocket` — no test framework needed.
- **No test hooks in production code.** Test-only behaviour (fixture provider
  hosts, short sweep interval) is produced by a build-time swap into a temp
  copy of `src/`.
- **Assert on observable browser state** (the cookie jar, page-visible
  `document.cookie`, server-received `Cookie` headers), not on internal calls.
  Internal logic is covered by unit tests.
- **No live provider traffic from automated tests.** Everything runs against a
  local fixture server on `.test`/`.localhost` names. Real sites are only used
  in the manual checklist with a throwaway account.
- **Never commit real cookie values, tokens, or account data.** Sanitizer
  strips values from captures.

---

## 1. Test levels

| Level | Runs in | Speed | Proves |
|---|---|---|---|
| **U — Unit** (`tests/unit/`) | `node --test`, no browser | seconds | Rule engine, decision truth table, identity reconstruction, validation, log/counters/allow logic |
| **R — Replay** (`tests/fixtures/captures/`) | `node --test` | seconds | Provider signatures against sanitized real cookie dumps; zero false positives on unrelated corpus |
| **I — Integration** (`tests/integration/`) | real Firefox 160+ via WebDriver BiDi + fixture server | minutes | Actual removal in the browser: partitions (dFPI), containers, timing, sweeps, prevention, UI pages |
| **G — Gates** (`tests/scripts/`) | Node + `web-ext` | seconds | No network egress, permission snapshot, no cookie values in log, lint, package hygiene |
| **M — Manual** (`tests/manual.md`) | human on real sites | ~30 min/release | Real sign-in flows, consent/captcha behaviour, Android degradation, AMO review smoke |

Everything below level M runs in CI (headless Firefox for I) and is required to
pass before a release.

---

## 2. Test build & harness (I-level)

### 2.1 Test build (`scripts/build-test-ext.mjs`)

Copies `src/` + `manifest.json` to a temp dir and applies only build-time
swaps:

1. `providers.json` → fixture copy: real provider rules mirrored onto `.test`
   hosts (e.g. `google.test`, `accounts.google.test`, `doubleclick.test`,
   `facebook.test`, `example.test`) plus the same `anyHost` pixel names and
   functional names. Real provider hostnames are not resolvable in the
   fixture and stay out of automated tests.
2. `settings.defaults.js` → `sweepIntervalSeconds: 2` (prod default 300),
   `fightWindowSeconds: 5`, `fightThreshold: 3`.
3. Nothing else. No conditionals, no `if (TEST)` branches in `src/`.

### 2.2 Fixture profile (`tests/helpers/profile.mjs`)

Temp Firefox profile with prefs:

- `network.dns.localDomains` = `google.test,accounts.google.test,youtube.test,doubleclick.test,facebook.test,microsoft.test,login.microsoft.test,example.test,neutral.test,app.test` (verify exact pref name/behaviour in M0; fallback is an `/etc/hosts` block or a tiny DNS server)
- `browser.menu.showHomePage=never`, telemetry off, `browser.startup.page=0`
- test CA trusted in the profile NSS DB (via `certutil`) so `https://*.test`
  works for `Secure` cookie tests
- extension installed with `webExtension.install` (BiDi) — it returns the
  temporary addon id/UUID, which also gives us `moz-extension://<uuid>/options.html`
  for UI tests
- optional pre-seeded cookies.json written into the profile before launch for
  the "cookies exist before the extension starts" sweep tests

### 2.3 BiDi client (`tests/helpers/bidi.mjs`)

Minimal WebDriver BiDi client built on Node's global `fetch` + `WebSocket`
(~150 lines): launch geckodriver, `session.new` with `moz:firefoxOptions`,
subscribe to `log.entryAdded`, helpers:

- `navigate(url)`, `evaluate(expr)` in a tab/browsing context
- `getCookies(filter)` via `storage.getCookies` — returns **all** cookies
  including `partitionKey`, `httpOnly`, and store/container info; this is the
  ground truth for "gone"
- `installExtension(path)` / `setPreference`
- `pollUntil(fn, {timeoutMs, intervalMs})` — the only waiting primitive (no
  bare sleeps)

Note (M0): confirm the exact BiDi `storage.getCookies` filter/`partitionKey`
shape on Firefox 160 and adjust the assertion helpers. If BiDi cookie
introspection has gaps (e.g. containers), fall back to a server echo endpoint
plus the extension's exported audit log.

### 2.4 Fixture server (`tests/helpers/fixture-server.mjs`)

Node `http`/`https` server, two loopback sites (`127.0.0.1` vs `localhost` or
`.test` names) so cross-site/partition scenarios are real. Routes:

| Route | Purpose |
|---|---|
| `/set?site=…&names=…&attrs=…` | Responds with `Set-Cookie` headers (server-set, incl. `HttpOnly`, `Secure`, `Domain`, `Path`, `Max-Age`) and returns JSON |
| `/page/set-js?…` | HTML page that writes cookies via `document.cookie` and then reports `document.cookie` to the server |
| `/page/iframe?provider=…` | Neutral top-level page embedding `<iframe src="https://provider.test/set?…">` — dFPI third-party partition scenario |
| `/page/loop?name=…&everyMs=…` | Re-set loop: JS re-writes a cookie on an interval and counts writes; exposes a stop flag |
| `/page/storage?keys=…` | Writes localStorage/IndexedDB keys, reports success (M2) |
| `/page/control` | Neutral page with unrelated cookies, never any provider cookie |
| `/echo` | Returns received request `Cookie` header and `Set-Cookie` result; also reports any cookie values seen (for leak checks) |
| `/redirect-auth` | 302 with mixed `Set-Cookie` (auth + functional + unrelated) to a landing page — redirect integrity test |
| `/pixel.js` | Script that sets an `anyHost` pixel cookie on the current neutral site |

The server logs every received request with its `Host` and cookie header, so
tests can assert the server-side view too.

### 2.5 How assertions are phrased

- **Reactive SLA (M1)**: cookie set → `pollUntil(no such cookie in jar)` must
  succeed within **250 ms**; and a page that sets the cookie, waits 500 ms, and
  reads `document.cookie` must not see it.
- **Prevention SLA (M2)**: after a server `Set-Cookie` response, a page reading
  `document.cookie` **synchronously on load** never sees the matched cookie.
  Deterministic — no polling.
- **No-collateral**: snapshot of all cookie identities before/after; the diff
  must be exactly the expected set (same names kept, same partitions kept,
  other stores untouched).
- Tests fail on any unexpected `log.entryAdded` error from the extension
  (uncaught background errors are test failures, not warnings).

---

## 3. Unit test plan (U)

Files: `tests/unit/*.test.mjs`, one per module in `src/rules/` and
`src/background/`. Marked `[M1]`, `[M2]`, `[M3]`.

| ID | Subject | Cases |
|---|---|---|
| **U1** | Provider schema validation `[M1]` | valid minimal + full entry; rejects: missing/duplicate `id`, unknown `kind`/`scope`, invalid regex, empty `names`, non-array `hosts`, bad host (leading dot, uppercase normalised), unknown top-level field, bad `schemaVersion`; **one bad entry disables only itself** and the rest still load |
| **U2** | Name matching `[M1]` | exact; `*` glob (`__Secure-*PSID*`); `re:` anchored (partial match must NOT match); case sensitivity (cookie names are case-sensitive — match exact); escaped regex chars |
| **U3** | Host matching `[M1]` | suffix on dot boundary: `google.test` matches `google.test`, `www.google.test`, `accounts.google.test`; **not** `notgoogle.test`, `google.test.evil.test`; rule-level `hosts` override provider hosts; `domains` on anyHost rules |
| **U4** | `anyHost` semantics `[M1]` | `_fbp` host-only on `neutral.test` removed; `_fbp` on provider host removed; name-only rule without `anyHost` on neutral host **not** removed; provider cookie in a third-party partition matched; lookalike names (`sid`, `sessionid`, `csrftoken`, `_ga_XYZ`) on provider hosts where not listed are not removed |
| **U5** | `decide()` truth table `[M1]` | table-driven over: provider on/off × kind auth/tracker/functional × scope provider/anyHost × permanent provider allow × permanent site allow × temp allow (before/at/after expiry) × kill switch × container-mode store allow × aggressive mode off. One row per combination; expect `{action, ruleId, reason}` |
| **U6** | Cookie URL reconstruction `[M1]` | domain `google.test` vs `.google.test` (leading dot stripped); host-only subdomain; `path` `/`, `/accounts`, `/a/b`; `secure` true/false → https/http; IPv6 literal host; port-less URL |
| **U7** | Removal identity pass-through `[M1]` | jest-free stub of `cookies.remove`: all of `name`, `storeId`, `firstPartyDomain`, `partitionKey` passed verbatim; `firstPartyDomain: ""` vs `null` preserved; `partitionKey: null` preserved; no call for unmatched/ignored events |
| **U8** | `onChanged` filtering `[M1]` | `removed: true` events ignored (no self-loop); `expired`/`evicted` causes ignored; overwrite of a matched cookie still re-removes; duplicate enqueues deduped |
| **U9** | ActionQueue `[M1]` | dedupe by identity; concurrency cap; retry once on failure; failure logged, not thrown; remove of already-gone cookie is a no-op success |
| **U10** | Fight counter `[M1/M2]` | sliding window increment/reset/threshold; per `(host, name)` isolation; survives event-page restart (storage.session hydrate); threshold at exactly `N`; clock injected |
| **U11** | Audit log ring buffer `[M1]` | capacity eviction (oldest); ordering; monotonic `seq`; **never stores cookie `value`** (sentinel test); survives reload; export JSON schema; clear |
| **U12** | Allowlist & deadlines `[M1]` | temp allow stores absolute epoch ms; expired on load is ignored and swept; temp allow provider list; permanent site/provider allow; revoke; conflict resolution order matches ARCHITECTURE decision order |
| **U13** | Sweep planner `[M2]` | candidate host list from enabled providers only; anyHost → full getAll; provider disabled contributes no hosts; expiry pruning |
| **U14** | Storage-cleanup selector `[M2]` | picks only matched auth origins; skips origins of active tabs; dedupe; empty when disabled |
| **U15** | Set-Cookie header filter `[M2]` | mixed header string keeps unmatched names and non-cookie headers; parses `name` before `=`; multiple `Set-Cookie` values; `Domain=` attribute considered for rule match; malformed header left untouched |
| **U16** | Settings & import/export `[M1/M2]` | defaults; validation of imported JSON (unknown provider ids dropped, bad versions rejected); round-trip idempotent; forward-compat field preservation |
| **U17** | Providers DB lint `[M1]` | ids unique across providers and rules; all patterns compile; **anyHost rule names must be in the reviewed allowlist** (adding one fails the test until the list is updated in the same commit); no cookie name classified both auth and functional for the same provider |
| **U18** | Container-mode decision `[M3]` | only `firefox-container-<throwaway>` store allowed; `default` and other containers still removed; container id missing from settings → fail closed (remove) |

---

## 4. Replay test plan (R)

Captures are sanitized dumps produced by the capture workflow in
`PROVIDERS.md` (`tests/fixtures/captures/<provider>/<date>.json`: names,
domains, paths, attributes, `firstPartyDomain`/partition, **no values**), plus
a curated unrelated corpus (`tests/fixtures/corpus/unrelated.json` — cookies
from 30+ ordinary sites and apps, including lookalike names).

| ID | Test |
|---|---|
| **R1** | For each provider capture: the engine removes exactly the `auth`+`tracker` set and keeps `functional` and unknown cookies |
| **R2** | Unrelated corpus: zero matches across all providers (a failure means a pattern is over-broad) |
| **R3** | Same capture with provider disabled → zero removals |
| **R4** | Capture metadata: every fixture file carries capture date + Firefox version + capture tool; a stale fixture (> 12 months) warns in CI output (does not fail) |
| **R5** | Third-party partition captures: cookies under `firstPartyDomain` other than their own host are matched and removed |

Captures are refreshed by the capture helper during M0/M1 for the Core
providers and whenever `providers.json` changes.

---

## 5. Integration test catalog (I)

Each test: fresh profile where noted, deterministic waits only, assertion on
jar + page + server views. "Fresh" = fresh profile; otherwise tests share a
profile sequentially and clean up by explicit state reset.

### Removal (M1)

| ID | Scenario | Expected |
|---|---|---|
| **I1** | Fresh profile. Visit provider host page, server sets each non-`anyHost` auth/tracker cookie of a Core provider (one per request + one combined) | All matched cookies absent from jar within 250 ms; page reading `document.cookie` after 500 ms sees none |
| **I2** | Same for JS-set (`document.cookie`) auth/tracker cookies (non-HttpOnly) | Same |
| **I3** | `HttpOnly; Secure` cookie over `https://provider.test` | Removed like any other (jar-based assertion) |
| **I4** | Session cookie (no expiry) and persistent cookie (`Max-Age=1y`) | Both removed |
| **I5** | Functional cookies (`SOCS`, `CONSENT`, `AEC`, `csrftoken` per fixture) + unknown cookie on provider host | Present, untouched |
| **I6** | Cookie on `accounts.google.test` and on `www.google.test` vs `neutral.test` lookalike name | Matched sites removed; `neutral.test` renamed cookie untouched |
| **I7** | Domain cookie `.google.test` set by `www.google.test`; nested path `/accounts/edit` | Removed via reconstructed URL; all matching cookies gone |
| **I8** | `anyHost` pixel cookie set on `neutral.test` by page JS and by server | Removed on the neutral site; unrelated cookie from same page stays |
| **I9** | No-collateral snapshot: on `neutral.test` with 5 unrelated cookies + 1 matched, only the matched identity disappears; other stores/partitions unchanged |

### Partitions & containers (M1)

| ID | Scenario | Expected |
|---|---|---|
| **I10** | dFPI: `neutral-a.test` and `neutral-b.test` each embed `google.test/set` iframe setting `SID` | Both partitioned cookies removed (each its own partition); unpartitioned `google.test` cookie (set by direct visit) removed independently; no error when one partition absent |
| **I11** | Direct visit to `google.test` sets `SID` partitioned to `google.test`; embed in `neutral.test` sets `SID` partitioned to `neutral.test`; remove in one partition only via allow-state difference? (simpler) revoke allow → both gone | Removal targets exact partition: after allowing provider in one state... **assertion:** jar diff never shows cross-partition deletion: removing partition A leaves partition B until its own event/sweep |
| **I12** | Container: enabled provider cookie in `default` and in `firefox-container-1` | Removed in both stores |
| **I13** | `Kill session now` from popup/options across providers, stores, partitions | All matched gone; unrelated untouched; counters/log match |
| **I14** | Sweep on startup: profile pre-seeded with matched cookies (incl. partitioned) before extension launch; also "provider enabled later" (disable → set cookie → enable) | Removed by startup/enable sweep |
| **I15** | Sweep on alarm: test build 2 s interval; plant cookies while extension event page is suspended/unloaded (M0-verified method) | Removed within 2 sweeps; log shows sweep reason |
| **I16** | Sweep on tab navigate to provider host | Run triggered; matched cookies gone before/at load complete |
| **I17** | Event-page restart mid-session: suspend/unload background, set matched cookie, Navigate/await wake | Removed; no duplicate log entries for same identity; counters consistent |

### Allowlist / UX (M1)

UI tests navigate to `moz-extension://<uuid>/options.html` / `popup.html` in a
tab and drive it with `evaluate` (click, input). Popup chrome-only behaviour
(activeTab grant from toolbar click) is covered in manual tests.

| ID | Scenario | Expected |
|---|---|---|
| **I18** | Temporary allow via popup/options with short test deadline | During window cookies persist; after deadline they are removed on next event/sweep without user action |
| **I19** | Restart during temporary allow | Remains allowed before deadline; removed after (deadline persisted, timer rebuilt) |
| **I20** | Permanent provider allow and permanent site allow | No removals for that provider/site; other providers still enforced; revoke resumes removal immediately |
| **I21** | Onboarding flow on fresh profile | Core preset pre-selected; first sweep runs; count shown matches planted cookies; completing onboarding writes settings |
| **I22** | Popup state on provider host vs neutral page | Shows correct matched/kept counts from cache; "Kill session now" triggers I13 |
| **I23** | Disable/enable provider toggle | Decision cache rebuilt; disabling stops removals immediately; enabling triggers sweep |
| **I24** | Log & export | Every removal has a log entry with provider, rule id, host, cookie name, partition/store; exported JSON contains **no cookie values** (sentinel value never appears anywhere in `storage.local`) |
| **I25** | Kill switch | Forces zero removals even with cookies present; turning it on sweeps nothing; turning off resumes enforcement + sweep |

### Prevention & storage (M2)

| ID | Scenario | Expected |
|---|---|---|
| **I26** | Server response `Set-Cookie: SID=…; Path=/; HttpOnly` on `google.test`; page reads `document.cookie` on load (also after XHR) | Page never sees `SID`; jar never contains it (prevention, not reactive) |
| **I27** | Response with `Set-Cookie` combining multiple cookies (auth + functional + unrelated) | Only matched values stripped; others set normally |
| **I28** | `/redirect-auth`: 302 to landing page carrying auth + functional + unrelated cookies | Redirect completes; landing page loads; only matched stripped; location/history intact |
| **I29** | `anyHost` pixel cookie set by server on `neutral.test` (not a provider host) | Stripped at response; no removal needed; page still runs |
| **I30** | Re-set loop page (`loop?name=SID&everyMs=50`): M1 build behaviour | Removals are rate-limited (no unbounded queue), fight counter reaches threshold, log/badge marks "fighting"; cookie absent in jar at quiescent poll |
| **I31** | Same loop on M2 build | Escalates to `Set-Cookie` strip (if server-driven) or records "JS-fighting" (if JS-driven — network strip cannot stop `document.cookie`; reactive path + rate limit + badge); loop's own write counter shows suppression where applicable; CPU bounded |
| **I32** | Storage cleanup: visit `accounts.google.test` writing localStorage + IndexedDB token; navigate away / close tab; trigger sweep | Storage cleared within one sweep; while the tab is still on the origin, nothing cleared |
| **I33** | Storage cleanup does not touch origins of other providers/sites | Unrelated origin localStorage survives |
| **I34** | Optional-permission flow: extension installed without webRequest/host perms | M1 reactive path still works; prevention disabled and UI explains how to enable; granted → I26 passes (permission UI itself manual) |
| **I35** | Android degradation (if device/emulator available in CI matrix, else manual) | No webRequestBlocking listener registered/error; reactive removal works |

### Containers mode (M3)

| ID | Scenario | Expected |
|---|---|---|
| **I36** | Container mode on: throwaway container created; visit `google.test` inside container, sign-in-style auth cookie set by page | Cookie persists (not removed) in that container store only |
| **I37** | Same provider in a default-window tab while container mode on | Removed there as usual |
| **I38** | Close throwaway container; trigger sweep | Container's cookies gone with it; no stale store ids in counters/config; recreating container works |
| **I39** | Temporary allow active for provider + container mode interaction | Decision order as specified: allow applies to all stores, container exception scoped to its store |

### Performance / soak (M1–M3)

| ID | Scenario | Threshold (tune in M0) |
|---|---|---|
| **I40** | Sweep with 2 000 cookies in jar (fixture mix) | Sweep wall time < 500 ms in profiling build; no blocking UI |
| **I41** | Idle CPU with no cookie activity, 2 s alarm build | Event page wake-to-sleep < 50 ms; steady-state negligible |
| **I42** | 10-minute loop page soak with fight escalation | Memory stable; queue bounded; no log flooding (rate-limited log entries) |
| **I43** | Cold browser start with 500 pre-existing cookies | Enforcement active by first navigation; startup sweep completes < 2 s |

---

## 6. Gate tests (G) — static & packaging

Run before every commit/release; all are hard gates.

| ID | Gate |
|---|---|
| **G1** | **Zero-network scan**: source scan rejects `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `navigator.sendBeacon`, `EventSource`, `importScripts` (remote), `<script src="http…">`, and any `http(s)://` URL in `src/` except documentation comments/allowlisted fixture endpoints (none in prod). Runtime: local proxy/monitor in the integration harness sees zero requests from the extension origin during the full I-suite |
| **G2** | **Manifest snapshot**: exact permission set, host permissions, MV3 keys, no `service_worker`, `gecko.id` present — test fails on any diff until updated deliberately |
| **G3** | **CSP / no dynamic code**: no inline scripts in HTML, no `eval`/`new Function`, default MV3 CSP, no remote resources |
| **G4** | **No secret data in logs**: unit + integration sentinel test (a cookie value `SENTINEL-<random>` never appears in `storage.local` log or export) |
| **G5** | **Provider DB lint**: schema validation + U17 rules; anyHost names allowlist reviewed |
| **G6** | `web-ext lint` zero errors (warnings triaged in release notes) |
| **G7** | **Package hygiene**: no source maps, no minification/obfuscation, no `node_modules`/dev files in xpi, deterministic file list, `manifest.json` version matches changelog |
| **G8** | **Docs consistency**: ROADMAP acceptance items reference test IDs; `docs/manifest` permission table matches manifest snapshot |
| **G9** | **AMO declaration**: data-collection = none; reviewer notes present; privacy policy doc present |

---

## 7. Manual real-site checklist (M) — `tests/manual.md`

Run before each release and after any provider rule change, with a dedicated
throwaway account and a **fresh Firefox profile** (not the personal one).

**Setup:** install from the built xpi; onboarding Core preset; note time.

**Sign-out guarantee (core providers, each):**
1. Google: browse Search, YouTube, Maps, Gmail. Confirm no session (signed out everywhere), no matched cookie in devtools storage inspector, `SOCS`/consent dialog does not loop, Search does not trap in CAPTCHA on normal browsing, extension log shows removals with correct rule ids.
2. Microsoft: browse Bing, Outlook.com, MSN, Teams web. Signed out; `ESTSAUTH*` never present; Bing search works.
3. Meta: browse Facebook, Instagram, Threads (logged out), and 3 third-party sites with login/pixel embeds. `c_user`/`xs`/`_fbp` absent or removed immediately; page renders.

**Break-glass path:**
4. Temporary allow 15 min → sign in to Google → works inside window → wait/force expiry → swept out, signed out.
5. Permanent provider allow → sign in → persists; revoke → removed.
6. Kill session → all providers signed out in one action.

**Network prevention (M2, if enabled):**
7. Devtools network: sign-in response `Set-Cookie` is stripped for matched names; site does not enter a signed-in state that survives reload; no navigation/redirect breakage.
8. YouTube watch page, Google Maps embed on third-party site, Outlook login redirect, Facebook embedded post/video — all functional logged out or degrade gracefully without blank pages.

**Storage cleanup (M2):**
9. After signed-out Google property visits, devtools Application → localStorage/IndexedDB on auth origins empty; nothing cleared on the current active tab while using it.

**Container mode (M3):**
10. Sign in inside throwaway container → works there; default window still signed out; close container → session gone.

**Degradation & platform:**
11. Firefox Android (if available): extension enables, reactive path works, prevention setting explains unavailability or is hidden, no errors.
12. Service-worker-suspended soak: leave browser open 30 min on mixed sites; re-check jar/log; no missed cookies.
13. Captcha/consent friction: note any new bot-check or consent loops vs previous release.
14. AMO-style install/uninstall: install from zip in a clean profile, verify permissions prompt text is accurate, uninstall leaves no extension data (cookies already removed).

**Records:** date, Firefox version, addon version, PASS/FAIL per item, screenshots/notes appended to release notes. Any provider signature discrepancy opens a capture + fixture PR before release.

---

## 8. CI pipeline & release gates

Local `npm test` and CI run the same stages, fail-fast ordering by cost:

1. **Unit + replay + gates** (`node --test tests/unit tests/replay`, gate scripts) — every push.
2. **Build test extension** (`scripts/build-test-ext.mjs`) + `web-ext lint`.
3. **Integration** (headless Firefox + geckodriver) — full I catalog on push to main and on PRs touching `src/`; nightly on a subset (smoke set: I1–I9, I10, I12, I14, I26, I30) with the full run weekly.
4. **Matrix**: Firefox current stable + ESR; latest release only on PRs if runtime matters. Nightly informational (not gating).
5. **Zero-network runtime monitor** wraps the integration run (G1).
6. **Release**: all gates green, full I suite, manual checklist M completed and attached, `web-ext build` artifact produced from a tagged commit, version/changelog bumped, manual regression compared against fixture captures.

**Determinism & flakiness policy:**
- No `sleep`; only `pollUntil` with deadlines and explicit failure messages including the last observed jar snapshot for the domain.
- Each integration test is independent enough to run alone (`--test-name-pattern`) and clean up via shutdown of its profile (fresh profile per test group, one BrowserSession per file; reuse within file).
- Known-flaky list is empty by policy: a flake is quarantined immediately with an issue, not retried silently (max 1 retry allowed for the whole suite, logged).
- Timing thresholds in I40–I43 are tuned once on the reference machine in M0 and stored in `tests/thresholds.json`, not hardcoded guesses.

**Coverage expectations:** every rule in `decide()` (U5), every message
type in ARCHITECTURE's flows, every permission in the manifest snapshot, every
milestone acceptance criterion mapped to at least one test ID (ROADMAP cross-ref).
Line coverage is not a target; branch coverage of decision logic and rule
matching is expected to be exhaustive by construction.

---

## 9. Test file layout

```
tests/
  unit/            u01-schema.test.mjs, u05-decide.test.mjs, …   (node --test)
  replay/          replay.test.mjs
  integration/     i01-removal.test.mjs, i10-partitions.test.mjs, … (one file per group)
  helpers/         bidi.mjs, fixture-server.mjs, profile.mjs, build-test-ext.mjs, capture-import.mjs
  fixtures/
    providers.test.json      fixture provider DB for .test hosts
    captures/<provider>/*.json
    corpus/unrelated.json
  scripts/         gate-network.mjs, gate-manifest.mjs, gate-hygiene.mjs
  thresholds.json
  manual.md
```

`package.json` scripts: `test` (unit+replay+gates), `test:integration`,
`test:all`, `lint:ext`, `build:test-ext`.
