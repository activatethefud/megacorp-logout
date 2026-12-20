# ARCHITECTURE

Firefox WebExtension, Manifest V3, plain ES modules, no build step, no runtime
dependencies.

## Runtime shape

```
                ┌──────────────────────── background event page ────────────────────────┐
                │                                                                       │
 cookies.onChanged ──▶ DecisionCache (sync map: host+name→rule) ──▶ ActionQueue ──▶ cookies.remove()
                │            ▲                    │                                       │
 providers.json ─┴─▶ RuleEngine (pure)             ├──▶ AuditLog (storage.local ring)     │
 (loaded once,                                    │                                       │
  validated)                                      └──▶ Counters (storage.session)        │
                │                                                                       │
 alarms(5m) / tabs.onUpdated(matched host) ──▶ Sweep ──▶ cookies.getAll() ──▶ same DecisionCache
                │                                                                       │
 webRequest.onHeadersReceived (M2, opt-in host perm) ──▶ strip Set-Cookie for matched cookies
                │                                                                       │
                └───────────────────────────────────────────────────────────────────────┘
   popup / options / onboarding  ◀──▶  runtime messages  ◀──▶ background
```

Background is an **event page** (`background: {scripts, type: "module"}`).
Firefox does not support `service_worker` in MV3; and the page can be unloaded
at any time. State that must survive is in `storage.local` (settings, log,
allow deadlines) or `storage.session` (counters, decision cache seed). The
derived decision cache is rebuilt from config on wake (cheap: a few hundred
patterns).

## Permissions

| Permission | Phase | Purpose |
|---|---|---|
| `cookies` | M1 | read + remove matched cookies (all stores/partitions). In Firefox the `cookies` permission alone grants this — **no host permissions needed for M1** (verify in M0; Chrome differs) |
| `storage` | M1 | settings, allow deadlines, audit log, session counters |
| `alarms` | M1 | periodic sweep |
| `activeTab` | M1 | popup reads current tab URL on toolbar click (no `tabs` needed) |
| host permissions `<all_urls>` | M2 (optional) | needed for `webRequest` on provider/pixel responses and host-scoped `browsingData`; requested via optional permission flow with explanation, not at M1 install |
| `webRequest`, `webRequestBlocking` | M2 (optional) | strip `Set-Cookie` at response time |
| `browsingData` | M2 | clear localStorage/IndexedDB for auth hosts (hostnames filter only) |
| `contextualIdentities` | M3 | container mode |
| `notifications` | M3 | fight/escalation notices |
| `declarativeNetRequest` | never | Chrome mechanism; Firefox MV3 keeps blocking `webRequest` |

No `management`, no `scripting` unless a content script becomes necessary, no
`tabs`, no remote hosts. `browser_specific_settings.gecko.id` fixed at first
submission. Note: `cookies.getAll({})` works across hosts with just `cookies`
in Firefox; if M0 finds otherwise, add the host permission with an onboarding
reason and update the manifest snapshot test.

## Data model

### Provider knowledge base (`src/data/providers.json`)

```jsonc
{
  "schemaVersion": 1,
  "updated": "2026-12-19",
  "providers": [
    {
      "id": "google",
      "name": "Google / Alphabet",
      "defaultEnabled": true,
      "hosts": ["google.com", "accounts.google.com", "youtube.com", "gstatic.com",
                "googlesyndication.com", "doubleclick.net", "google-analytics.com"],
      "mustMatchHostSuffix": true,
      "cookies": [
        // auth
        { "id": "google.auth.psid", "kind": "auth",
          "names": ["SID", "HSID", "SSID", "APISID", "SAPISID",
                    "__Secure-1PSID", "__Secure-3PSID",
                    "__Secure-1PAPISID", "__Secure-3PAPISID",
                    "__Secure-1PSIDTS", "__Secure-3PSIDTS",
                    "__Secure-1PSIDCC", "__Secure-3PSIDCC", "SIDCC",
                    "LSID", "__Host-GAPS", "ACCOUNT_CHOOSER"],
          "hosts": ["google.com", "accounts.google.com", "youtube.com"] },
        // tracking identifiers
        { "id": "google.tracker.nid", "kind": "tracker",
          "names": ["NID", "ANID", "1P_JAR", "PREF"], "hosts": ["google.com"] },
        // third-party pixels / widgets (any site)
        { "id": "google.tracker.thirdparty", "kind": "tracker",
          "scope": "anyHost",
          "names": ["_gcl_au", "_gcl_aw", "_gcl_dc", "_ga", "_gid", "_gat"],
          "domains": ["google.com", "doubleclick.net", "googlesyndication.com"] },
        // functional — kept by default
        { "id": "google.functional.consent", "kind": "functional",
          "names": ["SOCS", "CONSENT", "AEC", "SEARCH_SAMESITE"],
          "hosts": ["google.com"] }
      ],
      "storage": {
        "origins": ["accounts.google.com", "myaccount.google.com"],
        "localStorageKeys": [], "indexedDB": true
      }
    }
  ]
}
```

