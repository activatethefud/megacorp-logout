# THREAT MODEL

Honest accounting of what MegaCorp Logout defends against, what it does not,
and how it fails.

## What it protects against

| Threat | Addressed | How |
|---|---|---|
| Persistent identity via mega-corp login cookies | Yes | Auth cookie signatures for configured providers are removed on sight (reactive) and swept (startup/alarm/tab) |
| Cross-site tracking via provider cookies set on third-party sites | Yes | Tracker signatures + `firstPartyDomain`-aware sweep removes cookies under every top-level partition; pixel cookies (`_fbp`, `_gcl_au`, `_uetvid`, `_clck`, `_ttp`…) matched by name on any host |
| Re-minting after manual cookie clearing | Yes | Continuous watcher + sweep; M2 strips `Set-Cookie` before the page receives it |
| Session remembered in localStorage/IndexedDB instead of cookies | Partly (M2) | `browsingData` cleanup on matched auth origins when no tab is active there |
| Deliberate login used for a single task leaking to all browsing | Partly (M3) | Container mode confines sign-in state to a throwaway container |
| Silent "remember me" / long-lived refresh cookies | Yes | Same rules; `session` and long-expiry cookies alike |
| The addon itself phoning home or collecting data | By design no | Zero network calls, no telemetry, shipped rules, minimal permissions, open source |

## What it does NOT protect against

- **IP address / network-level identification.** Your ISP and every server see
  your IP. A logged-out Google can still correlate requests from the same IP
  (NAT caveats aside).
- **Browser fingerprinting.** Canvas, WebGL, fonts, audio, screen, timezone,
  hardware concurrency, TLS/JA4 — untouched. Use Firefox ETP Strict /
  `privacy.resistFingerprinting`, Tor Browser, or a hardened profile in
  addition.
- **Logged-out tracking cookies that are not in the knowledge base** or that
  change their names. Logged-out Google can still set fresh identifiers on
  `google.com`; if the signature is stale, it survives. (Mitigations: sweep
  covers known families; provider DB review cadence; the user sees the full
  local log and can report.)
- **Server-side / cookieless ad profiling** (conversion APIs, hashed-email
  matching, IP+UA fingerprint sessions, UID2). Deleting client state cannot
  reach these.
- **Account linking performed off-browser**: logging in on a phone with the
  same IP, same account used elsewhere, etc.
- **The mega-corps' own first-party sites working as intended while you use
  them**: when you visit `google.com` logged out, Google still sees you. The
  addon only ensures you stay logged out and lose the identifiers we know.
- **Tracking inside Firefox Sync, captive portals, OS-level services, apps.**
- **Malicious sites** that exploit the extension: the extension reads cookie
  metadata and tab URL; it does not read page content, does not inject
  scripts by default, and removes only matched cookies. A malicious page can
  still fight removal (see below) and can set cookies on its own origin —
  those are only removed if they match an `anyHost` rule.
- **Non-mega-corp sites / any provider not configured.**

## Failure modes and mitigations

| Failure | Impact | Mitigation |
|---|---|---|
| **Re-set loop**: page JS re-sets the auth cookie immediately after removal | Cookie briefly exists; page may proceed logged in; CPU churn | M2: fight counter → strip `Set-Cookie` at response; M1: dedupe + rate limit, log "fighting", badge |
| **Race**: page reads auth cookie before async `remove` completes | Session can be established for that page load (especially SPA) | M2 prevention path; reactive path is best-effort, documented; kill-session button re-runs sweep |
| **Consent wall loop**: removing `SOCS`/`CONSENT` re-shows consent dialog forever | Annoying, site unusable | Functional class kept by default; never remove consent cookies unless user opts in |
| **Bot checks / CAPTCHA** from repeated auth-cookie churn on Google/Microsoft | Site friction | Keep functional cookies; prefer response-time stripping; document as expected trade-off |
| **Over-broad pattern** matches unrelated cookie | User randomly logged out elsewhere; broken app | Host-scoped by default; `anyHost` only for distinctive names; corpus test; schema validation; rule id in log for diagnosis |
| **Stale signature** after provider renames auth cookie | User stays logged in — protection silently fails | Review cadence, fixture captures with dates, log shows "no matches" vs "matches" per provider, issue template for signature change |
| **Sweep misses partitioned cookie** due to wrong `firstPartyDomain`/`partitionKey` | Tracker partition survives | M0 round-trip test; always pass identity fields verbatim; integration test per partition |
| **Background event page suspended** while cookie set | Cookie lives until next wake | Startup/alarm/tab-url sweeps; M2 network path blocks before it exists |
| **Allowlist too sticky** (user forgot 15-min allow) | Unexpected logged-in state | Deadline persisted in epoch ms, re-checked on every event; badge + popup countdown; auto-sweep on expiry |
| **Container/allow scope mistakes** leak login out of container | Contradicts expectation | Decision function single source of truth; dedicated tests for every allow × scope combination |
| **Permission creep / AMO rejection** | Cannot ship | M1 permissions minimal (`cookies`, `storage`, `alarms`, `activeTab`, host); extra ones optional and explained |
| **Breakage of a specific site** (embedded Maps login, YouTube comments requiring session) | Site feature missing | Documented in onboarding; permanent per-site allow; provider toggle |
| **Addon update changes rules** | Surprise behaviour change after update | Changelog + log entries show rule ids; semantic versioning; never add destructive permissions silently |

## Privacy properties of the addon itself

- No network requests from extension code (static scan + runtime test gate).
- No page-content access, no content scripts in MVP; popup/options only.
- Data stored locally: settings, allowlist, ring-buffer audit log (domain,
  cookie name, rule id, time — no cookie values). Export is a user-initiated
  file download of that log.
- No `storage.sync` unless the user opts in (settings only, never the log).
- Log auto-prunes; user can clear it; retention configurable.
- Minimal permissions; every requested permission has a plain-language reason
  in onboarding and AMO notes.
- Open source, reproducible package, no obfuscation, no minification.

## Arms-race notes

Providers can (and do) change cookie names, move sessions to IndexedDB/service
worker storage, use opaque per-session names, or rely on server-side account
state tied to IP/UA/device. The knowledge base is a moving target; the design
keeps signatures in data and iteration cheap. There is no claim of defeating
a determined platform; the goal is removing the *default, passive* mega-corp
identity layer from everyday browsing. For stronger guarantees, combine with:
uBlock Origin (blocks pixel requests), strict tracking protection /
multi-account containers, DNS filtering, and — where the threat warrants —
Tor Browser.

**Recommended browsers:** [LibreWolf](https://librewolf.net/) on desktop — a
privacy- and security-hardened Firefox fork with telemetry disabled,
anti-fingerprinting defaults and stricter tracking protection — and
[IronFox](https://ironfoxoss.org/) on Android, a hardened Firefox fork for
Android (Fenix/GeckoView). LibreWolf honours
`xpinstall.signatures.required = false`, so this unsigned add-on can be
installed from a file and kept across restarts (standard Firefox Release and
Beta refuse unsigned persistent installs; ESR, Developer Edition and Nightly
require the same preference). IronFox ships with add-on installation disabled
by default and `MOZ_REQUIRE_SIGNING` removed; enable *Settings → IronFox →
IronFox settings → Security → Allow installation of add-ons* and set
`xpinstall.signatures.required = false` in `about:config` for unsigned installs
— at your own risk, as IronFox does not recommend unsigned add-ons. If you are
choosing a browser for this add-on, use LibreWolf on desktop and IronFox on
Android.