Rules the engine honours:

- `kind`: `auth` | `tracker` | `functional`. Only `auth` and `tracker` are
  removed by default; `functional` is kept (and only exists so the audit log can
  explain kept cookies, plus future "aggressive" mode).
- Matching keys: exact `names`, globs (`*`), or anchored regexes prefixed `re:`
  — compiled once at load, cached in `DecisionCache` keyed by lowercase cookie
  name against candidate providers for the cookie's host.
- Scope: by default a cookie rule matches only cookies whose host is in
  `hosts`/`domains` (suffix match on dot boundary). `scope: "anyHost"` is for
  third-party pixel cookies that can be set on any site — and then the cookie's
  own host must still be one of `domains` (e.g. `_fbp` on `example.com` is
  host-only and set by Meta's script on `example.com`; matching is by name +
  the fact that it was set on `example.com`, see PROVIDERS). *This distinction
  is a known subtlety — see PROVIDERS "third-party pixel cookies".*
- Unknown cookie → no action. No removal without a matched rule id.

### In-memory / ephemeral

- `DecisionCache`: `host → Map<name, {providerId, ruleId, kind, scope}>` and
  `cookieHost → provider[]`; rebuilt at event-page startup and after provider
  config change.
- `ActionQueue`: dedupes removes by cookie identity; drains concurrently with a
  small cap; retries once on transient failure.
- `Counters` (`storage.session`): per-provider removals since browser start,
  fight counters.
- `storage.local`: `settings`, `allowlist` (with absolute expiry epoch ms),
  `log` (ring buffer), `logSeq`.

### Cookie identity (must be preserved verbatim)

From `cookies.Cookie`: `name`, `domain`, `path`, `secure`, `storeId`,
`firstPartyDomain`, `partitionKey`, `httpOnly`, `session`, `expirationDate`.
Removal call:

```js
browser.cookies.remove({
  url: `${cookie.secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${cookie.path}`,
  name: cookie.name,
  storeId: cookie.storeId,              // "default" or "firefox-container-N"
  firstPartyDomain: cookie.firstPartyDomain, // "" / null when unpartitioned under dFPI
  partitionKey: cookie.partitionKey      // modern storage partitioning, pass through
});
```

Round-trip test in TESTING asserts `cookies.getAll` before/after for the exact
identity; any mismatch is a P0 bug.

## Event flows

### A. Cookie set while browsing (reactive)

1. `cookies.onChanged` fires (causes: `explicit`, `overwrite`, `expired`,
   `evicted`, …). Ignore `removed` and `expired`.
2. Read `change.cookie`. Determine matched rule **synchronously** from
   `DecisionCache` via cookie domain + name (+ `firstPartyDomain` for the
   third-party case if needed).
3. If matched and provider enabled, not allowlisted, not in a logged-in-allow
   window → enqueue remove; else do nothing.
4. Remove completes → append audit entry (batched), bump counter, increment
   `(cookieDomain, cookieName)` fight counter if the same identity appeared
   > threshold (default 5 in 60 s) → M2 escalation.

Note: `onChanged` for `removed` fires from our own removal — must not re-loop
on it (ignore events with `removed: true`).

### B. Sweep (missed events / startup / alarm)

1. Triggers: `runtime.onStartup`, `runtime.onInstalled`, `alarms` every 5 min
   (plus one 15 s after startup), `tabs.onUpdated` when the tab host matches a
   provider host, popup "Clear now", options enable-provider.
2. Build candidate host list = all enabled providers' hosts (suffix forms with
   and without leading dot) + `anyHost` pixel cookie names (these require a
   full `cookies.getAll({})` pass).
3. `cookies.getAll({})` (with `firstPartyDomain: null` to include dFPI
   partitions — verify on M0) → filter → remove via identity call.
4. Also sweep temporary-allow expiries and prune old log entries.

`cookies.getAll({})` cost: hundreds of cookies, milliseconds; 5-minute cadence
is negligible. Avoid per-tab scans.

### C. Network-layer prevention (M2, opt-in)

1. `webRequest.onHeadersReceived` on `main_frame`/`sub_frame`/`xmlhttprequest`
   for provider hosts — only after the required host permission is granted.
2. Look at response `Set-Cookie` headers; parse `name=` and domain attribute;
   match against the same rule engine.
3. Drop matched header values (keep others). This prevents the cookie from
   existing at all, so the page's JS never reads an auth cookie and no
   re-set/remove race occurs.
4. If stripping fails too often (fight threshold), surface badge + log.
5. Constraints: Android Firefox lacks blocking webRequest → feature disabled
   there, reactive path still works. Must never break redirects (cookie is the
   only thing removed; headers otherwise passed through). `onHeadersReceived`
   has no access to response body — fine.

### D. Storage cleanup (M2)

For matched `storage.origins` (e.g. `accounts.google.com`):
`browsingData.remove({hostnames}, {localStorage: true, indexedDB: true,
serviceWorkers: true?})` in Firefox — check what's supported; skip if any
tab has an active site on that origin to avoid yanking data under a live page
(sweep-on-idle/navigation only). Note: never use `browsingData.removeCookies`;
it is domain-blanket and not partition-aware.

### E. Container mode (M3)

- Option: "Allow login only in container". On a provider login host in a
  non-container tab, remove matcher disables deletion *only* when
  `storeId === throwawayContainerStoreId`; everything else is removed as usual.
- Container created with `contextualIdentities.create({name: "MegaCorp —
  sign-in", color: "orange"})`; remember its `cookieStoreId`.
- On container close: all its cookies are gone with the container; cleanup map,
  counters; sweep the provider hosts for stray copies.

## Decision order (single source of truth for "should remove?")

```
if kill-switch disabled -> no
if provider disabled     -> no
if cookie.kind == functional -> no (unless aggressive mode, M3+)
if permanent allow for (provider) -> no
if permanent allow for (site=tab host) -> no
if temporary allow provider active && now < expiryMs -> no
if container mode and cookie.storeId == throwaway container -> no
if rule matches (host/name/scope) -> REMOVE (log ruleId)
else -> no
```

Implement this as a pure function `decide(input) -> {action, ruleId, reason}`
in `src/rules/decision.js`, unit-tested exhaustively.

## Popup / UI communication

- Popup asks background for: provider states, `storage.session` counters,
  current tab host's matched/kept cookies (from last sweep cache, refreshed on
  demand), recent log slice.
- Options send `configChanged` to background → rebuild DecisionCache, run sweep
  for newly enabled providers, cancel/arm allow timers.
- All UI is plain HTML/CSS/ES modules; no framework, no inline scripts (CSP).

## AMO / review notes

- Single-purpose description: "keeps you signed out of major platforms and
  removes their tracking cookies."
- M1 asks only for `cookies`, `storage`, `alarms`, `activeTab`. M2 adds
  optional `webRequest`/`webRequestBlocking`/`browsingData` + host permissions;
  explain they strip `Set-Cookie` at response time and clear auth-host storage,
  and that no page content is read or transmitted.
- Include the zero-network statement and point to the absence of fetch calls.
- Data collection declaration: none.
